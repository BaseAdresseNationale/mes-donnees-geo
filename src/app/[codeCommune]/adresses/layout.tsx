import { redirect } from "next/navigation";
import { getAccessiblePlugins } from "@/plugins/registry";
import { requireCommuneAccess } from "@/lib/auth/commune-access";
import { PluginLayout } from "@/layouts/PluginLayout";
import { getCommuneFlag } from "@/lib/api/blason-commune";
import { PluginNotFound } from "@/components/plugin-workspace/PluginNotFound";
import { getCommuneBalsForClient } from "@/lib/api-bal/bal-access";
import { BalSelectToolbar } from "@/components/adresses/BalSelectToolbar";
import { BalChangesProvider } from "@/components/adresses/bal-changes";
import { ReactNode } from "react";

const PLUGIN_ID = "adresses";

export default async function AdressesLayout({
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

  const [communeFlagUrl, bals] = await Promise.all([
    getCommuneFlag(codeCommune),
    getCommuneBalsForClient(session, codeCommune),
  ]);

  return (
    <PluginLayout
      pluginId={currentPlugin.id}
      pluginLabel={currentPlugin.label}
      communeFlagUrl={communeFlagUrl}
    >
      <BalChangesProvider>
        <BalSelectToolbar bals={bals} />
        {children}
      </BalChangesProvider>
    </PluginLayout>
  );
}
