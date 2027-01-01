/** Small server-rendered pages: landing, consent, errors. No scripts, no external assets. */
import type { ConsentDescription } from "@cloudflare/workers-oauth-provider";
import { REPO_URL, SERVER_VERSION } from "../env";
import { KEY_SETTINGS_URL } from "../garmin/client";
import { sharedLayout } from "./shared-layout";

export const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const ICON = `<svg viewBox="0 0 32 32" width="28" height="28" aria-hidden="true"><rect width="32" height="32" rx="8" fill="currentColor" opacity=".12"/><path d="M5 20h5l3-9 4 14 3-9 2 4h5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

export function layout(title: string, body: string): string {
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(title)}</title>
<style>
:root{--bg:#f6f7f9;--card:#fff;--text:#14171c;--muted:#5b6472;--line:#e3e6eb;--accent:#0b7a5c;--accent-text:#fff;--warn-bg:#fff6e0;--warn:#7a5200;--err-bg:#fdecec;--err:#9b1c1c;--code:#f0f2f5}
@media (prefers-color-scheme:dark){:root{--bg:#0f1216;--card:#171b21;--text:#e8ebef;--muted:#9aa4b2;--line:#2a3039;--accent:#3ccf9f;--accent-text:#06221a;--warn-bg:#2d2410;--warn:#f2c46b;--err-bg:#3a1717;--err:#ff9b9b;--code:#20262e}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center;padding:24px 16px}
main{width:100%;max-width:520px;background:var(--card);border:1px solid var(--line);border-radius:16px;padding:28px}
header{display:flex;align-items:center;gap:10px;color:var(--accent);margin-bottom:18px}
header span{font-weight:650;letter-spacing:.2px;color:var(--text)}
h1{font-size:22px;line-height:1.3;margin:0 0 12px}
p{margin:0 0 14px;color:var(--muted)}
strong{color:var(--text)}
code{background:var(--code);padding:2px 6px;border-radius:6px;font-size:14px;word-break:break-all}
.box{padding:12px 14px;border-radius:10px;margin:0 0 16px;font-size:15px}
.warn{background:var(--warn-bg);color:var(--warn)}
.err{background:var(--err-bg);color:var(--err)}
label{display:block;font-weight:600;margin:6px 0 6px}
input:not([type=hidden]),select{width:100%;padding:12px 14px;border-radius:10px;border:1px solid var(--line);background:var(--bg);color:var(--text);font-size:16px}
.row{display:flex;gap:10px;margin-top:18px}
button{flex:1;padding:12px 16px;border-radius:10px;border:1px solid var(--line);background:transparent;color:var(--text);font-size:16px;font-weight:600;cursor:pointer}
button.primary{background:var(--accent);border-color:var(--accent);color:var(--accent-text)}
ul,ol{margin:0 0 14px;padding-left:20px;color:var(--muted)}
li{margin:4px 0}
footer{margin-top:20px;font-size:13px;color:var(--muted)}
a{color:var(--accent)}
.pick{display:inline-block;margin:6px 0;padding:8px 10px;user-select:all;-webkit-user-select:all}
.ok{color:var(--accent)}
small{color:var(--muted)}
h2{font-size:17px;margin:22px 0 8px}
.addr{display:block;padding:12px;user-select:all;-webkit-user-select:all;margin:0 0 14px}
input[hidden]{display:none}
details{border-top:1px solid var(--line);padding:4px 0}summary{cursor:pointer;font-weight:600;padding:12px 0}
.danger{color:var(--err)}
</style>
</head>
<body><main><header>${ICON}<span>Mi Garmin</span></header>${body}<footer>Basado en <a href="${REPO_URL}">Threshold</a> ${SERVER_VERSION}, de Kareem Sayed</footer></main></body>
</html>`;
}

/** Los pasos para crear la clave y los campos para pegarla. */
export const garminKeyFields = `<h2>Conecta tu Garmin</h2>
<ol><li>Abre <a href="${KEY_SETTINGS_URL}" target="_blank" rel="noopener noreferrer">la página de claves de Garmin</a> e inicia sesión.</li><li>Crea una clave y elige 1 año.</li><li>Cópiala: Garmin solo la enseña una vez.</li><li>Vuelve aquí y pégala.</li></ol>
<label for="g">Clave de Garmin</label>
<input id="g" type="password" name="garmin_key" autocomplete="off" spellcheck="false" required>
<label for="d">¿Cuánto dura?</label>
<select id="d" name="days"><option value="365">1 año</option><option value="180">180 días</option><option value="90">90 días</option><option value="30">30 días</option></select>
<p><small>Se guarda cifrada en tu propio servidor. Solo permite leer tus datos.</small></p>`;

export function consentPage(details: ConsentDescription, handle: string, needsKey: boolean, error?: string, shared = false): string {
  const name = escapeHtml(details.clientName);
  const origin = details.clientDomain
    ? `<p>Publicada por <strong>${escapeHtml(details.clientDomain)}</strong>.</p>`
    : `<p>Esta app se ha registrado sola: su nombre no está verificado.</p>`;
  const loopback = details.redirectIsLoopback
    ? `<div class="box warn">El acceso va a una app de este ordenador (${escapeHtml(details.redirectHost)}). Sigue solo si acabas de iniciar tú la conexión.</div>`
    : "";
  const hidden = `<input type="hidden" name="handle" value="${escapeHtml(handle)}">
<input type="hidden" name="client_name" value="${name}">
<input type="hidden" name="client_domain" value="${escapeHtml(details.clientDomain ?? "")}">
<input type="hidden" name="redirect_host" value="${escapeHtml(details.redirectHost)}">
<input type="hidden" name="loopback" value="${details.redirectIsLoopback ? "1" : ""}">`;
  if (shared) {
    return sharedLayout("Autorizar conexión", `<section class="panel">
<h1>Conecta tu Garmin con ${name}</h1>
<p class="lede">Autoriza a esta IA a consultar tu sueño, tus datos de salud y tus entrenos.</p>
<details><summary>Qué acceso estás dando</summary>
${origin}<p>El acceso se entrega a <strong>${escapeHtml(details.redirectHost)}</strong>. La IA también puede gestionar tus carreras objetivo en Mi Garmin. El acceso a Garmin Connect es de solo lectura.</p></details>
${details.redirectIsLoopback ? `<p class="notice">El acceso se entrega a una app de este ordenador (${escapeHtml(details.redirectHost)}). Continúa si tú has iniciado la conexión.</p>` : ""}
${error ? `<p class="error" role="alert">${escapeHtml(error)}</p>` : ""}
<form class="form" method="post" autocomplete="off">${hidden}
<label for="g">Clave personal de Garmin</label>
<input id="g" name="garmin_key" type="password" autocomplete="off" spellcheck="false" aria-describedby="key-help" required>
<p id="key-help"><a href="${KEY_SETTINGS_URL}" target="_blank" rel="noopener noreferrer">Crea la clave en Garmin Connect ↗</a>. Cópiala y pégala aquí.</p>
<label for="d">Duración que elegiste en Garmin</label>
<select id="d" name="days"><option value="365">1 año</option><option value="180">180 días</option><option value="90">90 días</option><option value="30">30 días</option></select>
<p class="tip">La clave se guarda cifrada. Al conectar, se empiezan a importar tus datos de los últimos siete días.</p>
<div class="buttons"><button class="button" type="submit" name="decision" value="approve">Conectar y sincronizar</button><button class="button secondary" type="submit" name="decision" value="deny" formnovalidate>Cancelar</button></div>
</form></section>`);
  }
  return layout(
    `Conectar ${details.clientName}`,
    `<h1>¿Permitir que <strong>${name}</strong> lea tus datos de Garmin?</h1>
${origin}
<p>El acceso se envía a <strong>${escapeHtml(details.redirectHost)}</strong>. Podrá leer tu salud y tus entrenos, y editar aquí tu calendario de carreras. No puede cambiar nada en Garmin.</p>
${loopback}
${error ? `<div class="box err">${escapeHtml(error)}</div>` : ""}
<form method="post" autocomplete="on">
${hidden}
<input type="text" name="username" value="mi-garmin" autocomplete="username" hidden>
<label for="key">Contraseña de acceso</label>
<input id="key" type="password" name="access_key" autocomplete="current-password" required autofocus placeholder="La que pusiste al instalarlo">
${needsKey ? garminKeyFields : ""}
<div class="row"><button type="submit" name="decision" value="deny" formnovalidate>No permitir</button><button class="primary" type="submit" name="decision" value="approve">Permitir</button></div>
</form>`,
  );
}

/** Re-render after a wrong key, from the display fields the form carried (the request itself stays server-side). */
export function consentRetryPage(form: FormData, handle: string, needsKey: boolean, error: string, shared = false): string {
  const field = (k: string) => String(form.get(k) ?? "");
  const details: ConsentDescription = {
    clientId: "",
    clientName: field("client_name").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))),
    clientDomain: field("client_domain") || undefined,
    redirectUri: "",
    redirectHost: field("redirect_host"),
    redirectIsLoopback: field("loopback") === "1",
    scope: [],
  };
  return consentPage(details, handle, needsKey, error, shared);
}

export function messagePage(title: string, message: string): string {
  return layout(title, `<h1>${escapeHtml(title)}</h1><p>${escapeHtml(message)}</p>`);
}

export interface SetupStatus {
  garminKey: boolean;
  accessKey: "ok" | "missing" | "short";
  bindings: string[];
}

/** A strong access key suggestion, generated per page view and never stored. */
function suggestAccessKey(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return [...bytes].map((b) => alphabet[b % alphabet.length]).join("");
}

export function landingPage(status: SetupStatus): string {
  const missing: string[] = [];
  if (status.accessKey !== "ok") {
    missing.push(
      `<li><code>ACCESS_KEY</code>: ${status.accessKey === "short" ? "la contraseña actual es demasiado corta. Usa 20 caracteres o más." : "una contraseña que inventas tú, de 20 caracteres o más."} Puedes usar esta:<br><code class="pick">${suggestAccessKey()}</code><br><small>Se acaba de generar y no se guarda. Apúntala en tu gestor de contraseñas.</small></li>`,
    );
  }
  for (const b of status.bindings) missing.push(`<li>Falta <code>${escapeHtml(b)}</code>. Vuelve a desplegar desde el repositorio para que Cloudflare lo cree.</li>`);
  return layout(
    "Mi Garmin: falta un paso",
    `<h1>Falta un paso</h1>
<p>En <a href="https://dash.cloudflare.com/?to=/:account/workers-and-pages">Cloudflare</a>, abre este proyecto en <strong>Workers &amp; Pages</strong> y entra en <strong>Settings → Variables and secrets → Add</strong>. Elige el tipo <strong>Secret</strong>, pon el nombre y el valor, y pulsa <strong>Deploy</strong>. Después recarga esta página.</p>
<ul>${missing.join("")}</ul>`,
  );
}
