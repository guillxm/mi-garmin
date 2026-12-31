# Mi Garmin

Tu propio MCP de Garmin para Claude, ChatGPT y otras IA. Se instala una vez, en tu cuenta gratuita de Cloudflare.

[![Instalar en Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/guillxm/mi-garmin)

## Qué necesitas

- Una cuenta de Garmin Connect.
- Una cuenta gratuita de [Cloudflare](https://dash.cloudflare.com/sign-up) y otra de [GitHub](https://github.com/signup).

## Instalación

1. Pulsa **Instalar en Cloudflare**.
2. En `ACCESS_KEY`, inventa una contraseña de 20 caracteres o más y guárdala. **No es tu clave de Garmin.**
3. Al acabar, copia la dirección que termina en `.workers.dev` y añádele `/mcp`.
4. En Claude o ChatGPT, crea un conector personalizado con esa dirección y pulsa conectar.
5. Se abre una página: escribe tu contraseña, sigue los pasos para crear la clave de Garmin y pégala ahí.

Vuelves a la IA ya conectado. Prueba con: «¿Cómo estoy hoy para entrenar?». Los últimos días llegan en unos minutos; el historial se completa solo.

Para conectar otra IA, repite el paso 4. Ya solo pide la contraseña.

## Si prefieres que te guíe una IA

```text
Quiero instalar mi copia de https://github.com/guillxm/mi-garmin en mi cuenta de Cloudflare.
Lee el README y guíame, un paso cada vez, y espera a que te diga que lo he hecho.
No sé programar: usa solo páginas web, nada de terminal.
No me pidas nunca la contraseña ACCESS_KEY ni la clave de Garmin en el chat.
```

## Mantenimiento

- **La clave de Garmin caduca**, como mucho al año. Pide a tu IA que te ayude a renovarla o entra en `/app` en tu dirección.
- **Si cambias `ACCESS_KEY`**, tendrás que volver a pegar la clave de Garmin y reconectar tu IA.
- **Para borrar todo**: `/app`, Borrar todo. Después puedes eliminar el proyecto en Cloudflare.

## Una instalación por persona

Las condiciones de la API personal de Garmin solo permiten usar la clave en herramientas que operas tú, para ti. No des tu dirección ni tu contraseña a otra persona: pásale este enlace para que instale la suya.

La clave se guarda cifrada en tu base de datos. Cuando preguntas a una IA, los datos que lee pasan por esa IA. La API es de solo lectura: no cambia nada en Garmin ni envía entrenos al reloj.

## Créditos

Basado en [Threshold](https://github.com/KareemmSayed/Threshold), de Kareem Sayed (licencia MIT, en [LICENSE](LICENSE)). Documentación original en [THRESHOLD.md](THRESHOLD.md). Sin relación con Garmin.
