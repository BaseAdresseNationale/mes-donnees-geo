"use client";

import { useContext } from "react";
import { Button } from "@gouvfr-lasuite/ui-components";
import BALWidgetContext from "@/contexts/BALWidgetContext";
import styles from "./ExperimentationBanner.module.css";

// Mention « phase d'expérimentation » affichée dans le header des pages connectées.
export function ExperimentationBanner() {
  const { open, showWidget, isBalWidgetReady } = useContext(BALWidgetContext);

  function openFeedback() {
    // Le widget est masqué hors de l'accueil : on le rend visible avant de l'ouvrir.
    showWidget();
    open();
  }

  return (
    <div className={styles.chip} role="status">
      <span className="material-icons" aria-hidden="true">
        info
      </span>
      <span className={styles.text}>
        Service en phase d&apos;expérimentation
      </span>
      <Button
        size="nano"
        color="info"
        variant="secondary"
        icon={<span className="material-icons">chat_bubble_outline</span>}
        disabled={!isBalWidgetReady}
        onClick={openFeedback}
      >
        Faire un retour
      </Button>
    </div>
  );
}
