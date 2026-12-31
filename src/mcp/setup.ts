/** La guía de alta para la IA. Da pasos y un enlace: nunca acepta la clave, que quedaría escrita en el chat. */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Env } from "../env";
import { isStarter } from "../starter/oauth";
import { KEY_SETTINGS_URL } from "../garmin/client";

export function registerSetupTool(server: McpServer, env: Env, origin: string): void {
  server.registerTool(
    "garmin_setup",
    {
      title: "Conectar o renovar Garmin",
      description: "Steps and links to connect Garmin for the first time, or to renew an expired or rejected Garmin key. Guide the user one step at a time, in their language. Never ask them to paste the key or the password in the chat.",
      inputSchema: {},
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => {
      if (isStarter(env)) {
        const data = {
          connected: true,
          steps: [
            `Añade ${origin}/mcp en tu IA con OAuth.`,
            "Introduce la contraseña de acceso e inicia sesión en Garmin Connect para autorizar tu cuenta.",
            "Sincroniza tu reloj con Garmin Connect. Usa server_status para comprobar si han llegado datos.",
          ],
        };
        return { content: [{ type: "text" as const, text: JSON.stringify(data) }] };
      }
      const data = {
        connected: Boolean(env.GARMIN_API_KEY?.trim()),
        key_expires: env.GARMIN_KEY_EXPIRES ?? null,
        steps: [
          `Abre ${KEY_SETTINGS_URL} e inicia sesión en Garmin Connect.`,
          "Crea una clave personal y elige 1 año. Cópiala: Garmin solo la enseña una vez.",
          `Abre ${origin}/app, entra con tu contraseña de acceso y pega la clave ahí.`,
          "Vuelve al chat y empieza una conversación nueva para que aparezcan todas las herramientas.",
        ],
        warning: "No pegues la clave ni la contraseña en el chat. Si ya lo has hecho, bórrala en Garmin y crea otra.",
      };
      return { content: [{ type: "text" as const, text: JSON.stringify(data) }] };
    },
  );
}
