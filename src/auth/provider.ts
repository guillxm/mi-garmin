/**
 * Authentication.
 *
 * Two ways in, both unlocked by the owner's ACCESS_KEY secret:
 *  - OAuth 2.1 (dynamic client registration, Client ID Metadata Documents, PKCE)
 *    for Claude and ChatGPT on web, desktop and mobile. The consent page asks for
 *    the access key, so only the owner can approve a client.
 *  - `Authorization: Bearer <ACCESS_KEY>` for clients that send headers
 *    (Claude Code, Cursor, VS Code, Codex, Gemini CLI, mcp-remote).
 *
 * Starter mode uses ACCESS_KEY as an invitation and bound Garmin authorization as identity.
 */
import { AuthorizationError, authorizationErrorRedirect, CimdFetchError, OAuthProvider, type OAuthHelpers } from "@cloudflare/workers-oauth-provider";
import { MIN_ACCESS_KEY_LENGTH, SERVER_VERSION, type Env } from "../env";
import { handleMcp } from "../mcp/server";
import { ACCOUNT_ID, beginGarmin, GARMIN_CALLBACK, isStarter, starterConfigured, verifyGarmin } from "../starter/oauth";
import { GARMIN_PUSH_PATH, receiveGarminPush } from "../starter/push";
import { serveView } from "../view/page";
import { handleWeb } from "../web/app";
import { connectGarmin } from "../web/key";
import { consentPage, consentRetryPage, escapeHtml, landingPage, layout, messagePage, type SetupStatus } from "./pages";

export const SCOPE = "garmin:read";
const OWNER = "owner";

async function digest(value: string): Promise<ArrayBuffer> {
  return crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
}

/** Constant-time comparison of a presented secret with the configured access key. */
export async function matchesAccessKey(env: Env, presented: string | null | undefined): Promise<boolean> {
  const expected = env.ACCESS_KEY?.trim();
  if (!expected || expected.length < MIN_ACCESS_KEY_LENGTH || !presented) return false;
  const [a, b] = await Promise.all([digest(presented.trim()), digest(expected)]);
  return crypto.subtle.timingSafeEqual(a, b);
}

/**
 * A short fingerprint of the current access key, stored in every grant. Rotating the
 * key changes it, which invalidates every OAuth token issued before the rotation.
 */
export async function keyEpoch(env: Env): Promise<string> {
  const bytes = new Uint8Array(await digest(`threshold-epoch:${env.ACCESS_KEY?.trim() ?? ""}`));
  return [...bytes.slice(0, 8)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** What the landing page checks. */
export function setupStatus(env: Env): SetupStatus {
  const access = env.ACCESS_KEY?.trim() ?? "";
  return {
    garminKey: Boolean(env.GARMIN_API_KEY?.trim()),
    accessKey: !access ? "missing" : access.length < MIN_ACCESS_KEY_LENGTH ? "short" : "ok",
    bindings: [env.DB ? "" : "DB (D1 database)", env.OAUTH_KV ? "" : "OAUTH_KV (KV namespace)"].filter(Boolean),
  };
}

/** Problems that stop the server from working, shown on the landing page and /mcp. */
export function setupProblems(env: Env): string[] {
  const out: string[] = [];
  if (!env.GARMIN_API_KEY?.trim()) out.push("GARMIN_API_KEY is not set.");
  if (!env.ACCESS_KEY?.trim()) out.push("ACCESS_KEY is not set.");
  else if (env.ACCESS_KEY.trim().length < MIN_ACCESS_KEY_LENGTH) out.push(`ACCESS_KEY is shorter than ${MIN_ACCESS_KEY_LENGTH} characters; choose a longer one.`);
  if (!env.OAUTH_KV) out.push("The OAUTH_KV binding is missing.");
  if (!env.DB) out.push("The DB (D1) binding is missing.");
  return out;
}

async function rememberSecret(env: Env): Promise<string> {
  // Derived from the access key: changing the key forgets every remembered approval.
  const bytes = new Uint8Array(await digest(`threshold-consent:${env.ACCESS_KEY?.trim() ?? ""}`));
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const html = (body: string, status = 200, headers?: Headers) => {
  const h = headers ?? new Headers();
  h.set("Content-Type", "text/html; charset=utf-8");
  h.set("Cache-Control", "no-store");
  h.set("X-Frame-Options", "DENY");
  h.set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; form-action 'self' https: http://localhost:* http://127.0.0.1:*; frame-ancestors 'none'");
  return new Response(body, { status, headers: h });
};

async function authorize(request: Request, env: Env, exec: ExecutionContext): Promise<Response> {
  const oauth = env.OAUTH_PROVIDER as OAuthHelpers;
  const status = setupStatus(env);
  const starter = isStarter(env);
  if (!starter && (status.accessKey !== "ok" || status.bindings.length)) return html(landingPage(status), 503);
  const origin = new URL(request.url).origin;
  const needsKey = !starter && !status.garminKey;
  try {
    if (request.method === "GET") {
      const authRequest = await oauth.parseAuthRequest(request);
      if (!starter && !needsKey && (await oauth.isConsentRemembered(request, authRequest, { secret: await rememberSecret(env), subject: OWNER }))) {
        const { redirectTo } = await oauth.completeAuthorization({
          request: authRequest,
          userId: OWNER,
          metadata: { via: "remembered consent" },
          scope: [SCOPE],
          props: { owner: true, keyEpoch: await keyEpoch(env) },
        });
        return Response.redirect(redirectTo, 302);
      }
      const details = await oauth.describeConsent(authRequest);
      const consent = await oauth.beginConsent(authRequest);
      return html(consentPage(details, consent.handle, needsKey, undefined, starter), 200, consent.headers);
    }
    if (request.method === "POST") {
      if (starter && request.headers.get("Origin") !== origin) return new Response("Petición no permitida", { status: 403 });
      const form = await request.formData();
      const handle = String(form.get("handle") ?? "");
      if (form.get("decision") !== "approve") {
        const denied = await oauth.denyConsent(request, handle);
        return new Response(null, { status: 302, headers: denied.headers });
      }
      if (!(await matchesAccessKey(env, String(form.get("access_key") ?? "")))) {
        // The handle is not consumed, so the owner can try again on the same page.
        await new Promise((r) => setTimeout(r, 750));
        return html(consentRetryPage(form, handle, needsKey, "Esa contraseña no es correcta.", starter), 401);
      }
      if (starter) {
        const approved = await oauth.approveConsent(request, handle, { scope: [SCOPE] });
        return beginGarmin(oauth, approved, env, origin, await keyEpoch(env));
      }
      if (needsKey) {
        const problem = await connectGarmin(request, env, exec, form);
        if (problem) return html(consentRetryPage(form, handle, true, problem), 400);
      }
      const approved = await oauth.approveConsent(request, handle, {
        scope: [SCOPE],
        remember: { secret: await rememberSecret(env), subject: OWNER },
      });
      const { redirectTo } = await oauth.completeAuthorization({
        request: approved.request,
        userId: OWNER,
        metadata: { via: "consent page" },
        scope: [SCOPE],
        props: { owner: true, keyEpoch: await keyEpoch(env) },
      });
      approved.headers.set("Location", redirectTo);
      return new Response(null, { status: 302, headers: approved.headers });
    }
    return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, POST" } });
  } catch (err) {
    if (err instanceof AuthorizationError && err.redirectTo) return Response.redirect(err.redirectTo, 302);
    if (err instanceof AuthorizationError) return html(messagePage("No se puede conectar", `${err.description} Empieza otra vez desde tu app.`), 400);
    if (err instanceof CimdFetchError) return html(messagePage("No se puede conectar", "No se ha podido verificar esta app."), 400);
    throw err;
  }
}

async function garminCallback(request: Request, env: Env, origin: string): Promise<Response> {
  if (request.method !== "GET") return new Response("Method not allowed", { status: 405, headers: { Allow: "GET" } });
  const oauth = env.OAUTH_PROVIDER!;
  let flow: Awaited<ReturnType<typeof oauth.finishUpstream<{ verifier: string; epoch: string }>>>;
  try {
    flow = await oauth.finishUpstream(request);
  } catch {
    return html(messagePage("Conexión caducada", "Empieza otra vez desde tu IA."), 400);
  }
  flow.headers.set("Referrer-Policy", "no-referrer");
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const error = url.searchParams.has("error");
  const fail = (reason: "access_denied" | "temporarily_unavailable") => {
    flow.headers.set("Location", authorizationErrorRedirect(flow.request, reason));
    return new Response(null, { status: 302, headers: flow.headers });
  };
  if (error || !code || !flow.data || flow.data.epoch !== await keyEpoch(env)) return fail("access_denied");

  try {
    const { id, permissions } = await verifyGarmin(env, origin, code, flow.data.verifier);
    if (!permissions.health && !permissions.activities) return fail("access_denied");

    const account = env.GARMIN_ACCOUNTS!.getByName(id);
    const grant = await account.linkGarmin(permissions, (request.cf as { timezone?: string } | undefined)?.timezone);
    const { redirectTo } = await oauth.completeAuthorization({
      request: flow.request,
      userId: `starter-${id}`,
      scope: [SCOPE],
      metadata: { via: "Garmin Connect" },
      props: { accountId: id, garminGrant: grant, keyEpoch: flow.data.epoch },
    });
    flow.headers.set("Location", redirectTo);
    return new Response(null, { status: 302, headers: flow.headers });
  } catch {
    return fail("temporarily_unavailable");
  }
}

async function starterPages(request: Request, env: Env, ctx: ExecutionContext, url: URL): Promise<Response> {
  const ready = starterConfigured(env) && setupStatus(env).accessKey === "ok";
  if (url.pathname === "/health") {
    return Response.json({ ok: ready, version: SERVER_VERSION }, { headers: { "Cache-Control": "no-store" } });
  }
  if (!ready) return html(messagePage("Servidor pendiente de configurar", "El administrador debe configurar el acceso de Garmin Starter."), 503);
  if (url.pathname === "/authorize") return authorize(request, env, ctx);
  if (url.pathname === GARMIN_CALLBACK) return garminCallback(request, env, url.origin);
  if (url.pathname.startsWith(GARMIN_PUSH_PATH)) return receiveGarminPush(request, env, url.pathname);
  if (url.pathname === "/" || url.pathname === "/app") {
    return html(layout("Mi Garmin", `<h1>Conecta tu Garmin desde tu IA</h1>
<p>Añade esta dirección como conector con OAuth.</p><code class="addr">${escapeHtml(url.origin)}/mcp</code>
<p>Usa la contraseña de acceso que te han dado e inicia sesión en Garmin cuando se abra su página.</p>
<p>Para desconectar la aplicación, revoca su acceso desde Garmin Connect.</p>`));
  }
  return new Response("Not found", { status: 404 });
}

const defaultHandler = {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (isStarter(env)) return starterPages(request, env, ctx, url);
    const status = setupStatus(env);
    if (url.pathname === "/app" || url.pathname.startsWith("/app/")) {
      if (status.accessKey !== "ok" || status.bindings.length) return Response.redirect(`${url.origin}/`, 302);
      return handleWeb(request, env, ctx, env.PUBLIC_URL?.trim() ? new URL(env.PUBLIC_URL.trim()).origin : url.origin);
    }
    if (url.pathname.startsWith("/v/")) return serveView(request, env, url.pathname.slice(3));
    switch (url.pathname) {
      case "/":
        if (status.accessKey === "ok" && !status.bindings.length) return Response.redirect(`${url.origin}/app`, 302);
        return html(landingPage(status));
      case "/authorize":
        return authorize(request, env, ctx);
      case "/health":
        return Response.json({ ok: setupProblems(env).length === 0, version: SERVER_VERSION }, { headers: { "Cache-Control": "no-store" } });
      case "/favicon.ico":
      case "/favicon.svg":
        return new Response(
          `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#0069b4"/><path d="M5 20h5l3-9 4 14 3-9 2 4h5" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
          { headers: { "Content-Type": "image/svg+xml", "Cache-Control": "public, max-age=86400" } },
        );
      default:
        return new Response("Not found", { status: 404 });
    }
  },
};

const apiHandler = {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const props = ctx.props as { keyEpoch?: string; accountId?: string; garminGrant?: string; owner?: boolean } | undefined;
    if (props?.keyEpoch !== (await keyEpoch(env))) {
      // Issued before the access key was rotated.
      return new Response("The access key changed; connect again.", {
        status: 401,
        headers: { "WWW-Authenticate": `Bearer error="invalid_token", error_description="The access key changed; connect again."` },
      });
    }
    if (isStarter(env)) {
      if (!starterConfigured(env)) return Response.json({ error: "server_not_configured" }, { status: 503 });
      if (!props?.accountId || !ACCOUNT_ID.test(props.accountId) || !props.garminGrant) {
        return new Response("Connect Garmin again.", { status: 401, headers: { "WWW-Authenticate": 'Bearer error="invalid_token"' } });
      }
      return env.GARMIN_ACCOUNTS!.getByName(props.accountId).mcp(request, props.garminGrant);
    }
    if (!props?.owner) return new Response("Connect Garmin again.", { status: 401, headers: { "WWW-Authenticate": 'Bearer error="invalid_token"' } });
    // Sin clave de Garmin el MCP responde igual, con una sola herramienta que explica cómo conectarla.
    const problems = setupProblems(env).filter((p) => !/^(ACCESS_KEY|GARMIN_API_KEY)/.test(p));
    if (problems.length) return Response.json({ error: "server_not_configured", problems }, { status: 503 });
    return handleMcp(request, env);
  },
};

// One provider per public origin: the token audience is this origin's /mcp URL.
const providers = new Map<string, OAuthProvider<Env>>();

export function providerFor(origin: string): OAuthProvider<Env> {
  let provider = providers.get(origin);
  if (!provider) {
    const resource = `${origin}/mcp`;
    provider = new OAuthProvider<Env>({
      apiRoute: "/mcp",
      apiHandler,
      defaultHandler,
      authorizeEndpoint: "/authorize",
      tokenEndpoint: "/token",
      clientRegistrationEndpoint: "/register",
      scopesSupported: [SCOPE],
      requiredScopes: [SCOPE],
      resourceMetadata: { resource, authorization_servers: [origin], resource_name: "Mi Garmin" },
      clientIdMetadataDocumentEnabled: true,
      accessTokenTTL: 60 * 60,
      refreshTokenTTL: 90 * 24 * 3600,
      refreshTokenIdleTTL: 30 * 24 * 3600,
      resolveExternalToken: async ({ token, env }) =>
        !isStarter(env) && (await matchesAccessKey(env, token)) ? { props: { owner: true, via: "access key", keyEpoch: await keyEpoch(env) }, audience: resource } : null,
    });
    providers.set(origin, provider);
  }
  return provider;
}
