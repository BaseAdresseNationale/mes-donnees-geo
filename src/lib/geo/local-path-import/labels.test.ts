import { describe, expect, it } from "@jest/globals";
import { LocalPathClassement } from "@/generated/prisma/browser";
import {
  classifyBdTopoName,
  isRuralPathFragment,
  isRuralPathLabel,
  isUnclassifiedPathLabel,
  isVoieCommunaleLabel,
  normalizePartsOrder,
  parseLocalPathLabel,
} from "./labels";

const { CHEMIN_RURAL, VOIE_COMMUNALE } = LocalPathClassement;

const parse = (parts: string[], classement: LocalPathClassement) =>
  parseLocalPathLabel(normalizePartsOrder(parts, classement), classement);

describe("détection des libellés (commune 74183)", () => {
  it.each([
    ["Chemin | rural | dit | de | Cordon"],
    ["C.R. | dit | de | Messy"],
    ["Planet | du | C.R.dit"],
    ["Chin | rural | dit | de | Sur | le | Mont"],
    ["rural | dit | de | Don"],
  ])("reconnaît le chemin rural « %s »", (label) => {
    expect(isRuralPathLabel(label.split(" | "))).toBe(true);
  });

  it.each([
    ["Voie | communale | n.210 | dite | de | la | Grange"],
    ["VC-N.245 | Chemin | des | Seujets"],
    ["(V.C.N.230) | Route | des | Asnières"],
    ["VCNo230 | dite | d'Asnières-d'en-bas"],
    ["Chemin | de | Guillard | (VCN-207)"],
  ])("reconnaît la voie communale « %s »", (label) => {
    expect(isVoieCommunaleLabel(label.split(" | "))).toBe(true);
  });

  it.each([
    ["Route | de | Sommand | (C.D.N.308)"],
    ["Chemin | départemental | n.907 | d'Annemasse"],
    ["Impasse | des | Lapiaz"],
  ])("ignore « %s »", (label) => {
    const parts = label.split(" | ");
    expect(isRuralPathLabel(parts)).toBe(false);
    expect(isVoieCommunaleLabel(parts)).toBe(false);
  });

  it("ne confond pas « Crôt » ou « Créan » avec l'abréviation C.R.", () => {
    expect(isRuralPathLabel(["Route", "du", "Crôt"])).toBe(false);
    expect(isRuralPathLabel(["(VC-N.20)", "Route", "de", "Créan"])).toBe(false);
  });

  it("repère les fragments « Chemin », « rural » et « C.R. » seuls", () => {
    expect(isRuralPathFragment(["Chemin"])).toBe(true);
    expect(isRuralPathFragment(["C.R."])).toBe(true);
    expect(isRuralPathFragment(["Chemin", "rural"])).toBe(false);
  });
});

describe("parseLocalPathLabel (commune 74183)", () => {
  it.each([
    [
      "Chemin | rural | dit | de | la | Charmette",
      null,
      "Chemin de la Charmette",
    ],
    ["Chemin | rural | n.3 | dit | des | Clos", 3, "Chemin des Clos"],
    ["C.R. | dit | de | Vervanne", null, "Chemin de Vervanne"],
    ["Planet | du | C.R.dit", null, "Chemin du Planet"],
    ["Brans | des | rural | Chemin", null, "Chemin des Brans"],
    ["dit | du | Châble | rural | Chemin", null, "Chemin du Châble"],
    [
      "Trébiet | à | l'Arly | de | rural | Chemin",
      null,
      "Chemin de l'Arly à Trébiet",
    ],
    ["Chemin | rural | Gréadan", null, "Gréadan"],
    ["Chemin | rural", null, null],
  ])("chemin rural « %s »", (label, numero, nom) => {
    expect(parse(label.split(" | "), CHEMIN_RURAL)).toEqual({ numero, nom });
  });

  it.each([
    [
      "Voie | communale | n.210 | dite | de | la | Grange",
      210,
      "Voie de la Grange",
    ],
    ["Voie | communale | N°9 | dite | des | Briffes", 9, "Voie des Briffes"],
    [
      "Voie | communale | No23 | dite | de | Chez | Sauge",
      23,
      "Voie de Chez Sauge",
    ],
    ["VCNo230 | dite | d'Asnières-d'en-bas", 230, "Voie d'Asnières-d'en-bas"],
    ["(V.C.N.230) | Route | des | Asnières", 230, "Route des Asnières"],
    ["VC-N.245 | Chemin | des | Seujets", 245, "Chemin des Seujets"],
    [
      "V.C. | n.239 | dite | de | la | Croix | de | Cortet",
      239,
      "Voie de la Croix de Cortet",
    ],
    [
      "(V.C.N.226) | chemin | de | Bieugey | chemin | de | Bieugey",
      226,
      "chemin de Bieugey",
    ],
    ["Bellecombe | de | dite | N.243 | V.C", 243, "Voie de Bellecombe"],
    ["(VC-N.212)", 212, null],
    ["Voie | communale | N.217", 217, null],
  ])("voie communale « %s »", (label, numero, nom) => {
    expect(parse(label.split(" | "), VOIE_COMMUNALE)).toEqual({ numero, nom });
  });

  it("garde les accents et ne prend pas « Cr… » pour C.R.", () => {
    expect(
      parse(["(VC-N.20)", "Route", "de", "Créan"], VOIE_COMMUNALE),
    ).toEqual({ numero: 20, nom: "Route de Créan" });
    expect(
      parse(
        ["Chemin", "rural", "du", "Crêt-Roti", "à", "la", "Charmette"],
        CHEMIN_RURAL,
      ),
    ).toEqual({ numero: null, nom: "Chemin du Crêt-Roti à la Charmette" });
  });

  it("dédoublonne les noms répétés et retire les codes répétés", () => {
    expect(
      parse(
        [
          "(VC-n.102)",
          "Route",
          "de",
          "Jourdy",
          "Route",
          "de",
          "Jourdy",
          "VCN-102",
        ],
        VOIE_COMMUNALE,
      ),
    ).toEqual({ numero: 102, nom: "Route de Jourdy" });
    expect(
      parse(
        ["chemin", "de", "la", "Forêt", "chemin", "de-la", "Forêt"],
        VOIE_COMMUNALE,
      ),
    ).toEqual({ numero: null, nom: "chemin de la Forêt" });
  });

  it.each([
    ["Voie communale nº 1", VOIE_COMMUNALE, 1, null],
    [
      "V.C. nº6 du R.D. nº994 à la Garrissonie",
      VOIE_COMMUNALE,
      6,
      "Voie du R.D. nº994 à la Garrissonie",
    ],
    [
      "Chemin rural de la Route départementale nº 994 à Piou",
      CHEMIN_RURAL,
      null,
      "Chemin de la Route départementale nº 994 à Piou",
    ],
    [
      "C.R. de la R.D. n°418 à la R.N. n°579",
      CHEMIN_RURAL,
      null,
      "Chemin de la R.D. n°418 à la R.N. n°579",
    ],
  ])(
    "lit « nº » sans prendre le numéro d'une autre route : « %s »",
    (label, classement, numero, nom) => {
      expect(parse(label.split(" "), classement)).toEqual({ numero, nom });
    },
  );

  it("remet le type de voie devant le nom", () => {
    expect(parse(["Crot", "Route", "du", "(VCN-202)"], VOIE_COMMUNALE)).toEqual(
      {
        numero: 202,
        nom: "Route du Crot",
      },
    );
  });

  it("remet à l'endroit un nom écrit à l'envers", () => {
    expect(
      parse(["Socrie", "de", "Route", "(VC-N.207)"], VOIE_COMMUNALE),
    ).toEqual({ numero: 207, nom: "Route de Socrie" });
  });

  it("écarte un mot de liaison final (texte coupé)", () => {
    expect(
      parse(
        ["(VC-N.211)", "Route", "du", "Pré", "de", "la", "Cour", "des"],
        VOIE_COMMUNALE,
      ),
    ).toEqual({ numero: 211, nom: "Route du Pré de la Cour" });
    expect(parse(["Chemin", "rural", "dit", "de"], CHEMIN_RURAL)).toEqual({
      numero: null,
      nom: null,
    });
  });
});

describe("chemins sans classement", () => {
  it.each([
    ["Chemin de la Brasque", true],
    ["Ancien chemin de Saint-Zacharie", true],
    ["Sentier Guillaume Apollinaire", true],
    ["Chemin rural dit des Clos", false],
    ["Chemin de Guillard (VCN-207)", false],
    ["Chemin", false],
    ["Route de Nans", false],
    ["Chemin d'exploitation", false],
    ["Chemin d'expl.", false],
    ["Chemin départemental n.907 d'Annemasse", false],
    ["Chemin de Grande Communication n°2 de Gémenos", false],
    ["Chemin d'intérêt Commun n°30 de Gémenos", false],
    ["Chemin de halage", false],
    ["Chemin de fer de Tours", false],
  ])("« %s » → %s", (label, expected) => {
    expect(isUnclassifiedPathLabel(label.split(" "))).toBe(expected);
  });

  it.each([
    ["Chemin de la Mine", null, "Chemin de la Mine"],
    ["Chemin dit des Excursionnistes", null, "Chemin des Excursionnistes"],
    ["Lilas des Chemin", null, "Chemin des Lilas"],
    ["Communal du Chemin Chemin du Communal", null, "Chemin du Communal"],
    [
      "des chemin de la Ferme du Chateau",
      null,
      "chemin de la Ferme du Chateau",
    ],
    ["Chemin de la Ravoire ( Eglise )", null, "Chemin de la Ravoire"],
    [
      "Chemin Vicinal Ordinaire N.18 de Verdevant",
      18,
      "Chemin Vicinal Ordinaire de Verdevant",
    ],
    ["Ancien Chemin Vicinal N.34", 34, null],
    ["Ancien Chemin", null, null],
    ["Chemin des", null, null],
  ])("lit « %s »", (label, numero, nom) => {
    const parts = normalizePartsOrder(label.split(" "), null);
    expect(parseLocalPathLabel(parts, null)).toEqual({ numero, nom });
  });
});

describe("classifyBdTopoName", () => {
  it.each([
    ["CHE RURAL DIT DU CHABLE", CHEMIN_RURAL],
    ["Chemin Rural dit des Bois Derrière", CHEMIN_RURAL],
    ["C.R. de Lachât aux Gets", CHEMIN_RURAL],
    ["VC 12", VOIE_COMMUNALE],
    ["Voie communale de la Grange", VOIE_COMMUNALE],
    ["CHE DE PEGNAT", null],
    ["Route du Crôt", null],
    ["RTE DE CREAN", null],
  ])("« %s » → %s", (name, classement) => {
    expect(classifyBdTopoName(name)).toBe(classement);
  });
});
