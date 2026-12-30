import type { LineString, Position } from "geojson";
import type { BdTopoTronconCandidate } from "../bd-topo";
import { distanceToLines, samplePositions } from "./geometry";
import { byNode, endNodes } from "./graph";
import {
  BRANCH_JUNCTION_MARGIN,
  BRANCH_LABEL_DISTANCE,
  BRANCH_MAX_LENGTH,
  BRANCH_MIN_LABELLED,
  BRANCH_TIE_LENGTH,
} from "./settings";

// La BD TOPO donne le nom d'une voie à ses dessertes (accès à une maison, bretelle vers la
// rue voisine…). Le cadastre, lui, n'écrit le nom que le long de la voie elle-même : une
// antenne courte que le libellé ne longe pas n'en fait pas partie.

interface Branch {
  /** Tronçons, de l'extrémité libre vers l'embranchement. */
  troncons: BdTopoTronconCandidate[];
  length: number;
  labelledRatio: number;
  labelledMeters: number;
  /** L'extrémité libre ne débouche sur aucun autre tronçon de la commune. */
  deadEnd: boolean;
}

// Antennes : suites de tronçons d'une extrémité libre jusqu'au premier embranchement.
function findBranches(
  troncons: BdTopoTronconCandidate[],
  labels: LineString[],
  networkNodes: Map<string, BdTopoTronconCandidate[]>,
): Branch[] {
  const nodes = byNode(troncons);
  const branches: Branch[] = [];
  for (const [free, incident] of nodes) {
    if (incident.length !== 1) continue;
    const path: BdTopoTronconCandidate[] = [];
    let node = free;
    let next: BdTopoTronconCandidate | undefined = incident[0];
    while (next) {
      const current: BdTopoTronconCandidate = next;
      path.push(current);
      const [start, end] = endNodes(current);
      node = node === start ? end : start;
      const around: BdTopoTronconCandidate[] = nodes.get(node)!;
      next =
        around.length === 2 ? around.find((t) => t !== current) : undefined;
    }
    if (nodes.get(node)!.length < 3) continue;

    const samples: Position[] = [];
    let fromJunction = 0;
    let cursor = node;
    for (const troncon of [...path].reverse()) {
      const forward = endNodes(troncon)[0] === cursor;
      const points = samplePositions(troncon.path);
      if (!forward) points.reverse();
      const step = troncon.longueur / Math.max(1, points.length - 1);
      points.forEach((point, i) => {
        if (fromJunction + i * step > BRANCH_JUNCTION_MARGIN) {
          samples.push(point);
        }
      });
      fromJunction += troncon.longueur;
      cursor = endNodes(troncon)[forward ? 1 : 0];
    }
    const labelled = samples.filter(
      (sample) => distanceToLines(sample, labels) <= BRANCH_LABEL_DISTANCE,
    ).length;
    const labelledRatio = samples.length === 0 ? 0 : labelled / samples.length;
    branches.push({
      troncons: path,
      length: fromJunction,
      labelledRatio,
      labelledMeters:
        labelledRatio * Math.max(0, fromJunction - BRANCH_JUNCTION_MARGIN),
      deadEnd: (networkNodes.get(free)?.length ?? 0) <= 1,
    });
  }
  return branches;
}

function compareBranches(a: Branch, b: Branch): number {
  const tier = (branch: Branch) =>
    Math.floor(branch.labelledMeters / BRANCH_TIE_LENGTH);
  return (
    tier(a) - tier(b) ||
    Number(b.deadEnd) - Number(a.deadEnd) ||
    a.length - b.length
  );
}

/**
 * Prépare le retrait des antennes courtes que les libellés cadastraux d'une voie ne longent
 * pas. À chaque embranchement, la moins bien longée part en premier (à égalité, un cul-de-sac
 * puis la plus courte) et deux bras restent toujours : la voie n'est ni coupée, ni raccourcie
 * quand ses libellés sont trop rares pour trancher.
 *
 * @param network Tous les tronçons de la commune, pour reconnaître les culs-de-sac.
 */
export function createBranchPruner(
  network: BdTopoTronconCandidate[],
): (
  troncons: BdTopoTronconCandidate[],
  labels: LineString[],
) => BdTopoTronconCandidate[] {
  const networkNodes = byNode(network);
  return (troncons, labels) => {
    const usable = labels.filter((label) => label.coordinates.length >= 2);
    if (usable.length === 0) return troncons;
    let kept = troncons;
    for (;;) {
      // Recalculé à chaque retrait : un embranchement peut disparaître, une antenne s'allonger.
      const [worst] = findBranches(kept, usable, networkNodes)
        .filter(
          (branch) =>
            branch.length <= BRANCH_MAX_LENGTH &&
            branch.labelledRatio < BRANCH_MIN_LABELLED,
        )
        .sort(compareBranches);
      if (!worst) return kept;
      const removed = new Set(worst.troncons);
      kept = kept.filter((troncon) => !removed.has(troncon));
    }
  };
}
