import type { OAuthHelpers } from "@cloudflare/workers-oauth-provider";
import type { Env } from "../env";
import { z } from "zod";

export const GARMIN_CALLBACK = "/garmin/callback";
const GARMIN_AUTHORIZE = "https://connect.garmin.com/oauth2Confirm";
const GARMIN_TOKEN = "https://connectapi.garmin.com/di-oauth2-service/oauth/token";
const GARMIN_USER = "https://apis.garmin.com/wellness-api/rest/user/";
const encoder = new TextEncoder();
const externalId = /^[A-Za-z0-9._-]{1,128}$/;
export const ACCOUNT_ID = /^[A-Za-z0-9_-]{43}$/;

export const isStarter = (env: Env) => env.GARMIN_MODE === "starter";

export function starterOrigin(env: Env): string | null {
  try {
    const url = new URL(env.PUBLIC_URL?.trim() ?? "");
    if (url.protocol === "https:" && url.href === `${url.origin}/`) return url.origin;
  } catch {
    // The configuration page will show that setup is incomplete.
  }
  return null;
}

export function starterConfigured(env: Env): boolean {
  return Boolean(
    starterOrigin(env) && env.GARMIN_CLIENT_ID?.trim() && env.GARMIN_CLIENT_SECRET?.trim() &&
    /^[A-Za-z0-9_-]{43,128}$/.test(env.GARMIN_PUSH_SECRET ?? "") &&
    env.OAUTH_KV && env.GARMIN_ACCOUNTS,
  );
}

export interface GarminPermissions {
  health: boolean;
  activities: boolean;
}

export function readPermissions(values: string[]): GarminPermissions {
  return { health: values.includes("HEALTH_EXPORT"), activities: values.includes("ACTIVITY_EXPORT") };
}

function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function digest(value: string): Promise<string> {
  return base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value))));
}

export function accountId(garminId: string): Promise<string> {
  if (!externalId.test(garminId)) throw new Error("Invalid Garmin user ID");
  return digest(`mi-garmin:starter:${garminId}`);
}

export async function beginGarmin(
  oauth: OAuthHelpers,
  approved: Awaited<ReturnType<OAuthHelpers["approveConsent"]>>,
  env: Env,
  origin: string,
  epoch: string,
): Promise<Response> {
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = await digest(verifier);
  const { headers, state } = await oauth.beginUpstream(approved.request, { headers: approved.headers, data: { verifier, epoch } });
  const url = new URL(GARMIN_AUTHORIZE);
  url.search = new URLSearchParams({
    response_type: "code",
    client_id: env.GARMIN_CLIENT_ID!.trim(),
    redirect_uri: `${origin}${GARMIN_CALLBACK}`,
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
  }).toString();
  headers.set("Location", url.toString());
  headers.set("Referrer-Policy", "no-referrer");
  return new Response(null, { status: 302, headers });
}

const tokenSchema = z.object({ access_token: z.string().min(1) });
const userSchema = z.object({ userId: z.string().regex(externalId) });
export const garminPermissionList = z.array(z.string());

async function responseJson(response: Response): Promise<unknown> {
  if (!response.ok) throw new Error("Garmin request failed");
  return response.json();
}

/** The access token is used in this callback only. Starter delivers data independently via push. */
export async function verifyGarmin(env: Env, origin: string, code: string, verifier: string) {
  const tokenResult = await fetch(GARMIN_TOKEN, {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "authorization_code",
      client_id: env.GARMIN_CLIENT_ID!.trim(),
      client_secret: env.GARMIN_CLIENT_SECRET!.trim(),
      redirect_uri: `${origin}${GARMIN_CALLBACK}`,
      code,
      code_verifier: verifier,
    }),
    redirect: "error",
  });
  const token = tokenSchema.parse(await responseJson(tokenResult));
  const options = { headers: { Authorization: `Bearer ${token.access_token}` }, redirect: "error" } as const;
  const [user, permissions] = await Promise.all([
    fetch(`${GARMIN_USER}id`, options).then(responseJson).then((body) => userSchema.parse(body)),
    fetch(`${GARMIN_USER}permissions`, options).then(responseJson).then((body) => garminPermissionList.parse(body)),
  ]);
  return { id: await accountId(user.userId), permissions: readPermissions(permissions) };
}
