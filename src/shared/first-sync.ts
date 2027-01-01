import type { ArchiveDatabase } from "../archive/database";
import { getMeta, setMeta } from "../archive/store";
import { ensureActivities, ensureDaily } from "../archive/sync";
import type { AppContext } from "../context";
import { GarminAuthError, GarminError, GarminRateLimitError } from "../garmin/client";
import { addDays } from "../util/dates";

const FIRST_SYNC = "first_sync";
const RECENT_DATA = ["daily_summaries", "sleep", "hrv"] as const;

interface FirstSync {
  status: "running" | "ready" | "retrying" | "reconnect";
  from: string;
  to: string;
  updated_at: string;
}

export function firstSyncState(db: ArchiveDatabase): Promise<FirstSync | null> {
  return getMeta<FirstSync>(db, FIRST_SYNC);
}

/** Keep the first import small enough to run as the user returns to their AI. */
export async function syncFirstWeek(ctx: AppContext): Promise<void> {
  const from = addDays(ctx.today, -6);
  const record = (status: FirstSync["status"]) => setMeta(ctx.db, FIRST_SYNC, {
    status, from, to: ctx.today, updated_at: new Date().toISOString(),
  } satisfies FirstSync);
  const backoff = await getMeta<number>(ctx.db, "backoff_until");
  if (backoff && backoff > ctx.now) return;
  await record("running");
  let status: FirstSync["status"] = "retrying";
  try {
    const daily = await ensureDaily(ctx, [...RECENT_DATA], from, ctx.today, { retryFailed: true });
    const activities = await ensureActivities(ctx, from, ctx.today);
    if (daily.complete && activities.complete) status = "ready";
  } catch (error) {
    if (error instanceof GarminAuthError) status = "reconnect";
    else if (error instanceof GarminRateLimitError) ctx.rateLimitedFor = error.retryAfterSeconds;
    else if (!(error instanceof GarminError)) throw error;
  }
  if (ctx.rateLimitedFor) await setMeta(ctx.db, "backoff_until", ctx.now + ctx.rateLimitedFor * 1000);
  await record(status);
}
