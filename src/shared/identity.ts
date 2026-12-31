import type { Env } from "../env";
import { Budget, GarminAuthError, GarminClient, GarminError, GarminRateLimitError } from "../garmin/client";
import { addDays, isValidTimeZone, todayIn } from "../util/dates";

const encoder = new TextEncoder();
const ACCOUNT_PATH = "/usersummary-service/usersummary/daily";
export const ACCOUNT_ID = /^[a-f0-9]{64}$/;
export const isSharedPersonal = (env: Env) => env.SHARED_PERSONAL === "true";

export function sharedOrigin(env: Env): string | null {
  try {
    const url = new URL(env.PUBLIC_URL?.trim() ?? "");
    if (url.protocol === "https:" && url.href === `${url.origin}/`) return url.origin;
  } catch {
    // The configuration page reports incomplete setup.
  }
  return null;
}

export function sharedConfigured(env: Env): boolean {
  return Boolean(sharedOrigin(env) && env.OAUTH_KV && env.PERSONAL_ARCHIVES &&
    /^[A-Za-z0-9_-]{43,128}$/.test(env.GARMIN_VAULT_SECRET ?? "") &&
    env.GARMIN_VAULT_SECRET !== env.ACCESS_KEY?.trim());
}

function hex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((value) => value.toString(16).padStart(2, "0")).join("");
}

export async function archiveSecret(env: Env, archive: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", encoder.encode(env.GARMIN_VAULT_SECRET!), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, encoder.encode(`mi-garmin:personal-archive:${archive}`)));
}

export interface PersonalKey {
  key: string;
  accountId: string;
  expires?: string;
  timeZone?: string;
}

/** Garmin determines the identity during a fresh exchange and an authenticated profile-owned read. */
export async function identifyPersonalKey(request: Request, env: Env, form: FormData): Promise<PersonalKey | string> {
  const key = String(form.get("garmin_key") ?? "").trim();
  if (!key || key.length > 4096 || /\s/.test(key)) return "Pega tu clave personal de Garmin completa.";
  const configured = env.TIMEZONE?.trim();
  const detected = (request.cf as { timezone?: string } | undefined)?.timezone;
  const timeZone = configured && isValidTimeZone(configured) ? configured : detected && isValidTimeZone(detected) ? detected : undefined;
  const today = todayIn(timeZone);

  const garmin = new GarminClient({ ...env, GARMIN_API_KEY: key }, new Budget(4));
  let stage = "validar la clave";
  try {
    await garmin.token(true);
    stage = "leer el perfil";
    const summary = await garmin.get<{ userProfileId?: unknown } | null>(ACCOUNT_PATH, { calendarDate: today });
    const profileId = summary?.userProfileId;
    const profile = typeof profileId === "number" && Number.isSafeInteger(profileId) ? String(profileId) : profileId;
    if (typeof profile !== "string" || !/^[1-9]\d{0,19}$/.test(profile)) {
      return "Garmin ha aceptado la clave, pero no ha devuelto un perfil verificable. Revisa la cuenta en Garmin Connect y vuelve a intentarlo.";
    }
    const digest = await crypto.subtle.digest("SHA-256", encoder.encode(`mi-garmin:personal-profile:${profile}`));
    const days = Number(form.get("days"));
    const expires = [30, 90, 180, 365].includes(days) ? addDays(today, days) : undefined;
    return { key, accountId: hex(digest), expires, timeZone };
  } catch (error) {
    if (error instanceof GarminAuthError) return "Garmin no reconoce esa clave personal. Revísala o crea una nueva.";
    if (error instanceof GarminRateLimitError) return "Garmin pide esperar. Prueba en unos minutos.";
    const detail = error instanceof GarminError
      ? error.status ? `respuesta HTTP ${error.status}` : "sin respuesta HTTP"
      : "respuesta inesperada";
    return `No se ha podido ${stage} en Garmin (${detail}). Prueba de nuevo en un momento.`;
  }
}
