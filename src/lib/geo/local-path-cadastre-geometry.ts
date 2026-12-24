import type { LineString, Position } from "geojson";
import {
  LocalPathRevetement,
  LocalPathSource,
  LocalPathType,
} from "@/generated/prisma/browser";
import {
  distanceToLines,
  normalizeLabel,
  type AssembledLocalPath,
  type AssembledSegment,
  type CadastralRuralPathGeometry,
} from "./local-path-cadastre-matching";
import {
  buildCadastralEntries,
  type CadastralEntry,
} from "./local-path-semantic-matching";

// Dernier recours, après la BD TOPO : là où une voie cadastrale n'a pas de tronçon BD TOPO,
// son propre tracé (libellés "zoncommuni") est repris s'il longe une voie OpenStreetMap. OSM
// ne sert qu'à confirmer qu'un chemin existe sur le terrain : sa géométrie n'est pas reprise.

// Pas d'échantillonnage des libellés cadastraux.
const STEP_METERS = 5;
// Un libellé est déjà tracé là où un segment retenu passe à moins de cette distance.
const COVERED_METERS = 15;
// Le même chemin est souvent étiqueté plusieurs fois (une fois par feuille de plan) : un
// libellé qui double un tracé cadastral déjà repris n'est pas repris une seconde fois.
const DUPLICATE_METERS = 10;
// Un tronçon du libellé est confirmé par OSM si une voie OSM passe à moins de cette distance.
const OSM_MATCH_METERS = 10;
// Interruption tolérée de la confirmation OSM (voie OSM qui s'arrête un peu court, etc.).
const OSM_GAP_TOLERANCE_METERS = 15;
// Longueur minimale d'un tracé cadastral repris (en deçà, c'est du bruit).
const MIN_STRETCH_METERS = 40;
// Raccord : une portion reprise s'arrête à l'entrée du couloir du tracé qu'elle prolonge. On
// suit encore le libellé tant qu'il s'en rapproche nettement, sur au plus cette distance…
const JOIN_WALK_MAX_METERS = 30;
const JOIN_MIN_PROGRESS_METERS = 1;
// … puis on s'accroche au tracé, s'il est à moins de cette distance…
const JOIN_MAX_METERS = COVERED_METERS + 2 * STEP_METERS;
// … de préférence à l'une de ses extrémités, si elle est aussi proche que cela.
const JOIN_ENDPOINT_METERS = 10;

// ---------------------------------------------------------------------------
// Géométrie
// ---------------------------------------------------------------------------

const METERS_PER_DEGREE = (Math.PI / 180) * 6_371_000;

function metersBetween(a: Position, b: Position): number {
  const kx =
    Math.cos((((a[1] + b[1]) / 2) * Math.PI) / 180) * METERS_PER_DEGREE;
  return Math.hypot((b[0] - a[0]) * kx, (b[1] - a[1]) * METERS_PER_DEGREE);
}

interface SampledLine {
  /** Points régulièrement espacés de `step` mètres, extrémités comprises. */
  samples: Position[];
  step: number;
  /** Distance cumulée (m) à chaque sommet de la ligne d'origine. */
  cumulative: number[];
}

function sampleLine(line: LineString): SampledLine | null {
  const coords = line.coordinates;
  if (coords.length < 2) return null;
  const cumulative = [0];
  for (let i = 1; i < coords.length; i++) {
    cumulative.push(
      cumulative[i - 1] + metersBetween(coords[i - 1], coords[i]),
    );
  }
  const length = cumulative[cumulative.length - 1];
  if (length === 0) return null;
  const count = Math.max(1, Math.round(length / STEP_METERS));
  const step = length / count;
  const samples: Position[] = [];
  for (let i = 0; i <= count; i++) {
    samples.push(pointAt(coords, cumulative, i * step));
  }
  return { samples, step, cumulative };
}

function pointAt(
  coords: Position[],
  cumulative: number[],
  distance: number,
): Position {
  let i = 1;
  while (i < coords.length - 1 && cumulative[i] < distance) i++;
  const span = cumulative[i] - cumulative[i - 1];
  const t = span === 0 ? 0 : (distance - cumulative[i - 1]) / span;
  const a = coords[i - 1];
  const b = coords[i];
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

// Portion de la ligne entre deux distances depuis son début.
function sliceLine(
  coords: Position[],
  cumulative: number[],
  from: number,
  to: number,
): Position[] {
  const inner = coords.filter(
    (_, i) => cumulative[i] > from && cumulative[i] < to,
  );
  return [
    pointAt(coords, cumulative, from),
    ...inner,
    pointAt(coords, cumulative, to),
  ];
}

// Point d'un segment [a, b] le plus proche d'une position.
function nearestOnPiece(
  position: Position,
  [a, b]: Position[],
): { point: Position; distance: number } {
  const kx = Math.cos((position[1] * Math.PI) / 180) * METERS_PER_DEGREE;
  const ky = METERS_PER_DEGREE;
  const dx = (b[0] - a[0]) * kx;
  const dy = (b[1] - a[1]) * ky;
  const lengthSq = dx * dx + dy * dy;
  const projected =
    lengthSq === 0
      ? 0
      : ((position[0] - a[0]) * kx * dx + (position[1] - a[1]) * ky * dy) /
        lengthSq;
  const t = Math.max(0, Math.min(1, projected));
  // Extrémités rendues telles quelles : la jonction doit être exacte.
  const point: Position =
    t === 0
      ? [a[0], a[1]]
      : t === 1
        ? [b[0], b[1]]
        : [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  return { point, distance: metersBetween(position, point) };
}

/** Segment élémentaire indexé, avec la ligne dont il est issu. */
interface Piece extends LineString {
  line: LineString;
}

interface Nearest {
  line: LineString;
  point: Position;
  distance: number;
}

// Index en grille des lignes : la recherche de proximité ne parcourt que les segments des
// cellules voisines (des dizaines de milliers d'échantillons contre des milliers de voies).
class LineIndex {
  private static readonly CELL_DEGREES = 0.002;
  private readonly cells = new Map<string, Piece[]>();

  constructor(lines: LineString[] = []) {
    lines.forEach((line) => this.add(line));
  }

  add(line: LineString): void {
    const coords = line.coordinates;
    for (let i = 0; i < coords.length - 1; i++) {
      const piece: Piece = {
        type: "LineString",
        coordinates: [coords[i], coords[i + 1]],
        line,
      };
      const minX = Math.min(coords[i][0], coords[i + 1][0]);
      const maxX = Math.max(coords[i][0], coords[i + 1][0]);
      const minY = Math.min(coords[i][1], coords[i + 1][1]);
      const maxY = Math.max(coords[i][1], coords[i + 1][1]);
      const size = LineIndex.CELL_DEGREES;
      for (let x = Math.floor(minX / size); x <= Math.floor(maxX / size); x++) {
        for (
          let y = Math.floor(minY / size);
          y <= Math.floor(maxY / size);
          y++
        ) {
          const key = `${x},${y}`;
          const bucket = this.cells.get(key);
          if (bucket) bucket.push(piece);
          else this.cells.set(key, [piece]);
        }
      }
    }
  }

  // Distances cherchées très inférieures à la taille des cellules : les 9 cellules voisines
  // suffisent.
  private around(position: Position): Piece[][] {
    const size = LineIndex.CELL_DEGREES;
    const cx = Math.floor(position[0] / size);
    const cy = Math.floor(position[1] / size);
    const buckets: Piece[][] = [];
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const bucket = this.cells.get(`${cx + dx},${cy + dy}`);
        if (bucket) buckets.push(bucket);
      }
    }
    return buckets;
  }

  isWithin(position: Position, meters: number): boolean {
    return this.around(position).some(
      (bucket) => distanceToLines(position, bucket) <= meters,
    );
  }

  /** Point le plus proche (≤ `meters`) parmi les lignes indexées acceptées par `accept`. */
  nearest(
    position: Position,
    meters: number,
    accept: (line: LineString) => boolean = () => true,
  ): Nearest | null {
    let best: Nearest | null = null;
    for (const bucket of this.around(position)) {
      for (const piece of bucket) {
        if (!accept(piece.line)) continue;
        const { point, distance } = nearestOnPiece(position, piece.coordinates);
        if (distance <= meters && (!best || distance < best.distance)) {
          best = { line: piece.line, point, distance };
        }
      }
    }
    return best;
  }
}

// ---------------------------------------------------------------------------
// Complétion par le tracé cadastral
// ---------------------------------------------------------------------------

const SOURCE_REF_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

function cadastreSegment(
  coordinates: Position[],
  labelId: string | undefined,
): AssembledSegment {
  return {
    path: { type: "LineString", coordinates },
    source: LocalPathSource.CADASTRE,
    sourceRef: labelId && SOURCE_REF_PATTERN.test(labelId) ? labelId : null,
    type: LocalPathType.TRONCON,
    revetement: LocalPathRevetement.NON_REVETU,
    largeurMoyenne: null,
  };
}

// Plages d'échantillons (début, fin inclus) où `keep` est vrai, en comblant les
// interruptions d'au plus `gapSamples` échantillons là où `bridgeable` est vrai.
function runs(
  keep: boolean[],
  bridgeable: boolean[],
  gapSamples: number,
): [number, number][] {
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
    if (bounded && j - i <= gapSamples) {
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
  gapSamples: number,
  step: number,
  nearest: (position: Position) => Nearest | null,
): Join | null {
  // La confirmation OSM peut s'interrompre un peu avant le tracé rejoint : même tolérance
  // que pour les interruptions au sein d'une portion.
  let index = end;
  while (free[index + direction] && Math.abs(index - end) < gapSamples) {
    index += direction;
  }
  if (free[index + direction] !== false) return null;

  const boundary = index;
  let hit = nearest(samples[index]);
  if (!hit) return null;
  while (
    Math.abs(index + direction - boundary) * step <=
    JOIN_WALK_MAX_METERS
  ) {
    const next = samples[index + direction];
    const nextHit: Nearest | null = next ? nearest(next) : null;
    if (
      !nextHit ||
      nextHit.distance > hit.distance - JOIN_MIN_PROGRESS_METERS
    ) {
      break;
    }
    hit = nextHit;
    index += direction;
  }

  let point = hit.point;
  let endpointDistance = JOIN_ENDPOINT_METERS;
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

// Voie déjà assemblée qui correspond à l'entrée cadastrale : même clé, sinon même classement
// et même numéro, ou à défaut (ni l'une ni l'autre numérotée) même nom.
function findVoie(
  paths: AssembledLocalPath[],
  entry: CadastralEntry,
): AssembledLocalPath | undefined {
  const noms = new Set(entry.noms.map(normalizeLabel));
  return (
    paths.find(
      (path) => path.key === entry.key || path.key === `${entry.key}~bdtopo`,
    ) ??
    paths.find(
      (path) =>
        path.classement === entry.classement &&
        (entry.numero !== null
          ? path.numero === entry.numero
          : path.numero === null &&
            path.nom !== null &&
            noms.has(normalizeLabel(path.nom))),
    )
  );
}

/**
 * Complète les voies avec le tracé cadastral là où aucun tronçon BD TOPO ne le double mais
 * où une voie OSM confirme l'existence d'un chemin. Les portions reprises complètent la
 * voie correspondante (même numéro, ou même nom) ou forment une nouvelle voie, et sont
 * raccordées au tracé (BD TOPO ou cadastral) qu'elles prolongent. Les libellés
 * sans nom ni numéro et les fragments ("Chemin" seul) ne sont pas repris.
 */
export async function completeWithCadastre(
  paths: AssembledLocalPath[],
  cadastralPaths: CadastralRuralPathGeometry[],
  osmWays: LineString[],
): Promise<AssembledLocalPath[]> {
  if (osmWays.length === 0) return paths;

  const traced = new LineIndex(
    paths.flatMap((path) => path.segments.map((segment) => segment.path)),
  );
  const osm = new LineIndex(osmWays);
  const taken = new LineIndex();
  const gapSamples = Math.round(OSM_GAP_TOLERANCE_METERS / STEP_METERS);

  const result = paths.map((path) => ({
    ...path,
    segments: [...path.segments],
  }));
  const keys = new Set(result.map((path) => path.key));

  for (const entry of buildCadastralEntries(cadastralPaths)) {
    // Libellés les plus longs d'abord : les doublons plus courts sont écartés ensuite.
    const labels = entry.members
      .map((index) => ({
        label: cadastralPaths[index],
        sampled: sampleLine(cadastralPaths[index].path),
      }))
      .filter(
        (l): l is { label: CadastralRuralPathGeometry; sampled: SampledLine } =>
          l.sampled !== null,
      )
      .sort(
        (a, b) =>
          b.sampled.cumulative[b.sampled.cumulative.length - 1] -
          a.sampled.cumulative[a.sampled.cumulative.length - 1],
      );

    const voie = findVoie(result, entry);
    const ownLines = new Set(voie?.segments.map((segment) => segment.path));
    // Tracé à rejoindre : celui de la voie elle-même s'il est à portée, sinon tout autre.
    const nearestTrace = (position: Position): Nearest | null => {
      const search = (accept?: (line: LineString) => boolean) => {
        const a = traced.nearest(position, JOIN_MAX_METERS, accept);
        const b = taken.nearest(position, JOIN_MAX_METERS, accept);
        return a && b ? (a.distance <= b.distance ? a : b) : (a ?? b);
      };
      return search((line) => ownLines.has(line)) ?? search();
    };

    const segments: AssembledSegment[] = [];
    for (const { label, sampled } of labels) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      const free = sampled.samples.map(
        (sample) =>
          !traced.isWithin(sample, COVERED_METERS) &&
          !taken.isWithin(sample, DUPLICATE_METERS),
      );
      const confirmed = sampled.samples.map(
        (sample, i) => free[i] && osm.isWithin(sample, OSM_MATCH_METERS),
      );
      for (const [start, end] of runs(confirmed, free, gapSamples)) {
        if ((end - start) * sampled.step < MIN_STRETCH_METERS) continue;
        const join = (index: number, direction: 1 | -1) =>
          findJoin(
            sampled.samples,
            free,
            index,
            direction,
            gapSamples,
            sampled.step,
            nearestTrace,
          );
        const head = join(start, -1);
        const tail = join(end, 1);
        const coordinates = [
          ...(head ? [head.point] : []),
          ...sliceLine(
            label.path.coordinates,
            sampled.cumulative,
            (head?.index ?? start) * sampled.step,
            (tail?.index ?? end) * sampled.step,
          ),
          ...(tail ? [tail.point] : []),
        ].filter(
          (position, i, all) =>
            i === 0 || metersBetween(all[i - 1], position) > 0.01,
        );
        const segment = cadastreSegment(coordinates, label.id);
        segments.push(segment);
        ownLines.add(segment.path);
        taken.add(segment.path);
      }
    }
    if (segments.length === 0) continue;

    if (voie) {
      voie.segments.push(...segments);
      continue;
    }
    let key = `${entry.key}~cadastre`;
    for (let i = 2; keys.has(key); i++) key = `${entry.key}~cadastre~${i}`;
    keys.add(key);
    result.push({
      key,
      numero: entry.numero,
      nom: entry.noms[0] ?? null,
      classement: entry.classement,
      segments,
    });
  }
  return result;
}
