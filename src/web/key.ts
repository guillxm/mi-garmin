/**
 * La clave de Garmin que el dueño pega en la web. Se guarda cifrada (AES-GCM) con una clave
 * derivada de ACCESS_KEY: quien lea solo la base de datos no puede usarla, y al cambiar
 * ACCESS_KEY deja de poder descifrarse y la web la vuelve a pedir.
 */
import { ensureSchema } from "../archive/schema";
import { getMeta, setMetaStmt } from "../archive/store";
import { runCron } from "../archive/sync";
import { createContext } from "../context";
import { MIN_ACCESS_KEY_LENGTH, type Env } from "../env";
import { Budget, GarminAuthError, GarminClient, GarminRateLimitError } from "../garmin/client";
import { addDays, isValidTimeZone, todayIn } from "../util/dates";

const META = "owner_settings";

interface Stored {
  iv: string;
  data: string;
  /** Caducidad de la clave, AAAA-MM-DD. */
  expires?: string;
  timeZone?: string;
}

const enc = new TextEncoder();
const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const unb64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

async function hkdf(env: Env, purpose: string): Promise<CryptoKey> {
  const secret = env.ACCESS_KEY?.trim() ?? "";
  if (secret.length < MIN_ACCESS_KEY_LENGTH) throw new Error("ACCESS_KEY is not set.");
  const base = await crypto.subtle.importKey("raw", enc.encode(secret), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: enc.encode("mi-entreno"), info: enc.encode(purpose) }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

export async function garminKeyStatement(env: Env, key: string, extra: { expires?: string; timeZone?: string }) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await hkdf(env, "garmin-key"), enc.encode(key)));
  return setMetaStmt(env.DB, META, { iv: b64(iv), data: b64(data), ...extra } satisfies Stored);
}

export async function saveGarminKey(env: Env, key: string, extra: { expires?: string; timeZone?: string }): Promise<void> {
  await (await garminKeyStatement(env, key, extra)).run();
}

/**
 * El entorno con la clave guardada en la web, si no hay un secreto GARMIN_API_KEY en Cloudflare.
 * Sin clave, o si no se puede descifrar, devuelve el entorno tal cual.
 */
export async function resolveEnv(env: Env): Promise<Env> {
  if (env.GARMIN_API_KEY?.trim() || !env.DB || (env.ACCESS_KEY?.trim().length ?? 0) < MIN_ACCESS_KEY_LENGTH) return env;
  await ensureSchema(env.DB);
  const stored = await getMeta<Stored>(env.DB, META);
  if (!stored?.data) return env;
  try {
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(stored.iv) }, await hkdf(env, "garmin-key"), unb64(stored.data));
    return {
      ...env,
      webKey: true,
      GARMIN_API_KEY: new TextDecoder().decode(plain),
      GARMIN_KEY_EXPIRES: env.GARMIN_KEY_EXPIRES?.trim() || stored.expires,
      TIMEZONE: env.TIMEZONE?.trim() || stored.timeZone,
    };
  } catch {
    return env; // ACCESS_KEY cambió: la web pedirá la clave otra vez.
  }
}

const TOKEN_KV_PREFIX = "threshold:garmin-token:";

/** Borra la clave, los tokens de Garmin y todo el historial guardado. Las cuentas de Garmin no se tocan. */
export async function eraseEverything(env: Env): Promise<void> {
  await env.DB.batch([
    ...["raw_daily", "daily", "activities", "best_efforts", "views", "events"].map((t) => env.DB.prepare(`DELETE FROM ${t}`)),
    env.DB.prepare(`DELETE FROM meta WHERE key != 'schema_version'`),
  ]);
  const { keys } = await env.OAUTH_KV.list({ prefix: TOKEN_KV_PREFIX });
  await Promise.all(keys.map((k) => env.OAUTH_KV.delete(k.name)));
}

/**
 * Comprueba la clave con Garmin, la guarda cifrada y empieza a traer datos.
 * Devuelve el motivo si no vale, listo para enseñarlo. Nunca incluye la clave.
 */
export async function connectGarmin(request: Request, env: Env, exec: ExecutionContext, form: FormData): Promise<string | undefined> {
  const key = String(form.get("garmin_key") ?? "").trim();
  if (!key || key.length > 4096 || /\s/.test(key)) return "Pega la clave de Garmin completa, sin espacios.";
  try {
    await new GarminClient({ ...env, GARMIN_API_KEY: key }, new Budget(3)).token(true);
  } catch (err) {
    if (err instanceof GarminAuthError) return "Garmin no reconoce esa clave. Cópiala otra vez o crea una nueva.";
    if (err instanceof GarminRateLimitError) return "Garmin pide esperar. Prueba en unos 15 minutos.";
    return "No se ha podido hablar con Garmin. Prueba otra vez en un momento.";
  }
  const zone = (request.cf as { timezone?: string } | undefined)?.timezone;
  const configuredZone = env.TIMEZONE?.trim();
  const timeZone = configuredZone && isValidTimeZone(configuredZone) ? configuredZone : zone && isValidTimeZone(zone) ? zone : undefined;
  const days = Number(form.get("days"));
  await ensureSchema(env.DB);
  await saveGarminKey(env, key, { timeZone, expires: [30, 90, 180, 365].includes(days) ? addDays(todayIn(timeZone), days) : undefined });
  const firstSync = async () => runCron(await createContext(await resolveEnv({ ...env, GARMIN_API_KEY: undefined }), { mode: "cron" }));
  exec.waitUntil(firstSync().catch((err) => console.error("Primera carga:", err instanceof Error ? err.message : "error")));
  return undefined;
}
