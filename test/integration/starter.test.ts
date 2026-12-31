import { createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../../src/index";
import { todayIn } from "../../src/util/dates";

const ORIGIN = "https://starter.example.workers.dev";
const REDIRECT = "https://example.com/ai/callback";
const AUTH = "https://connect.garmin.com/oauth2Confirm";
const PUSH_SECRET = "test-starter-push-secret-testing-0123456789-abcdefgh";
const accessKey = env.ACCESS_KEY!;
const starter = {
  ...env,
  GARMIN_MODE: "starter",
  GARMIN_CLIENT_ID: "starter-client",
  GARMIN_CLIENT_SECRET: "starter-secret",
  GARMIN_PUSH_SECRET: PUSH_SECRET,
  PUBLIC_URL: ORIGIN,
};
const date = todayIn("UTC");
const time = Date.parse(`${date}T00:00:00Z`) / 1000;

async function call(path: string, init?: RequestInit, settings = starter) {
  const ctx = createExecutionContext();
  const response = await worker.fetch(new Request(`${ORIGIN}${path}`, { redirect: "manual", ...init }), settings, ctx);
  await waitOnExecutionContext(ctx);
  return response;
}

const cookie = (response: Response) => response.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
const json = (data: unknown): RequestInit => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });

async function pkce(verifier: string) {
  const value = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  return btoa(String.fromCharCode(...value)).replace(/=/g, "").replace(/\//g, "_").replace(/\+/g, "-");
}

const codes = new Map<string, { id: string; challenge: string }>();
const permissionsById = new Map<string, string[]>();
let tokenRequests = 0;
const realFetch = globalThis.fetch;

beforeEach(() => {
  tokenRequests = 0;
  codes.clear();
  permissionsById.clear();
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url === "https://connectapi.garmin.com/di-oauth2-service/oauth/token") {
      const body = init?.body as URLSearchParams;
      const code = body.get("code")!;
      const issued = codes.get(code);
      tokenRequests++;
      expect(body.get("client_id")).toBe(starter.GARMIN_CLIENT_ID);
      expect(body.get("client_secret")).toBe(starter.GARMIN_CLIENT_SECRET);
      expect(body.get("redirect_uri")).toBe(`${ORIGIN}/garmin/callback`);
      if (!issued || issued.challenge !== await pkce(body.get("code_verifier")!)) return new Response(null, { status: 400 });
      codes.delete(code);
      return Response.json({ access_token: `mock:${issued.id}`, refresh_token: "unused" });
    }
    const token = new Headers(init?.headers).get("Authorization") ?? "";
    const userId = token.slice("Bearer mock:".length);
    if (url === "https://apis.garmin.com/wellness-api/rest/user/id") return Response.json({ userId });
    if (url === "https://apis.garmin.com/wellness-api/rest/user/permissions") {
      return Response.json(permissionsById.get(userId) ?? ["HEALTH_EXPORT", "ACTIVITY_EXPORT"]);
    }
    return realFetch(input, init);
  });
});
afterEach(() => vi.restoreAllMocks());

async function openConnector() {
  const register = await call("/register", json({ client_name: "Test IA", redirect_uris: [REDIRECT], token_endpoint_auth_method: "none" }));
  const { client_id } = await register.json() as { client_id: string };
  const verifier = crypto.randomUUID().replace(/-/g, "").repeat(2);
  const query = new URLSearchParams({
    response_type: "code", client_id, redirect_uri: REDIRECT, code_challenge_method: "S256",
    code_challenge: await pkce(verifier), state: "ai-state", scope: "garmin:read", resource: `${ORIGIN}/mcp`,
  });
  const page = await call(`/authorize?${query}`);
  const content = await page.text();
  expect(content).toContain("Conectar con Garmin");
  expect(content).not.toContain('name="garmin_key"');
  const handle = content.match(/name="handle" value="([^"]+)"/)![1];
  const approve = (key = accessKey, origin = ORIGIN) => call("/authorize", {
    method: "POST",
    headers: { Origin: origin, Cookie: cookie(page) },
    body: new URLSearchParams({ handle, access_key: key, decision: "approve" }),
  });
  async function begin(id: string) {
    const response = await approve();
    expect(response.status).toBe(302);
    const garmin = new URL(response.headers.get("Location")!);
    expect(garmin.origin + garmin.pathname).toBe(AUTH);
    expect(garmin.searchParams.get("code_challenge_method")).toBe("S256");
    const code = crypto.randomUUID();
    codes.set(code, { id, challenge: garmin.searchParams.get("code_challenge")! });
    const callback = `/garmin/callback?${new URLSearchParams({ code, state: garmin.searchParams.get("state")! })}`;
    return { callback, browser: cookie(response) };
  }
  async function token(response: Response) {
    expect(response.status).toBe(302);
    const redirect = new URL(response.headers.get("Location")!);
    expect(redirect.origin + redirect.pathname).toBe(REDIRECT);
    expect(redirect.searchParams.get("state")).toBe("ai-state");
    expect(redirect.searchParams.get("error")).toBeNull();
    const res = await call("/token", {
      method: "POST",
      body: new URLSearchParams({
        grant_type: "authorization_code", client_id, code: redirect.searchParams.get("code")!, code_verifier: verifier, redirect_uri: REDIRECT,
      }),
    });
    expect(res.status).toBe(200);
    return (await res.json() as { access_token: string }).access_token;
  }
  return { approve, begin, token };
}

async function link(id: string) {
  const flow = await openConnector();
  const { callback, browser } = await flow.begin(id);
  return flow.token(await call(callback, { headers: { Cookie: browser } }));
}

function mcp(token: string, method: string, params = {}) {
  const req = json({ jsonrpc: "2.0", id: 1, method, params });
  const headers = new Headers(req.headers);
  headers.set("Accept", "application/json, text/event-stream");
  headers.set("Authorization", `Bearer ${token}`);
  headers.set("MCP-Protocol-Version", "2025-06-18");
  return call("/mcp", { ...req, headers });
}

async function tool(token: string, name: string, args = {}) {
  const response = await mcp(token, "tools/call", { name, arguments: args });
  expect(response.status).toBe(200);
  const body = await response.json() as { result: { isError?: boolean; content: Array<{ text: string }> } };
  expect(body.result?.isError, JSON.stringify(body)).toBeFalsy();
  return JSON.parse(body.result.content[0].text);
}

const push = (body: unknown, secret = PUSH_SECRET) => call(`/garmin/push/${secret}`, json(body));

describe("shared Garmin Starter", () => {
  it("uses the password only as an invitation and binds the Garmin callback to the same browser", async () => {
    expect((await mcp(accessKey, "tools/list")).status).toBe(401);
    const flow = await openConnector();
    expect((await flow.approve("wrong-key")).status).toBe(401);
    expect((await flow.approve(accessKey, "https://elsewhere.example")).status).toBe(403);
    const { callback, browser } = await flow.begin("first-garmin-account");
    expect((await call(callback)).status).toBe(400);
    expect(tokenRequests).toBe(0);
    const response = await call(callback, { headers: { Cookie: browser } });
    const token = await flow.token(response);
    expect((await mcp(token, "tools/list")).status).toBe(200);
    expect((await call(callback, { headers: { Cookie: browser } })).status).toBe(400);
    expect(tokenRequests).toBe(1);
  });

  it("keeps activity, sleep, SQL and calendar access isolated with the same password and MCP URL", async () => {
    const anna = await link("test-anna");
    const pau = await link("test-pau");
    const activities = ["test-anna", "test-pau"].map((userId) => ({
      userId, activityId: 7, activityName: `Entreno ${userId}`, activityType: "RUNNING", distanceInMeters: 5000,
      startTimeInSeconds: time, durationInSeconds: 2400,
    }));
    const sleeps = ["test-anna", "test-pau"].map((userId, index) => ({
      userId, calendarDate: date, startTimeInSeconds: time, durationInSeconds: 25000 + index * 1000,
    }));
    const dailies = ["test-anna", "test-pau"].map((userId, index) => ({
      userId, calendarDate: date, steps: 5000 + index * 1000, restingHeartRateInBeatsPerMinute: 60,
    }));
    expect((await push({ activities, sleeps, dailies }, "wrong-secret")).status).toBe(404);
    for (let i = 0; i < 2; i++) expect((await push({ activities, sleeps, dailies })).status).toBe(200);

    expect(await tool(anna, "list_activities")).toMatchObject({ total: 1, activities: [{ id: 7, name: "Entreno test-anna" }] });
    expect(await tool(pau, "get_activity", { activity_id: 7 })).toMatchObject({ activity: { activityName: "Entreno test-pau" } });
    expect(await tool(anna, "get_day_detail", { kind: "sleep", date })).toMatchObject({ detail: { sleepTimeSeconds: 25000 } });
    expect(await tool(pau, "get_health_data", { dataset: "sleep", start_date: date, end_date: date }))
      .toMatchObject({ days: [{ sleepTimeSeconds: 26000 }] });
    expect(await tool(anna, "query_archive", { sql: "SELECT steps FROM daily" })).toMatchObject({ rows: [[5000]] });
    expect(await tool(pau, "query_archive", { sql: "SELECT steps FROM daily" })).toMatchObject({ rows: [[6000]] });
    await tool(anna, "race_calendar", { action: "add", name: "Carrera personal de Anna", date });
    expect(await tool(anna, "query_archive", { sql: "SELECT name FROM events" })).toMatchObject({ rows: [["Carrera personal de Anna"]] });
    expect(await tool(pau, "query_archive", { sql: "SELECT name FROM events" })).toMatchObject({ rows: [] });
  });

  it("drops revoked health data and refuses later pushes for that permission", async () => {
    const userId = "test-permissions";
    const original = await link(userId);
    const dailies = [{ userId, calendarDate: date, steps: 7000 }];
    const activities = [{ userId, activityId: 8, startTimeInSeconds: time, durationInSeconds: 2400 }];
    expect((await push({ activities, dailies })).status).toBe(200);
    expect(await tool(original, "query_archive", { sql: "SELECT steps FROM daily" })).toMatchObject({ rows: [[7000]] });

    const onlyActivities = ["ACTIVITY_EXPORT"];
    permissionsById.set(userId, onlyActivities);
    expect((await push({ userPermissions: [{ userId, permissions: onlyActivities }] })).status).toBe(200);
    expect((await mcp(original, "tools/list")).status).toBe(401);

    const linkedAgain = await link(userId);
    expect((await push({ dailies })).status).toBe(200);
    expect(await tool(linkedAgain, "query_archive", { sql: "SELECT steps FROM daily" })).toMatchObject({ rows: [] });
    expect(await tool(linkedAgain, "list_activities")).toMatchObject({ total: 1, activities: [{ id: 8 }] });
  });

  it("ends access on Garmin deregistration and keeps another account connected", async () => {
    const owner = await link("test-disconnect");
    const other = await link("test-other");
    const dailies = [{ userId: "test-disconnect", calendarDate: date, steps: 4000 }];
    expect((await push({ dailies })).status).toBe(200);
    expect(await tool(owner, "query_archive", { sql: "SELECT steps FROM daily" })).toMatchObject({ rows: [[4000]] });
    expect((await push({ deregistrations: [{ userId: "test-disconnect" }], dailies })).status).toBe(200);
    expect((await mcp(owner, "tools/list")).status).toBe(401);
    expect((await mcp(other, "tools/list")).status).toBe(200);
    const reconnected = await link("test-disconnect");
    expect(await tool(reconnected, "query_archive", { sql: "SELECT steps FROM daily" })).toMatchObject({ rows: [] });
    expect((await mcp(owner, "tools/list")).status).toBe(401);
  });
});
