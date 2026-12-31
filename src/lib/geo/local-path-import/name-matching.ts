import { LocalPathClassement } from "@/generated/prisma/browser";
import { isLocalNetworkTroncon, type BdTopoTronconCandidate } from "../bd-topo";
import { createBranchPruner } from "./branches";
import { createYielder } from "./geometry";
import { connectedComponents, totalLength } from "./graph";
import { classifyBdTopoName, parseLocalPathLabel } from "./labels";
import {
  analyzeName,
  nameSimilarity,
  prettifyBdTopoName,
  type NameInfo,
} from "./names";
import {
  HOMONYM_MAX_DISTANCE,
  NAME_MATCH_MIN,
  NAME_TIE_MARGIN,
} from "./settings";
import type { TronconAssignment, Voie } from "./types";
import {
  createVoie,
  distanceToLabels,
  isSameVoie,
  linesOf,
  nearestVoie,
  type VoieIdentity,
} from "./voies";

// À noms égaux, le tronçon qui se dit "rural" va au chemin rural, puis à la voie de même type
// ("Route de X" plutôt que "Chemin de X").
const RURAL_BONUS = 0.05;
const TYPE_BONUS = 0.03;
// Même numéro de voie communale : l'emporte sur toute ressemblance de nom.
const NUMERO_SCORE = 2;

/** Score d'une voie pour un tronçon portant `names` ; 0 si rien ne les rapproche. */
function scoreNames(
  voie: Voie,
  voieNames: NameInfo[],
  names: NameInfo[],
): number {
  const isVc = voie.classement === LocalPathClassement.VOIE_COMMUNALE;
  // Un tronçon "chemin rural" n'est pas une voie communale, et inversement ; un tronçon
  // d'une autre VC non plus. Un seul de ses noms suffit à l'exclure.
  const excluded = names.some(({ rural, vcNumero }) =>
    isVc
      ? rural || (vcNumero !== null && vcNumero !== voie.numero)
      : vcNumero !== null,
  );
  if (excluded) return 0;
  if (names.some(({ vcNumero }) => vcNumero !== null)) return NUMERO_SCORE;

  let best = 0;
  for (const name of names) {
    // Un chemin rural n'est pas porté par une "Route de X" qui ne dit pas "rural".
    if (!isVc && !name.rural && name.types.has("route")) continue;
    for (const voieName of voieNames) {
      const similarity = nameSimilarity(voieName, name);
      if (similarity < NAME_MATCH_MIN) continue;
      const sameType = [...voieName.types].some((type) => name.types.has(type));
      best = Math.max(
        best,
        similarity +
          (!isVc && name.rural ? RURAL_BONUS : 0) +
          (sameType ? TYPE_BONUS : 0),
      );
    }
  }
  return best;
}

/**
 * Tronçons du réseau local portant le nom ou le numéro de chaque voie. Un tronçon va à la
 * seule voie qui lui ressemble le plus ; entre homonymes (VC 15 et VC 252 toutes deux "Route
 * de Bieully"), à celle dont les libellés sont les plus proches.
 */
export async function findTronconsByName(
  voies: Voie[],
  troncons: BdTopoTronconCandidate[],
): Promise<TronconAssignment> {
  const tick = createYielder();
  const prepared = voies.map((voie) => ({
    voie,
    names: voie.noms.map(analyzeName),
  }));

  // Des centaines de tronçons portent les mêmes noms : un seul calcul par jeu de noms.
  const cache = new Map<string, Voie[]>();
  const bestVoies = (rawNames: string[]): Voie[] => {
    const cacheKey = rawNames.join("\n");
    let best = cache.get(cacheKey);
    if (!best) {
      const names = rawNames.map(analyzeName);
      const scored = prepared
        .map(({ voie, names: voieNames }) => ({
          voie,
          score: scoreNames(voie, voieNames, names),
        }))
        .filter(({ score }) => score > 0);
      const top = Math.max(...scored.map(({ score }) => score));
      best = scored
        .filter(({ score }) => score >= top - NAME_TIE_MARGIN)
        .map(({ voie }) => voie);
      cache.set(cacheKey, best);
    }
    return best;
  };

  const matches: TronconAssignment = new Map();
  for (const troncon of troncons) {
    await tick();
    if (!troncon.names?.length || !isLocalNetworkTroncon(troncon)) continue;
    const voie = nearestVoie(troncon.path, bestVoies(troncon.names));
    if (voie) matches.set(voie, [...(matches.get(voie) ?? []), troncon]);
  }
  return matches;
}

/**
 * Tronçons portant le nom de chaque voie, sans ses dessertes ni les morceaux homonymes d'un
 * autre hameau, qu'aucun libellé de la voie n'approche.
 *
 * @param candidates Tronçons attribuables, parmi tous ceux de la commune (`troncons`).
 */
export async function matchByName(
  voies: Voie[],
  troncons: BdTopoTronconCandidate[],
  candidates = troncons,
): Promise<TronconAssignment> {
  const pruneBranches = createBranchPruner(troncons);
  const matches = await findTronconsByName(voies, candidates);
  return new Map(
    [...matches].map(([voie, matched]) => [
      voie,
      connectedComponents(pruneBranches(matched, linesOf(voie.labels)))
        .filter((component) =>
          component.some(
            ({ path }) => distanceToLabels(path, voie) <= HOMONYM_MAX_DISTANCE,
          ),
        )
        .flat(),
    ]),
  );
}

// Classement, numéro et nom qu'un tronçon tient de ses noms BD TOPO, s'ils le désignent
// explicitement comme chemin rural ou voie communale (et pas les deux à la fois).
function identityFromNames(
  troncon: BdTopoTronconCandidate,
): VoieIdentity | null {
  const names = (troncon.names ?? []).map(prettifyBdTopoName);
  const explicit = names.filter((name) => classifyBdTopoName(name) !== null);
  const classements = new Set(explicit.map(classifyBdTopoName));
  const [classement] = classements;
  if (classements.size !== 1 || !classement) return null;

  const parsed = explicit.map((name) =>
    parseLocalPathLabel([name], classement),
  );
  const numero = parsed.find((p) => p.numero !== null)?.numero ?? null;
  // "VC 218" ne porte que le numéro : le nom est celui de la BAN ("Route de Serravaz").
  const nom =
    parsed.find((p) => p.nom !== null)?.nom ??
    names.find(
      (name) => !explicit.includes(name) && analyzeName(name).words.length > 0,
    ) ??
    null;
  return numero === null && nom === null ? null : { classement, numero, nom };
}

/** Numéro que la BD TOPO donne à une voie, s'il est porté par la majeure partie du tracé. */
export function bdTopoNumero({ classement, troncons }: Voie): number | null {
  const lengths = new Map<number, number>();
  for (const troncon of troncons) {
    const identity = identityFromNames(troncon);
    if (!identity || identity.classement !== classement) continue;
    if (identity.numero === null) continue;
    lengths.set(
      identity.numero,
      (lengths.get(identity.numero) ?? 0) + troncon.longueur,
    );
  }
  const total = totalLength(troncons);
  const main = [...lengths].find(([, length]) => length > total / 2);
  return main?.[0] ?? null;
}

/**
 * Tronçons libres que la BD TOPO nomme explicitement "chemin rural" ou "voie communale". Ils
 * vont à la voie correspondante si elle n'a encore aucun tronçon, ou à une voie nouvelle,
 * absente du cadastre. Si elle en a déjà, ce sont des tronçons que l'appariement par le nom
 * a écartés (dessertes, homonymes) : ils le restent.
 */
export function matchExplicitBdTopoNames(
  voies: Voie[],
  freeTroncons: BdTopoTronconCandidate[],
): TronconAssignment {
  const matches: TronconAssignment = new Map();
  const created: Voie[] = [];
  const identified = freeTroncons
    .filter(isLocalNetworkTroncon)
    .flatMap((troncon) => {
      const identity = identityFromNames(troncon);
      return identity ? [{ troncon, identity }] : [];
    })
    // Les numérotés d'abord : un tronçon sans numéro peut ensuite rejoindre leur voie.
    .sort(
      (a, b) =>
        Number(a.identity.numero === null) - Number(b.identity.numero === null),
    );
  for (const { troncon, identity } of identified) {
    const same = [...voies, ...created].filter((voie) =>
      isSameVoie(voie, identity),
    );
    if (same.some((voie) => voie.troncons.length > 0)) continue;
    let [voie] = same;
    if (!voie) {
      voie = createVoie(identity);
      created.push(voie);
    } else if (voie.noms.length === 0 && identity.nom) {
      voie.noms.push(identity.nom);
    }
    matches.set(voie, [...(matches.get(voie) ?? []), troncon]);
  }
  return matches;
}
