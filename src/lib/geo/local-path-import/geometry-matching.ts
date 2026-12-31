import type { LineString } from "geojson";
import { LocalPathClassement } from "@/generated/prisma/browser";
import type { BdTopoTronconCandidate } from "../bd-topo";
import {
  createYielder,
  LineIndex,
  sampleLine,
  samplePositions,
  sliceLine,
} from "./geometry";
import {
  bestPath,
  byNode,
  connectedComponents,
  endNodes,
  totalLength,
  type Step,
} from "./graph";
import {
  BRIDGE_MIN_INSIDE,
  COMPLETE_MIN_COVERAGE,
  COVERED_DISTANCE,
  FRAGMENT_MIN_COVERAGE,
  MATCH_DISTANCE,
  MIN_TRACE_LENGTH,
  OUTSIDE_COST_FACTOR,
  PARTIAL_MIN_LENGTH,
  SAMPLE_STEP,
  TRACE_MIN_INSIDE,
  TRONCON_MIN_INSIDE,
} from "./settings";
import type { CadastralLabel, TronconAssignment, Voie } from "./types";
import { createVoie, linesOf } from "./voies";

// Natures BD TOPO pouvant être un chemin rural lorsque seul un fragment de libellé les désigne.
const FRAGMENT_TRONCON_NATURES = new Set([
  "Chemin",
  "Sentier",
  "Route empierrée",
]);

/** Tronçons de la commune, avec ceux qui ne sont encore attribués à aucune voie. */
export class TronconNetwork {
  private readonly index: LineIndex;
  private readonly freeByPath: Map<LineString, BdTopoTronconCandidate>;

  constructor(troncons: BdTopoTronconCandidate[]) {
    this.index = new LineIndex(troncons.map((troncon) => troncon.path));
    this.freeByPath = new Map(
      troncons.map((troncon) => [troncon.path, troncon]),
    );
  }

  get free(): BdTopoTronconCandidate[] {
    return [...this.freeByPath.values()];
  }

  assign(voie: Voie, troncons: BdTopoTronconCandidate[]): void {
    voie.troncons.push(...troncons);
    troncons.forEach((troncon) => this.freeByPath.delete(troncon.path));
  }

  assignAll(assignment: TronconAssignment): void {
    assignment.forEach((troncons, voie) => this.assign(voie, troncons));
  }

  /**
   * Tronçons libres qui longent des lignes, avec les indices des échantillons de ces lignes
   * que chacun couvre.
   */
  freeAlong(lines: LineString[]): {
    covered: Map<BdTopoTronconCandidate, Set<number>>;
    sampleCount: number;
  } {
    const samples = lines.flatMap(samplePositions);
    const covered = new Map<BdTopoTronconCandidate, Set<number>>();
    samples.forEach((sample, i) => {
      for (const path of this.index.linesWithin(sample, MATCH_DISTANCE)) {
        const troncon = this.freeByPath.get(path);
        if (!troncon) continue;
        const indices = covered.get(troncon);
        if (indices) indices.add(i);
        else covered.set(troncon, new Set([i]));
      }
    });
    return { covered, sampleCount: samples.length };
  }
}

/** Position d'un tronçon par rapport au couloir des libellés d'une voie. */
interface Alignment {
  /** Part du tronçon dans le couloir. */
  inside: number;
  /** Longueur (m) hors couloir à chaque bout, dans le sens de la géométrie. */
  outsideStart: number;
  outsideEnd: number;
  /** Indices des échantillons de libellé que le tronçon longe. */
  covered: Set<number>;
}

function align(
  troncon: BdTopoTronconCandidate,
  corridor: LineIndex,
  covered: Set<number>,
): Alignment {
  const flags = samplePositions(troncon.path).map((sample) =>
    corridor.isWithin(sample, MATCH_DISTANCE),
  );
  const perInterval = troncon.longueur / Math.max(1, flags.length - 1);
  return {
    inside: flags.filter(Boolean).length / Math.max(1, flags.length),
    outsideStart: flags.indexOf(true) * perInterval,
    outsideEnd: (flags.length - 1 - flags.lastIndexOf(true)) * perInterval,
    covered,
  };
}

interface GeometryMatch {
  troncons: BdTopoTronconCandidate[];
  /** Les portions sont couvertes en quasi-totalité. */
  complete: boolean;
}

/**
 * Cale des portions de libellés sur la BD TOPO : dans chaque ensemble connexe de tronçons
 * libres qui les longent, l'enchaînement qui les couvre le mieux, s'il est assez fidèle.
 */
function matchPortions(
  portions: LineString[],
  network: TronconNetwork,
  minLength: number,
): GeometryMatch | null {
  const corridor = new LineIndex(portions);
  const { covered, sampleCount } = network.freeAlong(portions);
  const alignments = new Map<BdTopoTronconCandidate, Alignment>();
  const bridges = new Map<BdTopoTronconCandidate, Alignment>();
  for (const [troncon, indices] of covered) {
    const alignment = align(troncon, corridor, indices);
    if (alignment.inside >= TRONCON_MIN_INSIDE) {
      alignments.set(troncon, alignment);
    } else if (alignment.inside >= BRIDGE_MIN_INSIDE) {
      bridges.set(troncon, alignment);
    }
  }
  const candidateNodes = byNode([...alignments.keys()]);
  for (const [troncon, alignment] of bridges) {
    if (endNodes(troncon).every((node) => candidateNodes.has(node))) {
      alignments.set(troncon, alignment);
    }
  }

  const alignmentOf = (t: BdTopoTronconCandidate) => alignments.get(t)!;
  const insideLength = (path: BdTopoTronconCandidate[]) =>
    path.reduce((sum, t) => sum + t.longueur * alignmentOf(t).inside, 0);
  const coveredCount = (path: BdTopoTronconCandidate[]) =>
    new Set(path.flatMap((t) => [...alignmentOf(t).covered])).size;
  const cost = (t: BdTopoTronconCandidate) =>
    t.longueur * (1 + OUTSIDE_COST_FACTOR * (1 - alignmentOf(t).inside));
  const score = (path: BdTopoTronconCandidate[]) =>
    coveredCount(path) - (totalLength(path) - insideLength(path)) / SAMPLE_STEP;
  // Dépassement toléré aux deux bouts : le libellé ne couvre souvent qu'une partie du
  // tronçon qui le porte, et un tronçon ne se coupe pas.
  const overshoot = (first: Step, last: Step) => {
    const start = alignmentOf(first.troncon);
    const end = alignmentOf(last.troncon);
    return (
      (first.reversed ? start.outsideEnd : start.outsideStart) +
      (last.reversed ? end.outsideStart : end.outsideEnd)
    );
  };

  const matchComponent = (
    component: BdTopoTronconCandidate[],
  ): BdTopoTronconCandidate[] => {
    const steps = bestPath(component, cost, score);
    const path = steps.map((step) => step.troncon);
    const length = totalLength(path);
    if (length < MIN_TRACE_LENGTH) return [];
    const inside =
      insideLength(path) + overshoot(steps[0], steps[steps.length - 1]);
    if (inside / length >= TRACE_MIN_INSIDE) return path;
    // Un pont trop mal aligné ne doit pas faire perdre les morceaux qu'il relie.
    const withoutBridges = component.filter((t) => !bridges.has(t));
    return withoutBridges.length < component.length
      ? connectedComponents(withoutBridges).flatMap(matchComponent)
      : [];
  };
  const matched = connectedComponents([...alignments.keys()]).flatMap(
    matchComponent,
  );
  const complete = coveredCount(matched) / sampleCount >= COMPLETE_MIN_COVERAGE;
  return complete || insideLength(matched) >= minLength
    ? { troncons: matched, complete }
    : null;
}

/** Part (0..1) des lignes longée par d'autres lignes. */
export function coverage(lines: LineString[], by: LineString[]): number {
  const samples = lines.flatMap(samplePositions);
  if (samples.length === 0) return 0;
  const index = new LineIndex(by);
  return (
    samples.filter((sample) => index.isWithin(sample, COVERED_DISTANCE))
      .length / samples.length
  );
}

/** Portions d'une ligne qu'aucun tronçon ne longe encore. */
function uncoveredPortions(
  line: LineString,
  troncons: BdTopoTronconCandidate[],
): LineString[] {
  if (troncons.length === 0) return [line];
  const sampled = sampleLine(line);
  if (!sampled) return [];
  const { samples, step, cumulative } = sampled;
  const index = new LineIndex(troncons.map((troncon) => troncon.path));
  const portions: LineString[] = [];
  let start = -1;
  for (let i = 0; i <= samples.length; i++) {
    const uncovered =
      i < samples.length && !index.isWithin(samples[i], COVERED_DISTANCE);
    if (uncovered && start === -1) start = i;
    if (uncovered || start === -1) continue;
    if ((i - 1 - start) * step >= MIN_TRACE_LENGTH) {
      portions.push({
        type: "LineString",
        coordinates: sliceLine(line, cumulative, start * step, (i - 1) * step),
      });
    }
    start = -1;
  }
  return portions;
}

/**
 * Attribue à chaque voie les tronçons libres qui longent les portions de ses libellés
 * qu'aucun de ses tronçons ne longe encore. Les voies entièrement calées se servent d'abord, pour qu'un calage
 * partiel ne les prive pas de leurs tronçons.
 */
export async function matchByGeometry(
  voies: Voie[],
  network: TronconNetwork,
): Promise<void> {
  const tick = createYielder();
  let pending = voies.map((voie) => ({
    voie,
    portions: linesOf(voie.labels).flatMap((line) =>
      uncoveredPortions(line, voie.troncons),
    ),
  }));
  for (const allowPartial of [false, true]) {
    const failed: typeof pending = [];
    for (const entry of pending) {
      await tick();
      const match = matchPortions(
        entry.portions,
        network,
        entry.voie.troncons.length > 0 ? MIN_TRACE_LENGTH : PARTIAL_MIN_LENGTH,
      );
      if (match && (match.complete || allowPartial)) {
        network.assign(entry.voie, match.troncons);
      } else {
        failed.push(entry);
      }
    }
    pending = failed;
  }
}

/**
 * Chemins désignés par un simple fragment ("Chemin" ou "rural" seul), sans nom ni numéro : les
 * ensembles connexes de tronçons libres de nature chemin ou sentier que recouvre un fragment.
 */
export function matchFragments(
  fragments: CadastralLabel[],
  network: TronconNetwork,
): TronconAssignment {
  const selected = new Set<BdTopoTronconCandidate>();
  for (const { path } of fragments) {
    const { covered, sampleCount } = network.freeAlong([path]);
    for (const [troncon, indices] of covered) {
      if (
        FRAGMENT_TRONCON_NATURES.has(troncon.nature) &&
        indices.size / sampleCount >= FRAGMENT_MIN_COVERAGE
      ) {
        selected.add(troncon);
      }
    }
  }
  return new Map(
    connectedComponents([...selected])
      .filter((component) => totalLength(component) >= MIN_TRACE_LENGTH)
      .map((component) => [
        createVoie(
          {
            classement: LocalPathClassement.CHEMIN_RURAL,
            numero: null,
            nom: null,
          },
          `fragment:${component[0].cleabs}`,
        ),
        component,
      ]),
  );
}
