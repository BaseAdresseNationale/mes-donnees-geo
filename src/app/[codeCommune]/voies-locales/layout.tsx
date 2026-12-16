import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { requireCommuneAccess } from "@/lib/auth/commune-access";
import { getAccessiblePlugins } from "@/plugins/registry";
import { PluginNotFound } from "@/components/plugin-workspace/PluginNotFound";
import { getCommuneFlag } from "@/lib/api/blason-commune";
import { PluginLayout } from "@/layouts/PluginLayout";
import { LocalPathToolbar } from "@/components/voies-locales/list/LocalPathsToolbar";
import { CommuneSettings } from "@/components/plugin-workspace/CommuneSettings";
import { LayersSwitch } from "@/components/map/controls/LayersSwitch";

const PLUGIN_ID = "voies-locales";

export default async function VoiesLocalesLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ codeCommune: string }>;
}) {
  const { codeCommune } = await params;
  const session = await requireCommuneAccess(codeCommune);
  // Plugins activés sur la commune et autorisés par l'Espace Opérateur
  const enabledPlugins = await getAccessiblePlugins(session, codeCommune);
  const currentPlugin = enabledPlugins.find((p) => p.id === PLUGIN_ID);
  const firstEnabledPlugin = enabledPlugins[0];

  if (!currentPlugin) {
    if (firstEnabledPlugin) {
      redirect(`/${codeCommune}/${firstEnabledPlugin.id}`);
    } else {
      return <PluginNotFound />;
    }
  }

  const communeFlagUrl = await getCommuneFlag(codeCommune);

  return (
    <PluginLayout
      pluginId={currentPlugin.id}
      pluginLabel={currentPlugin.label}
      communeFlagUrl={communeFlagUrl}
      mapToolChildren={<LayersSwitch />}
    >
      {children}
    </PluginLayout>
  );
}
