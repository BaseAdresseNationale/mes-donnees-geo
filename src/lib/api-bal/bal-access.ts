import "server-only";
import type { SessionUser } from "@/lib/auth/session";
import { createBaseLocale, searchBaseLocale } from "./generated/sdk.gen";
import type { BaseLocale, ExtendedBaseLocaleDto } from "./generated/types.gen";
import { createDelegatedClient, createPublicClient } from "./server-client";

// Les fonctions de ce module supposent que l'accès de la session à la
// commune (plugin adresses) a été vérifié par l'appelant
// (requireCommuneAccess / authorizeCommuneRequest). mes-adresses-api refait de
// toute façon le contrôle : le JWT n'ouvre les droits que sur sa commune.

// Durée pendant laquelle on réutilise la liste des BAL d'une commune avant de
// la redemander à mes-adresses-api.
const CACHE_TTL_MS = 60_000;
// Maximum autorisé par la recherche de l'API (une commune en a bien moins)
const SEARCH_LIMIT = "100";

interface CacheEntry {
  expiresAt: number;
  // On stocke la promesse : deux requêtes simultanées pour la même commune
  // ne déclenchent qu'un seul appel à l'API.
  bals: Promise<ExtendedBaseLocaleDto[]>;
}

// Cache en mémoire du processus Node, clé = code INSEE. Données publiques.
const cache = new Map<string, CacheEntry>();

async function fetchCommuneBals(
  codeCommune: string,
): Promise<ExtendedBaseLocaleDto[]> {
  // Recherche publique : sans authentification, l'API ne renvoie ni token
  // ni emails. Les BAL dans la corbeille sont exclues.
  const { data, error, response } = await searchBaseLocale({
    client: createPublicClient(),
    query: { commune: codeCommune, deleted: "false", limit: SEARCH_LIMIT },
  });

  if (error || !data) {
    throw new Error(
      `Impossible de récupérer les BAL de la commune ${codeCommune} (HTTP ${response?.status}).`,
    );
  }

  return data.results;
}

// Liste des BAL (non supprimées) d'une commune.
export async function listCommuneBals(
  codeCommune: string,
): Promise<ExtendedBaseLocaleDto[]> {
  const cached = cache.get(codeCommune);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.bals;
  }

  const bals = fetchCommuneBals(codeCommune);
  cache.set(codeCommune, { expiresAt: Date.now() + CACHE_TTL_MS, bals });
  // En cas d'erreur, on ne garde pas la promesse rejetée en cache.
  bals.catch(() => cache.delete(codeCommune));

  return bals;
}

// BAL de la commune pour le navigateur, plus récentes en premier.
// null si l'API est indisponible.
export async function getCommuneBalsForClient(
  codeCommune: string,
): Promise<ExtendedBaseLocaleDto[] | null> {
  try {
    const bals = await listCommuneBals(codeCommune);
    return bals.toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  } catch (error) {
    console.error("[api-bal] récupération des BAL de la commune", error);
    return null;
  }
}

// La BAL appartient-elle à la commune ? Une BAL absente du cache (ex : créée
// depuis mes-adresses il y a moins d'une minute) déclenche un rechargement.
export async function isCommuneBal(
  codeCommune: string,
  balId: string,
): Promise<boolean> {
  if ((await listCommuneBals(codeCommune)).some((bal) => bal.id === balId)) {
    return true;
  }
  invalidateCommune(codeCommune);
  return (await listCommuneBals(codeCommune)).some((bal) => bal.id === balId);
}

// Client délégué pour la commune, à passer aux fonctions du SDK généré
// (option `client`). null si la BAL n'appartient pas à la commune.
export async function getServerBalClient(
  session: SessionUser,
  codeCommune: string,
  balId: string,
): Promise<ReturnType<typeof createDelegatedClient> | null> {
  return (await isCommuneBal(codeCommune, balId))
    ? createDelegatedClient(session, codeCommune)
    : null;
}

export function invalidateCommune(codeInsee: string): void {
  cache.delete(codeInsee);
}

// Crée une BAL pour la commune, avec un JWT de délégation de cette commune.
// L'agent (email de la session) est enregistré comme administrateur de la BAL.
// La réponse contient le token de la BAL : à ne jamais renvoyer tel quel au
// navigateur (stripToken).
export async function createCommuneBal(
  session: SessionUser,
  codeCommune: string,
  nom: string,
): Promise<BaseLocale> {
  const { data, error, response } = await createBaseLocale({
    client: createDelegatedClient(session, codeCommune),
    body: {
      nom,
      commune: codeCommune,
      emails: [session.email],
      otherBalPublishedIgnored: false,
    },
  });

  if (error || !data) {
    throw new Error(
      `Impossible de créer la BAL pour la commune ${codeCommune} (HTTP ${response?.status}).`,
    );
  }

  invalidateCommune(codeCommune);
  return data;
}
