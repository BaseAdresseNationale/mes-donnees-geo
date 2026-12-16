import { createClient, createConfig } from "./generated/client";
import { communeApiUrl } from "@/lib/http/commune-api";

// Client utilisé dans les composants "use client" : il passe par le proxy Next
// (/api/communes/{code}/adresses/bal/{balId}/...), qui vérifie les droits sur
// la commune et ajoute l'authentification côté serveur. Rien de sensible ne
// transite donc par le navigateur.
export function createBalClient(codeCommune: string, balId: string) {
  return createClient(
    createConfig({
      baseUrl: communeApiUrl(
        codeCommune,
        `adresses/bal/${encodeURIComponent(balId)}`,
      ),
    }),
  );
}
