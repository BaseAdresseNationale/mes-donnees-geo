import type { Position } from "geojson";
import type { BdTopoTronconCandidate } from "../bd-topo";
import { metersBetween } from "./geometry";

// Les tronçons BD TOPO forment un graphe : ils se touchent par leurs extrémités.

// Nombre max d'extrémités testées par recherche de chemin (un Dijkstra chacune).
const MAX_TERMINALS = 10;

export interface Step {
  troncon: BdTopoTronconCandidate;
  /** Parcouru à l'envers de sa géométrie. */
  reversed: boolean;
}

function nodeKey(position: Position): string {
  return `${position[0].toFixed(6)},${position[1].toFixed(6)}`;
}

/** Nœuds de début et de fin d'un tronçon (identiques pour une boucle). */
export function endNodes(troncon: BdTopoTronconCandidate): [string, string] {
  const { coordinates } = troncon.path;
  return [
    nodeKey(coordinates[0]),
    nodeKey(coordinates[coordinates.length - 1]),
  ];
}

/** Tronçons par nœud ; une boucle compte deux fois au sien, elle y occupe deux bras. */
export function byNode(
  troncons: BdTopoTronconCandidate[],
): Map<string, BdTopoTronconCandidate[]> {
  const nodes = new Map<string, BdTopoTronconCandidate[]>();
  for (const troncon of troncons) {
    for (const node of endNodes(troncon)) {
      const incident = nodes.get(node);
      if (incident) incident.push(troncon);
      else nodes.set(node, [troncon]);
    }
  }
  return nodes;
}

export function connectedComponents(
  troncons: BdTopoTronconCandidate[],
): BdTopoTronconCandidate[][] {
  const nodes = byNode(troncons);
  const seen = new Set<BdTopoTronconCandidate>();
  const components: BdTopoTronconCandidate[][] = [];
  for (const start of troncons) {
    if (seen.has(start)) continue;
    seen.add(start);
    const component = [start];
    // `component` s'allonge pendant le parcours : elle sert aussi de file d'attente.
    for (const troncon of component) {
      for (const node of endNodes(troncon)) {
        for (const neighbour of nodes.get(node)!) {
          if (seen.has(neighbour)) continue;
          seen.add(neighbour);
          component.push(neighbour);
        }
      }
    }
    components.push(component);
  }
  return components;
}

function shortestPaths(
  nodes: Map<string, BdTopoTronconCandidate[]>,
  source: string,
  cost: (troncon: BdTopoTronconCandidate) => number,
): Map<string, { distance: number; via: Step | null; previous: string }> {
  const reached = new Map([
    [source, { distance: 0, via: null as Step | null, previous: source }],
  ]);
  const done = new Set<string>();
  // Dijkstra en O(V²) : les graphes par voie comptent quelques dizaines de nœuds.
  for (;;) {
    let current: string | null = null;
    for (const [node, { distance }] of reached) {
      if (
        !done.has(node) &&
        (current === null || distance < reached.get(current)!.distance)
      ) {
        current = node;
      }
    }
    if (current === null) return reached;
    done.add(current);
    const { distance } = reached.get(current)!;
    for (const troncon of nodes.get(current)!) {
      const [start, end] = endNodes(troncon);
      const reversed = start !== current;
      const other = reversed ? start : end;
      const next = distance + cost(troncon);
      if (next < (reached.get(other)?.distance ?? Infinity)) {
        reached.set(other, {
          distance: next,
          via: { troncon, reversed },
          previous: current,
        });
      }
    }
  }
}

// Extrémités libres de la composante, sinon (cycle) tous ses nœuds ; les plus éloignées du
// centre si elles sont trop nombreuses.
function pickTerminals(nodes: Map<string, BdTopoTronconCandidate[]>): string[] {
  const all = [...nodes.keys()];
  const free = all.filter((node) => nodes.get(node)!.length === 1);
  const terminals = free.length >= 2 ? free : all;
  if (terminals.length <= MAX_TERMINALS) return terminals;
  const positionOf = (node: string) => node.split(",").map(Number);
  const center = [0, 1].map(
    (axis) =>
      all.reduce((sum, node) => sum + positionOf(node)[axis], 0) / all.length,
  );
  return terminals
    .map((node) => ({
      node,
      distance: metersBetween(positionOf(node), center),
    }))
    .sort((a, b) => b.distance - a.distance)
    .slice(0, MAX_TERMINALS)
    .map(({ node }) => node);
}

/**
 * Meilleur enchaînement d'une composante connexe : parmi les plus courts chemins (au sens de
 * `cost`) entre deux de ses extrémités, celui dont le `score` est le plus élevé. Une
 * composante réduite à des boucles donne la meilleure d'entre elles.
 */
export function bestPath(
  component: BdTopoTronconCandidate[],
  cost: (troncon: BdTopoTronconCandidate) => number,
  score: (troncons: BdTopoTronconCandidate[]) => number,
): Step[] {
  const nodes = byNode(component);
  const terminals = pickTerminals(nodes);
  let best: Step[] = [];
  let bestScore = -Infinity;
  const consider = (steps: Step[]) => {
    const value = score(steps.map((step) => step.troncon));
    if (value > bestScore) {
      best = steps;
      bestScore = value;
    }
  };

  terminals.forEach((source, i) => {
    const reached = shortestPaths(nodes, source, cost);
    for (const target of terminals.slice(i + 1)) {
      const steps: Step[] = [];
      let hop = reached.get(target);
      while (hop?.via) {
        steps.unshift(hop.via);
        hop = reached.get(hop.previous);
      }
      if (steps.length > 0) consider(steps);
    }
  });
  if (best.length === 0) {
    component.forEach((troncon) => consider([{ troncon, reversed: false }]));
  }
  return best;
}

export function totalLength(troncons: BdTopoTronconCandidate[]): number {
  return troncons.reduce((sum, troncon) => sum + troncon.longueur, 0);
}

/**
 * Ordonne et oriente les tronçons d'une voie, sans en perdre aucun : morceau par morceau (le
 * plus long d'abord), le plus long enchaînement puis ses branches.
 */
export function orderTroncons(troncons: BdTopoTronconCandidate[]): Step[] {
  const queue = connectedComponents(troncons).sort(
    (a, b) => totalLength(b) - totalLength(a),
  );
  const steps: Step[] = [];
  while (queue.length > 0) {
    const component = queue.shift()!;
    const path = bestPath(component, (t) => t.longueur, totalLength);
    steps.push(...path);
    const placed = new Set(path.map((step) => step.troncon));
    queue.unshift(
      ...connectedComponents(component.filter((t) => !placed.has(t))),
    );
  }
  return steps;
}
