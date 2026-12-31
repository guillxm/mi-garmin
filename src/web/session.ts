/** Sesión de la web: una cookie firmada con una clave derivada de ACCESS_KEY. Cambiarla cierra todas las sesiones. */
import type { Env } from "../env";

const COOKIE = "__Host-mi-garmin";
const DAYS = 30;
const enc = new TextEncoder();

async function sign(env: Env, value: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", enc.encode(`mi-garmin-session:${env.ACCESS_KEY?.trim() ?? ""}`), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(value)));
}

const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");

export async function sessionCookie(env: Env, now = Date.now()): Promise<string> {
  const exp = String(now + DAYS * 86_400_000);
  return `${COOKIE}=${exp}.${hex(await sign(env, exp))}; Path=/; Max-Age=${DAYS * 86_400}; HttpOnly; Secure; SameSite=Lax`;
}

export const clearCookie = `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;

export async function hasSession(request: Request, env: Env, now = Date.now()): Promise<boolean> {
  const match = new RegExp(`(?:^|;\\s*)${COOKIE}=(\\d{1,16})\\.([0-9a-f]{64})(?:;|$)`).exec(request.headers.get("Cookie") ?? "");
  if (!match || Number(match[1]) < now) return false;
  const given = Uint8Array.from(match[2].match(/../g)!, (h) => parseInt(h, 16));
  return crypto.subtle.timingSafeEqual(given, await sign(env, match[1]));
}

/** Los formularios solo se aceptan desde la propia web. */
export const sameOrigin = (request: Request, origin: string) => request.headers.get("Origin") === origin;
