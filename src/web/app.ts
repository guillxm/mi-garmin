/** /app: una sola página para ver la dirección del MCP, renovar la clave de Garmin y borrar todo. */
import { escapeHtml, garminKeyFields, layout } from "../auth/pages";
import { matchesAccessKey } from "../auth/provider";
import { ensureSchema } from "../archive/schema";
import { todayIn } from "../util/dates";
import { keyExpiry } from "../context";
import type { Env } from "../env";
import { featuresList } from "./features";
import { connectGarmin, eraseEverything } from "./key";
import { clearCookie, hasSession, sameOrigin, sessionCookie } from "./session";

const HEADERS = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "same-origin",
  "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
};
const page = (title: string, body: string, status = 200) => new Response(layout(title, body), { status, headers: HEADERS });
const go = (path: string, cookie?: string) => new Response(null, { status: 303, headers: { Location: path, "Cache-Control": "no-store", ...(cookie ? { "Set-Cookie": cookie } : {}) } });
const error = (text?: string) => (text ? `<div class="box err" role="alert">${escapeHtml(text)}</div>` : "");
const button = (text: string) => `<div class="row"><button class="primary">${text}</button></div>`;

const login = (err?: string) =>
  page(
    "Entrar",
    `<h1>Entra en tu servidor</h1>${error(err)}<form method="post" action="/app/entrar"><input type="text" name="username" value="mi-garmin" autocomplete="username" hidden><label for="k">Contraseña de acceso</label><input id="k" name="access_key" type="password" autocomplete="current-password" required autofocus>${button("Entrar")}</form><p style="margin-top:16px"><small>Es la que pusiste en ACCESS_KEY al instalarlo.</small></p>`,
    err ? 401 : 200,
  );

async function home(env: Env, origin: string, message?: { ok?: string; err?: string }): Promise<Response> {
  const connected = Boolean(env.GARMIN_API_KEY?.trim());
  const keyForm = `<form method="post" action="/app/clave">${garminKeyFields}${button("Comprobar y guardar")}</form>`;
  const top = `${message?.ok ? `<div class="box" role="status"><strong>${escapeHtml(message.ok)}</strong></div>` : ""}${error(message?.err)}`;
  const status = message?.err ? 400 : 200;
  const logout = `<form method="post" action="/app/salir"><div class="row"><button>Cerrar sesión</button></div></form>`;
  if (!connected) return page("Conecta tu Garmin", `${top}${keyForm}<div style="margin-top:20px">${featuresList}</div>${logout}`, status);

  await ensureSchema(env.DB);
  const acts = await env.DB.prepare(`SELECT COUNT(*) AS n FROM activities`).first<{ n: number }>();
  const expiry = keyExpiry(env, todayIn(env.TIMEZONE));
  const life = !expiry ? "" : expiry.daysLeft < 0 ? "<strong>Tu clave ha caducado.</strong> Renuévala abajo." : `Tu clave caduca en ${expiry.daysLeft} días.`;
  return page(
    "Mi Garmin",
    `${top}<h1>Garmin conectado</h1><p>${acts?.n ?? 0} entrenos guardados. ${life}</p>
<h2>Dirección para tu IA</h2><code class="addr">${escapeHtml(origin)}/mcp</code>
<p>En Claude: Ajustes, Conectores, añadir conector personalizado. En ChatGPT: activa el modo desarrollador en los ajustes de conectores y crea uno con OAuth. Al conectar te pedirá tu contraseña de acceso.</p>
${featuresList}
${env.webKey ? `<details><summary>Renovar la clave de Garmin</summary>${keyForm}<p style="margin-top:14px"><small>Usa la misma cuenta de Garmin. Si es otra, borra antes los datos.</small></p></details>` : "<p>La clave está guardada como GARMIN_API_KEY en Cloudflare. Cámbiala allí.</p>"}
<details><summary>Borrar todo</summary><p>Borra de tu servidor la clave, los entrenos y los datos de salud. No se puede deshacer. En Garmin no cambia nada.</p><form method="post" action="/app/borrar"><label for="b">Escribe BORRAR para confirmar</label><input id="b" name="confirm" autocomplete="off" required><div class="row"><button class="danger">Borrar todo</button></div></form></details>${logout}`,
    status,
  );
}

export async function handleWeb(request: Request, env: Env, exec: ExecutionContext, origin: string): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "");
  const post = request.method === "POST";
  if (!post && request.method !== "GET" && request.method !== "HEAD") return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, HEAD, POST" } });
  if (post && !sameOrigin(request, origin)) return new Response("Petición no permitida", { status: 403 });

  if (post && path === "/app/entrar") {
    const form = await request.formData();
    if (await matchesAccessKey(env, String(form.get("access_key") ?? ""))) return go("/app", await sessionCookie(env));
    await new Promise((r) => setTimeout(r, 750));
    return login("Esa contraseña no es correcta.");
  }
  if (!(await hasSession(request, env))) return post ? go("/app") : login();
  if (!post) return path === "/app" ? home(env, origin, { ok: url.searchParams.get("m") === "ok" ? "Clave guardada. Tus datos se están cargando." : undefined }) : go("/app");

  switch (path) {
    case "/app/salir":
      return go("/app", clearCookie);
    case "/app/clave": {
      const problem = await connectGarmin(request, env, exec, await request.formData());
      return problem ? home(env, origin, { err: problem }) : go("/app?m=ok");
    }
    case "/app/borrar":
      if (String((await request.formData()).get("confirm") ?? "").trim() !== "BORRAR") return home(env, origin, { err: "No se ha borrado nada: escribe BORRAR en mayúsculas." });
      await eraseEverything(env);
      return go("/app");
    default:
      return go("/app");
  }
}
