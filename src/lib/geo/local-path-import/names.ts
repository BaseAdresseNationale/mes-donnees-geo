import { LocalPathClassement } from "@/generated/prisma/browser";
import { isVoieCommunaleLabel, parseLocalPathLabel } from "./labels";
import {
  NAME_MATCH_MIN,
  WORD_FUZZY_MIN_LENGTH,
  WORD_MATCH_MIN,
} from "./settings";

// Comparaison des noms de voie, écrits différemment au cadastre ("Chemin rural dit du
// Châble") et dans la BD TOPO ("CHE RURAL DIT DU CHABLE").

const ABBREVIATIONS: Record<string, string> = {
  che: "chemin",
  chem: "chemin",
  rte: "route",
  imp: "impasse",
  mte: "montee",
  sent: "sentier",
  st: "saint",
  ste: "sainte",
};
// Abréviations trop courtes pour être sûres hors du premier mot ("R DU CRUZ").
const LEADING_ABBREVIATIONS: Record<string, string> = {
  r: "rue",
  all: "allee",
  pas: "passage",
};
// Types qui se confondent d'une source à l'autre ("Chemin de X" au cadastre, "Route de X" en
// BD TOPO)…
const INTERCHANGEABLE_TYPES = new Set(["chemin", "route", "voie", "sentier"]);
// … et types qui désignent une voie différente de même nom.
const DISTINCTIVE_TYPES = new Set([
  "rue",
  "impasse",
  "montee",
  "allee",
  "passage",
  "sente",
  "ruelle",
  "place",
]);
const IGNORED_WORDS = new Set(
  "dit dite communale de du des la le les l d au aux a en et".split(" "),
);
// Code de voie communale dans un nom BD TOPO : "VC 12", "V.C.N.230", "VCNo230".
const VC_CODE = /(?:^|\s)v ?c(?: ?n)?(?: ?o)? ?\d+/g;

export interface NameInfo {
  /** Mots significatifs : sans type de voie, mots de liaison ni statut. */
  words: string[];
  types: Set<string>;
  rural: boolean;
  /** Numéro de voie communale porté par le nom ("VC 12"), le cas échéant. */
  vcNumero: number | null;
}

export function analyzeName(raw: string): NameInfo {
  const vcNumero = isVoieCommunaleLabel([raw])
    ? parseLocalPathLabel([raw], LocalPathClassement.VOIE_COMMUNALE).numero
    : null;
  const tokens = raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/['’\-.°º,]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(VC_CODE, " ")
    .replace(/\bc r\b/g, "rural")
    .split(/\s+/)
    .filter(Boolean)
    .map(
      (word, index) =>
        ABBREVIATIONS[word] ??
        (index === 0 ? LEADING_ABBREVIATIONS[word] : undefined) ??
        word,
    );

  const info: NameInfo = {
    words: [],
    types: new Set(),
    rural: false,
    vcNumero,
  };
  for (const token of tokens) {
    if (token === "rural" || token === "rurale") info.rural = true;
    else if (INTERCHANGEABLE_TYPES.has(token) || DISTINCTIVE_TYPES.has(token)) {
      info.types.add(token);
    } else if (!IGNORED_WORDS.has(token)) info.words.push(token);
  }
  return info;
}

const distinctiveTypes = (info: NameInfo) =>
  [...info.types].filter((type) => DISTINCTIVE_TYPES.has(type));

/** Identité d'un nom : ses mots dans un ordre fixe, et son type s'il est distinctif. */
export function nameKey(nom: string): string {
  const info = analyzeName(nom);
  const words = info.words.length > 0 ? info.words : [nom.toLowerCase()];
  return [...words, ...distinctiveTypes(info)].sort().join(" ");
}

function levenshteinDistance(a: string, b: string): number {
  let previousRow = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 0; i < a.length; i++) {
    const row = [i + 1];
    for (let j = 0; j < b.length; j++) {
      row.push(
        Math.min(
          row[j] + 1,
          previousRow[j + 1] + 1,
          previousRow[j] + (a[i] === b[j] ? 0 : 1),
        ),
      );
    }
    previousRow = row;
  }
  return previousRow[b.length];
}

function wordSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  const longest = Math.max(a.length, b.length);
  const shortest = Math.min(a.length, b.length);
  // Le second test évite un calcul coûteux : la distance vaut au moins l'écart de longueur.
  if (shortest < WORD_FUZZY_MIN_LENGTH || shortest / longest < WORD_MATCH_MIN) {
    return 0;
  }
  const similarity = 1 - levenshteinDistance(a, b) / longest;
  return similarity >= WORD_MATCH_MIN ? similarity : 0;
}

function hasTypeConflict(a: NameInfo, b: NameInfo): boolean {
  if (a.types.size === 0 || b.types.size === 0) return false;
  const distinctiveA = distinctiveTypes(a);
  const distinctiveB = distinctiveTypes(b);
  if (distinctiveA.length === 0 && distinctiveB.length === 0) return false;
  return (
    !distinctiveA.some((type) => b.types.has(type)) &&
    !distinctiveB.some((type) => a.types.has(type))
  );
}

/**
 * Similarité (0..1) de deux noms, indifférente à l'ordre des mots (certains libellés sont à
 * l'envers) ; 0 si leurs types sont inconciliables ("Impasse de l'Arly" / "Chemin de l'Arly").
 */
export function nameSimilarity(a: NameInfo, b: NameInfo): number {
  if (a.words.length === 0 || b.words.length === 0) return 0;
  if (hasTypeConflict(a, b)) return 0;
  const best = (word: string, others: string[]) =>
    Math.max(...others.map((other) => wordSimilarity(word, other)));
  const sum =
    a.words.reduce((total, word) => total + best(word, b.words), 0) +
    b.words.reduce((total, word) => total + best(word, a.words), 0);
  return sum / (a.words.length + b.words.length);
}

export function isSameName(a: string, b: string): boolean {
  return nameSimilarity(analyzeName(a), analyzeName(b)) >= NAME_MATCH_MIN;
}

// ---------------------------------------------------------------------------
// Affichage des noms BD TOPO en capitales
// ---------------------------------------------------------------------------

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
const DISPLAY_LOWERCASE = new Set("de des du la le les au aux et".split(" "));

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
