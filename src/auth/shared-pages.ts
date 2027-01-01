import { KEY_SETTINGS_URL } from "../garmin/client";
import { escapeHtml } from "./pages";
import { sharedLayout } from "./shared-layout";

const keyLink = `<a href="${KEY_SETTINGS_URL}" target="_blank" rel="noopener noreferrer">Abrir Garmin Connect ↗</a>`;

export function sharedScreen(path: string, origin: string): string | undefined {
  const address = `<code class="address">${escapeHtml(origin)}/mcp</code>`;
  switch (path) {
    case "/":
    case "/app":
      return sharedLayout("Inicio", `<section class="hero">
<div class="hero-copy"><h1>Tu Garmin, en conversación</h1>
<p class="lede">Conecta Garmin a tu IA para entender cómo duermes, cómo entrenas y cómo vas cambiando semana a semana.</p>
<div class="buttons"><a class="button" href="/app/conectar">Cómo conectar <span aria-hidden="true">&nbsp;→</span></a></div></div>
<section class="examples"><h2>Qué puedes preguntar</h2><ul><li>¿Cómo dormí anoche?</li><li>Resume mis entrenos de esta semana.</li><li>¿Cómo ha cambiado mi ritmo al correr?</li></ul></section>
</section>
<section class="panel band"><div><h2>Dirección del conector</h2><p>Usa esta URL al añadir Mi Garmin en tu IA.</p></div>${address}</section>`, "home");
    case "/app/conectar":
      return sharedLayout("Conectar", `<div class="heading"><h1>Conecta tu Garmin</h1>
<p class="lede">Solo necesitas la dirección del conector y tu clave personal de Garmin.</p></div>
<ol class="steps">
<li class="panel"><div><h2>Añade Mi Garmin a tu IA</h2><p>En los ajustes de tu IA, crea un conector personalizado con OAuth. Copia esta dirección y pulsa Conectar.</p>${address}</div></li>
<li class="panel"><div><h2>Crea tu clave de Garmin</h2><p>${keyLink}, accede a tus claves personales, elige cuánto quieres que dure la clave y cópiala. Garmin la muestra una sola vez.</p></div></li>
<li class="panel"><div><h2>Autoriza la conexión</h2><p>Pega la clave en el formulario que abrió tu IA y pulsa <strong>Conectar y sincronizar</strong>. Volverás a tu IA y empezará la primera importación.</p></div></li>
</ol>
<div class="buttons"><a class="button" href="/app/sincronizacion">Qué se sincroniza <span aria-hidden="true">&nbsp;→</span></a></div>`, "connect");
    case "/app/sincronizacion":
      return sharedLayout("Sincronización", `<div class="heading"><h1>Tu primera sincronización</h1>
<p class="lede">Mi Garmin empieza a importar al autorizar la conexión. Puedes volver a tu IA mientras trabaja.</p></div>
<div class="grid">
<section class="panel"><h2>Primero, los últimos siete días</h2>
<p>Se buscan las actividades, el sueño, los resúmenes de salud y la variabilidad de la frecuencia cardíaca (VFC). Verás los datos a medida que Garmin los entregue.</p></section>
<section class="panel"><h2>Después, el historial</h2>
<p>Los datos antiguos y los detalles de cada entrenamiento se importan en segundo plano, en tandas cada diez minutos. El tiempo total depende de cuánto tengas guardado en Garmin.</p></section>
</div>
<section class="panel band"><div><h2>Consulta cómo va</h2><p>Tu IA puede comprobar por separado la primera importación y el historial de tu cuenta.</p></div>
<q class="prompt">¿Cómo va mi sincronización de Garmin?</q></section>
<div class="tip"><p>Si acabas de sincronizar el reloj con Garmin Connect, puedes pedirle a tu IA que sincronice los últimos días en ese momento.</p></div>`, "sync");
    case "/app/datos":
      return sharedLayout("Mis datos", `<div class="heading"><h1>Controla tus datos</h1><p class="lede">Cada cuenta de Garmin tiene su propio archivo.</p></div>
<div class="grid">
<section class="panel"><h2>Qué usa tu IA</h2><p>Cuando haces una consulta, el conector puede enviar a la IA datos sobre tu salud y tus entrenos. También puede guardar tus carreras objetivo en Mi Garmin. El acceso a Garmin Connect es de solo lectura.</p></section>
<section class="panel"><h2>Cómo renovar tu clave</h2><p>Crea una nueva clave en Garmin Connect y vuelve a conectar tu IA. Mi Garmin recuperará el archivo de tu cuenta.</p><div class="buttons"><a class="button secondary" href="/app/conectar">Ver los pasos</a></div></section>
</div>
<section id="borrar" class="panel band"><div><h2>Borrar mi archivo</h2><p>Esto elimina los datos y la clave guardados en Mi Garmin y revoca el acceso de tus conectores. Tus datos de Garmin Connect se conservan.</p></div>
<form class="form" method="post" action="/app/borrar">
<label for="garmin-key">Clave personal de Garmin vigente</label><input id="garmin-key" name="garmin_key" type="password" autocomplete="off" spellcheck="false" required>
<label for="confirm">Escribe BORRAR para confirmar</label><input id="confirm" name="confirm" autocomplete="off" required>
<div class="buttons"><button class="button danger" type="submit">Borrar mi archivo</button></div></form></section>`, "data");
    default:
      return undefined;
  }
}
