const mark = `<svg width="26" height="26" viewBox="0 0 32 32" fill="none" aria-hidden="true"><path d="M4 19h6l4-9 5 13 3-7h6" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

const links = [
  ["home", "/app", "Inicio"],
  ["connect", "/app/conectar", "Conectar"],
  ["sync", "/app/sincronizacion", "Sincronización"],
  ["data", "/app/datos", "Mis datos"],
] as const;
export type SharedScreen = (typeof links)[number][0];

const styles = `
:root{color-scheme:light;--bg:#f4f6ef;--surface:#fff;--ink:#172b24;--muted:#4e6258;--line:#d5dfd4;--green:#16493b;--green-hover:#0f362c;--soft:#e6efe2;--lime:#deedaf;--error:#852c2c;--error-bg:#f9e9e6}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.6 system-ui,-apple-system,sans-serif}
a{color:var(--green);text-underline-offset:.2em}
a:focus-visible,button:focus-visible,input:focus-visible,select:focus-visible{outline:3px solid #477b24;outline-offset:3px}
button,input,select{font:inherit}
.wrap{width:min(1060px,calc(100% - 48px));margin-inline:auto}
.site-header{border-bottom:1px solid var(--line);background:var(--surface)}
.site-header .wrap{min-height:74px;display:flex;align-items:center;justify-content:space-between;gap:12px 24px;flex-wrap:wrap}
.brand{display:inline-flex;align-items:center;gap:10px;font-size:19px;font-weight:750;letter-spacing:-.03em;color:var(--ink);text-decoration:none}
.mark{display:grid;place-items:center;width:40px;height:40px;border-radius:12px;background:var(--lime);color:var(--green)}
nav{display:flex;align-items:center;flex-wrap:wrap;gap:4px}
nav a{padding:7px 12px;border-radius:8px;text-decoration:none;font-size:14px;font-weight:600;color:var(--muted)}
nav a:hover,nav a[aria-current]{background:var(--soft);color:var(--ink)}
main.wrap{padding-block:52px 68px}
h1,h2,h3,p{margin:0}
h1,h2,h3{line-height:1.13;letter-spacing:-.035em;text-wrap:balance}
h1{font-size:clamp(2.15rem,5.4vw,4.35rem);font-weight:750}
h2{font-size:clamp(1.45rem,3vw,2.1rem)}
h3{font-size:1.14rem}
p{color:var(--muted);max-width:62ch}
.lede{font-size:1.12rem;margin-top:16px}
.heading{max-width:740px;margin-bottom:32px}
.heading h1{font-size:clamp(2.15rem,5vw,3.8rem)}
.hero{display:grid;grid-template-columns:1.12fr .88fr;align-items:stretch;gap:24px}
.hero-copy,.examples,.panel{padding:clamp(20px,4vw,44px);border:1px solid var(--line);border-radius:24px;background:var(--surface);min-width:0}
.hero-copy{display:flex;flex-direction:column;justify-content:center;align-items:flex-start}
.examples{background:var(--green);color:#fff;border-color:var(--green);display:grid;align-content:center;gap:18px}
.examples h2{color:#e5efdc;font-size:1.22rem}
.examples ul{list-style:none;padding:0;margin:0;display:grid;gap:10px}
.examples li{padding:13px 15px;border:1px solid #659082;border-radius:12px;color:#fff;background:#245747}
.examples li::before{content:"↗";color:var(--lime);margin-right:.6em}
.buttons{display:flex;align-items:center;flex-wrap:wrap;gap:10px;margin-top:22px}
.button{display:inline-flex;justify-content:center;align-items:center;min-height:46px;padding:9px 16px;border:1px solid var(--green);border-radius:10px;background:var(--green);color:#fff;text-decoration:none;font-weight:680;cursor:pointer}
.button:hover{background:var(--green-hover)}
.button.secondary{background:transparent;color:var(--green);border-color:var(--line)}
.button.secondary:hover{background:var(--soft)}
.button.danger{background:var(--error);border-color:var(--error)}
.band{margin-top:24px;display:grid;grid-template-columns:1fr 1.15fr;align-items:center;gap:12px 24px}
.band p{margin-top:8px}
.address{display:block;max-width:100%;margin-top:10px;padding:12px;border:1px solid var(--line);border-radius:10px;background:var(--bg);color:var(--ink);font:14px/1.5 ui-monospace,Menlo,monospace;overflow-wrap:anywhere;user-select:all;-webkit-user-select:all}
.band .address{margin:0}
.steps{list-style:none;padding:0;margin:0;display:grid;gap:12px;counter-reset:step}
.steps>li{counter-increment:step;display:grid;grid-template-columns:2.5rem minmax(0,1fr);gap:12px 16px;align-items:start}
.steps>li::before{content:counter(step);display:grid;place-items:center;width:2.5rem;height:2.5rem;background:var(--soft);border-radius:50%;font-weight:750;color:var(--green)}
.steps h2{font-size:1.25rem}
.steps p,.panel h2+p,.form p{margin-top:8px}
.tip{margin-top:22px;background:var(--soft);border-radius:12px;padding:14px 16px}
.tip strong{color:var(--ink)}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:16px;align-items:start}
.grid .panel{padding:clamp(20px,3vw,30px)}
.panel ul{padding-left:20px;margin-block:12px 0;color:var(--muted)}
.panel li+li{margin-top:7px}
.grid+.panel{margin-top:16px}
.prompt{display:block;margin-top:14px;padding:10px 12px;background:var(--soft);border-radius:8px;color:var(--ink);font-weight:600}
.site-footer{border-top:1px solid var(--line);padding-block:20px;color:var(--muted);font-size:14px}
.narrow{width:min(680px,100%);margin-inline:auto}
.consent h1{font-size:clamp(2rem,4.4vw,3.1rem)}
.consent .brand{margin-bottom:20px}
.form label{display:block;font-weight:650;margin:14px 0 5px}
.form input:not([type=hidden]),.form select{width:100%;min-height:46px;padding:9px 12px;border:1px solid #aebfb2;border-radius:9px;background:var(--surface);color:var(--ink)}
.form select{max-width:15rem}
.error,.notice{margin-top:16px;padding:12px 14px;border-radius:10px;background:var(--error-bg);color:var(--error)}
.notice{background:var(--soft);color:var(--ink)}
.consent details{margin-top:16px}
.consent summary{cursor:pointer;color:var(--green);font-weight:650}
.consent details p{margin-top:8px}
@media(max-width:740px){.hero,.grid,.band{grid-template-columns:1fr}main.wrap{padding-block:30px 44px}.site-header .wrap{padding-block:12px}.lede{font-size:1.04rem}}
@media(max-width:420px){.wrap{width:calc(100% - 28px)}nav a{padding:6px 7px;font-size:13px}.steps>li{gap:10px}.panel,.hero-copy,.examples{border-radius:17px}}
`;

export function sharedLayout(title: string, body: string, screen?: SharedScreen): string {
  const logo = `<span class="mark">${mark}</span>Mi Garmin`;
  const header = screen
    ? `<header class="site-header"><div class="wrap"><a class="brand" href="/app">${logo}</a><nav aria-label="Mi Garmin">${links.map(([key, href, name]) =>
      `<a href="${href}"${key === screen ? ' aria-current="page"' : ""}>${name}</a>`).join("")}</nav></div></header>`
    : "";
  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><meta name="referrer" content="no-referrer">
<title>${title} · Mi Garmin</title><style>${styles}</style></head>
<body>${header}<main class="wrap">${screen ? body : `<div class="narrow consent"><div class="brand">${logo}</div>${body}</div>`}</main>
${screen ? '<footer class="site-footer"><div class="wrap">Mi Garmin · Basado en <a href="https://github.com/KareemmSayed/Threshold">Threshold</a></div></footer>' : ""}
</body></html>`;
}
