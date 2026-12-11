import { MapRootLayout } from "@/layouts/MapRootLayout";
import type { ReactNode } from "react";
import { requireCommuneAccess } from "@/lib/auth/commune-access";
import { fetchCommuneContour } from "@/lib/geo/commune";
import { CommuneProvider } from "@/contexts/CommuneContext";
import { listAllPlugins } from "@/plugins/registry";
import { getCommuneSettings } from "@/lib/db/commune-settings";
import { MapContextProvider } from "@/contexts/MapContext";
import { CadastreContextProvider } from "@/contexts/CadastreContext";
import { PanoramaxContextProvider } from "@/contexts/PanoramaxContext";
import { LocalStorageContextProvider } from "@/contexts/LocalStorageContext";
import { DrawContextProvider } from "@/contexts/DrawContext";

import "maplibre-gl/dist/maplibre-gl.css";

export default async function CommuneLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ codeCommune: string }>;
}) {
  const { codeCommune } = await params;

  // Commune hors des droits Espace Opérateur de la session : 404
  const session = await requireCommuneAccess(codeCommune);
  const allowedPlugins = new Set<string>(session.communes[codeCommune]);

  const [contour, settings] = await Promise.all([
    fetchCommuneContour(codeCommune).catch(() => null),
    getCommuneSettings(codeCommune),
  ]);
  const disabled = new Set(settings.disabledPlugins);
  // Seuls les plugins autorisés sur cette commune sont proposés
  const plugins = listAllPlugins()
    .filter((p) => allowedPlugins.has(p.id))
    .map((p) => ({
      id: p.id,
      label: p.label,
      icon: p.icon,
      enabled: !disabled.has(p.id),
    }));

  return (
    <LocalStorageContextProvider>
      <CommuneProvider
        value={{
          codeInsee: codeCommune,
          nom: contour?.properties?.nom ?? codeCommune,
          contour,
          plugins,
        }}
      >
        <MapContextProvider>
          <DrawContextProvider>
            <CadastreContextProvider>
              <PanoramaxContextProvider>
                <MapRootLayout session={session}>{children}</MapRootLayout>
              </PanoramaxContextProvider>
            </CadastreContextProvider>
          </DrawContextProvider>
        </MapContextProvider>
      </CommuneProvider>
    </LocalStorageContextProvider>
  );
}
