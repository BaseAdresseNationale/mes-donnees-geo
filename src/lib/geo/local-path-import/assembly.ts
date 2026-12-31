import type { LineString } from "geojson";
import { LocalPathSource } from "@/generated/prisma/browser";
import { isLocalNetworkTroncon, type BdTopoTronconCandidate } from "../bd-topo";
import { traceFromCadastre } from "./cadastre-tracing";
import { createYielder, LineIndex, sampleLine } from "./geometry";
import {
  coverage,
  matchByGeometry,
  matchFragments,
  TronconNetwork,
} from "./geometry-matching";
import { orderTroncons, type Step } from "./graph";
import {
  bdTopoNumero,
  matchByName,
  matchExplicitBdTopoNames,
} from "./name-matching";
import { analyzeName, prettifyBdTopoName } from "./names";
import {
  MAJOR_AXIS_MIN_LENGTH,
  MATCH_DISTANCE,
  UNCLASSIFIED_MAX_KNOWN,
} from "./settings";
import type {
  AssembledLocalPath,
  AssembledSegment,
  CadastralLabel,
  MajorAxisOverlap,
  TronconAssignment,
  Voie,
} from "./types";
import { buildVoies, isAnonymous, linesOf, splitDistinctVoies } from "./voies";

/**
 * Reconstitue les voies communales et chemins ruraux d'une commune.
 *
 * La liste des voies est établie une fois, à partir des libellés du plan cadastral ; chaque
 * étape leur attribue ensuite ce que les précédentes n'ont pas trouvé :
 *
 * 1. les tronçons BD TOPO qui portent leur nom ou leur numéro ;
 * 2. ceux qui longent leurs libellés restants (puis les simples fragments de libellé) ;
 * 3. ceux que la BD TOPO nomme "chemin rural" ou "voie communale", quitte à créer une voie
 *    absente du cadastre ;
 * 4. ceux qui longent les libellés anonymes ("Chemin rural" sans nom ni numéro) ;
 * 5. le tracé cadastral lui-même, là où aucun tronçon ne le longe mais où une voie OSM
 *    confirme l'existence du chemin.
 *
 * Les chemins que le cadastre nomme sans donner leur statut viennent en dernier : voir
 * `matchUnclassified`.
 */
export async function assembleLocalPaths(
  troncons: BdTopoTronconCandidate[],
  labels: CadastralLabel[],
  osmWays: LineString[],
): Promise<AssembledLocalPath[]> {
  const voies = buildVoies(labels.filter((label) => label.classement !== null));
  const network = new TronconNetwork(troncons);
  const assignWithNewVoies = (assignment: TronconAssignment) => {
    for (const voie of assignment.keys()) {
      if (!voies.includes(voie)) voies.push(voie);
    }
    network.assignAll(assignment);
  };

  network.assignAll(await matchByName(voies, troncons));
  await matchByGeometry(
    voies.filter((voie) => !isAnonymous(voie)),
    network,
  );
  assignWithNewVoies(
    matchFragments(
      labels.filter((label) => label.fragment),
      network,
    ),
  );
  assignWithNewVoies(matchExplicitBdTopoNames(voies, network.free));
  await matchByGeometry(voies.filter(isAnonymous), network);
  await traceFromCadastre(voies, osmWays);
  voies.push(
    ...(await matchUnclassified(
      buildVoies(labels.filter((label) => label.classement === null)),
      voies,
      troncons,
      network.free,
    )),
  );

  // Numéro absent du cadastre : celui de la BD TOPO, sauf s'il désigne déjà une autre voie.
  const isNumberTaken = (classement: Voie["classement"], numero: number) =>
    voies.some((v) => v.classement === classement && v.numero === numero);
  for (const voie of voies) {
    if (voie.numero !== null) continue;
    const numero = bdTopoNumero(voie);
    if (numero !== null && !isNumberTaken(voie.classement, numero)) {
      voie.numero = numero;
    }
  }

  const measureMajorAxis = createMajorAxisMeter(troncons);
  const tick = createYielder();
  const paths: AssembledLocalPath[] = [];
  for (const voie of voies.flatMap(splitDistinctVoies)) {
    await tick();
    if (voie.troncons.length === 0 && voie.traces.length === 0) continue;
    const segments = [
      ...orderTroncons(voie.troncons).map(toSegment),
      ...voie.traces,
    ];
    const lines = linesOf(voie.labels);
    paths.push({
      key: voie.key,
      numero: voie.numero,
      nom: voie.noms[0] ?? dominantName(voie.troncons),
      classement: voie.classement,
      segments,
      couverture:
        lines.length > 0
          ? coverage(
              lines,
              segments.map((segment) => segment.path),
            )
          : null,
      grandAxe: measureMajorAxis(voie),
    });
  }
  return paths;
}

/**
 * Chemins sans classement ("Chemin de la Brasque") : rien ne dit qu'ils sont à la commune, ils
 * ne prennent donc que des tronçons du réseau local laissés libres par les voies classées, sans
 * reprendre le tracé cadastral. Ceux qu'une voie classée longe déjà sont écartés.
 */
async function matchUnclassified(
  unclassified: Voie[],
  classified: Voie[],
  troncons: BdTopoTronconCandidate[],
  free: BdTopoTronconCandidate[],
): Promise<Voie[]> {
  const known = classified.flatMap((voie) => [
    ...voie.troncons.map((troncon) => troncon.path),
    ...voie.traces.map((trace) => trace.path),
  ]);
  const voies = unclassified.filter(
    (voie) =>
      !isAnonymous(voie) &&
      coverage(linesOf(voie.labels), known) <= UNCLASSIFIED_MAX_KNOWN,
  );
  const candidates = free.filter(isLocalNetworkTroncon);
  const network = new TronconNetwork(candidates);
  network.assignAll(await matchByName(voies, troncons, candidates));
  await matchByGeometry(voies, network);
  return voies;
}

function toSegment({ troncon, reversed }: Step): AssembledSegment {
  const { coordinates } = troncon.path;
  return {
    path: {
      type: "LineString",
      coordinates: reversed ? [...coordinates].reverse() : coordinates,
    },
    source: LocalPathSource.BD_TOPO,
    sourceRef: troncon.cleabs,
    type: troncon.suggestedType,
    revetement: troncon.suggestedRevetement,
    largeurMoyenne: troncon.suggestedLargeurMoyenne,
  };
}

/** Nom BD TOPO le plus présent, en longueur, hors codes "VC n". */
function dominantName(troncons: BdTopoTronconCandidate[]): string | null {
  const lengths = new Map<string, number>();
  for (const { names = [], longueur } of troncons) {
    const name = names.find((n) => analyzeName(n).words.length > 0);
    if (name) lengths.set(name, (lengths.get(name) ?? 0) + longueur);
  }
  const [dominant] = [...lengths].sort((a, b) => b[1] - a[1]);
  return dominant ? prettifyBdTopoName(dominant[0]) : null;
}

/**
 * Une voie communale ou un chemin rural n'est pas censé suivre une départementale : le
 * cadastre ou la BD TOPO retarde sur un reclassement. La voie est gardée, mais signalée.
 */
function createMajorAxisMeter(
  troncons: BdTopoTronconCandidate[],
): (voie: Voie) => MajorAxisOverlap | null {
  const byPath = new Map(
    troncons
      .filter((troncon) => !isLocalNetworkTroncon(troncon))
      .map((troncon) => [troncon.path, troncon]),
  );
  const index = new LineIndex([...byPath.keys()]);

  return (voie) => {
    let longueur = 0;
    const numeros = new Set<string>();
    const note = (troncon: BdTopoTronconCandidate) => {
      if (troncon.numeroRoute) numeros.add(troncon.numeroRoute);
    };
    for (const troncon of voie.troncons) {
      if (isLocalNetworkTroncon(troncon)) continue;
      longueur += troncon.longueur;
      note(troncon);
    }
    for (const { path } of voie.traces) {
      const sampled = sampleLine(path);
      for (const sample of sampled?.samples ?? []) {
        const near = index.linesWithin(sample, MATCH_DISTANCE);
        if (near.size === 0) continue;
        longueur += sampled!.step;
        near.forEach((line) => note(byPath.get(line)!));
      }
    }
    return longueur >= MAJOR_AXIS_MIN_LENGTH
      ? { numeros: [...numeros].sort(), longueur }
      : null;
  };
}
