import "server-only";

import {
  ESPACE_OPERATEUR_PLUGINS,
  type EntitlementsResponse,
  type EspaceOperateurPluginId,
  type PluginEntitlements,
} from "./access";

const DEFAULT_URL = "https://operateurs.suite.anct.gouv.fr";
const REQUEST_TIMEOUT_MS = 5_000;

/** Variable d'environnement du service_id de chaque plugin. */
const SERVICE_ID_ENV: Record<EspaceOperateurPluginId, string> = {
  adresses: "ESPACE_OPERATEUR_SERVICE_ID_ADRESSES",
  "voies-locales": "ESPACE_OPERATEUR_SERVICE_ID_VOIES_LOCALES",
};

function getConfig() {
  const url = (process.env.ESPACE_OPERATEUR_URL || DEFAULT_URL).replace(
    /\/+$/,
    "",
  );
  const apiKey = process.env.ESPACE_OPERATEUR_API_KEY;
  if (!apiKey) {
    throw new Error(
      "Configuration Espace Opérateur incomplète (ESPACE_OPERATEUR_API_KEY).",
    );
  }
  return { url, apiKey };
}

function getServiceId(pluginId: EspaceOperateurPluginId): string {
  const envName = SERVICE_ID_ENV[pluginId];
  const serviceId = process.env[envName];
  if (!serviceId) {
    throw new Error(`Configuration Espace Opérateur incomplète (${envName}).`);
  }
  return serviceId;
}

export interface EntitlementsQuery {
  /** SIRET transmis par ProConnect pour cet utilisateur (jamais un autre). */
  siret: string;
  email: string;
  /** idp_id ProConnect : permet à l'EO de valider le SIRET (oidc_valid). */
  idpId?: string;
}

/** Droits de l'utilisateur ProConnect sur le service d'un plugin. */
export async function fetchEntitlements(
  pluginId: EspaceOperateurPluginId,
  { siret, email, idpId }: EntitlementsQuery,
): Promise<EntitlementsResponse> {
  const { url, apiKey } = getConfig();
  const params = new URLSearchParams({
    service_id: getServiceId(pluginId),
    siret,
    account_type: "user",
    account_email: email,
  });
  if (idpId) {
    params.set("idp_id", idpId);
  }

  const response = await fetch(`${url}/api/v1.0/entitlements/?${params}`, {
    headers: {
      Accept: "application/json",
      "X-Service-Auth": `Bearer ${apiKey}`,
    },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    cache: "no-store",
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    // Pas d'email ni de clé dans le message (il finit dans les logs)
    throw new Error(
      `Espace Opérateur entitlements (${pluginId}) : ${response.status} ${detail.slice(0, 300)}`,
    );
  }
  return (await response.json()) as EntitlementsResponse;
}

/** Droits sur tous les plugins, à appeler à chaque connexion. */
export async function fetchAllEntitlements(
  query: EntitlementsQuery,
): Promise<PluginEntitlements> {
  const responses = await Promise.all(
    ESPACE_OPERATEUR_PLUGINS.map((pluginId) =>
      fetchEntitlements(pluginId, query),
    ),
  );
  return Object.fromEntries(
    ESPACE_OPERATEUR_PLUGINS.map((pluginId, i) => [pluginId, responses[i]]),
  );
}
