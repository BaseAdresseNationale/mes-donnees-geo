import { redirect } from "next/navigation";
import { getAccessiblePlugins } from "@/plugins/registry";
import { requireCommuneAccess } from "@/lib/auth/commune-access";
import { PluginNotFound } from "@/components/plugin-workspace/PluginNotFound";

export default async function CommuneIndex({
  params,
}: {
  params: Promise<{ codeCommune: string }>;
}) {
  const { codeCommune } = await params;
  const session = await requireCommuneAccess(codeCommune);
  const enabledPlugins = await getAccessiblePlugins(session, codeCommune);
  const firstEnabled = enabledPlugins[0];
  if (!firstEnabled) {
    return <PluginNotFound />;
  }
  redirect(`/${codeCommune}/${firstEnabled.id}`);
}
