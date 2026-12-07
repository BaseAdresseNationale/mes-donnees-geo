import "server-only";
import type { SessionUser } from "@/lib/auth/session";
import { createClient, createConfig } from "./generated/client";
import {
  createBaseLocale,
  findCommuneBasesLocalesWithToken,
} from "./generated/sdk.gen";
import type { BaseLocale } from "./generated/types.gen";
import { stripToken } from "./proxy";
import {
  createServerBalClient,
  createTrustedClient,
  mesAdressesApiUrl,
} from "./server-client";

// Durée pendant laquelle on réutilise la liste des BAL (et leurs tokens)
// d'une commune avant de la redemander à mes-adresses-api.
const CACHE_TTL_MS = 60_000;

interface CacheEntry {
  expiresAt: number;
  // On stocke la promesse : deux requêtes simultanées pour la même commune
  // ne déclenchent qu'un seul appel à l'API.
  bals: Promise<BaseLocale[]>;
}

// Cache en mémoire du processus Node, clé = code INSEE.
// Les tokens restent côté serveur : ils ne vont jamais dans le cookie.
const cache = new Map<string, CacheEntry>();

async function fetchCommuneBals(
  session: SessionUser,
  codeCommune: string,
): Promise<BaseLocale[]> {
  const { data, error, response } = await findCommuneBasesLocalesWithToken({
    client: createTrustedClient(session.email),
    path: { codeCommune },
  });

  if (error || !data) {
    throw new Error(
      `Impossible de récupérer les BAL de la commune ${codeCommune} (HTTP ${response?.status}).`,
    );
  }

  return data;
}

// Liste des BAL (token inclus) d'une commune. L'accès de la session à cette
// commune doit avoir été vérifié par l'appelant.
export async function listCommuneBals(
  session: SessionUser,
  codeCommune: string,
): Promise<BaseLocale[]> {
  const key = codeCommune;
  const cached = cache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.bals;
  }

  const bals = fetchCommuneBals(session, codeCommune);
  cache.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, bals });
  // En cas d'erreur, on ne garde pas la promesse rejetée en cache.
  bals.catch(() => cache.delete(key));

  return bals;
}

// BAL de la commune, prêtes à être envoyées au navigateur :
// tokens retirés, plus récentes en premier. null si l'API est indisponible.
export async function getCommuneBalsForClient(
  session: SessionUser,
  codeCommune: string,
): Promise<BaseLocale[] | null> {
  try {
    const bals = stripToken(
      await listCommuneBals(session, codeCommune),
    ) as BaseLocale[];
    return bals.toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  } catch (error) {
    console.error("[api-bal] récupération des BAL de la commune", error);
    return null;
  }
}

// Token de la BAL si elle appartient à la commune, sinon null.
// C'est ce contrôle qui empêche une mairie d'accéder à la BAL d'une autre.
export async function getBalToken(
  session: SessionUser,
  codeCommune: string,
  balId: string,
): Promise<string | null> {
  const bals = await listCommuneBals(session, codeCommune);
  return bals.find((bal) => bal.id === balId)?.token ?? null;
}

// Client authentifié avec le token de la BAL, à passer aux fonctions du SDK
// généré (option `client`). null si la BAL n'appartient pas à la commune.
export async function getServerBalClient(
  session: SessionUser,
  codeCommune: string,
  balId: string,
): Promise<ReturnType<typeof createServerBalClient> | null> {
  const token = await getBalToken(session, codeCommune, balId);
  return token ? createServerBalClient(token) : null;
}

// À appeler quand l'API refuse un token issu du cache (ex : token renouvelé
// depuis mes-adresses) ou après une création de BAL.
export function invalidateCommune(codeInsee: string): void {
  cache.delete(codeInsee);
}

// Crée une BAL pour la commune, avec l'email de l'agent (tiré de la session).
// L'accès de la session à cette commune doit avoir été vérifié par l'appelant.
export async function createCommuneBal(
  session: SessionUser,
  codeCommune: string,
  nom: string,
): Promise<BaseLocale> {
  const { data, error, response } = await createBaseLocale({
    // Route publique de l'API : pas besoin de secret ni de token
    client: createClient(createConfig({ baseUrl: mesAdressesApiUrl() })),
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
