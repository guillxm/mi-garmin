# Mi Garmin

Tu propio MCP de Garmin para Claude, ChatGPT y otras IA. Se instala una vez, en tu cuenta gratuita de Cloudflare.

[![Instalar en Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/guillxm/mi-garmin)

## Qué necesitas

- Una cuenta de Garmin Connect.
- Una cuenta gratuita de [Cloudflare](https://dash.cloudflare.com/sign-up) y otra de [GitHub](https://github.com/signup).

## Instalación

### 1. Instala tu copia

Pulsa **Instalar en Cloudflare**, inicia sesión y conecta tu GitHub cuando lo pida. En la página de configuración:

| Campo | Qué poner |
|---|---|
| Nombre del repositorio | `mi-garmin`. Si ya tienes uno con ese nombre, usa otro |
| Nombre del proyecto | `mi-garmin`. Formará parte de tu dirección |
| Repositorio privado | Márcalo, si aparece |
| `ACCESS_KEY` | Una contraseña inventada de 20 caracteres o más. Guárdala. **No es tu clave de Garmin** |
| Base de datos (DB) y KV | Crear nuevos, con el nombre que propone |
| Compilación y despliegue | No lo toques |

Pulsa desplegar y copia la dirección que termina en `.workers.dev`.

### 2. Conecta tu IA y tu Garmin

1. En Claude o ChatGPT, crea un conector personalizado con tu dirección seguida de `/mcp` y pulsa conectar.
2. Se abre una página: escribe tu contraseña, sigue los pasos para crear la clave de Garmin y pégala ahí.

Vuelves a la IA ya conectado. Prueba con: «¿Cómo estoy hoy para entrenar?». Los últimos días llegan en unos minutos; el historial se completa solo.

Para conectar otra IA, repite el paso 2. Ya solo pide la contraseña.

Si al abrir la dirección pone **Falta un paso**, la contraseña no se guardó al instalar. La propia página explica cómo añadirla en Cloudflare.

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

## Una dirección para varias personas con Garmin Starter

La configuración compartida usa una sola dirección `/mcp`. Cada persona escribe la contraseña común y pulsa **Conectar con Garmin**. Garmin confirma qué cuenta ha autorizado el acceso. Mi Garmin guarda sus entrenos, salud y calendario en un archivo propio y vincula su conector con ese archivo.

### Configurar la instalación compartida

1. Crea una aplicación aprobada en el [programa de desarrolladores de Garmin](https://developer.garmin.com/gc-developer-program/overview/) con Activity API y Health API. Declara los clientes de IA que vayan a consultar los datos y verifica las condiciones de la aplicación antes de usar cuentas reales.
2. Con Node.js 22.19 o posterior, ejecuta `npm ci` y despliega con `npx wrangler deploy --config wrangler.starter.jsonc`. Esta configuración usa un KV propio para las conexiones de IA y un archivo SQLite por cuenta de Garmin. Define estos valores en **Settings → Variables and Secrets** del Worker compartido.

   | Variable | Valor |
   | --- | --- |
   | `PUBLIC_URL` | Origen HTTPS público del Worker compartido, sin `/mcp` |
   | `ACCESS_KEY` | Contraseña común nueva. Usa al menos 20 caracteres aleatorios |
   | `GARMIN_CLIENT_ID` | ID de cliente de la aplicación Starter |
   | `GARMIN_CLIENT_SECRET` | Secreto de cliente de la aplicación Starter |
   | `GARMIN_PUSH_SECRET` | Secreto aleatorio de 32 bytes codificado en base64url, separado de `ACCESS_KEY` |

3. En Garmin registra la redirección OAuth `PUBLIC_URL/garmin/callback`. Configura la entrega **Push** de resúmenes de actividad, diarios y de sueño, junto con bajas y cambios de permisos, hacia `PUBLIC_URL/garmin/push/<GARMIN_PUSH_SECRET>`. Trata esa URL como un secreto y mantén desactivado el registro de URLs de entrada de ese Worker.
4. Comparte `PUBLIC_URL/mcp` y la contraseña común. Cada persona añade un conector con OAuth en su IA y autoriza su propia cuenta de Garmin. Después de sincronizar el reloj, `server_status` indica si han llegado datos. La primera conexión se debe verificar con los ejemplos y el entorno de Garmin del portal.

Con Starter el archivo se llena desde los envíos de Garmin a partir de la conexión. Esta versión recibe resúmenes diarios, de sueño y de actividad. Los análisis que requieren archivos FIT y las consultas directas a la API Personal quedan disponibles en el modo personal. Los análisis del archivo y las vistas dentro del chat funcionan con las métricas que hayan llegado. Para desconectar la aplicación, revoca el acceso desde Garmin Connect.

## Créditos

Basado en [Threshold](https://github.com/KareemmSayed/Threshold), de Kareem Sayed (licencia MIT, en [LICENSE](LICENSE)). Documentación original en [THRESHOLD.md](THRESHOLD.md). Sin relación con Garmin.
