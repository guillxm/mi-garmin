import { DurableObject } from "cloudflare:workers";
import { ensureSchema } from "../archive/schema";
import { runCron } from "../archive/sync";
import { createContext } from "../context";
import type { Env } from "../env";
import { handleMcp } from "../mcp/server";
import { garminKeyStatement, resolveEnv } from "../web/key";
import { SqliteArchive } from "./database";
import { firstSyncState, syncFirstWeek } from "./first-sync";
import { archiveSecret } from "./identity";

const SYNC_INTERVAL = 10 * 60_000;

const unauthorized = () => new Response("Vuelve a conectar tu cuenta de Garmin.", {
  status: 401,
  headers: { "WWW-Authenticate": 'Bearer error="invalid_token"', "Cache-Control": "no-store" },
});

/** One durable SQLite archive per account verified by the Garmin Personal API. */
export class PersonalArchive extends DurableObject<Env> {
  private readonly archive = new SqliteArchive(this.ctx.storage);
  private readonly sql = this.ctx.storage.sql;
  private firstSync?: { grant: string; task: Promise<void> };

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.sql.exec("CREATE TABLE IF NOT EXISTS personal_connection (id INTEGER PRIMARY KEY CHECK (id = 1), grant_id TEXT NOT NULL)");
      await ensureSchema(this.archive);
    });
  }

  private grant(): string | undefined {
    return this.sql.exec<{ grant_id: string }>("SELECT grant_id FROM personal_connection WHERE id = 1").toArray()[0]?.grant_id;
  }

  private async accountEnv(db: Env["DB"]): Promise<Env> {
    return {
      DB: db,
      OAUTH_KV: this.env.OAUTH_KV,
      ACCESS_KEY: await archiveSecret(this.env, this.ctx.id.toString()),
      SHARED_PERSONAL: "true",
      GARMIN_API_BASE_URL: this.env.GARMIN_API_BASE_URL,
      PUBLIC_URL: this.env.PUBLIC_URL,
      PLAN: this.env.PLAN,
      HRV_BASELINE_FROM: this.env.HRV_BASELINE_FROM,
      BACKFILL_FROM: this.env.BACKFILL_FROM,
      SYNC_FIT_FILES: this.env.SYNC_FIT_FILES,
      VIEW_LINK_HOURS: "0",
    };
  }

  async connectGarminKey(key: string, expires?: string, timeZone?: string): Promise<string> {
    const env = await this.accountEnv(this.archive);
    const statement = await garminKeyStatement(env, key, { expires, timeZone });
    const grant = this.ctx.storage.transactionSync(() => {
      const current = this.grant() ?? crypto.randomUUID();
      this.sql.exec("INSERT OR IGNORE INTO personal_connection VALUES (1, ?)", current);
      this.archive.executeBatch([statement]);
      return current;
    });
    if (await this.ctx.storage.getAlarm() === null) await this.ctx.storage.setAlarm(Date.now());
    return grant;
  }

  erase(): void {
    this.ctx.storage.transactionSync(() => {
      this.sql.exec("DELETE FROM personal_connection");
      // The alarm will see that there is no connection and end without rescheduling.
      this.archive.executeBatch([
        ...["raw_daily", "daily", "activities", "best_efforts", "views", "events"].map((table) => this.archive.prepare(`DELETE FROM ${table}`)),
        this.archive.prepare("DELETE FROM meta WHERE key != 'schema_version'"),
      ]);
    });
  }

  private async authenticatedEnv(grant: string): Promise<Env> {
    const db = new SqliteArchive(this.ctx.storage, () => {
      if (this.grant() !== grant) throw new Error("Conexión de Garmin cerrada.");
    });
    return resolveEnv(await this.accountEnv(db));
  }

  async startFirstSync(grant: string): Promise<void> {
    if (grant !== this.grant()) return;
    if (grant === this.firstSync?.grant) return this.firstSync.task;
    const task = this.importFirstWeek(grant);
    this.firstSync = { grant, task };
    try {
      await task;
    } catch (error) {
      if (grant === this.grant()) throw error;
    } finally {
      if (this.firstSync?.task === task) this.firstSync = undefined;
    }
  }

  private async importFirstWeek(grant: string): Promise<void> {
    const env = await this.authenticatedEnv(grant);
    if (!env.GARMIN_API_KEY || (await firstSyncState(env.DB))?.status === "ready") return;
    await syncFirstWeek(await createContext(env, { mode: "cron" }));
  }

  async mcp(request: Request, grant: string): Promise<Response> {
    if (grant !== this.grant()) return unauthorized();
    const env = await this.authenticatedEnv(grant);
    if (!env.GARMIN_API_KEY || grant !== this.grant()) return unauthorized();
    return handleMcp(request, env);
  }

  override async alarm(): Promise<void> {
    const grant = this.grant();
    if (!grant) return;
    try {
      const env = await this.authenticatedEnv(grant);
      if (!env.GARMIN_API_KEY || grant !== this.grant()) return;
      if ((await firstSyncState(env.DB))?.status === "ready") await runCron(await createContext(env, { mode: "cron" }));
      else await this.startFirstSync(grant);
    } catch (error) {
      // Erasure can invalidate a previously scheduled alarm while it fetches data.
      if (grant === this.grant()) throw error;
    } finally {
      if (grant === this.grant()) await this.ctx.storage.setAlarm(Date.now() + SYNC_INTERVAL);
    }
  }
}
