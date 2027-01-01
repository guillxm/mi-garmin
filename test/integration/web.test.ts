import { createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../../src/index";
import { ensureSchema } from "../../src/archive/schema";
import { eraseEverything, resolveEnv, saveGarminKey } from "../../src/web/key";
import { addDays, todayIn } from "../../src/util/dates";
import { createMockGarmin } from "../helpers/mock-garmin";

const ORIGIN = "https://mi-garmin.example.workers.dev";
const ACCESS_KEY = "test-access-key-0123456789";
const GOOD = "test-garmin-key";
// Como tras el despliegue: solo hay contraseña de acceso, sin clave de Garmin.
const fresh = { ...env, GARMIN_API_KEY: undefined } as typeof env;
const realFetch = globalThis.fetch;

async function call(path: string, init: RequestInit = {}, workerEnv: typeof env = fresh): Promise<Response> {
  const ctx = createExecutionContext();
  const res = await worker.fetch(new Request(`${ORIGIN}${path}`, { redirect: "manual", ...init }), workerEnv, ctx);
  await waitOnExecutionContext(ctx);
  return res;
}
const post = (path: string, body: Record<string, string>, cookie = "", origin = ORIGIN, workerEnv = fresh) =>
  call(path, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Origin: origin, Cookie: cookie }, body: new URLSearchParams(body) }, workerEnv);
async function login(): Promise<string> {
  const res = await post("/app/entrar", { access_key: ACCESS_KEY });
  expect(res.status).toBe(303);
  return res.headers.get("Set-Cookie")!.split(";")[0];
}
const get = (path: string, cookie: string) => call(path, { headers: { Cookie: cookie } });
const mcp = (method = "tools/list", params: unknown = {}) => call("/mcp", { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", Authorization: `Bearer ${ACCESS_KEY}`, "MCP-Protocol-Version": "2025-06-18" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });

const toolNames = async () => ((await (await mcp()).json()) as { result: { tools: Array<{ name: string }> } }).result.tools.map((t) => t.name);

beforeAll(async () => ensureSchema(env.DB));
beforeEach(async () => {
  await eraseEverything(env);
  const garmin = createMockGarmin({ historyStart: addDays(todayIn("Europe/Berlin"), -100) });
  vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (!url.startsWith("https://garmin.mock")) return realFetch(input, init);
    const auth = new Headers(init?.headers).get("Authorization") ?? "";
    if (auth.startsWith("ApiKey ") && auth !== `ApiKey ${GOOD}`) return Promise.resolve(new Response("no", { status: 401 }));
    return garmin.fetch(input, init);
  });
});
afterEach(() => vi.restoreAllMocks());

describe("acceso a la web", () => {
  it("no enseña nada sin sesión y rechaza contraseñas y cookies falsas", async () => {
    expect(await (await call("/app")).text()).toContain("Contraseña de acceso");
    expect(await (await call("/app/otra")).text()).not.toContain("/mcp");
    expect((await post("/app/entrar", { access_key: "otra-contraseña-distinta" })).status).toBe(401);
    const cookie = await login();
    const forged = cookie.replace(/.$/, (c) => (c === "0" ? "1" : "0"));
    expect(await (await get("/app", forged)).text()).toContain("Entra en tu servidor");
    const later = cookie.replace(/=(\d+)\./, (_, n) => `=${Number(n) + 1}.`);
    expect(await (await get("/app", later)).text()).toContain("Entra en tu servidor");
  });

  it("pone una cookie segura y bloquea formularios de otras webs", async () => {
    const set = (await post("/app/entrar", { access_key: ACCESS_KEY })).headers.get("Set-Cookie")!;
    for (const flag of ["__Host-", "HttpOnly", "Secure", "SameSite=Lax"]) expect(set).toContain(flag);
    const cookie = await login();
    expect((await post("/app/borrar", { confirm: "BORRAR" }, cookie, "https://otra.example")).status).toBe(403);
  });

  it("cambiar la contraseña cierra las sesiones y deja la clave ilegible", async () => {
    const cookie = await login();
    await post("/app/clave", { garmin_key: GOOD, days: "365" }, cookie);
    const rotated = { ...fresh, ACCESS_KEY: "una-contraseña-nueva-0123456789" } as typeof env;
    expect(await (await call("/app", { headers: { Cookie: cookie } }, rotated)).text()).toContain("Entra en tu servidor");
    expect((await resolveEnv(rotated)).GARMIN_API_KEY).toBeUndefined();
  });
});

describe("clave de Garmin", () => {
  it("rechaza una clave mala sin guardarla ni repetirla", async () => {
    const cookie = await login();
    expect(await toolNames()).toEqual(["garmin_setup"]);
    const res = await post("/app/clave", { garmin_key: "clave-mala", days: "365" }, cookie);
    expect(res.status).toBe(400);
    const html = await res.text();
    expect(html).toContain("no reconoce esa clave");
    expect(html).not.toContain("clave-mala");
    expect((await resolveEnv(fresh)).GARMIN_API_KEY).toBeUndefined();
  });

  it("guarda la clave cifrada, carga datos y activa las herramientas", async () => {
    const cookie = await login();
    expect(await (await get("/app", cookie)).text()).toContain("Conecta tu Garmin");
    const res = await post("/app/clave", { garmin_key: GOOD, days: "90" }, cookie);
    expect(res.headers.get("Location")).toBe("/app?m=ok");
    const dump = JSON.stringify((await env.DB.prepare("SELECT * FROM meta").all()).results);
    expect(dump).not.toContain(GOOD);
    expect((await resolveEnv(fresh)).GARMIN_API_KEY).toBe(GOOD);
    const html = await (await get("/app", cookie)).text();
    expect(html).toContain(`${ORIGIN}/mcp`);
    expect(html).toMatch(/[1-9]\d* entrenos guardados/);
    expect(html).toContain("caduca en 90 días");
    expect(html).toContain("Qué puedes pedirle a tu IA");
    expect(html).not.toContain(GOOD);
    expect(await toolNames()).toHaveLength(24);
  });

  it("borra todo solo con la confirmación escrita", async () => {
    const cookie = await login();
    await post("/app/clave", { garmin_key: GOOD, days: "365" }, cookie);
    const count = async () => (await env.DB.prepare("SELECT COUNT(*) AS n FROM activities").first<{ n: number }>())!.n;
    await post("/app/borrar", { confirm: "borrar" }, cookie);
    expect(await count()).toBeGreaterThan(0);
    await post("/app/borrar", { confirm: "BORRAR" }, cookie);
    expect(await count()).toBe(0);
    expect(await toolNames()).toEqual(["garmin_setup"]);
  });
});

describe("alta al conectar la IA", () => {
  const redirect = "https://claude.ai/api/mcp/auth_callback";
  async function open() {
    const reg = await call("/register", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ client_name: "Claude", redirect_uris: [redirect], token_endpoint_auth_method: "none" }) });
    const { client_id } = (await reg.json()) as { client_id: string };
    const query = new URLSearchParams({ response_type: "code", client_id, redirect_uri: redirect, code_challenge: "a".repeat(43), code_challenge_method: "S256", state: "s", scope: "garmin:read", resource: `${ORIGIN}/mcp` });
    const page = await call(`/authorize?${query}`);
    const html = await page.text();
    const cookie = page.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
    const send = (fields: Record<string, string>) => post(`/authorize?${query}`, { handle: html.match(/name="handle" value="([^"]+)"/)![1], client_name: "Claude", redirect_host: "claude.ai", decision: "approve", days: "365", ...fields }, cookie);
    return { html, send };
  }

  it("pide contraseña y clave a la vez, deja corregir y vuelve a la IA conectada", async () => {
    const { html, send } = await open();
    expect(html).toContain('name="garmin_key"');
    expect(html).toContain("personalApiToken");
    // Con la contraseña mal, la clave ni se comprueba ni se guarda.
    expect((await send({ access_key: "no-es-esta-0123456789", garmin_key: GOOD })).status).toBe(401);
    expect((await resolveEnv(fresh)).GARMIN_API_KEY).toBeUndefined();
    const bad = await send({ access_key: ACCESS_KEY, garmin_key: "clave-mala" });
    expect(bad.status).toBe(400);
    const retry = await bad.text();
    expect(retry).toContain('name="garmin_key"');
    expect(retry).not.toContain("clave-mala");
    const ok = await send({ access_key: ACCESS_KEY, garmin_key: GOOD });
    expect(ok.status).toBe(302);
    expect(ok.headers.get("Location")).toContain(`${redirect}?`);
    expect((await resolveEnv(fresh)).GARMIN_API_KEY).toBe(GOOD);
    // Página ya usada o caducada: aviso claro, en español.
    const stale = await send({ access_key: ACCESS_KEY, garmin_key: GOOD });
    expect(stale.status).toBe(400);
    expect(await stale.text()).toContain("La conexión ha caducado");
    // La segunda IA ya solo pide la contraseña.
    expect((await open()).html).not.toContain('name="garmin_key"');
  });

  it("sin clave, el MCP solo ofrece la guía y no acepta claves", async () => {
    expect(await toolNames()).toEqual(["garmin_setup"]);
    const text = await (await mcp("tools/call", { name: "garmin_setup", arguments: {} })).text();
    expect(text).toContain(`${ORIGIN}/app`);
    expect(text).toContain("personalApiToken");
  });
});

it("guardar dos veces la misma clave no repite el cifrado", async () => {
  const read = async () => (await env.DB.prepare("SELECT value FROM meta WHERE key = 'owner_settings'").first<{ value: string }>())!.value;
  await saveGarminKey(fresh, GOOD, {});
  const a = await read();
  await saveGarminKey(fresh, GOOD, {});
  expect(await read()).not.toBe(a);
});
