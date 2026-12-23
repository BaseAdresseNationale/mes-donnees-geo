"use client";
import styles from "./HomePageContent.module.css";
import { ProConnectRoadmap } from "./ProConnectRoadmap";
import { AppLayout } from "@/layouts/AppLayout";
import {
  Footer,
  Hero,
  HomeGutter,
  LeftPanel,
  ProConnectButton,
} from "@gouvfr-lasuite/ui-components";
import Image from "next/image";

export function HomePageContent() {
  return (
    <AppLayout
      hideLeftPanelOnDesktop
      hideMenuToggle
      leftPanelContent={<LeftPanel />}
    >
      <main id="contenu" className={styles.mainContent} tabIndex={-1}>
        <HomeGutter>
          <Hero
            logo={
              <Image
                src={`/images/logo.svg`}
                alt="Logo Mes Adresses"
                width={64}
                height={64}
              />
            }
            title="Voies locales"
            banner={`/images/banner.png`}
            subtitle="Testez la nouvelle application de gestion de vos voies communales et chemins ruraux en toute simplicité"
            mainButton={
              <div className={styles.mainButtonContainer}>
                <form action="/auth/login" method="post">
                  <ProConnectButton />
                </form>
                <a href="https://proconnect.crisp.help/fr/" target="_blank">
                  Besoin d&apos;aide pour vous connecter ?
                  <span className="material-icons" aria-hidden="true">
                    open_in_new
                  </span>
                </a>
              </div>
            }
          />
        </HomeGutter>
        <ProConnectRoadmap />
      </main>
      <Footer
        externalLinks={[
          {
            href: "https://github.com/BaseAdresseNationale/mes-donnees-geo",
            label: "Code source",
          },
          {
            href: "https://anct.gouv.fr/",
            label: "ANCT",
          },
          {
            href: "https://www.data.gouv.fr/",
            label: "data.gouv.fr",
          },
        ]}
        legalLinks={[
          {
            href: "https://docs.suite.anct.gouv.fr/docs/7bde6b87-f4bc-455b-bfae-fb2939fca136/",
            label: "Mentions légales",
          },
          {
            href: "https://docs.suite.anct.gouv.fr/docs/196b29af-400b-4cbe-ae24-9492561aab6a/",
            label: "Conditions générales d'utilisation",
          },
          {
            href: "https://docs.suite.anct.gouv.fr/docs/731038fd-45c5-4a20-9dd0-3400c1b5ea25/",
            label: "Politique de confidentialité",
          },
          {
            href: "https://docs.suite.anct.gouv.fr/docs/d19555d0-6cbf-408c-8d1b-ab0bdd1dec94/",
            label: "Accessibilité: non conforme",
          },
        ]}
        license={{
          label:
            "Sauf mention explicite de propriété intellectuelle détenue par des tiers, les contenus de ce site sont proposés sous",
          link: {
            href: "https://github.com/etalab/licence-ouverte/blob/master/LO.md",
            label: "licence etalab-2.0",
          },
        }}
      />
    </AppLayout>
  );
}
