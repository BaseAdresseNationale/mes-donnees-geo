import { MatomoAnalytics } from "@/components/analytics/MatomoAnalytics";
import { BALWidgetProvider } from "@/contexts/BALWidgetContext";
import { ThemeContextProvider } from "@/contexts/ThemeContext";
import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";

import "@gouvfr-lasuite/ui-components/style";
import "@gouvfr-lasuite/ui-components/fonts/roboto";
import "@gouvfr-lasuite/ui-components/fonts/marianne";
import "@gouvfr-lasuite/ui-components/fonts/material-icons";
import "@/styles/cunningham-tokens.css";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: process.env.NEXT_PUBLIC_APP_NAME || "Mes Adresses",
    template: `%s · ${process.env.NEXT_PUBLIC_APP_NAME || "Mes Adresses"}`,
  },
  description:
    "Outil cartographique pour les communes françaises : édition modulaire des adresses, contours, chemins ruraux, etc.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="fr" className="cunningham-theme--anct-light">
      <body>
        <a className="skip-link" href="#contenu">
          Aller au contenu principal
        </a>
        <Suspense fallback={null}>
          <MatomoAnalytics />
        </Suspense>
        <ThemeContextProvider>
          <BALWidgetProvider>{children}</BALWidgetProvider>
        </ThemeContextProvider>
      </body>
    </html>
  );
}
