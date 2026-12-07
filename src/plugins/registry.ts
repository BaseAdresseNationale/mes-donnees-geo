import "server-only";

import { getCommuneSettings } from "@/lib/db/commune-settings";
import type { SessionUser } from "@/lib/auth/session";
import { GeoPlugin } from "./types";
import { ALL_PLUGINS } from "./config";

export async function getEnabledPlugins(
  communeInsee: string,
): Promise<readonly GeoPlugin[]> {
  const settings = await getCommuneSettings(communeInsee);
  const disabled = new Set(settings.disabledPlugins);
  return ALL_PLUGINS.filter((p) => !disabled.has(p.id));
}

/**
 * Plugins activés sur la commune et autorisés pour la session par l'Espace
 * Opérateur. Un plugin sans service EO n'est jamais accessible.
 */
export async function getAccessiblePlugins(
  session: SessionUser,
  communeInsee: string,
): Promise<readonly GeoPlugin[]> {
  const allowed = new Set<string>(session.communes[communeInsee] ?? []);
  const enabled = await getEnabledPlugins(communeInsee);
  return enabled.filter((p) => allowed.has(p.id));
}

export function getPluginById(pluginId: string): GeoPlugin | undefined {
  return ALL_PLUGINS.find((p) => p.id === pluginId);
}

export function listAllPlugins(): readonly GeoPlugin[] {
  return ALL_PLUGINS;
}
