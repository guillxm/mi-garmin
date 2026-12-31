/**
 * Threshold: a self-hosted MCP server for your own Garmin data, on Cloudflare Workers.
 *
 *   fetch      OAuth endpoints, consent page, the owner's web app at /app, and the MCP endpoint at /mcp
 *   scheduled  every 10 minutes: refresh recent days, backfill history, decode FIT files
 */
import type { ArchiveDatabase } from "./archive/database";
import { providerFor } from "./auth/provider";
import { runCron } from "./archive/sync";
import { getMeta, setMeta } from "./archive/store";
import { createContext } from "./context";
import type { Env } from "./env";
import { isStarter, starterOrigin } from "./starter/oauth";
import { resolveEnv } from "./web/key";

export { GarminAccount } from "./starter/account";

export default {
  async fetch(request: Request, rawEnv: Env, ctx: ExecutionContext): Promise<Response> {
    const starter = isStarter(rawEnv);
    const env = starter ? rawEnv : await resolveEnv(rawEnv);
    const requestOrigin = new URL(request.url).origin;
    const origin = starter ? (starterOrigin(env) ?? requestOrigin) : env.PUBLIC_URL?.trim() ? new URL(env.PUBLIC_URL.trim()).origin : requestOrigin;
    if (starter && requestOrigin !== origin) return new Response("Not found", { status: 404 });
    return providerFor(origin).fetch(request, env, ctx);
  },

  async scheduled(_controller: ScheduledController, rawEnv: Env, ctx: ExecutionContext): Promise<void> {
    if (isStarter(rawEnv)) {
      const origin = starterOrigin(rawEnv);
      if (origin && rawEnv.OAUTH_KV) ctx.waitUntil(purgeStarterOAuth(rawEnv, origin));
      return;
    }
    const env = await resolveEnv(rawEnv);
    if (!env.GARMIN_API_KEY?.trim() || !env.DB) return;
    const app = await createContext(env, { mode: "cron" });
    await runCron(app);
    ctx.waitUntil(purgeOAuth(env, app.db, app.now));
  },
} satisfies ExportedHandler<Env>;

/** Once a day, sweep expired OAuth grants and tokens from KV in small batches. */
async function purgeOAuth(env: Env, db: ArchiveDatabase, now: number): Promise<void> {
  try {
    const state = (await getMeta<{ at: number; cursor?: string }>(db, "oauth_purge")) ?? { at: 0 };
    if (!state.cursor && now - state.at < 24 * 3600_000) return;
    const origin = env.PUBLIC_URL?.trim() ? new URL(env.PUBLIC_URL.trim()).origin : "https://localhost";
    const result = await providerFor(origin).purgeExpiredData(env, { batchSize: 50, cursor: state.cursor });
    await setMeta(db, "oauth_purge", { at: now, cursor: result.cursor });
  } catch (err) {
    console.error("OAuth purge failed", err);
  }
}

/** Bound grant cleanup so inactive connectors do not accumulate indefinitely. */
async function purgeStarterOAuth(env: Env, origin: string): Promise<void> {
  const cursorKey = "mi-garmin:starter:purge:cursor";
  const cursor = await env.OAUTH_KV.get(cursorKey);
  const result = await providerFor(origin).purgeExpiredData(env, { batchSize: 50, cursor: cursor ?? undefined });
  if (result.cursor) await env.OAUTH_KV.put(cursorKey, result.cursor);
  else if (cursor) await env.OAUTH_KV.delete(cursorKey);
}
