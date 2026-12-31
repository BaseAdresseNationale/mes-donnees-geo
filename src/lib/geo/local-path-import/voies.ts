import type { LineString } from "geojson";
import type { LocalPathClassement } from "@/generated/prisma/browser";
import { distanceToLines, metersBetween } from "./geometry";
import { analyzeName, isSameName, nameKey, nameSimilarity } from "./names";
import { SAME_NUMBER_MAX_GAP, SAME_NUMBER_NAME_MIN } from "./settings";
import type { CadastralLabel, Voie } from "./types";

export interface VoieIdentity {
  classement: LocalPathClassement | null;
  numero: number | null;
  nom: string | null;
}

/** Clé d'une voie : son numéro s'il est connu, à défaut son nom. */
function voieKey({ classement, numero, nom }: VoieIdentity): string {
  const prefix = classement ?? "SANS_CLASSEMENT";
  return numero !== null
    ? `${prefix}|${numero}`
    : `${prefix}||${nameKey(nom ?? "")}`;
}

export function createVoie(
  { classement, numero, nom }: VoieIdentity,
  key = voieKey({ classement, numero, nom }),
): Voie {
  return {
    key,
    classement,
    numero,
    noms: nom ? [nom] : [],
    labels: [],
    troncons: [],
    traces: [],
  };
}

/** Même classement et même numéro, ou à défaut de numéro des noms équivalents. */
export function isSameVoie(voie: Voie, identity: VoieIdentity): boolean {
  if (voie.classement !== identity.classement) return false;
  if (voie.numero !== null && identity.numero !== null) {
    return voie.numero === identity.numero;
  }
  const { nom } = identity;
  return nom !== null && voie.noms.some((other) => isSameName(other, nom));
}

export function linesOf(labels: CadastralLabel[]): LineString[] {
  return labels
    .map((label) => label.path)
    .filter((path) => path.coordinates.length >= 2);
}

/** Distance (m) d'une ligne aux libellés d'une voie (`Infinity` sans libellé). */
export function distanceToLabels(line: LineString, voie: Voie): number {
  const lines = linesOf(voie.labels);
  return Math.min(
    ...line.coordinates.map((position) => distanceToLines(position, lines)),
  );
}

/** La voie dont les libellés sont les plus proches d'une ligne. */
export function nearestVoie(line: LineString, voies: Voie[]): Voie | undefined {
  if (voies.length <= 1) return voies[0];
  return voies
    .map((voie) => ({ voie, distance: distanceToLabels(line, voie) }))
    .reduce((a, b) => (b.distance < a.distance ? b : a)).voie;
}

/**
 * Liste des voies communales et chemins ruraux du cadastre, qui fait foi pour toute la suite :
 * une voie par numéro, à défaut par nom. Un libellé sans numéro rejoint la voie numérotée de
 * même nom ; s'il y en a plusieurs, la plus proche. Un libellé sans numéro ni nom ("Chemin
 * rural" seul) est une voie anonyme à lui seul : rien ne dit à quelle autre il appartient.
 */
export function buildVoies(labels: CadastralLabel[]): Voie[] {
  const voies = new Map<string, Voie>();
  const addTo = (key: string, label: CadastralLabel) => {
    let voie = voies.get(key);
    if (!voie) {
      voie = createVoie({ ...label, nom: null }, key);
      voies.set(key, voie);
    }
    voie.labels.push(label);
  };

  const usable = labels.filter((label) => !label.fragment);
  for (const label of usable) {
    if (label.numero !== null) addTo(voieKey(label), label);
  }
  const numbered = [...voies.values()].map((voie) => ({
    voie,
    names: new Set(
      voie.labels.flatMap(({ nom }) => (nom ? [nameKey(nom)] : [])),
    ),
  }));
  for (const label of usable) {
    if (label.numero !== null || label.nom === null) continue;
    const name = nameKey(label.nom);
    const homonyms = numbered
      .filter(
        ({ voie, names }) =>
          voie.classement === label.classement && names.has(name),
      )
      .map(({ voie }) => voie);
    addTo(nearestVoie(label.path, homonyms)?.key ?? voieKey(label), label);
  }

  for (const voie of voies.values()) {
    voie.noms = byFrequency(voie.labels.flatMap(({ nom }) => nom ?? []));
  }
  // Le même chemin est souvent étiqueté sur plusieurs feuilles de plan : le libellé le plus
  // long se sert d'abord, les autres n'ont alors plus rien à prendre.
  const anonymous = usable
    .filter((label) => label.numero === null && label.nom === null)
    .sort((a, b) => lineLength(b.path) - lineLength(a.path));
  anonymous.forEach((label, index) =>
    addTo(`${label.classement}|anonyme|${label.id ?? index}`, label),
  );
  return [...voies.values()];
}

/** Voie sans numéro ni nom : elle passe après celles que l'on sait désigner. */
export function isAnonymous(voie: Voie): boolean {
  return voie.numero === null && voie.noms.length === 0;
}

function lineLength({ coordinates }: LineString): number {
  return coordinates
    .slice(1)
    .reduce((sum, p, i) => sum + metersBetween(coordinates[i], p), 0);
}

// ---------------------------------------------------------------------------
// Voies distinctes de même numéro
// ---------------------------------------------------------------------------

/** Partie d'une voie d'un seul tenant, ou dont les morceaux portent le même nom. */
interface Part {
  lines: LineString[];
  noms: string[];
}

function distanceBetween(a: LineString[], b: LineString[]): number {
  const from = (lines: LineString[], others: LineString[]) =>
    lines.flatMap((line) =>
      line.coordinates.map((position) => distanceToLines(position, others)),
    );
  return Math.min(...from(a, b), ...from(b, a));
}

function mergeParts(
  parts: Part[],
  areSame: (a: Part, b: Part) => boolean,
): Part[] {
  const merged: Part[] = [];
  for (const part of parts) {
    const same = merged.filter((other) => areSame(other, part));
    const rest = merged.filter((other) => !same.includes(other));
    const all = [...same, part];
    merged.splice(0, merged.length, ...rest, {
      lines: all.flatMap(({ lines }) => lines),
      noms: all.flatMap(({ noms }) => noms),
    });
  }
  return merged;
}

/**
 * Sépare les voies que le cadastre désigne par le même numéro sans qu'elles aient de rapport :
 * noms différents, et aucun libellé ni tracé pour les relier. Une voie qui change de nom en
 * chemin reste entière. À appeler une fois les tracés attribués : eux seuls montrent que deux
 * libellés éloignés sont sur la même voie.
 */
export function splitDistinctVoies(voie: Voie): Voie[] {
  if (voie.numero === null || voie.noms.length < 2) return [voie];
  const isSameNamed = (a: Part, b: Part) =>
    a.noms.some((x) =>
      b.noms.some(
        (y) =>
          nameSimilarity(analyzeName(x), analyzeName(y)) >=
          SAME_NUMBER_NAME_MIN,
      ),
    );

  const pieces = mergeParts(
    [
      ...voie.labels.map(({ path, nom }) => ({
        lines: [path],
        noms: nom ? [nom] : [],
      })),
      ...[...voie.troncons, ...voie.traces].map(({ path }) => ({
        lines: [path],
        noms: [],
      })),
    ].filter(({ lines: [path] }) => path.coordinates.length >= 2),
    (a, b) => distanceBetween(a.lines, b.lines) <= SAME_NUMBER_MAX_GAP,
  );
  const parts = mergeParts(
    pieces.filter(({ noms }) => noms.length > 0),
    isSameNamed,
  );
  if (parts.length < 2) return [voie];

  // Un morceau sans nom va à la partie la plus proche.
  const partOf = new Map<LineString, Part>();
  for (const { lines } of pieces) {
    const part =
      parts.find((candidate) =>
        lines.some((l) => candidate.lines.includes(l)),
      ) ??
      parts.reduce((a, b) =>
        distanceBetween(b.lines, lines) < distanceBetween(a.lines, lines)
          ? b
          : a,
      );
    lines.forEach((line) => partOf.set(line, part));
  }
  return parts.map((part) => {
    const isInPart = ({ path }: { path: LineString }) =>
      partOf.get(path) === part;
    const labels = voie.labels.filter(isInPart);
    const noms = byFrequency(labels.flatMap(({ nom }) => nom ?? []));
    return {
      ...voie,
      key: `${voie.key}|${nameKey(noms[0])}`,
      noms,
      labels,
      troncons: voie.troncons.filter(isInPart),
      traces: voie.traces.filter(isInPart),
    };
  });
}

function byFrequency(noms: string[]): string[] {
  const counts = new Map<string, number>();
  for (const nom of noms) counts.set(nom, (counts.get(nom) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]).map(([nom]) => nom);
}
