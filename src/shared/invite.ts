import type { Env } from "../env";

export const INVITE_PATH = "/invitacion/";
const COOKIE = "__Host-mi-garmin-invite";
const LIFETIME_SECONDS = 2 * 60 * 60;
const encoder = new TextEncoder();
const cookiePattern = new RegExp(`(?:^|;\\s*)${COOKIE}=(\\d{10})\\.([a-f0-9]{64})(?:;|$)`);

function inviteMessage(env: Env, expires: string): Uint8Array<ArrayBuffer> {
  return encoder.encode(`mi-garmin:invite:${env.GARMIN_INVITE_SECRET}:${expires}`);
}

function signingKey(env: Env): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", encoder.encode(env.GARMIN_VAULT_SECRET!), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

export async function hasInvite(request: Request, env: Env): Promise<boolean> {
  const match = cookiePattern.exec(request.headers.get("Cookie") ?? "");
  if (!match || Number(match[1]) <= Math.floor(Date.now() / 1000)) return false;
  const signature = Uint8Array.from(match[2].match(/../g)!, (byte) => parseInt(byte, 16));
  return crypto.subtle.verify("HMAC", await signingKey(env), signature, inviteMessage(env, match[1]));
}

export async function acceptInvite(request: Request, env: Env, path: string): Promise<Response> {
  const expected = encoder.encode(env.GARMIN_INVITE_SECRET);
  const given = encoder.encode(path.slice(INVITE_PATH.length));
  if (request.method !== "GET" || !expected.length || given.length !== expected.length || !crypto.subtle.timingSafeEqual(given, expected)) {
    return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  }
  const expires = String(Math.floor(Date.now() / 1000) + LIFETIME_SECONDS);
  const signature = await crypto.subtle.sign("HMAC", await signingKey(env), inviteMessage(env, expires));
  const hex = [...new Uint8Array(signature)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return new Response(null, {
    status: 303,
    headers: {
      Location: "/app",
      "Set-Cookie": `${COOKIE}=${expires}.${hex}; Path=/; Max-Age=${LIFETIME_SECONDS}; Secure; HttpOnly; SameSite=Lax`,
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
}
