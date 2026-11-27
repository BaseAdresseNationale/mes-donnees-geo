import type { Map as MapLibreMap, MapSourceDataEvent } from "maplibre-gl";
import type { Position } from "geojson";
import {
  BD_TOPO_SNAP_METERS,
  BD_TOPO_SNAP_SOURCE_ID,
  BD_TOPO_SNAP_SOURCE_LAYER,
} from "./bd-topo-snap";

// Mêmes constantes de conversion que `metersBetween` (useLocalPathDrawer).
const METERS_PER_DEGREE_LAT = 110540;
const METERS_PER_DEGREE_LNG_AT_EQUATOR = 111320;

// Deux sommets plus proches que ça sont le même nœud du graphe (les tuiles
// voisines quantifient les mêmes sommets à quelques centimètres près).
const NODE_MERGE_METERS = 0.5;
// Une extrémité libre (souvent une coupure de tuile) aussi proche d'un autre
// tronçon y est raccordée.
const DANGLING_LINK_METERS = 1;
// Distance max entre un point cliqué et le filaire pour l'y raccrocher.
const LOCATE_TOLERANCE_METERS = BD_TOPO_SNAP_METERS + 1;
// Au-delà de ce détour, l'utilisateur voulait sans doute couper en ligne
// droite (ex. deux routes parallèles) : on ne suit pas le filaire.
const MAX_DETOUR_RATIO = 3;
const MIN_DETOUR_ALLOWANCE_METERS = 300;
const ROUTE_CACHE_SIZE = 200;

interface Edge {
  to: number;
  length: number;
  cleabs: string;
}

interface GraphSegment {
  u: number;
  v: number;
  cleabs: string;
}

interface Graph {
  kx: number;
  xs: number[];
  ys: number[];
  coords: Position[];
  adjacency: Edge[][];
  segments: GraphSegment[];
}

export interface BdTopoRoute {
  // Du point de départ au point d'arrivée inclus.
  coordinates: Position[];
  cleabs: string[];
}

export interface BdTopoRouter {
  route: (from: Position, to: Position) => BdTopoRoute | null;
  dispose: () => void;
}

function projectOnSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): { t: number; distance: number } {
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSq = dx * dx + dy * dy;
  const t =
    lengthSq === 0
      ? 0
      : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSq));
  return { t, distance: Math.hypot(ax + t * dx - px, ay + t * dy - py) };
}

function buildGraph(map: MapLibreMap): Graph | null {
  if (!map.getSource(BD_TOPO_SNAP_SOURCE_ID)) return null;
  const features = map.querySourceFeatures(BD_TOPO_SNAP_SOURCE_ID, {
    sourceLayer: BD_TOPO_SNAP_SOURCE_LAYER,
  });
  if (features.length === 0) return null;

  const kx =
    METERS_PER_DEGREE_LNG_AT_EQUATOR *
    Math.cos((map.getCenter().lat * Math.PI) / 180);
  const graph: Graph = {
    kx,
    xs: [],
    ys: [],
    coords: [],
    adjacency: [],
    segments: [],
  };
  const grid = new Map<string, number[]>();
  const edgeKeys = new Set<string>();

  const nodeAt = (coord: Position): number => {
    const x = coord[0] * kx;
    const y = coord[1] * METERS_PER_DEGREE_LAT;
    const cx = Math.floor(x / NODE_MERGE_METERS);
    const cy = Math.floor(y / NODE_MERGE_METERS);
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        for (const id of grid.get(`${cx + i},${cy + j}`) ?? []) {
          if (
            Math.hypot(graph.xs[id] - x, graph.ys[id] - y) <= NODE_MERGE_METERS
          ) {
            return id;
          }
        }
      }
    }
    const id = graph.xs.length;
    graph.xs.push(x);
    graph.ys.push(y);
    graph.coords.push([coord[0], coord[1]]);
    graph.adjacency.push([]);
    const cell = `${cx},${cy}`;
    grid.set(cell, [...(grid.get(cell) ?? []), id]);
    return id;
  };

  const addEdge = (u: number, v: number, cleabs: string) => {
    if (u === v) return;
    const key = u < v ? `${u}-${v}` : `${v}-${u}`;
    if (edgeKeys.has(key)) return;
    edgeKeys.add(key);
    const length = Math.hypot(
      graph.xs[u] - graph.xs[v],
      graph.ys[u] - graph.ys[v],
    );
    graph.adjacency[u].push({ to: v, length, cleabs });
    graph.adjacency[v].push({ to: u, length, cleabs });
    graph.segments.push({ u, v, cleabs });
  };

  for (const feature of features) {
    const cleabs = feature.properties?.cleabs;
    if (typeof cleabs !== "string") continue;
    const geometry = feature.geometry;
    const lines =
      geometry.type === "LineString"
        ? [geometry.coordinates]
        : geometry.type === "MultiLineString"
          ? geometry.coordinates
          : [];
    for (const line of lines) {
      let prev = nodeAt(line[0]);
      for (let i = 1; i < line.length; i++) {
        const cur = nodeAt(line[i]);
        addEdge(prev, cur, cleabs);
        prev = cur;
      }
    }
  }

  // Les tuiles découpent les tronçons : une extrémité libre posée sur le
  // morceau d'une tuile voisine y est reliée, sinon le réseau serait coupé à
  // chaque bord de tuile.
  const baseSegments = [...graph.segments];
  for (let n = 0; n < graph.adjacency.length; n++) {
    if (graph.adjacency[n].length !== 1) continue;
    const x = graph.xs[n];
    const y = graph.ys[n];
    for (const seg of baseSegments) {
      if (seg.u === n || seg.v === n) continue;
      const { distance } = projectOnSegment(
        x,
        y,
        graph.xs[seg.u],
        graph.ys[seg.u],
        graph.xs[seg.v],
        graph.ys[seg.v],
      );
      if (distance > DANGLING_LINK_METERS) continue;
      addEdge(n, seg.u, seg.cleabs);
      addEdge(n, seg.v, seg.cleabs);
      break;
    }
  }

  return graph;
}

function locate(
  graph: Graph,
  coord: Position,
): { segment: GraphSegment; t: number } | null {
  const x = coord[0] * graph.kx;
  const y = coord[1] * METERS_PER_DEGREE_LAT;
  let best: { segment: GraphSegment; t: number } | null = null;
  let bestDistance = LOCATE_TOLERANCE_METERS;
  for (const segment of graph.segments) {
    const { t, distance } = projectOnSegment(
      x,
      y,
      graph.xs[segment.u],
      graph.ys[segment.u],
      graph.xs[segment.v],
      graph.ys[segment.v],
    );
    if (distance <= bestDistance) {
      bestDistance = distance;
      best = { segment, t };
    }
  }
  return best;
}

// Tas binaire minimal (Dijkstra).
class MinHeap {
  private items: { node: number; priority: number }[] = [];

  get size() {
    return this.items.length;
  }

  push(node: number, priority: number) {
    const items = this.items;
    items.push({ node, priority });
    let i = items.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (items[parent].priority <= items[i].priority) break;
      [items[parent], items[i]] = [items[i], items[parent]];
      i = parent;
    }
  }

  pop(): { node: number; priority: number } {
    const items = this.items;
    const top = items[0];
    const last = items.pop()!;
    if (items.length > 0) {
      items[0] = last;
      let i = 0;
      for (;;) {
        const left = 2 * i + 1;
        const right = left + 1;
        let smallest = i;
        if (
          left < items.length &&
          items[left].priority < items[smallest].priority
        ) {
          smallest = left;
        }
        if (
          right < items.length &&
          items[right].priority < items[smallest].priority
        ) {
          smallest = right;
        }
        if (smallest === i) break;
        [items[smallest], items[i]] = [items[i], items[smallest]];
        i = smallest;
      }
    }
    return top;
  }
}

function computeRoute(
  graph: Graph,
  from: Position,
  to: Position,
): BdTopoRoute | null {
  const straight = Math.hypot(
    (to[0] - from[0]) * graph.kx,
    (to[1] - from[1]) * METERS_PER_DEGREE_LAT,
  );
  if (straight <= NODE_MERGE_METERS) return null;
  const start = locate(graph, from);
  const end = locate(graph, to);
  if (!start || !end) return null;
  // Même portion de tronçon : la ligne droite suit déjà le filaire.
  if (start.segment === end.segment) return null;

  // Nœuds virtuels pour les points cliqués, raccordés aux extrémités de la
  // portion de tronçon sur laquelle ils sont posés.
  const source = graph.xs.length;
  const target = source + 1;
  const segmentLength = (s: GraphSegment) =>
    Math.hypot(graph.xs[s.u] - graph.xs[s.v], graph.ys[s.u] - graph.ys[s.v]);
  const startLength = segmentLength(start.segment);
  const endLength = segmentLength(end.segment);
  const extra = new Map<number, Edge[]>();
  const addExtra = (from: number, edge: Edge) =>
    extra.set(from, [...(extra.get(from) ?? []), edge]);
  addExtra(source, {
    to: start.segment.u,
    length: start.t * startLength,
    cleabs: start.segment.cleabs,
  });
  addExtra(source, {
    to: start.segment.v,
    length: (1 - start.t) * startLength,
    cleabs: start.segment.cleabs,
  });
  addExtra(end.segment.u, {
    to: target,
    length: end.t * endLength,
    cleabs: end.segment.cleabs,
  });
  addExtra(end.segment.v, {
    to: target,
    length: (1 - end.t) * endLength,
    cleabs: end.segment.cleabs,
  });

  const maxLength = Math.max(
    straight * MAX_DETOUR_RATIO,
    straight + MIN_DETOUR_ALLOWANCE_METERS,
  );
  const distances = new Map<number, number>([[source, 0]]);
  const previous = new Map<number, { node: number; edge: Edge }>();
  const heap = new MinHeap();
  heap.push(source, 0);
  let found = false;
  while (heap.size > 0) {
    const { node, priority } = heap.pop();
    if (priority > maxLength) break;
    if (priority > (distances.get(node) ?? Infinity)) continue;
    if (node === target) {
      found = true;
      break;
    }
    const edges =
      node < source
        ? [...graph.adjacency[node], ...(extra.get(node) ?? [])]
        : (extra.get(node) ?? []);
    for (const edge of edges) {
      const distance = priority + edge.length;
      if (distance < (distances.get(edge.to) ?? Infinity)) {
        distances.set(edge.to, distance);
        previous.set(edge.to, { node, edge });
        heap.push(edge.to, distance);
      }
    }
  }
  if (!found) return null;

  const coordinates: Position[] = [to];
  const cleabs = new Set<string>();
  let node = target;
  while (node !== source) {
    const step = previous.get(node)!;
    // Une portion de longueur nulle (clic pile sur un nœud) ne parcourt pas
    // réellement le tronçon voisin.
    if (step.edge.length > NODE_MERGE_METERS) cleabs.add(step.edge.cleabs);
    node = step.node;
    coordinates.push(node === source ? from : graph.coords[node]);
  }
  coordinates.reverse();
  const deduped = coordinates.filter(
    (c, i) =>
      i === 0 ||
      c[0] !== coordinates[i - 1][0] ||
      c[1] !== coordinates[i - 1][1],
  );
  return { coordinates: deduped, cleabs: [...cleabs] };
}

/**
 * Calcule des itinéraires sur le filaire BD TOPO (tuiles déjà chargées). Le
 * graphe est reconstruit paresseusement après chaque chargement de tuile.
 */
export function createBdTopoRouter(map: MapLibreMap): BdTopoRouter {
  let graph: Graph | null | undefined;
  const routes = new Map<string, BdTopoRoute>();
  const failures = new Set<string>();

  const onSourceData = (event: MapSourceDataEvent) => {
    if (event.sourceId !== BD_TOPO_SNAP_SOURCE_ID) return;
    if (event.sourceDataType === "metadata") return;
    graph = undefined;
    failures.clear();
  };
  map.on("sourcedata", onSourceData);

  return {
    route(from, to) {
      const key = `${from[0]},${from[1]}|${to[0]},${to[1]}`;
      const cached = routes.get(key);
      if (cached) {
        // LRU : les paires déjà validées du tracé restent en tête.
        routes.delete(key);
        routes.set(key, cached);
        return cached;
      }
      if (failures.has(key)) return null;
      if (graph === undefined) graph = buildGraph(map);
      const result = graph ? computeRoute(graph, from, to) : null;
      if (!result) {
        failures.add(key);
        return null;
      }
      routes.set(key, result);
      if (routes.size > ROUTE_CACHE_SIZE) {
        routes.delete(routes.keys().next().value!);
      }
      return result;
    },
    dispose() {
      map.off("sourcedata", onSourceData);
    },
  };
}
