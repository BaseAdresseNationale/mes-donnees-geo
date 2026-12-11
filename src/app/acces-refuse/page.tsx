import Link from "next/link";
import { readAccessDenied } from "@/lib/auth/access-denied";

export const metadata = {
  title: "Accès non activé",
};

export default async function AccesRefusePage() {
  const info = await readAccessDenied();
  const operators = (info?.operators ?? []).filter((o) => o.signupUrl);

  return (
    <main
      id="contenu"
      style={{ padding: "2rem", maxWidth: "640px", margin: "0 auto" }}
    >
      <h1>Accès non activé</h1>
      <p>
        {info?.organizationName
          ? `Votre organisation (${info.organizationName}) n'a pas encore accès à ce service.`
          : "Votre organisation n'a pas encore accès à ce service."}{" "}
        Les droits sont gérés par votre opérateur sur l&apos;Espace Opérateur de
        La Suite territoriale.
      </p>

      {operators.length > 0 && (
        <>
          <h2>Activer le service</h2>
          <ul>
            {operators.map((operator) => (
              <li key={operator.signupUrl}>
                <a href={operator.signupUrl} rel="noopener noreferrer">
                  Demander l&apos;accès auprès de {operator.name}
                </a>
              </li>
            ))}
          </ul>
        </>
      )}

      <p style={{ marginTop: "2rem" }}>
        <Link href="/">Retour à l&apos;accueil</Link>
      </p>
    </main>
  );
}
