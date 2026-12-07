import "server-only";
import { cache } from "react";
import { notFound } from "next/navigation";
import { requireCommuneAccess } from "@/lib/auth/commune-access";
import { getServerBalClient } from "./bal-access";
import { findNumero, findToponyme, findVoie } from "./generated/sdk.gen";

// Identifiant au format ObjectId (24 caractères hexadécimaux)
const OBJECT_ID_RE = /^[0-9a-f]{24}$/i;

// Client authentifié de la BAL pour les composants serveur sous
// /{codeCommune}/adresses/{balId}. 404 si la session n'a pas adresses sur la
// commune de l'URL, si l'id est invalide ou si la BAL n'est pas de la commune.
// cache() : un seul calcul par requête, partagé entre le layout et la page.
// Le client n'est pas gardé plus longtemps (ni en session) : il porte le
// token de la BAL, qui ne doit pas sortir du serveur ni être partagé.
export const requireBalClient = cache(
  async (codeCommune: string, balId: string) => {
    const session = await requireCommuneAccess(codeCommune, "adresses");
    if (!OBJECT_ID_RE.test(balId)) notFound();

    const client = await getServerBalClient(session, codeCommune, balId);
    if (!client) notFound();

    return client;
  },
);

// Voie de la BAL pour les pages sous /voies/{voieId} (consultation, édition).
// 404 si la voie n'existe pas ou n'appartient pas à la BAL de l'URL : les
// lectures de l'API sont publiques, ce contrôle est donc fait ici.
export const requireBalVoie = cache(
  async (codeCommune: string, balId: string, voieId: string) => {
    const client = await requireBalClient(codeCommune, balId);
    if (!OBJECT_ID_RE.test(voieId)) notFound();

    const { data: voie, response } = await findVoie({
      client,
      path: { voieId },
    });
    if (response?.status === 404 || (voie && voie.balId !== balId)) notFound();
    if (!voie) {
      throw new Error(
        `Impossible de récupérer la voie ${voieId} (HTTP ${response?.status}).`,
      );
    }

    return voie;
  },
);

// Numéro de la BAL pour les pages sous /numeros/{numeroId}.
// 404 si le numéro n'existe pas ou n'appartient pas à la BAL de l'URL.
export const requireBalNumero = cache(
  async (codeCommune: string, balId: string, numeroId: string) => {
    const client = await requireBalClient(codeCommune, balId);
    if (!OBJECT_ID_RE.test(numeroId)) notFound();

    const { data: numero, response } = await findNumero({
      client,
      path: { numeroId },
    });
    if (response?.status === 404 || (numero && numero.balId !== balId)) {
      notFound();
    }
    if (!numero) {
      throw new Error(
        `Impossible de récupérer le numéro ${numeroId} (HTTP ${response?.status}).`,
      );
    }

    return numero;
  },
);

// Toponyme de la BAL pour les pages sous /toponymes/{toponymeId}.
// 404 si le toponyme n'existe pas ou n'appartient pas à la BAL de l'URL.
export const requireBalToponyme = cache(
  async (codeCommune: string, balId: string, toponymeId: string) => {
    const client = await requireBalClient(codeCommune, balId);
    if (!OBJECT_ID_RE.test(toponymeId)) notFound();

    const { data: toponyme, response } = await findToponyme({
      client,
      path: { toponymeId },
    });
    if (response?.status === 404 || (toponyme && toponyme.balId !== balId)) {
      notFound();
    }
    if (!toponyme) {
      throw new Error(
        `Impossible de récupérer le toponyme ${toponymeId} (HTTP ${response?.status}).`,
      );
    }

    return toponyme;
  },
);
