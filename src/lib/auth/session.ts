import { cookies } from "next/headers";
import { randomUUID } from "node:crypto";
import { cache } from "react";
import { isSessionIdRevoked, revokeSessionId } from "@/lib/db/revoked-sessions";
import { decodeToken, encodeToken, nowInSeconds } from "./signed-token";
import { isSuperAdminEmail } from "./super-admin";

const COOKIE_NAME = "mdg_session";
const MAX_AGE_SECONDS = 60 * 60 * 8;
const SUPER_ADMIN_MAX_AGE_SECONDS = 60 * 60 * 2;

export interface SessionUser {
  sub: string;
  email: string;
  givenName: string;
  familyName: string;
  communeSiret: string;
  communeInsee: string;
  communeName: string;
  scopes: string[];
  idToken?: string;
  // Équipe support : peut choisir la commune sur laquelle elle travaille
  // (communeInsee vide tant qu'aucune commune n'est choisie).
  superAdmin?: boolean;
}

interface SessionData {
  /** Identifiant de la session, inscrit en base à la déconnexion. */
  id: string;
  user: SessionUser;
}

// cache() : une seule lecture en base par rendu, partagée entre layouts et page.
const isRevoked = cache(isSessionIdRevoked);

async function writeSessionCookie(
  data: SessionData,
  exp: number,
): Promise<void> {
  const jar = await cookies();
  jar.set(COOKIE_NAME, encodeToken("session", data, exp), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: exp - nowInSeconds(),
  });
}

async function readSessionCookie() {
  const jar = await cookies();
  const token = jar.get(COOKIE_NAME)?.value;
  return token ? decodeToken<SessionData>("session", token) : null;
}

async function readActiveSession() {
  const session = await readSessionCookie();
  if (!session) return null;
  const { id, user } = session.data;
  if (user.superAdmin && !isSuperAdminEmail(user.email)) return null;
  if (await isRevoked(id)) return null;
  return session;
}

/** Ouvre une nouvelle session. */
export async function setSession(user: SessionUser): Promise<void> {
  const maxAge = user.superAdmin
    ? SUPER_ADMIN_MAX_AGE_SECONDS
    : MAX_AGE_SECONDS;
  await writeSessionCookie({ id: randomUUID(), user }, nowInSeconds() + maxAge);
}

/**
 * Modifie la session en cours en gardant son identifiant et son échéance :
 * sinon elle serait prolongée, et la déconnexion ne fermerait pas les copies
 * faites avant la modification.
 */
export async function updateSession(
  changes: Partial<SessionUser>,
): Promise<void> {
  const session = await readActiveSession();
  if (!session) throw new Error("UNAUTHENTICATED");
  const { id, user } = session.data;
  await writeSessionCookie({ id, user: { ...user, ...changes } }, session.exp);
}

/** Ferme la session côté serveur, puis efface le cookie. */
export async function endSession(): Promise<void> {
  const session = await readSessionCookie();
  if (session) {
    await revokeSessionId(session.data.id, new Date(session.exp * 1000));
  }
  const jar = await cookies();
  jar.delete(COOKIE_NAME);
}

export async function getSession(): Promise<SessionUser | null> {
  return (await readActiveSession())?.data.user ?? null;
}

export async function requireSession(): Promise<SessionUser> {
  const s = await getSession();
  if (!s) throw new Error("UNAUTHENTICATED");
  return s;
}
