"use client";

import { useContext, useEffect } from "react";
import { useParams } from "next/navigation";
import ThemeContext from "@/contexts/ThemeContext";
import type { BaseLocale } from "@/lib/api-bal/generated/types.gen";
import { BalSelect } from "./BalSelect";
import { BalPublishButton } from "./publish/BalPublishButton";
import styles from "./BalSelectToolbar.module.css";

// Barre d'outils au-dessus de la carte, tant que le plugin adresses est
// affiché : choix de la BAL à gauche, bouton « Publier » à droite.
export function BalSelectToolbar({ bals }: { bals: BaseLocale[] | null }) {
  const { setToolbarChildren } = useContext(ThemeContext);
  const { balId } = useParams<{ balId?: string }>();

  useEffect(() => {
    setToolbarChildren(
      <div className={styles.toolbar}>
        <BalSelect bals={bals} />
        {balId && (
          <div className={styles.actions}>
            <BalPublishButton balId={balId} />
          </div>
        )}
      </div>,
    );
  }, [bals, balId, setToolbarChildren]);

  // Barre vidée en quittant le plugin
  useEffect(() => () => setToolbarChildren(null), [setToolbarChildren]);

  return null;
}
