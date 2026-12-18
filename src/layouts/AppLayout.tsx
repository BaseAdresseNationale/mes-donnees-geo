import { Badge, MainLayout, UserMenu } from "@gouvfr-lasuite/ui-components";
import { LaGaufre } from "@/components/common/la-gaufre";
import { ExperimentationBanner } from "@/components/common/ExperimentationBanner";
import styles from "./AppLayout.module.css";
import type { MainLayoutProps } from "@gouvfr-lasuite/ui-components";
import type { PropsWithChildren } from "react";
import Image from "next/image";
import Link from "next/link";
import { useCallback } from "react";

export type AppLayoutProps = {
  user?: {
    email: string;
    fullName: string;
  };
  // Affiche le bandeau « Mode support » (équipe support connectée en super admin).
  supportMode?: boolean;
  // Masque le bouton burger du header (affiché en dessous de 1024px) pour les
  // pages sans panneau de gauche.
  hideMenuToggle?: boolean;
} & PropsWithChildren<MainLayoutProps>;

export function AppLayout({
  children,
  user,
  supportMode,
  hideMenuToggle,
  ...props
}: AppLayoutProps) {
  const handleLogout = useCallback(() => {
    // Navigation plein-page requise : un fetch suivrait la redirection vers
    // ProConnect en arrière-plan sans effacer le cookie SSO du navigateur.
    const form = document.createElement("form");
    form.method = "POST";
    form.action = "/auth/logout";
    document.body.appendChild(form);
    form.submit();
  }, []);

  return (
    <div className={hideMenuToggle ? styles.hideMenuToggle : styles.layout}>
      <MainLayout
        enableResize
        icon={
          <>
            <span className="headerLogo">
              <Image
                src={`/images/logo.svg`}
                alt="Logo Mes Adresses"
                width={32}
                height={32}
              />
              <b>{process.env.NEXT_PUBLIC_APP_NAME}</b>
              <Badge>BETA</Badge>
            </span>
            {user && <ExperimentationBanner />}
          </>
        }
        rightHeaderContent={
          <div className={styles.rightHeaderContent}>
            {supportMode && (
              <Link href="/admin" className={styles.supportBadge}>
                Mode support · Changer de commune
              </Link>
            )}
            <LaGaufre />
            {user && (
              <UserMenu
                logout={handleLogout}
                user={{
                  email: user.email,
                  full_name: user.fullName,
                }}
              />
            )}
          </div>
        }
        {...props}
      >
        {children}
      </MainLayout>
    </div>
  );
}
