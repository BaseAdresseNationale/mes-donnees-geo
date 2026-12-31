import type { Position } from "geojson";

// Un chemin est un ensemble de segments : une chaîne, mais aussi un réseau (embranchements)
// ou plusieurs morceaux disjoints, comme les voies importées de la BD TOPO par leur nom.

// Tolérance, en mètres, pour considérer que deux extrémités de segments se rejoignent.
export const JUNCTION_TOLERANCE_METERS = 2;

export function metersBetween(a: Position, b: Position): number {
  const [lng1, lat1] = a;
  const [lng2, lat2] = b;
  const latRad = ((lat1 + lat2) / 2) * (Math.PI / 180);
  const dx = (lng2 - lng1) * 111320 * Math.cos(latRad);
  const dy = (lat2 - lat1) * 110540;
  return Math.sqrt(dx * dx + dy * dy);
}

export interface FreeEnd {
  /** Indice du segment dans la liste fournie. */
  index: number;
  /** `true` : premier point du segment ; `false` : dernier point. */
  atStart: boolean;
  position: Position;
}

/**
 * Bouts libres d'un chemin : extrémités de segments que ne rejoint aucun autre segment.
 * C'est depuis eux qu'on prolonge le chemin. Une chaîne en a deux (ses extrémités), un réseau
 * un par antenne, un chemin en plusieurs morceaux deux par morceau. Une boucle fermée n'en a
 * aucun : on retient alors le début du premier segment et la fin du dernier.
 */
export function freeEnds(
  segments: { coordinates: Position[] }[],
  tolerance = JUNCTION_TOLERANCE_METERS,
): FreeEnd[] {
  const ends: FreeEnd[] = segments.flatMap((segment, index) =>
    segment.coordinates.length === 0
      ? []
      : [
          { index, atStart: true, position: segment.coordinates[0] },
          { index, atStart: false, position: segment.coordinates.at(-1)! },
        ],
  );
  const free = ends.filter(
    (end) =>
      !ends.some(
        (other) =>
          other.index !== end.index &&
          metersBetween(other.position, end.position) <= tolerance,
      ),
  );
  if (free.length > 0 || segments.length === 0) return free;
  return [ends[0], ends.at(-1)!];
}
