"use client";
import { useContext, useEffect } from "react";
import styles from "./PluginLayout.module.css";
import { PluginSelectionDropDown } from "@/components/plugin-workspace/PluginSelectionDropDown";
import MapContext from "@/contexts/MapContext";
import { CommuneSettings } from "@/components/plugin-workspace/CommuneSettings";
import { formatCommuneName } from "@/lib/geo/commune";
import { useCommune } from "@/contexts/CommuneContext";

// Menu visible par défaut ; mettre la variable à "true" pour le masquer.
const DISABLE_PLUGIN_MENU =
  process.env.NEXT_PUBLIC_DISABLE_PLUGIN_MENU === "true";

interface PluginLayoutProps {
  pluginId: string;
  pluginLabel: string;
  communeFlagUrl: string;
  children: React.ReactNode;
  mapToolChildren?: React.ReactNode;
}

export function PluginLayout({
  pluginId,
  pluginLabel,
  communeFlagUrl,
  children,
  mapToolChildren,
}: PluginLayoutProps) {
  const { setMapToolChildren } = useContext(MapContext);
  const commune = useCommune();
  const communeName = formatCommuneName(commune.nom);

  useEffect(() => {
    setMapToolChildren(mapToolChildren || null);
  }, [mapToolChildren, setMapToolChildren]);

  return (
    <div
      className={styles.sidebar}
      id={`plugin-panel-${pluginId}`}
      role="tabpanel"
      aria-labelledby={`plugin-tab-${pluginId}`}
    >
      {!DISABLE_PLUGIN_MENU ? (
        <div className={styles.sidebarHeader}>
          <div className={styles.communeSettingsWrapper}>
            <CommuneSettings
              currentPluginId={pluginId}
              communeFlagUrl={communeFlagUrl}
            />
          </div>
          <PluginSelectionDropDown
            pluginId={pluginId}
            pluginLabel={pluginLabel}
          />
        </div>
      ) : (
        <div className={styles.communeNameWrapper}>
          <h3>{communeName}</h3>
        </div>
      )}
      {children}
    </div>
  );
}
