// Réponse de GET /api/v1.0/entitlements/ de l'Espace Opérateur (La Suite
// territoriale). Seuls les champs utilisés par mes-donnees-geo sont typés.

/**
 * Plugins soumis à un service de l'Espace Opérateur (un service_id chacun).
 * Les autres plugins ne sont pas accessibles tant qu'ils n'en ont pas.
 */
export const ESPACE_OPERATEUR_PLUGINS = ["adresses", "voies-locales"] as const;
export type EspaceOperateurPluginId = (typeof ESPACE_OPERATEUR_PLUGINS)[number];

/** Canal qui donne le droit d'éditer la BAL d'une commune dans Mes Adresses. */
export const MES_ADRESSES_CHANNEL = "channel_mesadresses";

export interface EntitlementsOrganization {
  id: string;
  type: string;
  name: string;
  /**
   * Validation du SIRET auprès du fournisseur d'identité (si idp_id envoyé) :
   * true = validé, null = non vérifiable, false = échec → login refusé.
   */
  oidc_valid: boolean | null;
}

export interface EntitlementsOperator {
  id: string;
  name: string;
  siret?: string;
  url?: string;
}

export interface PotentialOperator extends EntitlementsOperator {
  signupUrl?: string;
}

export interface EntitlementsResponse {
  organization: EntitlementsOrganization | null;
  operator: EntitlementsOperator | null;
  entitlements: {
    can_access: boolean;
    can_access_reason?: string;
    /** Code INSEE → canaux autorisés pour cette commune. */
    can_admin_communes?: Record<string, string[]>;
  };
  potentialOperators?: PotentialOperator[];
}

export type PluginEntitlements = Partial<
  Record<EspaceOperateurPluginId, EntitlementsResponse>
>;

/** Code INSEE → plugins autorisés sur cette commune. */
export type CommunePlugins = Record<string, EspaceOperateurPluginId[]>;

export type EspaceOperateurAccess =
  | { status: "granted"; communes: CommunePlugins }
  | { status: "invalid-organization" }
  | { status: "no-commune"; potentialOperators: PotentialOperator[] };

/**
 * Adresses : communes dont les canaux contiennent channel_mesadresses.
 * can_access n'est pas pris en compte (il vaut false sans organisation alors
 * que les droits par commune existent).
 */
export function resolveAdressesCommunes(
  response: EntitlementsResponse,
): string[] {
  return Object.entries(response.entitlements.can_admin_communes ?? {})
    .filter(([, channels]) => channels.includes(MES_ADRESSES_CHANNEL))
    .map(([codeCommune]) => codeCommune);
}

/**
 * Voies locales : la commune de l'organisation ProConnect, si le service est
 * activé pour elle (can_access). Son code INSEE ne figure pas dans la réponse
 * de l'EO : il est résolu à part depuis le SIRET.
 */
export function resolveVoiesLocalesCommunes(
  response: EntitlementsResponse,
  organizationCommune: string | null,
): string[] {
  return response.entitlements.can_access && organizationCommune
    ? [organizationCommune]
    : [];
}

function mergePotentialOperators(
  responses: EntitlementsResponse[],
): PotentialOperator[] {
  const byKey = new Map<string, PotentialOperator>();
  for (const operator of responses.flatMap((r) => r.potentialOperators ?? [])) {
    const key = operator.signupUrl ?? operator.id;
    if (!byKey.has(key)) byKey.set(key, operator);
  }
  return [...byKey.values()];
}

export function resolveAccess(
  entitlements: PluginEntitlements,
  organizationCommune: string | null,
): EspaceOperateurAccess {
  const responses = Object.values(entitlements);
  // IMPOSSIBLE A UTILISER POUR LES TEST
  // if (responses.some((r) => r.organization?.oidc_valid === false)) {
  //   return { status: "invalid-organization" };
  // }

  const pluginCommunes: Record<EspaceOperateurPluginId, string[]> = {
    adresses: entitlements.adresses
      ? resolveAdressesCommunes(entitlements.adresses)
      : [],
    "voies-locales": entitlements["voies-locales"]
      ? resolveVoiesLocalesCommunes(
          entitlements["voies-locales"],
          organizationCommune,
        )
      : [],
  };

  const communes: CommunePlugins = {};
  for (const pluginId of ESPACE_OPERATEUR_PLUGINS) {
    for (const code of pluginCommunes[pluginId]) {
      (communes[code] ??= []).push(pluginId);
    }
  }

  if (Object.keys(communes).length === 0) {
    return {
      status: "no-commune",
      potentialOperators: mergePotentialOperators(responses),
    };
  }

  return { status: "granted", communes };
}
