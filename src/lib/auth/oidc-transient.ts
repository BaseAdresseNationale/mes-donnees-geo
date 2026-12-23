import { cookies } from "next/headers";
import { decodeToken, encodeToken, nowInSeconds } from "./signed-token";

const COOKIE_NAME = "mdg_oidc";
const MAX_AGE_SECONDS = 60 * 10;
// id_token d'une connexion refusée (aucune session créée) : permet à
// /auth/logout de terminer aussi la session ProConnect.
const REJECTED_LOGIN_COOKIE_NAME = "mdg_rejected_login";

export interface OidcTransientState {
  state: string;
  nonce: string;
  codeVerifier: string;
  idTokenHint?: string;
}

export async function setOidcTransient(data: OidcTransientState): Promise<void> {
  const jar = await cookies();
  const exp = nowInSeconds() + MAX_AGE_SECONDS;
  jar.set(COOKIE_NAME, encodeToken("oidc", data, exp), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: MAX_AGE_SECONDS,
  });
}

export async function readOidcTransient(): Promise<OidcTransientState | null> {
  const jar = await cookies();
  const token = jar.get(COOKIE_NAME)?.value;
  if (!token) return null;
  return decodeToken<OidcTransientState>("oidc", token)?.data ?? null;
}

export async function clearOidcTransient(): Promise<void> {
  const jar = await cookies();
  jar.delete(COOKIE_NAME);
}

export async function setRejectedLoginIdToken(
  idToken: string | undefined,
): Promise<void> {
  if (!idToken) return;
  const jar = await cookies();
  const exp = nowInSeconds() + MAX_AGE_SECONDS;
  const token = encodeToken("rejected_login", { idToken }, exp);
  jar.set(REJECTED_LOGIN_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: MAX_AGE_SECONDS,
  });
}

export async function readRejectedLoginIdToken(): Promise<string | null> {
  const jar = await cookies();
  const token = jar.get(REJECTED_LOGIN_COOKIE_NAME)?.value;
  if (!token) return null;
  return (
    decodeToken<{ idToken: string }>("rejected_login", token)?.data.idToken ??
    null
  );
}

export async function clearRejectedLoginIdToken(): Promise<void> {
  const jar = await cookies();
  jar.delete(REJECTED_LOGIN_COOKIE_NAME);
}
