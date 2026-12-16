import { redirect } from "next/navigation";
import { getAccessiblePlugins } from "@/plugins/registry";
import { requireCommuneAccess } from "@/lib/auth/commune-access";
import { PluginLayout } from "@/layouts/PluginLayout";
import { getCommuneFlag } from "@/lib/api/blason-commune";
import { PluginNotFound } from "@/components/plugin-workspace/PluginNotFound";
import { CommuneSettings } from "@/components/plugin-workspace/CommuneSettings";
import { ReactNode } from "react";

const PLUGIN_ID = "limites-administratives";

export default async function LimitesAdministrativesLayout({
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
    >
      {children}
    </PluginLayout>
  );
}
