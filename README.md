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

## Instalación personal

Las condiciones de la API personal de Garmin solo permiten usar la clave en herramientas que operas tú, para ti. No des tu dirección ni tu contraseña a otra persona: pásale este enlace para que instale la suya.

La clave se guarda cifrada en tu base de datos. Cuando preguntas a una IA, los datos que lee pasan por esa IA. La API es de solo lectura: no cambia nada en Garmin ni envía entrenos al reloj.

## Una dirección para un grupo privado

El modo compartido usa la [API personal de Garmin](https://developer.garmin.com/gc-developer-program/personal/personal-faq/) y requiere una clave personal por cuenta. Cada persona abre primero el enlace privado de invitación y añade la misma dirección `/mcp` a su IA. El formulario solo pide su clave personal de Garmin. La API confirma el perfil y Mi Garmin vincula el conector con el archivo de esa persona.

Este modo guarda las claves cifradas en el Worker compartido. El administrador del Worker controla el entorno que las usa. Revisa las condiciones de la API Personal que aceptas en Garmin Connect antes de introducir una clave en una instalación administrada por otra persona. El modo personal de arriba permite que cada titular opere su propia instalación.

### Desplegar el Worker compartido

1. Con Node.js 22.19 o posterior, ejecuta `npm ci` y `npx wrangler deploy --config wrangler.shared.jsonc`. Esta configuración usa almacenamiento propio para las conexiones y un archivo SQLite por perfil.
2. En **Settings → Variables and Secrets** del Worker, configura estos valores.

   | Variable | Valor |
   | --- | --- |
   | `PUBLIC_URL` | Origen HTTPS del Worker compartido, sin `/mcp` |
   | `ACCESS_KEY` | Secreto interno para invalidar sesiones al rotarlo. Usa al menos 20 caracteres aleatorios |
   | `GARMIN_INVITE_SECRET` | Secreto del enlace privado de invitación. Usa 32 bytes aleatorios codificados en base64url |
   | `GARMIN_VAULT_SECRET` | Secreto independiente para cifrar las claves. Usa 32 bytes aleatorios codificados en base64url |

3. Comparte la dirección `PUBLIC_URL/mcp` y el enlace privado `PUBLIC_URL/invitacion/<GARMIN_INVITE_SECRET>`. Cada persona abre el enlace en el navegador desde el que autorizará su IA. La invitación queda activa en ese navegador durante dos horas. El formulario de conexión pide su propia [clave personal de Garmin Connect](https://connect.garmin.com/app/settings/personalApiToken). Los perfiles ya dados de alta pueden volver a conectar directamente.
4. Si renuevas la clave, vuelve a conectar la IA. Mi Garmin recupera el archivo del mismo perfil. Para borrar tu archivo y retirar el acceso de tus conectores, abre `/app` y usa **Borrar mi archivo** con una clave vigente de tu perfil.

## Créditos

Basado en [Threshold](https://github.com/KareemmSayed/Threshold), de Kareem Sayed (licencia MIT, en [LICENSE](LICENSE)). Documentación original en [THRESHOLD.md](THRESHOLD.md). Sin relación con Garmin.
