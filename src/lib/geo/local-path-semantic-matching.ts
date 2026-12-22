import type { LineString } from "geojson";
import { LocalPathClassement } from "@/generated/prisma/browser";
import type { BdTopoTronconCandidate } from "./bd-topo";
import {
  chainTroncons,
  distanceToLines,
  joinPathsAcrossGaps,
  labelSimilarity,
  type AssembledLocalPath,
  type AssembledSegment,
  type CadastralRuralPathGeometry,
} from "./local-path-cadastre-matching";
import {
  classifyBdTopoName,
  isVoieCommunaleLabel,
  parseLocalPathLabel,
} from "./local-path-labels";

// Matching sémantique : on rapproche le nom (et le numéro) des voies listées au cadastre
// des noms portés par les tronçons BD TOPO, sans utiliser la géométrie du filaire cadastral.

// Similarité minimale (0..1) entre deux noms pour les déclarer identiques.
const NAME_MATCH_MIN = 0.85;
// Similarité minimale entre deux mots : tolère "Sous"/"Soux" sans confondre "Brans"/"Plan".
const TOKEN_MATCH_MIN = 0.75;
// Les mots plus courts doivent être strictement identiques.
const TOKEN_FUZZY_MIN_LENGTH = 4;
// Un enchaînement de tronçons de même nom n'est retenu que s'il passe à ≤ cette distance
// d'un libellé cadastral de la voie. Quelques dizaines de mètres suffisent pour un prolongement
// de la même voie ; au-delà de ~250 m, ce sont en pratique des homonymes d'un autre hameau.
const HOMONYM_MAX_METERS = 250;
const RURAL_TAG_BONUS = 0.05;
const TYPE_BONUS = 0.03;

const ABBREVIATIONS: Record<string, string> = {
  che: "chemin",
  chem: "chemin",
  rte: "route",
  imp: "impasse",
  mte: "montee",
  sent: "sentier",
};
// Abréviations trop courtes pour être sûres hors du premier mot ("R DU CRUZ").
const LEADING_ABBREVIATIONS: Record<string, string> = {
  r: "rue",
  all: "allee",
  pas: "passage",
};
const TYPE_WORDS = new Set([
  "chemin",
  "route",
  "rue",
  "impasse",
  "montee",
  "allee",
  "passage",
  "sentier",
  "sente",
  "ruelle",
  "voie",
  "place",
]);
// Types qui se confondent d'un libellé à l'autre ("Chemin de X" cadastral, "Route de X" BD TOPO) ;
// les autres (impasse, rue…) désignent une voie différente de même nom.
const INTERCHANGEABLE_TYPES = new Set(["chemin", "route", "voie", "sentier"]);
const IGNORED_WORDS = new Set([
  "dit",
  "dite",
  "communale",
  "de",
  "du",
  "des",
  "la",
  "le",
  "les",
  "l",
  "d",
  "au",
  "aux",
  "a",
  "en",
  "et",
]);
// Code de voie communale dans un nom BD TOPO : "VC 12", "V.C.N.230", "VCNo230".
const VC_CODE = /(?:^|\s)v ?c(?: ?n)?(?: ?o)? ?\d+/g;

interface NameInfo {
  /** Mots significatifs : sans type de voie, mots de liaison ni statut. */
  core: string[];
  types: Set<string>;
  rural: boolean;
  /** Numéro de voie communale porté par le nom ("VC 12"), le cas échéant. */
  vcNumero: number | null;
}

function analyzeName(raw: string): NameInfo {
  const vcNumero = isVoieCommunaleLabel([raw])
    ? parseLocalPathLabel([raw], LocalPathClassement.VOIE_COMMUNALE).numero
    : null;
  const text = raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/['’\-.°,]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(VC_CODE, " ")
    .replace(/\bc r\b/g, "rural");

  const core: string[] = [];
  const types = new Set<string>();
  let rural = false;
  text
    .split(/\s+/)
    .filter(Boolean)
    .forEach((word, index) => {
      const token =
        ABBREVIATIONS[word] ??
        (index === 0 ? LEADING_ABBREVIATIONS[word] : undefined) ??
        word;
      if (token === "rural" || token === "rurale") rural = true;
      else if (TYPE_WORDS.has(token)) types.add(token);
      else if (!IGNORED_WORDS.has(token)) core.push(token);
    });
  return { core, types, rural, vcNumero };
}

// Mémoïsation des similarités de mots, bornée pour ne pas grossir indéfiniment dans le serveur.
const TOKEN_CACHE_MAX_SIZE = 200_000;
const tokenSimilarities = new Map<string, number>();

function tokenSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  if (Math.min(a.length, b.length) < TOKEN_FUZZY_MIN_LENGTH) return 0;
  const key = `${a}\u0000${b}`;
  let similarity = tokenSimilarities.get(key);
  if (similarity === undefined) {
    const raw = labelSimilarity(a, b);
    similarity = raw >= TOKEN_MATCH_MIN ? raw : 0;
    if (tokenSimilarities.size >= TOKEN_CACHE_MAX_SIZE)
      tokenSimilarities.clear();
    tokenSimilarities.set(key, similarity);
  }
  return similarity;
}

// Similarité (0..1) symétrique entre deux listes de mots, indifférente à l'ordre (certains
// libellés sont à l'envers : "de Quincy à Sous-Saix" / "DE SOUX SAIX A QUINCY").
function coreSimilarity(a: string[], b: string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  const best = (word: string, others: string[]) =>
    Math.max(...others.map((other) => tokenSimilarity(word, other)));
  const sum =
    a.reduce((total, word) => total + best(word, b), 0) +
    b.reduce((total, word) => total + best(word, a), 0);
  return sum / (a.length + b.length);
}

export interface CadastralEntry {
  /** Clé stable : `classement|numéro` ou `classement||nom normalisé`. */
  key: string;
  classement: LocalPathClassement;
  numero: number | null;
  /** Noms distincts relevés au cadastre pour cette voie, du plus fréquent au moins fréquent. */
  noms: string[];
  /** Nombre de libellés cadastraux fusionnés dans l'entrée. */
  occurrences: number;
  /** Indices (dans la liste fournie) des libellés cadastraux fusionnés dans l'entrée. */
  members: number[];
}

interface EntryAccumulator {
  entry: CadastralEntry;
  nameCounts: Map<string, number>;
  coreKeys: Set<string>;
}

const coreKey = (core: string[]) => [...core].sort().join(" ");

/**
 * Liste des voies communales et chemins ruraux du cadastre : une entrée par numéro (les
 * libellés d'un même numéro sont fusionnés), à défaut par nom. Les libellés sans numéro ni
 * nom ne sont pas exploitables sémantiquement.
 */
export function buildCadastralEntries(
  cadastralPaths: Pick<
    CadastralRuralPathGeometry,
    "classement" | "numero" | "nom" | "fragment"
  >[],
): CadastralEntry[] {
  const byKey = new Map<string, EntryAccumulator>();

  const accumulate = (
    key: string,
    path: (typeof cadastralPaths)[number],
    index: number,
  ): void => {
    let acc = byKey.get(key);
    if (!acc) {
      acc = {
        entry: {
          key,
          classement: path.classement,
          numero: path.numero,
          noms: [],
          occurrences: 0,
          members: [],
        },
        nameCounts: new Map(),
        coreKeys: new Set(),
      };
      byKey.set(key, acc);
    }
    acc.entry.occurrences++;
    acc.entry.members.push(index);
    if (path.nom) {
      acc.nameCounts.set(path.nom, (acc.nameCounts.get(path.nom) ?? 0) + 1);
      acc.coreKeys.add(coreKey(analyzeName(path.nom).core));
    }
  };

  const usable = cadastralPaths
    .map((path, index) => ({ path, index }))
    .filter(
      ({ path }) =>
        !path.fragment && (path.numero !== null || path.nom !== null),
    );
  for (const { path, index } of usable.filter((p) => p.path.numero !== null)) {
    accumulate(`${path.classement}|${path.numero}`, path, index);
  }
  for (const { path, index } of usable.filter((p) => p.path.numero === null)) {
    const key = coreKey(analyzeName(path.nom!).core);
    // Un nom déjà connu d'une voie numérotée du même classement lui est rattaché.
    const numbered = [...byKey.values()].find(
      (acc) =>
        acc.entry.numero !== null &&
        acc.entry.classement === path.classement &&
        acc.coreKeys.has(key),
    );
    accumulate(
      numbered ? numbered.entry.key : `${path.classement}||${key}`,
      path,
      index,
    );
  }

  return [...byKey.values()].map(({ entry, nameCounts }) => ({
    ...entry,
    noms: [...nameCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([nom]) => nom),
  }));
}

export interface SemanticMatch {
  entry: CadastralEntry;
  troncons: BdTopoTronconCandidate[];
  /** `numero` : numéro de VC identique ; `nom` : noms rapprochés. */
  reason: "numero" | "nom";
  /** Meilleur score (0..~1,1) obtenu parmi les tronçons. */
  score: number;
}

interface PreparedEntry {
  entry: CadastralEntry;
  names: NameInfo[];
}

interface Pairing {
  score: number;
  reason: "numero" | "nom";
}

// Types de voie inconciliables : "Impasse de l'Arly" n'est pas "Chemin de l'Arly".
function hasTypeConflict(a: NameInfo, b: NameInfo): boolean {
  if (a.types.size === 0 || b.types.size === 0) return false;
  const hardA = [...a.types].filter((type) => !INTERCHANGEABLE_TYPES.has(type));
  const hardB = [...b.types].filter((type) => !INTERCHANGEABLE_TYPES.has(type));
  if (hardA.length === 0 && hardB.length === 0) return false;
  return (
    !hardA.some((type) => b.types.has(type)) &&
    !hardB.some((type) => a.types.has(type))
  );
}

function pair(prepared: PreparedEntry, names: NameInfo[]): Pairing | null {
  const { entry } = prepared;
  const isVc = entry.classement === LocalPathClassement.VOIE_COMMUNALE;
  let best: Pairing | null = null;

  // Un tronçon qui se dit explicitement "chemin rural" n'est pas une voie communale, et
  // inversement ; un tronçon d'une autre VC (autre numéro) non plus. Un seul de ses noms
  // suffit à l'exclure.
  const excluded = isVc
    ? names.some(
        (name) =>
          name.rural ||
          (name.vcNumero !== null && name.vcNumero !== entry.numero),
      )
    : names.some((name) => name.vcNumero !== null);
  if (excluded) return null;

  for (const candidate of names) {
    // Un chemin rural n'est pas porté par une "Route de X" qui ne dit pas "rural".
    if (!isVc && !candidate.rural && candidate.types.has("route")) continue;
    if (isVc && entry.numero !== null && candidate.vcNumero === entry.numero) {
      return { score: 1 + RURAL_TAG_BONUS, reason: "numero" };
    }

    for (const info of prepared.names) {
      const similarity = coreSimilarity(info.core, candidate.core);
      if (similarity < NAME_MATCH_MIN || hasTypeConflict(info, candidate)) {
        continue;
      }
      let score = similarity;
      if (!isVc && candidate.rural) score += RURAL_TAG_BONUS;
      if ([...info.types].some((type) => candidate.types.has(type))) {
        score += TYPE_BONUS;
      }
      if (!best || score > best.score) best = { score, reason: "nom" };
    }
  }
  return best;
}

export interface SemanticMatching {
  matches: SemanticMatch[];
  /** Entrées cadastrales sans aucun tronçon BD TOPO de même nom ni de même numéro. */
  unmatched: CadastralEntry[];
}

/**
 * Pour chaque entrée cadastrale, les tronçons BD TOPO qui portent le même nom ou le même
 * numéro de VC. Un tronçon n'est attribué qu'à l'entrée qui lui correspond le mieux.
 */
export function matchEntriesToTroncons(
  entries: CadastralEntry[],
  troncons: BdTopoTronconCandidate[],
): SemanticMatching {
  const prepared: PreparedEntry[] = entries.map((entry) => ({
    entry,
    names: entry.noms.map(analyzeName).filter((info) => info.core.length > 0),
  }));

  // Un même nom se répète sur de nombreux tronçons : analyse et appariement par nom distinct.
  const analyzed = new Map<string, NameInfo>();
  const infoOf = (name: string): NameInfo => {
    let info = analyzed.get(name);
    if (!info) {
      info = analyzeName(name);
      analyzed.set(name, info);
    }
    return info;
  };

  // Des centaines de tronçons portent les mêmes noms : on n'apparie chaque jeu de noms qu'une fois.
  const pairings = new Map<string, Pairing | null>();
  const cachedPair = (
    candidate: PreparedEntry,
    rawNames: string[],
    names: NameInfo[],
  ): Pairing | null => {
    const key = `${candidate.entry.key}\u0000${rawNames.join("\u0001")}`;
    if (!pairings.has(key)) pairings.set(key, pair(candidate, names));
    return pairings.get(key)!;
  };

  const claims = new Map<
    string,
    { prepared: PreparedEntry; pairing: Pairing }
  >();
  for (const troncon of troncons) {
    const names = (troncon.names ?? []).map(infoOf);
    if (names.length === 0) continue;
    for (const candidate of prepared) {
      const matchableByNumero =
        candidate.entry.classement === LocalPathClassement.VOIE_COMMUNALE &&
        candidate.entry.numero !== null;
      if (candidate.names.length === 0 && !matchableByNumero) continue;
      const pairing = cachedPair(candidate, troncon.names ?? [], names);
      if (!pairing) continue;
      const current = claims.get(troncon.cleabs);
      if (!current || pairing.score > current.pairing.score) {
        claims.set(troncon.cleabs, { prepared: candidate, pairing });
      }
    }
  }

  const byEntry = new Map<string, SemanticMatch>();
  for (const troncon of troncons) {
    const claim = claims.get(troncon.cleabs);
    if (!claim) continue;
    const { entry } = claim.prepared;
    const match = byEntry.get(entry.key) ?? {
      entry,
      troncons: [],
      reason: claim.pairing.reason,
      score: 0,
    };
    match.troncons.push(troncon);
    match.score = Math.max(match.score, claim.pairing.score);
    if (claim.pairing.reason === "numero") match.reason = "numero";
    byEntry.set(entry.key, match);
  }

  return {
    matches: entries.flatMap((entry) => byEntry.get(entry.key) ?? []),
    unmatched: entries.filter((entry) => !byEntry.has(entry.key)),
  };
}

// Nom BD TOPO le plus présent (en longueur) parmi les tronçons, hors codes "VC n".
function dominantTronconName(
  troncons: BdTopoTronconCandidate[],
): string | null {
  const lengthByName = new Map<string, number>();
  for (const troncon of troncons) {
    const name = (troncon.names ?? []).find(
      (candidate) => analyzeName(candidate).core.length > 0,
    );
    if (name) {
      lengthByName.set(name, (lengthByName.get(name) ?? 0) + troncon.longueur);
    }
  }
  return (
    [...lengthByName.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
  );
}

export interface SemanticAssembly {
  paths: AssembledLocalPath[];
  /** Indices des libellés cadastraux dont la voie a été retrouvée par son nom ou son numéro. */
  matchedIndexes: Set<number>;
}

/**
 * Variante de `assembleLocalPaths` fondée sur les noms : même entrée (tronçons BD TOPO et
 * libellés cadastraux), mais le filaire cadastral n'est pas utilisé pour apparier. Il ne
 * sert qu'à écarter les tronçons homonymes situés loin de tout libellé de la voie.
 */
export async function assembleLocalPathsBySemantic(
  candidates: BdTopoTronconCandidate[],
  cadastralPaths: CadastralRuralPathGeometry[],
): Promise<SemanticAssembly> {
  const { matches } = matchEntriesToTroncons(
    buildCadastralEntries(cadastralPaths),
    candidates,
  );

  const paths: AssembledLocalPath[] = [];
  const matchedIndexes = new Set<number>();
  for (const match of matches) {
    const labels = match.entry.members.map((i) => cadastralPaths[i].path);
    const chains = (await chainTroncons(match.troncons)).filter((chain) =>
      isNearLabels(chain, labels),
    );
    if (chains.length === 0) continue;

    match.entry.members.forEach((i) => matchedIndexes.add(i));
    const nom = match.entry.noms[0] ?? dominantTronconName(match.troncons);
    chains.forEach((segments, index) => {
      paths.push({
        key:
          chains.length > 1 ? `${match.entry.key}#${index}` : match.entry.key,
        numero: match.entry.numero,
        nom,
        classement: match.entry.classement,
        segments,
      });
    });
  }
  return { paths, matchedIndexes };
}

// Une voie homonyme d'un autre hameau n'a aucun libellé de la voie à proximité.
function isNearLabels(
  chain: AssembledSegment[],
  labels: LineString[],
): boolean {
  return chain.some((segment) =>
    segment.path.coordinates.some(
      (position) => distanceToLines(position, labels) <= HOMONYM_MAX_METERS,
    ),
  );
}

// ---------------------------------------------------------------------------
// Voies nommées explicitement "chemin rural" / "voie communale" dans la BD TOPO
// ---------------------------------------------------------------------------

// Abréviations des noms BD TOPO "collaboratifs" (en capitales) pour l'affichage.
const DISPLAY_TYPES: Record<string, string> = {
  che: "Chemin",
  chem: "Chemin",
  rte: "Route",
  imp: "Impasse",
  mte: "Montée",
  sent: "Sentier",
  r: "Rue",
  all: "Allée",
  pas: "Passage",
};
const DISPLAY_LOWERCASE = new Set([
  "de",
  "des",
  "du",
  "la",
  "le",
  "les",
  "au",
  "aux",
  "et",
]);

const capitalize = (word: string) =>
  word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();

/** "CHE RURAL DE BOSHE A CHATILLON" → "Chemin Rural de Boshe à Chatillon". */
export function prettifyBdTopoName(name: string): string {
  if (/\p{Ll}/u.test(name)) return name;
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((word, index) => {
      const lower = word.toLowerCase();
      if (index === 0 && DISPLAY_TYPES[lower]) return DISPLAY_TYPES[lower];
      if (index > 0 && (lower === "a" || lower === "à")) return "à";
      if (index > 0 && DISPLAY_LOWERCASE.has(lower)) return lower;
      const elision = /^([dl])['’](.+)$/i.exec(word);
      if (elision) {
        return `${elision[1].toLowerCase()}'${capitalize(elision[2])}`;
      }
      return word.split("-").map(capitalize).join("-");
    })
    .join(" ");
}

interface BdTopoVoieIdentity {
  classement: LocalPathClassement;
  numero: number | null;
  nom: string | null;
}

// Classement, numéro et nom qu'un tronçon tient de ses noms BD TOPO, s'ils le désignent
// explicitement comme chemin rural ou voie communale. Un tronçon aux noms contradictoires
// (rural et VC) est ignoré.
function bdTopoIdentity(
  troncon: BdTopoTronconCandidate,
): BdTopoVoieIdentity | null {
  const names = (troncon.names ?? []).map(prettifyBdTopoName);
  const classified = names.flatMap((name) => {
    const classement = classifyBdTopoName(name);
    return classement ? [{ name, classement }] : [];
  });
  const classements = new Set(classified.map((c) => c.classement));
  if (classements.size !== 1) return null;
  const [classement] = classements;

  const parsed = classified.map(({ name }) =>
    parseLocalPathLabel([name], classement),
  );
  const numero = parsed.find((p) => p.numero !== null)?.numero ?? null;
  // "VC 218" ne porte que le numéro : le nom est celui de la BAN ("Route de Serravaz").
  const otherNames = names.filter((name) => !classifyBdTopoName(name));
  const nom =
    parsed.find((p) => p.nom !== null)?.nom ??
    otherNames.find((name) => analyzeName(name).core.length > 0) ??
    null;
  if (numero === null && nom === null) return null;
  return { classement, numero, nom };
}

// Même voie : même classement et même numéro, ou à défaut des noms équivalents.
function isSameVoieIdentity(
  a: BdTopoVoieIdentity,
  b: BdTopoVoieIdentity,
): boolean {
  if (a.classement !== b.classement) return false;
  if (a.numero !== null && b.numero !== null) return a.numero === b.numero;
  if (!a.nom || !b.nom) return false;
  const nameA = analyzeName(a.nom);
  const nameB = analyzeName(b.nom);
  return (
    coreSimilarity(nameA.core, nameB.core) >= NAME_MATCH_MIN &&
    !hasTypeConflict(nameA, nameB)
  );
}

/**
 * Voies que la BD TOPO nomme explicitement "chemin rural" ou "voie communale" et qui ne sont
 * pas déjà dans `existing` (voies issues du cadastre). Seuls les tronçons qu'aucune voie
 * existante n'utilise sont considérés. Une voie qui correspond à un libellé cadastral non
 * assemblé en reprend le numéro et le nom.
 */
export async function assembleLocalPathsFromBdTopoNames(
  candidates: BdTopoTronconCandidate[],
  existing: AssembledLocalPath[],
  cadastralPaths: CadastralRuralPathGeometry[],
): Promise<AssembledLocalPath[]> {
  const used = new Set(
    existing.flatMap((path) =>
      path.segments.flatMap((segment) =>
        segment.sourceRef ? [segment.sourceRef] : [],
      ),
    ),
  );
  const existingIdentities: BdTopoVoieIdentity[] = existing;
  const cadastralEntries = buildCadastralEntries(cadastralPaths).map(
    (entry) => ({ ...entry, nom: entry.noms[0] ?? null }),
  );

  const groups = new Map<
    string,
    { identity: BdTopoVoieIdentity; troncons: BdTopoTronconCandidate[] }
  >();
  for (const troncon of candidates) {
    if (used.has(troncon.cleabs)) continue;
    const identity = bdTopoIdentity(troncon);
    if (!identity) continue;
    const group = [...groups.values()].find((g) =>
      isSameVoieIdentity(g.identity, identity),
    );
    if (group) {
      group.troncons.push(troncon);
      group.identity.numero ??= identity.numero;
      group.identity.nom ??= identity.nom;
    } else {
      const base = `bdtopo|${identity.classement}|${identity.numero ?? ""}|${coreKey(analyzeName(identity.nom ?? "").core)}`;
      let key = base;
      for (let i = 2; groups.has(key); i++) key = `${base}~${i}`;
      groups.set(key, { identity: { ...identity }, troncons: [troncon] });
    }
  }

  const paths: AssembledLocalPath[] = [];
  const keys = new Set(existing.map((path) => path.key));
  const uniqueKey = (base: string) => {
    let key = base;
    for (let i = 2; keys.has(key); i++) key = `${base}~${i}`;
    keys.add(key);
    return key;
  };
  for (const [groupKey, { identity, troncons }] of groups) {
    if (existingIdentities.some((path) => isSameVoieIdentity(path, identity))) {
      continue;
    }
    const cadastral = cadastralEntries.find((entry) =>
      isSameVoieIdentity(entry, identity),
    );
    const voie: BdTopoVoieIdentity = cadastral
      ? {
          classement: cadastral.classement,
          numero: cadastral.numero ?? identity.numero,
          nom: cadastral.nom ?? identity.nom,
        }
      : identity;
    const key = cadastral ? `${cadastral.key}~bdtopo` : groupKey;

    const chains = joinPathsAcrossGaps(
      (await chainTroncons(troncons)).map((segments) => ({
        key,
        ...voie,
        segments,
      })),
    );
    chains.forEach((path, index) => {
      paths.push({
        ...path,
        key: uniqueKey(chains.length > 1 ? `${key}#${index}` : key),
      });
    });
  }
  return paths;
}
