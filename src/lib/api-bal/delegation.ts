import "server-only";

import { randomUUID } from "node:crypto";
import { importPKCS8, SignJWT, type CryptoKey } from "jose";
import type { SessionUser } from "@/lib/auth/session";

// JWT de délégation vers mes-adresses-api : signé en Ed25519 par
// mes-donnees-geo, valable 5 minutes, pour une seule commune. L'API vérifie la
// signature (clé publique par kid) et que la BAL appartient à cette commune.
// Contrat partagé avec mes-adresses-api (apps/api/src/lib/utils/delegation.utils.ts).
const ISSUER = "mes-donnees-geo";
const AUDIENCE = "mes-adresses-api";
const TTL_SECONDS = 300;
const ALG = "EdDSA";

let cachedKey: { pem: string; key: Promise<CryptoKey> } | null = null;

function getSigningConfig(): { kid: string; key: Promise<CryptoKey> } {
  // Les retours à la ligne du PEM peuvent être échappés (\n) dans l'env
  const pem = process.env.MES_ADRESSES_DELEGATION_PRIVATE_KEY?.replace(
    /\\n/g,
    "\n",
  );
  const kid = process.env.MES_ADRESSES_DELEGATION_KEY_ID;
  if (!pem || !kid) {
    throw new Error(
      "Délégation mes-adresses-api non configurée (MES_ADRESSES_DELEGATION_PRIVATE_KEY, MES_ADRESSES_DELEGATION_KEY_ID).",
    );
  }
  if (cachedKey?.pem !== pem) {
    const key = importPKCS8(pem, ALG);
    // Une clé invalide ne reste pas en cache : l'erreur se reproduira
    key.catch(() => {
      if (cachedKey?.key === key) cachedKey = null;
    });
    cachedKey = { pem, key };
  }
  return { kid, key: cachedKey.key };
}

/**
 * Signe un JWT de délégation pour une commune. À n'appeler qu'après avoir
 * vérifié que la session a le plugin adresses sur cette commune. Un jeton par
 * requête, jamais mis en cache ni envoyé au navigateur.
 */
export async function signDelegationToken(
  session: SessionUser,
  codeCommune: string,
): Promise<string> {
  const { kid, key } = getSigningConfig();
  return new SignJWT({ email: session.email, commune: codeCommune })
    .setProtectedHeader({ alg: ALG, typ: "JWT", kid })
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setSubject(session.sub)
    .setIssuedAt()
    .setExpirationTime(`${TTL_SECONDS}s`)
    .setJti(randomUUID())
    .sign(await key);
}
