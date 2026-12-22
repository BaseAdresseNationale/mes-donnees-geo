import { ErrorPage } from "@/components/common/error-page/ErrorPage";
import { LogoutHomeButton } from "@/components/common/error-page/LogoutHomeButton";

const SUPPORT_EMAIL = "aide@suite.anct.gouv.fr";

type ErrorDescription = {
  title: string;
  subtitle: string;
  content: React.ReactNode;
  status: number;
};

const MESSAGES: Record<string, ErrorDescription> = {
  transient_missing: {
    title: "Connexion impossible",
    subtitle: "Votre session de connexion a expiré.",
    content: (
      <p>
        Session d&apos;authentification introuvable ou expirée. Merci de
        recommencer.
      </p>
    ),
    status: 400,
  },
  missing_sub: {
    title: "Connexion impossible",
    subtitle: "Votre identité n'a pas pu être vérifiée.",
    content: (
      <p>
        Le fournisseur d&apos;identité n&apos;a pas retourné d&apos;identifiant
        utilisateur.
      </p>
    ),
    status: 502,
  },
  oidc_exchange_failed: {
    title: "Connexion impossible",
    subtitle: "L'échange avec ProConnect a échoué.",
    content: <p>Merci de réessayer dans quelques instants.</p>,
    status: 502,
  },
  missing_siret: {
    title: "Accès non autorisé",
    subtitle: "Impossible d'identifier votre commune.",
    content: (
      <p>
        Votre profil ProConnect ne contient pas de SIRET. Pour accéder au
        service, connectez-vous avec l&apos;adresse e-mail professionnelle de
        votre mairie, celle affichée sur Service-Public.
      </p>
    ),
    status: 403,
  },
  siret_resolution_failed: {
    title: "Connexion impossible",
    subtitle: "Impossible d'identifier votre organisation.",
    content: (
      <p>
        Impossible de résoudre le SIRET auprès du répertoire des entreprises.
      </p>
    ),
    status: 502,
  },
  not_a_commune: {
    title: "Accès non autorisé",
    subtitle: "Le module Voies locales est réservé aux mairies.",
    content: (
      <p>
        Votre compte ProConnect est rattaché à une organisation qui n&apos;est
        pas une commune. Pour accéder au service, connectez-vous avec
        l&apos;adresse e-mail professionnelle de votre mairie, celle affichée
        sur Service-Public.
      </p>
    ),
    status: 403,
  },
};

const UNKNOWN_ERROR: ErrorDescription = {
  title: "Connexion impossible",
  subtitle: "Une erreur inconnue est survenue.",
  content: null,
  status: 500,
};

export const metadata = {
  title: "Erreur d'authentification",
};

export default async function ErreurPage({
  searchParams,
}: {
  searchParams: Promise<{ code?: string; detail?: string }>;
}) {
  const { code, detail } = await searchParams;
  const { title, subtitle, content, status } =
    (code && MESSAGES[code]) || UNKNOWN_ERROR;

  return (
    <ErrorPage
      title={title}
      subtitle={subtitle}
      content={
        <>
          {content}
          <p>
            Si vous pensez qu&apos;il s&apos;agit d&apos;une erreur,
            écrivez-nous à :<br />
            <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>
          </p>
        </>
      }
      technicalDetails={
        <>
          <p>Erreur {status}</p>
          {code && (
            <p>
              Code erreur : {code}
              {detail && <> – {detail}</>}
            </p>
          )}
        </>
      }
      cta={status === 403 ? <LogoutHomeButton /> : undefined}
    />
  );
}
