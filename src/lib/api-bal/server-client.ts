import "server-only";
import type { SessionUser } from "@/lib/auth/session";
import { createClient, createConfig } from "./generated/client";
import { signDelegationToken } from "./delegation";

// URL de mes-adresses-api SANS le /v2 : les chemins générés le contiennent déjà.
export function mesAdressesApiUrl(): string {
  const url = process.env.NEXT_PUBLIC_MES_ADRESSES_API_URL;
  if (!url) {
    throw new Error("NEXT_PUBLIC_MES_ADRESSES_API_URL manquant.");
  }
  return url.replace(/\/+$/, "");
}

// Client sans authentification, pour les routes publiques de l'API
// (recherche et lecture des BAL).
export function createPublicClient() {
  return createClient(createConfig({ baseUrl: mesAdressesApiUrl() }));
}

// Client authentifié par un JWT de délégation pour une commune : l'API
// n'accorde les droits d'écriture que sur les BAL de cette commune.
// Un jeton neuf est signé à chaque appel. À ne créer qu'après avoir vérifié
// que la session a le plugin adresses sur la commune ; une instance par
// requête, jamais sur le client global généré (partagé entre utilisateurs).
export function createDelegatedClient(
  session: SessionUser,
  codeCommune: string,
) {
  return createClient(
    createConfig({
      baseUrl: mesAdressesApiUrl(),
      auth: () => signDelegationToken(session, codeCommune),
    }),
  );
}
