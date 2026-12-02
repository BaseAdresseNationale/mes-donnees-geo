import {
  LaGaufreV2,
  MainLayout,
  UserMenu,
} from "@gouvfr-lasuite/ui-components";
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
} & PropsWithChildren<MainLayoutProps>;

export function AppLayout({
  children,
  user,
  supportMode,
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
    <MainLayout
      enableResize
      icon={
        <span className="headerLogo">
          <Image
            src={`/images/logo.svg`}
            alt="Logo Mes Adresses"
            width={32}
            height={32}
          />
          <b>Mes Adresses</b>
        </span>
      }
      rightHeaderContent={
        <div className={styles.rightHeaderContent}>
          {supportMode && (
            <Link href="/admin" className={styles.supportBadge}>
              Mode support · Changer de commune
            </Link>
          )}
          <LaGaufreV2
            apiUrl={`https://operateurs.suite.anct.gouv.fr/api/v1.0/lagaufre/services/?operator=${process.env.NEXT_PUBLIC_OPERATOR_ID}`}
            widgetPath="https://static.suite.anct.gouv.fr/widgets/lagaufre.js"
          />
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
  );
}
