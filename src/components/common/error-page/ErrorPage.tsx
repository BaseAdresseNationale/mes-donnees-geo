"use client";

import { Button, LeftPanel } from "@gouvfr-lasuite/ui-components";
import Image from "next/image";
import type { ReactNode } from "react";
import { AppLayout } from "@/layouts/AppLayout";
import styles from "./ErrorPage.module.css";

export type ErrorPageProps = {
  title: ReactNode;
  subtitle?: ReactNode;
  content?: ReactNode;
  technicalDetails?: ReactNode;
  // Chemin de l'illustration (décorative).
  illustration?: string;
  // Remplace le bouton « Retour à l'accueil » ; `null` pour ne rien afficher.
  cta?: ReactNode;
};

export function ErrorPage({
  title,
  subtitle,
  content,
  technicalDetails,
  illustration = "/images/error.svg",
  cta,
}: ErrorPageProps) {
  return (
    <AppLayout
      hideLeftPanelOnDesktop
      hideMenuToggle
      leftPanelContent={<LeftPanel />}
    >
      <main id="contenu" className={styles.main} tabIndex={-1}>
        <div className={styles.text}>
          <h1 className={styles.title}>{title}</h1>
          {subtitle && <h2 className={styles.subtitle}>{subtitle}</h2>}
          {content && <div className={styles.content}>{content}</div>}
          {technicalDetails && (
            <div className={styles.technicalDetails}>{technicalDetails}</div>
          )}
          {cta === undefined ? (
            <div className={styles.cta}>
              <Button
                href="/"
                icon={<span className="material-icons">undo</span>}
              >
                Retour à l&apos;accueil
              </Button>
            </div>
          ) : (
            cta && <div className={styles.cta}>{cta}</div>
          )}
        </div>
        <div className={styles.illustration}>
          <Image
            src={illustration}
            alt=""
            width={441}
            height={400}
            loading="eager"
          />
        </div>
      </main>
    </AppLayout>
  );
}
