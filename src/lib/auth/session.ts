import { cookies } from "next/headers";
import { createHmac, timingSafeEqual } from "node:crypto";
import type { CommunePlugins } from "@/lib/espace-operateur/access";
import { isSuperAdminEmail } from "./super-admin";

const COOKIE_NAME = "mdg_session";
const MAX_AGE_SECONDS = 60 * 60 * 8;
const SUPER_ADMIN_MAX_AGE_SECONDS = 60 * 60 * 2;

export interface SessionUser {
  sub: string;
  email: string;
  givenName: string;
  familyName: string;
  /** SIRET de l'organisation ProConnect. */
  siret: string;
  /** Communes autorisées par l'Espace Opérateur → plugins autorisés. */
  communes: CommunePlugins;
  /** Date (ms) du dernier appel à l'Espace Opérateur. */
  entitlementsCheckedAt: number;
  scopes: string[];
  idToken?: string;
  // Équipe support : choisit librement la commune sur laquelle elle travaille
  // (communes vide tant qu'aucune commune n'est choisie, sur /admin).
  superAdmin?: boolean;
}

function secret(): string {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 16) {
    throw new Error(
      "SESSION_SECRET manquant ou trop court (16 caractères minimum).",
    );
  }
  return s;
}

function sign(payload: string): string {
  return createHmac("sha256", secret()).update(payload).digest("base64url");
}

function encode(user: SessionUser): string {
  const payload = Buffer.from(JSON.stringify(user), "utf8").toString(
    "base64url",
  );
  return `${payload}.${sign(payload)}`;
}

function decode(token: string): SessionUser | null {
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const expected = sign(payload);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const user = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8"),
    ) as SessionUser;
    // Cookie d'un format antérieur (sans droits Espace Opérateur) : reconnexion
    if (!user.communes || typeof user.communes !== "object") return null;
    return user;
  } catch {
    return null;
  }
}

export async function setSession(user: SessionUser): Promise<void> {
  const jar = await cookies();
  jar.set(COOKIE_NAME, encode(user), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: user.superAdmin ? SUPER_ADMIN_MAX_AGE_SECONDS : MAX_AGE_SECONDS,
  });
}

export async function clearSession(): Promise<void> {
  const jar = await cookies();
  jar.delete(COOKIE_NAME);
}

export async function getSession(): Promise<SessionUser | null> {
  const jar = await cookies();
  const token = jar.get(COOKIE_NAME)?.value;
  if (!token) return null;
  const session = decode(token);
  if (session?.superAdmin && !isSuperAdminEmail(session.email)) return null;
  return session;
}

export async function requireSession(): Promise<SessionUser> {
  const s = await getSession();
  if (!s) throw new Error("UNAUTHENTICATED");
  return s;
}
