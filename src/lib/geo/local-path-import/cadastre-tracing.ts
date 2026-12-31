import type { LineString, Position } from "geojson";
import {
  LocalPathRevetement,
  LocalPathSource,
  LocalPathType,
} from "@/generated/prisma/browser";
import {
  createYielder,
  LineIndex,
  metersBetween,
  sampleLine,
  sliceLine,
  type NearestPoint,
  type SampledLine,
} from "./geometry";
import {
  COVERED_DISTANCE,
  DUPLICATE_DISTANCE,
  JOIN_ENDPOINT_DISTANCE,
  JOIN_MAX_DISTANCE,
  JOIN_MAX_WALK,
  JOIN_MIN_PROGRESS,
  MIN_TRACE_LENGTH,
  OSM_GAP_TOLERANCE,
  OSM_MATCH_DISTANCE,
  SAMPLE_STEP,
} from "./settings";
import type { AssembledSegment, CadastralLabel, Voie } from "./types";

// Dernier recours, après la BD TOPO : là où une voie cadastrale n'a pas de tronçon BD TOPO,
// son propre tracé (libellés "zoncommuni") est repris s'il longe une voie OpenStreetMap. OSM
// ne sert qu'à confirmer qu'un chemin existe sur le terrain : sa géométrie n'est pas reprise.

const SOURCE_REF_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const GAP_SAMPLES = Math.round(OSM_GAP_TOLERANCE / SAMPLE_STEP);

function toSegment(
  coordinates: Position[],
  { id }: CadastralLabel,
): AssembledSegment {
  return {
    path: { type: "LineString", coordinates },
    source: LocalPathSource.CADASTRE,
    sourceRef: id && SOURCE_REF_PATTERN.test(id) ? id : null,
    type: LocalPathType.TRONCON,
    revetement: LocalPathRevetement.NON_REVETU,
    largeurMoyenne: null,
  };
}

// Plages d'échantillons (début, fin inclus) où `keep` est vrai, en comblant les
// interruptions d'au plus `GAP_SAMPLES` échantillons là où `bridgeable` est vrai.
function runs(keep: boolean[], bridgeable: boolean[]): [number, number][] {
  const filled = [...keep];
  let i = 0;
  while (i < filled.length) {
    if (filled[i]) {
      i++;
      continue;
    }
    let j = i;
    while (j < filled.length && !filled[j] && bridgeable[j]) j++;
    const bounded = i > 0 && j < filled.length && filled[j];
    if (bounded && j - i <= GAP_SAMPLES) {
      for (let k = i; k < j; k++) filled[k] = true;
    }
    i = Math.max(j, i + 1);
  }
  const result: [number, number][] = [];
  let start = -1;
  filled.forEach((value, index) => {
    if (value && start === -1) start = index;
    if (!value && start !== -1) {
      result.push([start, index - 1]);
      start = -1;
    }
  });
  if (start !== -1) result.push([start, filled.length - 1]);
  return result;
}

interface Join {
  /** Échantillon du libellé jusqu'où prolonger la portion. */
  index: number;
  /** Point d'accroche sur le tracé rejoint. */
  point: Position;
}

/**
 * Raccord d'un bout de portion au tracé qui l'a interrompue : `null` si la portion s'arrête
 * pour une autre raison (fin du libellé, chemin non confirmé par OSM).
 */
function findJoin(
  samples: Position[],
  free: boolean[],
  end: number,
  direction: 1 | -1,
  step: number,
  nearest: (position: Position) => NearestPoint | null,
): Join | null {
  // La confirmation OSM peut s'interrompre un peu avant le tracé rejoint : même tolérance
  // que pour les interruptions au sein d'une portion.
  let index = end;
  while (free[index + direction] && Math.abs(index - end) < GAP_SAMPLES) {
    index += direction;
  }
  if (free[index + direction] !== false) return null;

  const boundary = index;
  let hit = nearest(samples[index]);
  if (!hit) return null;
  while (Math.abs(index + direction - boundary) * step <= JOIN_MAX_WALK) {
    const next = samples[index + direction];
    const nextHit: NearestPoint | null = next ? nearest(next) : null;
    if (!nextHit || nextHit.distance > hit.distance - JOIN_MIN_PROGRESS) {
      break;
    }
    hit = nextHit;
    index += direction;
  }

  let point = hit.point;
  let endpointDistance = JOIN_ENDPOINT_DISTANCE;
  for (const endpoint of [
    hit.line.coordinates[0],
    hit.line.coordinates[hit.line.coordinates.length - 1],
  ]) {
    const distance = metersBetween(hit.point, endpoint);
    if (distance <= endpointDistance) {
      point = [endpoint[0], endpoint[1]];
      endpointDistance = distance;
    }
  }

  // Le dernier pas a pu dépasser le point d'accroche : on recule pour ne pas rebrousser chemin.
  while (
    index !== end &&
    isBacktracking(samples[index - direction], samples[index], point)
  ) {
    index -= direction;
  }
  return { index, point };
}

function isBacktracking(from: Position, via: Position, to: Position): boolean {
  const kx = Math.cos((via[1] * Math.PI) / 180);
  return (
    (via[0] - from[0]) * (to[0] - via[0]) * kx * kx +
      (via[1] - from[1]) * (to[1] - via[1]) <
    0
  );
}

/**
 * Reprend le tracé cadastral des voies là où aucun tronçon BD TOPO ne le longe mais où une
 * voie OSM confirme l'existence d'un chemin. Les portions reprises sont raccordées au tracé
 * (BD TOPO ou cadastral) qu'elles prolongent.
 */
export async function traceFromCadastre(
  voies: Voie[],
  osmWays: LineString[],
): Promise<void> {
  if (osmWays.length === 0) return;
  const tick = createYielder();
  const osm = new LineIndex(osmWays);
  const traced = new LineIndex(
    voies.flatMap((voie) => voie.troncons.map((troncon) => troncon.path)),
  );
  const taken = new LineIndex();

  for (const voie of voies) {
    const ownLines = new Set(voie.troncons.map((troncon) => troncon.path));
    // Tracé à rejoindre : celui de la voie elle-même s'il est à portée, sinon tout autre.
    const nearestTrace = (position: Position): NearestPoint | null => {
      const search = (accept?: (line: LineString) => boolean) => {
        const a = traced.nearest(position, JOIN_MAX_DISTANCE, accept);
        const b = taken.nearest(position, JOIN_MAX_DISTANCE, accept);
        return a && b ? (a.distance <= b.distance ? a : b) : (a ?? b);
      };
      return search((line) => ownLines.has(line)) ?? search();
    };

    // Libellés les plus longs d'abord : le même chemin est souvent étiqueté plusieurs fois
    // (une fois par feuille de plan), les doublons plus courts sont écartés ensuite.
    const labels = voie.labels
      .flatMap((label) => {
        const sampled = sampleLine(label.path);
        return sampled ? [{ label, sampled }] : [];
      })
      .sort((a, b) => b.sampled.length - a.sampled.length);
    for (const { label, sampled } of labels) {
      await tick();
      const portions = confirmedPortions(sampled, traced, taken, osm);
      for (const { free, start, end } of portions) {
        const { samples, step, cumulative } = sampled;
        const head = findJoin(samples, free, start, -1, step, nearestTrace);
        const tail = findJoin(samples, free, end, 1, step, nearestTrace);
        const coordinates = [
          ...(head ? [head.point] : []),
          ...sliceLine(
            label.path,
            cumulative,
            (head?.index ?? start) * step,
            (tail?.index ?? end) * step,
          ),
          ...(tail ? [tail.point] : []),
        ].filter(
          (position, i, all) =>
            i === 0 || metersBetween(all[i - 1], position) > 0.01,
        );
        const segment = toSegment(coordinates, label);
        voie.traces.push(segment);
        ownLines.add(segment.path);
        taken.add(segment.path);
      }
    }
  }
}

/** Portions d'un libellé qu'aucun tracé ne longe encore et qu'une voie OSM confirme. */
function confirmedPortions(
  { samples, step }: SampledLine,
  traced: LineIndex,
  taken: LineIndex,
  osm: LineIndex,
): { free: boolean[]; start: number; end: number }[] {
  const free = samples.map(
    (sample) =>
      !traced.isWithin(sample, COVERED_DISTANCE) &&
      !taken.isWithin(sample, DUPLICATE_DISTANCE),
  );
  const confirmed = samples.map(
    (sample, i) => free[i] && osm.isWithin(sample, OSM_MATCH_DISTANCE),
  );
  return runs(confirmed, free)
    .filter(([start, end]) => (end - start) * step >= MIN_TRACE_LENGTH)
    .map(([start, end]) => ({ free, start, end }));
}
