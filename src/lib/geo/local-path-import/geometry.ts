import type { LineString, Position } from "geojson";
import { SAMPLE_STEP } from "./settings";

// Projection plane locale : exacte au centimètre à l'échelle d'une voie, et bien plus rapide
// que turf (ces fonctions sont appelées des millions de fois sur une grosse commune).
const METERS_PER_DEGREE = (Math.PI / 180) * 6_371_000;

const lngScale = (lat: number) =>
  Math.cos((lat * Math.PI) / 180) * METERS_PER_DEGREE;

export function metersBetween(a: Position, b: Position): number {
  const kx = lngScale((a[1] + b[1]) / 2);
  return Math.hypot((b[0] - a[0]) * kx, (b[1] - a[1]) * METERS_PER_DEGREE);
}

/** Distance (m) d'un point à un ensemble de lignes ; `Infinity` s'il est vide. */
export function distanceToLines(
  position: Position,
  lines: LineString[],
): number {
  const kx = lngScale(position[1]);
  const ky = METERS_PER_DEGREE;
  let bestSq = Infinity;
  for (const { coordinates } of lines) {
    for (let i = 0; i < coordinates.length - 1; i++) {
      const ax = (coordinates[i][0] - position[0]) * kx;
      const ay = (coordinates[i][1] - position[1]) * ky;
      const dx = (coordinates[i + 1][0] - position[0]) * kx - ax;
      const dy = (coordinates[i + 1][1] - position[1]) * ky - ay;
      const lengthSq = dx * dx + dy * dy;
      // Comparaisons plutôt que Math.min/max : boucle exécutée des millions de fois.
      const projected = lengthSq === 0 ? 0 : -(ax * dx + ay * dy) / lengthSq;
      const t = projected < 0 ? 0 : projected > 1 ? 1 : projected;
      const px = ax + t * dx;
      const py = ay + t * dy;
      const sq = px * px + py * py;
      if (sq < bestSq) bestSq = sq;
    }
  }
  return Math.sqrt(bestSq);
}

// ---------------------------------------------------------------------------
// Échantillonnage
// ---------------------------------------------------------------------------

export interface SampledLine {
  /** Points régulièrement espacés de `step` mètres, extrémités comprises. */
  samples: Position[];
  step: number;
  length: number;
  /** Distance cumulée (m) à chaque sommet de la ligne d'origine. */
  cumulative: number[];
}

/** `null` pour une ligne vide ou de longueur nulle. */
export function sampleLine({ coordinates }: LineString): SampledLine | null {
  if (coordinates.length < 2) return null;
  const cumulative = [0];
  for (let i = 1; i < coordinates.length; i++) {
    cumulative.push(
      cumulative[i - 1] + metersBetween(coordinates[i - 1], coordinates[i]),
    );
  }
  const length = cumulative[cumulative.length - 1];
  if (length === 0) return null;
  const count = Math.max(1, Math.round(length / SAMPLE_STEP));
  const step = length / count;
  const samples: Position[] = [];
  let vertex = 1;
  for (let i = 0; i <= count; i++) {
    while (vertex < coordinates.length - 1 && cumulative[vertex] < i * step) {
      vertex++;
    }
    samples.push(interpolate(coordinates, cumulative, vertex, i * step));
  }
  return { samples, step, length, cumulative };
}

export function samplePositions(line: LineString): Position[] {
  return sampleLine(line)?.samples ?? [];
}

function interpolate(
  coordinates: Position[],
  cumulative: number[],
  vertex: number,
  distance: number,
): Position {
  const span = cumulative[vertex] - cumulative[vertex - 1];
  const t =
    span === 0 ? 0 : Math.min(1, (distance - cumulative[vertex - 1]) / span);
  const a = coordinates[vertex - 1];
  const b = coordinates[vertex];
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

/** Portion d'une ligne entre deux distances (m) depuis son début. */
export function sliceLine(
  { coordinates }: LineString,
  cumulative: number[],
  from: number,
  to: number,
): Position[] {
  const pointAt = (distance: number) => {
    let vertex = 1;
    while (vertex < coordinates.length - 1 && cumulative[vertex] < distance) {
      vertex++;
    }
    return interpolate(coordinates, cumulative, vertex, distance);
  };
  return [
    pointAt(from),
    ...coordinates.filter((_, i) => cumulative[i] > from && cumulative[i] < to),
    pointAt(to),
  ];
}

// ---------------------------------------------------------------------------
// Recherche de proximité
// ---------------------------------------------------------------------------

/** Segment élémentaire indexé, avec la ligne dont il est issu. */
interface Piece extends LineString {
  line: LineString;
}

export interface NearestPoint {
  line: LineString;
  point: Position;
  distance: number;
}

function nearestOnPiece(
  position: Position,
  [a, b]: Position[],
): { point: Position; distance: number } {
  const kx = lngScale(position[1]);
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
  // Extrémités rendues telles quelles : une jonction doit être exacte.
  const point: Position =
    t === 0
      ? [a[0], a[1]]
      : t === 1
        ? [b[0], b[1]]
        : [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  return { point, distance: metersBetween(position, point) };
}

/**
 * Index en grille de lignes, pour des recherches à 30 m au plus : seules les 9 cellules
 * voisines d'un point sont parcourues, et une cellule mesure au moins 35 m en France.
 */
export class LineIndex {
  private static readonly CELL_DEGREES = 0.0005;
  private readonly cells = new Map<string, Piece[]>();

  constructor(lines: LineString[] = []) {
    lines.forEach((line) => this.add(line));
  }

  add(line: LineString): void {
    const size = LineIndex.CELL_DEGREES;
    const { coordinates } = line;
    for (let i = 0; i < coordinates.length - 1; i++) {
      const [a, b] = [coordinates[i], coordinates[i + 1]];
      const piece: Piece = { type: "LineString", coordinates: [a, b], line };
      const minY = Math.floor(Math.min(a[1], b[1]) / size);
      const maxY = Math.floor(Math.max(a[1], b[1]) / size);
      const minX = Math.floor(Math.min(a[0], b[0]) / size);
      const maxX = Math.floor(Math.max(a[0], b[0]) / size);
      for (let x = minX; x <= maxX; x++) {
        for (let y = minY; y <= maxY; y++) {
          const key = `${x},${y}`;
          const cell = this.cells.get(key);
          if (cell) cell.push(piece);
          else this.cells.set(key, [piece]);
        }
      }
    }
  }

  private around(position: Position): Piece[][] {
    const cx = Math.floor(position[0] / LineIndex.CELL_DEGREES);
    const cy = Math.floor(position[1] / LineIndex.CELL_DEGREES);
    const found: Piece[][] = [];
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const cell = this.cells.get(`${cx + dx},${cy + dy}`);
        if (cell) found.push(cell);
      }
    }
    return found;
  }

  isWithin(position: Position, meters: number): boolean {
    return this.around(position).some(
      (cell) => distanceToLines(position, cell) <= meters,
    );
  }

  /** Lignes passant à moins de `meters` du point. */
  linesWithin(position: Position, meters: number): Set<LineString> {
    const lines = new Set<LineString>();
    for (const cell of this.around(position)) {
      for (const piece of cell) {
        if (
          !lines.has(piece.line) &&
          distanceToLines(position, [piece]) <= meters
        ) {
          lines.add(piece.line);
        }
      }
    }
    return lines;
  }

  /** Point le plus proche (≤ `meters`) parmi les lignes acceptées par `accept`. */
  nearest(
    position: Position,
    meters: number,
    accept: (line: LineString) => boolean = () => true,
  ): NearestPoint | null {
    let best: NearestPoint | null = null;
    for (const cell of this.around(position)) {
      for (const piece of cell) {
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
// Event loop
// ---------------------------------------------------------------------------

/**
 * Rend la main à l'event loop au plus toutes les 20 ms : le calcul tourne dans le serveur
 * Next, à appeler dans les boucles longues.
 */
export function createYielder(): () => Promise<void> {
  let last = Date.now();
  return async () => {
    if (Date.now() - last < 20) return;
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    last = Date.now();
  };
}
