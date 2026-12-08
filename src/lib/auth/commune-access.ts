import { notFound, redirect } from "next/navigation";
import { NextResponse } from "next/server";
import type { EspaceOperateurPluginId } from "@/lib/espace-operateur/access";
import { isValidInseeCode } from "@/lib/geo/commune";
import { getSession, type SessionUser } from "./session";

export interface CommuneRouteParams<T = object> {
  params: Promise<{ codeCommune: string } & T>;
}

/**
 * Droits de la session sur une commune (et sur un plugin si précisé),
 * tels que calculés depuis l'Espace Opérateur à la connexion.
 */
export function hasCommuneAccess(
  session: SessionUser,
  codeCommune: string,
  pluginId?: EspaceOperateurPluginId,
): boolean {
  // hasOwn : pas de faux positif sur les propriétés héritées (constructor…)
  if (!Object.hasOwn(session.communes, codeCommune)) return false;
  const plugins = session.communes[codeCommune];
  return pluginId ? plugins.includes(pluginId) : plugins.length > 0;
}

/**
 * Pour les routes API sous /api/communes/[codeCommune] : la session si elle a
 * accès à la commune de l'URL (et au plugin), sinon la réponse à renvoyer.
 */
export async function authorizeCommuneRequest(
  codeCommune: string,
  pluginId?: EspaceOperateurPluginId,
): Promise<SessionUser | Response> {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Non authentifié" }, { status: 401 });
  }
  if (
    !isValidInseeCode(codeCommune) ||
    !hasCommuneAccess(session, codeCommune, pluginId)
  ) {
    return NextResponse.json(
      { error: "Accès refusé à cette commune" },
      { status: 403 },
    );
  }
  return session;
}

/**
 * Pour les pages et layouts sous /[codeCommune] : la session si elle a accès
 * à la commune (et au plugin). Sans session : retour à l'accueil. Commune ou
 * plugin non autorisé : 404, sans indiquer si la commune existe.
 */
export async function requireCommuneAccess(
  codeCommune: string,
  pluginId?: EspaceOperateurPluginId,
): Promise<SessionUser> {
  const session = await getSession();
  if (!session) redirect("/");
  if (
    !isValidInseeCode(codeCommune) ||
    !hasCommuneAccess(session, codeCommune, pluginId)
  ) {
    notFound();
  }
  return session;
}

/**
 * Page d'arrivée après connexion : la commune s'il n'y en a qu'une, sinon le
 * choix de la commune (/admin pour l'équipe support).
 */
export function homePath(session: SessionUser): string {
  const codes = Object.keys(session.communes);
  if (codes.length === 1) return `/${codes[0]}`;
  return session.superAdmin ? "/admin" : "/communes";
}
