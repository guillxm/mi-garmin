import { createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../../src/index";
import { TOKEN_PATH } from "../../src/garmin/client";
import { todayIn } from "../../src/util/dates";

const ORIGIN = "https://shared.example.workers.dev";
const REDIRECT = "https://example.com/ai/callback";
const shared = { ...env, SHARED_PERSONAL: "true", PUBLIC_URL: ORIGIN };
const accessKey = env.ACCESS_KEY!;
const date = todayIn("UTC");
const realFetch = globalThis.fetch;
const users = new Map([
  ["personal-key-anna", { id: 11, sleep: 25100 }],
  ["personal-key-iris", { id: 33, sleep: 25100 }],
  ["personal-key-iris-renewed", { id: 33, sleep: 25100 }],
  ["personal-key-pau", { id: 22, sleep: 27200 }],
  ["personal-key-no-profile", { id: null, sleep: 26300 }],
  ["personal-key-retry", { id: 44, sleep: 26500 }],
  ["personal-key-timeout", { id: 55, sleep: 26500 }],
]);

const b64 = (value: string) => btoa(value).replace(/=+$/, "").replace(/\//g, "_").replace(/\+/g, "-");

let retryExchanges: number;
let timeoutExchanges: number;

beforeEach(() => {
  retryExchanges = 0;
  timeoutExchanges = 0;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.hostname !== "garmin.mock") return realFetch(input, init);
    expect(init?.redirect).toBe("manual");
    const auth = new Headers(init?.headers).get("Authorization") ?? "";
    if (url.pathname === TOKEN_PATH) {
      const key = auth.slice("ApiKey ".length);
      if (key === "personal-key-retry" && ++retryExchanges === 1) return new Response(null, { status: 504 });
      if (key === "personal-key-timeout") {
        timeoutExchanges++;
        return new Response(null, { status: 504 });
      }
      const account = users.get(key);
      if (!account) return new Response("Invalid test API key", { status: 401 });
      const payload = JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 * 24, profile: account.id });
      return new Response(`mock.${b64(payload)}.mock`);
    }
    const tokenBody = auth.split(".")[1];
    if (!auth.startsWith("Bearer ") || !tokenBody) return new Response(null, { status: 401 });
    const data = JSON.parse(atob(tokenBody.replace(/-/g, "+").replace(/_/g, "/"))) as { profile: number | null };
    const account = [...users.values()].find((user) => user.id === data.profile);
    if (!account) return new Response(null, { status: 401 });
    if (url.pathname === "/usersummary-service/usersummary/daily") return Response.json({ userProfileId: account.id });
    if (url.pathname === "/sleep-service/sleep/dailySleep") return Response.json({ dailySleepDTO: { sleepTimeSeconds: account.sleep } });
    return new Response(null, { status: 404 });
  });
});
afterEach(() => vi.restoreAllMocks());

async function call(path: string, init?: RequestInit, settings = shared) {
  const ctx = createExecutionContext();
  const response = await worker.fetch(new Request(`${ORIGIN}${path}`, { redirect: "manual", ...init }), settings, ctx);
  await waitOnExecutionContext(ctx);
  return response;
}

const json = (body: unknown): RequestInit => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

async function invite(): Promise<string> {
  const response = await call(`/invitacion/${env.GARMIN_INVITE_SECRET}`);
  expect(response.status).toBe(303);
  expect(response.headers.get("Location")).toBe("/app");
  expect(response.headers.get("Referrer-Policy")).toBe("no-referrer");
  const cookie = response.headers.get("Set-Cookie")!;
  expect(cookie).toContain("Secure; HttpOnly; SameSite=Lax");
  return cookie.split(";")[0];
}

async function openConnector() {
  const registered = await call("/register", json({ client_name: "Test IA", redirect_uris: [REDIRECT], token_endpoint_auth_method: "none" }));
  expect(registered.status).toBe(201);
  const { client_id } = await registered.json() as { client_id: string };
  const verifier = crypto.randomUUID().replace(/-/g, "").repeat(2);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  const query = new URLSearchParams({
    response_type: "code", client_id, redirect_uri: REDIRECT, code_challenge_method: "S256",
    code_challenge: b64(String.fromCharCode(...hash)), state: "ai-state", scope: "garmin:read", resource: `${ORIGIN}/mcp`,
  });
  const page = await call(`/authorize?${query}`);
  const content = await page.text();
  expect(content).not.toContain('name="access_key"');
  expect(content).toContain('name="garmin_key"');
  const handle = content.match(/name="handle" value="([^"]+)"/)![1];
  const browser = page.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  const approve = (garmin_key: string, { invitation, origin = ORIGIN, email = "" }: { invitation?: string; origin?: string; email?: string } = {}) => call("/authorize", {
    method: "POST",
    headers: { Origin: origin, Cookie: invitation ? `${browser}; ${invitation}` : browser },
    body: new URLSearchParams({ handle, garmin_key, email, decision: "approve" }),
  });
  async function token(response: Response) {
    expect(response.status, response.status !== 302 ? await response.text() : undefined).toBe(302);
    const redirect = new URL(response.headers.get("Location")!);
    expect(redirect.origin + redirect.pathname).toBe(REDIRECT);
    expect(redirect.searchParams.get("state")).toBe("ai-state");
    const result = await call("/token", {
      method: "POST",
      body: new URLSearchParams({
        grant_type: "authorization_code", client_id, code: redirect.searchParams.get("code")!, code_verifier: verifier, redirect_uri: REDIRECT,
      }),
    });
    expect(result.status).toBe(200);
    return (await result.json() as { access_token: string }).access_token;
  }
  return { approve, token };
}

async function link(key: string, { invited = true, email }: { invited?: boolean; email?: string } = {}) {
  const invitation = invited ? await invite() : undefined;
  const flow = await openConnector();
  return flow.token(await flow.approve(key, { invitation, email }));
}

function mcp(token: string, method: string, params = {}, settings = shared) {
  const req = json({ jsonrpc: "2.0", id: 1, method, params });
  const headers = new Headers(req.headers);
  headers.set("Accept", "application/json, text/event-stream");
  headers.set("Authorization", `Bearer ${token}`);
  headers.set("MCP-Protocol-Version", "2025-06-18");
  return call("/mcp", { ...req, headers }, settings);
}

async function tool(token: string, name: string, args = {}) {
  const response = await mcp(token, "tools/call", { name, arguments: args });
  expect(response.status).toBe(200);
  const body = await response.json() as { result: { isError?: boolean; content: Array<{ text: string }> } };
  expect(body.result?.isError, JSON.stringify(body)).toBeFalsy();
  return JSON.parse(body.result.content[0].text);
}

function erase(key: string, confirm = "BORRAR") {
  return call("/app/borrar", { method: "POST", headers: { Origin: ORIGIN }, body: new URLSearchParams({ garmin_key: key, confirm }) });
}

describe("shared Garmin Personal API", () => {
  it("requires a key with a profile confirmed by Garmin and an invitation for new profiles", async () => {
    expect((await mcp(accessKey, "tools/list")).status).toBe(401);
    expect((await call("/invitacion/bad-link")).status).toBe(404);
    const flow = await openConnector();
    expect((await flow.approve("personal-key-anna", { origin: "https://elsewhere.example" })).status).toBe(403);
    const missingIdentity = await flow.approve("personal-key-no-profile");
    expect(missingIdentity.status).toBe(503);
    expect(await missingIdentity.text()).toContain("perfil verificable");
    const bad = await flow.approve("invalid-personal-key");
    expect(bad.status).toBe(400);
    expect(await bad.text()).not.toContain("invalid-personal-key");
    const noInvite = await flow.approve("personal-key-anna");
    expect(noInvite.status).toBe(403);
    expect(await noInvite.text()).toContain("Necesitas una invitación");
  });

  it("retries a Garmin gateway timeout once and reports a continued outage as an upstream failure", async () => {
    const token = await link("personal-key-retry");
    expect(retryExchanges).toBe(2);
    expect((await mcp(token, "tools/list")).status).toBe(200);

    const flow = await openConnector();
    const timeout = await flow.approve("personal-key-timeout");
    expect(timeoutExchanges).toBe(2);
    expect(timeout.status).toBe(503);
    expect(await timeout.text()).toContain("respuesta HTTP 504");
  });

  it("keeps live Garmin calls and SQLite data isolated even when the submitted email is the same", async () => {
    const anna = await link("personal-key-anna", { email: "same@example.com" });
    const pau = await link("personal-key-pau", { email: "same@example.com" });
    await tool(anna, "race_calendar", { action: "add", name: "Carrera personal de Anna", date });
    expect(await tool(anna, "query_archive", { sql: "SELECT name FROM events" })).toMatchObject({ rows: [["Carrera personal de Anna"]] });
    expect(await tool(pau, "query_archive", { sql: "SELECT name FROM events" })).toMatchObject({ rows: [] });
    expect(await tool(anna, "get_day_detail", { kind: "sleep", date })).toMatchObject({ detail: { dailySleepDTO: { sleepTimeSeconds: 25100 } } });
    expect(await tool(pau, "get_day_detail", { kind: "sleep", date })).toMatchObject({ detail: { dailySleepDTO: { sleepTimeSeconds: 27200 } } });
  });

  it("preserves the archive when the owner renews the Garmin key and removes only the verified account on deletion", async () => {
    const original = await link("personal-key-iris");
    await tool(original, "race_calendar", { action: "add", name: "Carrera a conservar", date });
    const renewed = await link("personal-key-iris-renewed", { invited: false });
    const pau = await link("personal-key-pau");
    expect(await tool(renewed, "query_archive", { sql: "SELECT name FROM events" })).toMatchObject({ rows: [["Carrera a conservar"]] });
    expect((await erase("personal-key-iris-renewed", "no")).status).toBe(400);
    expect((await mcp(renewed, "tools/list")).status).toBe(200);
    expect((await erase("personal-key-iris-renewed")).status).toBe(200);
    expect((await mcp(original, "tools/list")).status).toBe(401);
    expect((await mcp(renewed, "tools/list")).status).toBe(401);
    expect((await mcp(pau, "tools/list")).status).toBe(200);
    const reconnect = await openConnector();
    expect((await reconnect.approve("personal-key-iris-renewed")).status).toBe(403);
  });
});
