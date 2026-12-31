import { DurableObject } from "cloudflare:workers";
import { ensureSchema } from "../archive/schema";
import { activityStatement, dailyStatements } from "../archive/store";
import type { ArchiveStatement } from "../archive/database";
import type { Env } from "../env";
import { handleMcp } from "../mcp/server";
import { isValidTimeZone } from "../util/dates";
import { SqliteArchive } from "./database";
import type { GarminPermissions } from "./oauth";
import type { GarminUpdate } from "./push";

interface Account {
  grant: string;
  timeZone: string;
  permissions: GarminPermissions;
}

const unauthorized = () => new Response("Connect Garmin again.", {
  status: 401,
  headers: { "WWW-Authenticate": 'Bearer error="invalid_token"', "Cache-Control": "no-store" },
});

/** One isolated archive per Garmin account. There is no shared table of athletes' data. */
export class GarminAccount extends DurableObject<Env> {
  private readonly archive = new SqliteArchive(this.ctx.storage);
  private readonly sql = this.ctx.storage.sql;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.sql.exec("CREATE TABLE IF NOT EXISTS garmin_account (id INTEGER PRIMARY KEY CHECK (id = 1), connection TEXT NOT NULL)");
      await ensureSchema(this.archive);
    });
  }

  private connection(): Account | null {
    const row = this.sql.exec<{ connection: string }>("SELECT connection FROM garmin_account WHERE id = 1").toArray()[0];
    return row ? JSON.parse(row.connection) as Account : null;
  }

  private save(account: Account): void {
    this.sql.exec("INSERT INTO garmin_account VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET connection = excluded.connection", JSON.stringify(account));
  }

  private setPermissions(account: Account, permissions: GarminPermissions): string {
    const reduced = (account.permissions.health && !permissions.health) || (account.permissions.activities && !permissions.activities);
    const grant = reduced ? crypto.randomUUID() : account.grant;
    if (!permissions.health) {
      this.sql.exec("DELETE FROM raw_daily");
      this.sql.exec("DELETE FROM daily");
    }
    if (!permissions.activities) {
      this.sql.exec("DELETE FROM activities");
      this.sql.exec("DELETE FROM best_efforts");
    }
    if (!permissions.health || !permissions.activities) this.sql.exec("DELETE FROM meta WHERE key != 'schema_version'");
    if (!permissions.health && !permissions.activities) {
      this.sql.exec("DELETE FROM garmin_account");
      this.sql.exec("DELETE FROM events");
      return grant;
    }
    this.save({ ...account, permissions, grant });
    return grant;
  }

  linkGarmin(permissions: GarminPermissions, timeZone?: string): string {
    return this.ctx.storage.transactionSync(() => {
      const existing = this.connection();
      const grant = existing?.grant ?? crypto.randomUUID();
      const zone = existing?.timeZone ?? (timeZone && isValidTimeZone(timeZone) ? timeZone : "UTC");
      return this.setPermissions(existing ?? { grant, timeZone: zone, permissions }, permissions);
    });
  }

  applyPush(updates: GarminUpdate[]): void {
    this.ctx.storage.transactionSync(() => {
      const account = this.connection();
      if (!account) return;
      if (updates.some((update) => update.kind === "revoke")) {
        this.setPermissions(account, { health: false, activities: false });
        return;
      }
      const now = Date.now();
      // A new permission can only be granted by an OAuth connection verified with Garmin.
      let permissions = account.permissions;
      for (const update of updates) {
        if (update.kind === "permissions") {
          permissions = { health: permissions.health && update.permissions.health, activities: permissions.activities && update.permissions.activities };
        }
      }
      if (permissions.health !== account.permissions.health || permissions.activities !== account.permissions.activities) {
        this.setPermissions(account, permissions);
      }
      const statements: ArchiveStatement[] = [];
      for (const update of updates) {
        switch (update.kind) {
          case "permissions":
          case "revoke":
            break;
          case "activity": {
            if (!permissions.activities) break;
            const statement = activityStatement(this.archive, update.summary, now);
            if (statement) statements.push(statement);
            break;
          }
          default:
            if (permissions.health) statements.push(...dailyStatements(this.archive, update.kind, update.date, update.summary, now));
        }
      }
      this.archive.executeBatch(statements);
      if ((permissions.health || permissions.activities) && statements.length) {
        this.sql.exec(
          "INSERT INTO meta (key, value, updated_at) VALUES ('last_garmin_push', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
          String(now), now,
        );
      }
    });
  }

  async mcp(request: Request, grant: string): Promise<Response> {
    const account = this.connection();
    if (!account || account.grant !== grant) return unauthorized();

    const db = new SqliteArchive(this.ctx.storage, () => {
      if (this.connection()?.grant !== grant) throw new Error("Garmin connection ended");
    });
    // The local archive is the only data source in Starter mode.
    return handleMcp(request, {
      DB: db,
      OAUTH_KV: this.env.OAUTH_KV,
      GARMIN_MODE: "starter",
      PUBLIC_URL: this.env.PUBLIC_URL,
      TIMEZONE: account.timeZone,
      VIEW_LINK_HOURS: "0",
    });
  }
}
