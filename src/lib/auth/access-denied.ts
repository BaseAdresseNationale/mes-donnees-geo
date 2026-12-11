import { cookies } from "next/headers";
import { createHmac, timingSafeEqual } from "node:crypto";
import type { PotentialOperator } from "@/lib/espace-operateur/access";

// Transmet à /acces-refuse les opérateurs proposés par l'Espace Opérateur.
// Cookie signé : un lien forgé ne peut pas afficher d'URL d'inscription.
const COOKIE_NAME = "mdg_access_denied";
const MAX_AGE_SECONDS = 60 * 10;

export interface AccessDeniedInfo {
  organizationName: string | null;
  operators: { name: string; url?: string; signupUrl?: string }[];
}

function secret(): string {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 16) {
    throw new Error("SESSION_SECRET manquant ou trop court.");
  }
  return s;
}

function sign(payload: string): string {
  return createHmac("sha256", secret()).update(payload).digest("base64url");
}

export async function setAccessDenied(
  organizationName: string | null,
  potentialOperators: PotentialOperator[],
): Promise<void> {
  const info: AccessDeniedInfo = {
    organizationName,
    operators: potentialOperators.map(({ name, url, signupUrl }) => ({
      name,
      url,
      signupUrl,
    })),
  };
  const payload = Buffer.from(JSON.stringify(info), "utf8").toString(
    "base64url",
  );
  const jar = await cookies();
  jar.set(COOKIE_NAME, `${payload}.${sign(payload)}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: MAX_AGE_SECONDS,
  });
}

export async function readAccessDenied(): Promise<AccessDeniedInfo | null> {
  const jar = await cookies();
  const [payload, sig] = jar.get(COOKIE_NAME)?.value.split(".") ?? [];
  if (!payload || !sig) return null;
  const a = Buffer.from(sig);
  const b = Buffer.from(sign(payload));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    return JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8"),
    ) as AccessDeniedInfo;
  } catch {
    return null;
  }
}
