import { LocalPathClassement } from "@/generated/prisma/browser";

// Les libellés cadastraux (zoncommuni) sont saisis à la main : abréviations ("C.R.",
// "V.C.", "VC-N.245", "Chin"), numéros écrits de multiples façons ("n°9", "n.210", "No23",
// "VCNo230"), mots dans le désordre ou dupliqués. Ce module les détecte et en extrait un
// numéro et un nom propres.

// `\b` ne comprend pas les lettres accentuées ("Crôt" contient "Cr" suivi d'un "ô") :
// on délimite les mots avec des assertions Unicode.
const START = "(?<![\\p{L}\\d])";
const END = "(?![\\p{L}\\d])";

// "C.R." (parfois collé : "C.R.dit"), tolérant aux espaces et à l'absence de points.
const CR_ABBREVIATION = new RegExp(`${START}C\\.?\\s?R${END}\\.?`, "giu");
const RURAL_WORD = new RegExp(`${START}rural${END}`, "iu");
// "V.C.", "VC", "VC-N.245", "V.C.N.230", "VCNo230"…
const VC_ABBREVIATION = new RegExp(
  `${START}V\\.?\\s?C${END}\\.?|${START}V\\.?C\\.?\\s?-?\\s?N`,
  "iu",
);
// Code VC avec son numéro : "V.C.N.230", "VC-N°236", "VCNo230".
const VC_NUMBER = new RegExp(
  `${START}V\\.?\\s?C\\.?\\s?-?\\s?N?[°ºo]?\\.?\\s?-?\\s?(\\d+)`,
  "giu",
);
// Numéro seul : "n°9", "nº 1", "n.210", "No23", "N° 108".
const PLAIN_NUMBER = new RegExp(`${START}n[°ºo]?\\.?\\s?(\\d+)(?!\\d)`, "giu");
// Ce qui précède le numéro d'une autre voie, simple repère dans le nom : "à la Route
// départementale nº 994", "de la R.D. n°48", "à la voie communale nº 1".
const OTHER_ROAD = new RegExp(
  `${START}(?:départementale|nationale|[RC]\\.?\\s?[DN]\\.?|(?:à|de) la voie communale)\\s*$`,
  "iu",
);

const PATH_WORD = /^(chemin|chin|chem|sentier)$/i;
// Chemins qui ne peuvent pas être une voie communale ou un chemin rural : ils appartiennent
// aux riverains (exploitation), au département ou à l'État.
const FOREIGN_PATH = new RegExp(
  `d['’]\\s?exp|d[ée]partement|grande\\s+communication|int[ée]r[êe]t|halage|${START}de\\s+fer${END}|${START}[CR]\\.?\\s?[DN]${END}`,
  "iu",
);
const RURAL_KEYWORD = /^(chemin|chin|chem|ch|rural|c\.?r\.?)$/i;
const VOIE_COMMUNALE_KEYWORD = /^(voie|communale|v\.?c\.?)$/i;
const FRAGMENT_KEYWORD = /^(chemin|rural|c\.?r\.?)$/i;
const ROAD_TYPE =
  /^(route|rte|chemin|chem|rue|impasse|allée|montée|passage|sentier)$/i;
// Mots de liaison seuls ("de", "l'") et, au début d'un nom, élisions collées à un mot ("d'Ivoray").
const CONNECTOR =
  /^(de|des|du|la|le|les|au|aux|à|en|sur|sous|vers|d['’]|l['’])$/i;
const LEADING_CONNECTOR = /^([dl]['’].*)$/i;

function wordsOf(parts: string[]): string[] {
  return parts.flatMap((part) => part.split(/\s+/)).filter(Boolean);
}

export function isRuralPathFragment(parts: string[] | undefined): boolean {
  const words = wordsOf(parts ?? []);
  return words.length === 1 && FRAGMENT_KEYWORD.test(words[0]);
}

export function isRuralPathLabel(parts: string[] | undefined): boolean {
  if (!parts) return false;
  const text = parts.join(" ");
  const lowerParts = parts.map((part) => part.toLowerCase());
  return (
    (lowerParts.includes("chemin") && lowerParts.includes("rural")) ||
    RURAL_WORD.test(text) ||
    new RegExp(CR_ABBREVIATION.source, "iu").test(text) ||
    isRuralPathFragment(parts)
  );
}

export function isVoieCommunaleLabel(parts: string[] | undefined): boolean {
  if (!parts) return false;
  const lowerParts = parts.map((part) => part.toLowerCase());
  return (
    (lowerParts.includes("voie") && lowerParts.includes("communale")) ||
    VC_ABBREVIATION.test(parts.join(" "))
  );
}

/**
 * Chemin nommé par le cadastre sans dire s'il est rural ou communal ("Chemin de la Brasque") :
 * la commune devra le qualifier.
 */
export function isUnclassifiedPathLabel(parts: string[] | undefined): boolean {
  return (
    wordsOf(parts ?? []).some((word) => PATH_WORD.test(word)) &&
    !isRuralPathLabel(parts) &&
    !isVoieCommunaleLabel(parts) &&
    !FOREIGN_PATH.test(parts!.join(" "))
  );
}

/**
 * Classement explicitement porté par un nom de tronçon BD TOPO ("CHE RURAL DIT DU CHABLE",
 * "Chemin rural…", "C.R. …", "VC 12", "Voie communale…"), ou `null`. Contrairement aux
 * libellés cadastraux, "Chemin" seul ne suffit pas : c'est un type de voie courant.
 */
export function classifyBdTopoName(name: string): LocalPathClassement | null {
  const rural =
    RURAL_WORD.test(name) ||
    new RegExp(CR_ABBREVIATION.source, "iu").test(name);
  const communale =
    /voie\s+communale/i.test(name) || VC_ABBREVIATION.test(name);
  if (rural === communale) return null;
  return rural
    ? LocalPathClassement.CHEMIN_RURAL
    : LocalPathClassement.VOIE_COMMUNALE;
}

// Certaines communes fournissent le libellé à l'envers (ex. finit par "Chemin" au lieu
// de commencer par lui) : on remet le tableau dans le bon sens avant de le parser.
export function normalizePartsOrder(
  parts: string[],
  classement: LocalPathClassement | null,
): string[] {
  if (parts.length === 0) return parts;
  const isLeadWord = (word: string) =>
    (classement === LocalPathClassement.VOIE_COMMUNALE
      ? VOIE_COMMUNALE_KEYWORD
      : RURAL_KEYWORD
    ).test(word);
  const startsWithLead = isLeadWord(
    parts[0].split(/\s+/).filter(Boolean)[0] ?? "",
  );
  const lastWords = parts[parts.length - 1].split(/\s+/).filter(Boolean);
  const endsWithLead = isLeadWord(lastWords[lastWords.length - 1] ?? "");
  return !startsWithLead && endsWithLead ? [...parts].reverse() : parts;
}

// Forme comparable d'un mot (accents, casse et abréviations courantes ignorés).
function comparable(word: string): string {
  const plain = word
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  return plain === "rte" ? "route" : plain === "chem" ? "chemin" : plain;
}

// Un libellé répété ("Route du Lac Route du Lac") est réduit à son motif, y compris si la
// répétition est à l'envers ("Communal du Chemin Chemin du Communal").
function collapseRepetition(words: string[]): string[] {
  const keys = words.map(comparable);
  for (let period = 1; period <= words.length / 2; period++) {
    if (
      words.length % period === 0 &&
      keys.every((key, i) => key === keys[i % period])
    ) {
      return words.slice(0, period);
    }
  }
  const half = words.length / 2;
  if (keys.every((key, i) => key === keys[keys.length - 1 - i])) {
    if (Number.isInteger(half) && half > 1) {
      return ROAD_TYPE.test(words[0])
        ? words.slice(0, half)
        : words.slice(half);
    }
  }
  return words;
}

// "de-la", "de-sur-le" : mots de liaison collés par un tiret, comptés comme séparés.
function splitConnectorHyphens(word: string): string[] {
  const pieces = word.split("-");
  return pieces.length > 1 && pieces.every((piece) => CONNECTOR.test(piece))
    ? pieces
    : [word];
}

function extractNumero(text: string): {
  numero: number | null;
  rest: string;
} {
  const vcCodes = [...text.matchAll(VC_NUMBER)];
  if (vcCodes.length > 0) {
    // Le code peut être répété dans le libellé ("(VC-n.102) … VCN-102") : on les retire tous.
    return {
      numero: Number(vcCodes[0][1]),
      rest: text.replace(VC_NUMBER, " "),
    };
  }
  const match = [...text.matchAll(PLAIN_NUMBER)].find(
    ({ index }) => !OTHER_ROAD.test(text.slice(0, index)),
  );
  if (!match) return { numero: null, rest: text };
  const after = match.index + match[0].length;
  return {
    numero: Number(match[1]),
    rest: `${text.slice(0, match.index)} ${text.slice(after)}`,
  };
}

function prefixIfLiaison(nom: string, prefix: string): string {
  return /^(de|des|du)\b/i.test(nom) || /^d['’]/i.test(nom)
    ? `${prefix} ${nom}`
    : nom;
}

// Libellés écrits à l'envers ("Brans des", "Socrie de Route") : un nom ne finit pas par un
// mot de liaison ni par un type de voie, sauf s'il commence lui-même par un type de voie.
const isLeadingConnector = (word: string) =>
  CONNECTOR.test(word) || LEADING_CONNECTOR.test(word);

function restoreWordOrder(words: string[]): string[] {
  const first = words[0];
  const last = words[words.length - 1];
  // "Crot Route du" : le nom est passé devant son type de voie.
  const typeIndex = words.findIndex((word) => ROAD_TYPE.test(word));
  if (typeIndex > 0 && CONNECTOR.test(last)) {
    return [...words.slice(typeIndex), ...words.slice(0, typeIndex)];
  }
  const isReversed =
    words.length > 1 &&
    ((ROAD_TYPE.test(last) && !ROAD_TYPE.test(first)) ||
      (CONNECTOR.test(last) &&
        !isLeadingConnector(first) &&
        !ROAD_TYPE.test(first)));
  const ordered = isReversed ? [...words].reverse() : [...words];
  // Un mot de liaison final est le début d'un texte coupé : on l'écarte.
  while (ordered.length > 0 && CONNECTOR.test(ordered[ordered.length - 1])) {
    ordered.pop();
  }
  return ordered;
}

// "Ancien chemin vicinal", "Chemin des" : rien qui désigne un chemin en particulier.
function isGenericName(words: string[]): boolean {
  return words.every(
    (word) =>
      PATH_WORD.test(word) ||
      CONNECTOR.test(word) ||
      /^(ancien|vicinal|ordinaire)$/i.test(word),
  );
}

/**
 * Numéro et nom d'un libellé "chemin rural" ou "voie communale" (ex. "Chemin rural n° 108
 * dit de la Barosserie" → 108 / "Chemin de la Barosserie"). Les mots-clés du classement
 * et les codes (numéros, "(VC-N.204)", "dit") sont retirés, l'ordre des mots est rétabli
 * si le libellé est à l'envers. Sans classement, le nom garde son "Chemin".
 */
export function parseLocalPathLabel(
  parts: string[],
  classement: LocalPathClassement | null,
): { numero: number | null; nom: string | null } {
  const isRural = classement === LocalPathClassement.CHEMIN_RURAL;
  const isKeyword = (word: string) =>
    classement !== null &&
    (isRural ? RURAL_KEYWORD : VOIE_COMMUNALE_KEYWORD).test(word);

  // Sans classement, une parenthèse est une précision de lieu ("(Eglise)"), pas un code.
  const text =
    classement === null
      ? parts.join(" ").replace(/\([^)\d]*\)/g, " ")
      : parts.join(" ");
  const withoutCodes = text
    .replace(/\([^)]*\)/g, (group) => ` ${group.slice(1, -1)} `)
    .replace(CR_ABBREVIATION, " ");
  const { numero, rest } = extractNumero(withoutCodes);

  const words = restoreWordOrder(
    collapseRepetition(
      wordsOf([rest.replace(/[()<]/g, " ")])
        .flatMap(splitConnectorHyphens)
        .filter(
          (word) =>
            /[\p{L}\d]/u.test(word) &&
            !isKeyword(word) &&
            !/^dite?$/i.test(word),
        ),
    ),
  );

  if (classement === null) {
    const start = words.findIndex((word) => !CONNECTOR.test(word));
    const nom = words
      .slice(Math.max(0, start))
      .map((word) => (/^(chin|chem)$/i.test(word) ? "Chemin" : word))
      .join(" ");
    return { numero, nom: isGenericName(words) ? null : nom };
  }

  const nom = words.join(" ").trim();
  return {
    numero,
    nom: nom ? prefixIfLiaison(nom, isRural ? "Chemin" : "Voie") : null,
  };
}
