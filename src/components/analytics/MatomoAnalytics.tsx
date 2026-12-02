"use client";

import { trackAppRouter } from "@socialgouv/matomo-next";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import {
  isMatomoEnabled,
  MATOMO_SITE_ID,
  MATOMO_URL,
} from "@/lib/analytics/matomo";

// Configuration « exemptée de consentement » CNIL : pas de cookies, pas
// d'identifiant utilisateur, URLs sans query string (callback OIDC…).
export function MatomoAnalytics() {
  const pathname = usePathname();
  const searchParams = useSearchParams();

  useEffect(() => {
    if (!isMatomoEnabled) return;
    trackAppRouter({
      url: MATOMO_URL,
      siteId: MATOMO_SITE_ID!,
      pathname,
      searchParams,
      disableCookies: true,
      cleanUrl: true,
      excludeUrlsPatterns: [/^\/auth\//],
    });
  }, [pathname, searchParams]);

  return null;
}
