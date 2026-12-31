import { z } from "zod";
import { num, signed, text as field } from "../archive/flatten";
import type { Env } from "../env";
import { isIsoDate } from "../util/dates";
import { accountId, garminPermissionList, readPermissions, type GarminPermissions } from "./oauth";

export const GARMIN_PUSH_PATH = "/garmin/push/";
const MAX_BODY_BYTES = 512 * 1024;
const MAX_ACCOUNTS_PER_PUSH = 40;

type Summary = Record<string, unknown>;
export type GarminUpdate =
  | { kind: "daily_summaries" | "sleep"; date: string; summary: Summary }
  | { kind: "activity"; summary: Summary }
  | { kind: "permissions"; permissions: GarminPermissions }
  | { kind: "revoke" };

const recordSchema = z.looseObject({ userId: z.string().regex(/^[A-Za-z0-9._-]{1,128}$/) });
const records = z.array(recordSchema);
const payloadSchema = z.object({
  dailies: records.optional(),
  sleeps: records.optional(),
  activities: records.optional(),
  userPermissions: records.optional(),
  deregistrations: records.optional(),
});

function timeAt(seconds: number | null, offset = 0): string | null {
  if (seconds === null || Math.abs(seconds + offset) > 8.64e12) return null;
  return new Date((seconds + offset) * 1000).toISOString();
}

function daily(data: Summary): GarminUpdate | null {
  const date = field(data, "calendarDate");
  if (!date || !isIsoDate(date)) return null;
  const active = num(data, "activeKilocalories");
  const basal = num(data, "bmrKilocalories");
  const moderate = num(data, "moderateIntensityDurationInSeconds");
  const vigorous = num(data, "vigorousIntensityDurationInSeconds");
  return {
    kind: "daily_summaries",
    date,
    summary: {
      totalSteps: num(data, "steps"),
      dailyStepGoal: num(data, "stepsGoal"),
      totalDistanceMeters: num(data, "distanceInMeters"),
      floorsAscended: num(data, "floorsClimbed"),
      restingHeartRate: num(data, "restingHeartRateInBeatsPerMinute"),
      minHeartRate: num(data, "minHeartRateInBeatsPerMinute"),
      maxHeartRate: num(data, "maxHeartRateInBeatsPerMinute"),
      averageStressLevel: num(data, "averageStressLevel"),
      maxStressLevel: num(data, "maxStressLevel"),
      totalKilocalories: active !== null && basal !== null ? active + basal : null,
      activeKilocalories: active,
      moderateIntensityMinutes: moderate === null ? null : moderate / 60,
      vigorousIntensityMinutes: vigorous === null ? null : vigorous / 60,
    },
  };
}

function sleep(data: Summary): GarminUpdate | null {
  const date = field(data, "calendarDate");
  const start = num(data, "startTimeInSeconds");
  const duration = num(data, "durationInSeconds");
  if (!date || !isIsoDate(date) || duration === null) return null;
  const offset = signed(data, "startTimeOffsetInSeconds") ?? 0;
  return {
    kind: "sleep",
    date,
    summary: {
      sleepTimeSeconds: duration,
      deepSleepSeconds: num(data, "deepSleepDurationInSeconds"),
      lightSleepSeconds: num(data, "lightSleepDurationInSeconds"),
      remSleepSeconds: num(data, "remSleepInSeconds", "remSleepDurationInSeconds"),
      awakeSleepSeconds: num(data, "awakeDurationInSeconds"),
      overallSleepScore: num(data, "overallSleepScore.value", "overallSleepScore"),
      sleepStartTimestampLocal: timeAt(start, offset),
      sleepEndTimestampLocal: start === null ? null : timeAt(start + duration, offset),
    },
  };
}

function activity(data: Summary): GarminUpdate | null {
  const id = num(data, "activityId");
  const start = num(data, "startTimeInSeconds");
  const local = timeAt(start, signed(data, "startTimeOffsetInSeconds") ?? 0);
  if (!Number.isSafeInteger(id) || id === null || id <= 0 || !local || !isIsoDate(local.slice(0, 10))) return null;
  return {
    kind: "activity",
    summary: {
      activityId: id,
      startTimeLocal: local.slice(0, -1),
      startTimeGMT: timeAt(start),
      activityName: field(data, "activityName"),
      activityType: { typeKey: field(data, "activityType")?.toLowerCase() },
      distance: num(data, "distanceInMeters"),
      duration: num(data, "durationInSeconds"),
      averageSpeed: num(data, "averageSpeedInMetersPerSecond"),
      maxSpeed: num(data, "maxSpeedInMetersPerSecond"),
      averageHR: num(data, "averageHeartRateInBeatsPerMinute"),
      maxHR: num(data, "maxHeartRateInBeatsPerMinute"),
      elevationGain: num(data, "totalElevationGainInMeters"),
      elevationLoss: num(data, "totalElevationLossInMeters"),
      calories: num(data, "activeKilocalories"),
      steps: num(data, "steps"),
    },
  };
}

async function readJson(request: Request): Promise<unknown> {
  const reader = request.body?.getReader();
  if (!reader) throw new Error("Missing body");
  const decoder = new TextDecoder();
  let bytes = 0;
  let json = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return JSON.parse(json + decoder.decode());
      bytes += value.byteLength;
      if (bytes > MAX_BODY_BYTES) {
        await reader.cancel();
        throw new RangeError("Payload too large");
      }
      json += decoder.decode(value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
}

export async function receiveGarminPush(request: Request, env: Env, path: string): Promise<Response> {
  const encoder = new TextEncoder();
  const expected = encoder.encode(env.GARMIN_PUSH_SECRET);
  const given = encoder.encode(path.slice(GARMIN_PUSH_PATH.length));
  if (!expected.length || given.length !== expected.length || !crypto.subtle.timingSafeEqual(given, expected)) {
    return new Response("Not found", { status: 404 });
  }
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405, headers: { Allow: "POST" } });

  let grouped: Map<string, GarminUpdate[]>;
  try {
    const data = payloadSchema.parse(await readJson(request));
    grouped = new Map();
    function add(id: string, update: GarminUpdate | null) {
      if (!update) return;
      const group = grouped.get(id);
      if (group) group.push(update);
      else grouped.set(id, [update]);
    }
    for (const row of data.userPermissions ?? []) {
      const permissions = garminPermissionList.parse(row.permissions);
      add(row.userId, { kind: "permissions", permissions: readPermissions(permissions) });
    }
    for (const row of data.dailies ?? []) add(row.userId, daily(row));
    for (const row of data.sleeps ?? []) add(row.userId, sleep(row));
    for (const row of data.activities ?? []) add(row.userId, activity(row));
    for (const row of data.deregistrations ?? []) add(row.userId, { kind: "revoke" });
    if (grouped.size > MAX_ACCOUNTS_PER_PUSH) throw new RangeError("Too many accounts");
  } catch (error) {
    return new Response("Invalid Garmin payload", { status: error instanceof RangeError ? 413 : 400 });
  }

  try {
    // Reply after writes are durable. Garmin may retry; account updates are upserts/deletes.
    await Promise.all([...grouped].map(async ([id, updates]) => {
      const account = env.GARMIN_ACCOUNTS!.getByName(await accountId(id));
      await account.applyPush(updates);
    }));
  } catch {
    return new Response("Garmin delivery unavailable", { status: 503 });
  }
  return new Response(null, { status: 200 });
}
