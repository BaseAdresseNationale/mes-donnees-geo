import { sendEvent } from "@socialgouv/matomo-next";

export const MATOMO_URL = process.env.NEXT_PUBLIC_MATOMO_URL;
export const MATOMO_SITE_ID = process.env.NEXT_PUBLIC_MATOMO_SITE_ID;

export const isMatomoEnabled = Boolean(MATOMO_URL && MATOMO_SITE_ID);

// Catégories = identifiants de plugin, plus "carte" pour les contrôles communs.
export type TrackingCategory =
  | "voies-locales"
  | "adresses"
  | "limites-administratives"
  | "carte"
  | "bal-widget";

type TrackEventParams = {
  category: TrackingCategory;
  action: string;
  name?: string;
  value?: number;
};

/**
 * Envoie un événement métier à Matomo (no-op si Matomo n'est pas configuré).
 * Ne jamais y faire transiter de donnée personnelle (email, SIRET, nom…).
 */
export function trackEvent({ category, action, name, value }: TrackEventParams) {
  if (!isMatomoEnabled || typeof window === "undefined") return;
  if (name === undefined) {
    sendEvent({ category, action });
  } else if (value === undefined) {
    sendEvent({ category, action, name });
  } else {
    sendEvent({ category, action, name, value });
  }
}
