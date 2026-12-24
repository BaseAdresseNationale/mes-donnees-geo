import { describe, expect, it } from "@jest/globals";
import { lineString } from "@turf/helpers";
import turfLength from "@turf/length";
import type { Position } from "geojson";
import {
  LocalPathClassement,
  LocalPathRevetement,
  LocalPathType,
} from "@/generated/prisma/browser";
import type { BdTopoTronconCandidate } from "./bd-topo";
import type { CadastralRuralPathGeometry } from "./local-path-cadastre-matching";
import {
  assembleLocalPathsBySemantic,
  assembleLocalPathsFromBdTopoNames,
  prettifyBdTopoName,
  buildCadastralEntries,
  matchEntriesToTroncons,
} from "./local-path-semantic-matching";

const { CHEMIN_RURAL, VOIE_COMMUNALE } = LocalPathClassement;

const cadastral = (
  classement: LocalPathClassement,
  numero: number | null,
  nom: string | null,
  coordinates: Position[] = [],
): CadastralRuralPathGeometry => ({
  path: { type: "LineString", coordinates },
  classement,
  numero,
  nom,
  libelle: nom ?? "",
});

let counter = 0;
// Tronçons d'1 degré de longitude de côté : seule la chaîne de noms nous intéresse.
const troncon = (
  names: string[],
  from: Position = [5.6, 45.46],
  to: Position = [5.601, 45.46],
): BdTopoTronconCandidate => ({
  cleabs: `T${++counter}`,
  nature: "Chemin",
  nomVoie: names[0] ?? null,
  names,
  longueur: turfLength(lineString([from, to]), { units: "meters" }),
  path: { type: "LineString", coordinates: [from, to] },
  suggestedType: LocalPathType.CHEMIN,
  suggestedRevetement: LocalPathRevetement.NON_REVETU,
  suggestedLargeurMoyenne: null,
});

// Tronçons attribués à chaque voie, indexés par son premier nom.
const matchedNames = (
  entries: CadastralRuralPathGeometry[],
  troncons: BdTopoTronconCandidate[],
) =>
  Object.fromEntries(
    matchEntriesToTroncons(
      buildCadastralEntries(entries),
      troncons,
    ).matches.map((match) => [
      match.entry.noms[0],
      match.troncons.map((t) => t.cleabs),
    ]),
  );

describe("buildCadastralEntries", () => {
  it("fusionne les libellés d'un même numéro et rattache les noms connus", () => {
    const entries = buildCadastralEntries([
      cadastral(VOIE_COMMUNALE, 217, null),
      cadastral(VOIE_COMMUNALE, 217, "Voie de Guillard"),
      cadastral(VOIE_COMMUNALE, null, "Chemin de Guillard"),
      cadastral(CHEMIN_RURAL, null, "Chemin de Cordon"),
      cadastral(CHEMIN_RURAL, null, null),
    ]);

    expect(entries.map((e) => [e.key, e.numero, e.occurrences])).toEqual([
      ["VOIE_COMMUNALE|217", 217, 3],
      ["CHEMIN_RURAL||cordon", null, 1],
    ]);
  });
});

describe("buildCadastralEntries (homonymes numérotés)", () => {
  it("rattache un libellé sans numéro à la VC homonyme la plus proche", () => {
    const entries = buildCadastralEntries([
      cadastral(VOIE_COMMUNALE, 15, "Route de Bieully", [
        [5.6, 45.46],
        [5.601, 45.46],
      ]),
      cadastral(VOIE_COMMUNALE, 252, "Route de Bieully", [
        [5.7, 45.46],
        [5.701, 45.46],
      ]),
      cadastral(VOIE_COMMUNALE, null, "Route de Bieully", [
        [5.7, 45.4601],
        [5.701, 45.4601],
      ]),
    ]);

    expect(entries.map((e) => [e.key, e.members])).toEqual([
      ["VOIE_COMMUNALE|15", [0]],
      ["VOIE_COMMUNALE|252", [1, 2]],
    ]);
  });
});

describe("matchEntriesToTroncons", () => {
  it("rapproche les noms abrégés de la BD TOPO, sans accents ni mots de liaison", () => {
    const a = troncon(["CHE RURAL DIT DU CHABLE"]);
    const b = troncon(["CHE RURAL DE ROCHE-PALUD A LAMOUILLE"]);
    const c = troncon(["RTE DE MAILLET"]);

    expect(
      matchedNames(
        [
          cadastral(CHEMIN_RURAL, null, "Chemin du Châble"),
          cadastral(CHEMIN_RURAL, null, "Chemin de Lamouille à Roche-Palud"),
          cadastral(VOIE_COMMUNALE, 205, "Route de Maillet"),
        ],
        [a, b, c],
      ),
    ).toEqual({
      "Chemin du Châble": [a.cleabs],
      "Chemin de Lamouille à Roche-Palud": [b.cleabs],
      "Route de Maillet": [c.cleabs],
    });
  });

  it("apparie une VC par son numéro, même sous un autre nom", () => {
    const vc = troncon(["VC 12"]);
    const autre = troncon(["VC 13"]);

    expect(
      matchedNames(
        [cadastral(VOIE_COMMUNALE, 12, "Voie de Viviers")],
        [vc, autre],
      ),
    ).toEqual({ "Voie de Viviers": [vc.cleabs] });
  });

  it("n'attribue pas un tronçon d'une autre VC ni d'un autre type de voie", () => {
    const autreVc = troncon(["RTE D'ANGLAY", "VC 25"]);
    const impasse = troncon(["IMP DE L'ARLY"]);
    const route = troncon(["RTE DE LA COMBE"]);

    expect(
      matchedNames(
        [
          cadastral(VOIE_COMMUNALE, 11, "Route d'Anglay"),
          cadastral(CHEMIN_RURAL, null, "Chemin de l'Arly"),
          cadastral(CHEMIN_RURAL, null, "Chemin de la Combe"),
        ],
        [autreVc, impasse, route],
      ),
    ).toEqual({});
  });

  it("donne le tronçon à la voie qui lui ressemble le plus (rural contre VC)", () => {
    const rural = troncon(["CHE RURAL DIT DE LA COMBE"]);
    const route = troncon(["RTE DE LA COMBE"]);

    const matches = matchedNames(
      [
        cadastral(CHEMIN_RURAL, null, "Chemin de la Combe"),
        cadastral(VOIE_COMMUNALE, 3, "Route de la Combe"),
      ],
      [rural, route],
    );

    expect(matches).toEqual({
      "Chemin de la Combe": [rural.cleabs],
      "Route de la Combe": [route.cleabs],
    });
  });

  it("ne fusionne pas deux VC homonymes de numéros différents", () => {
    const near15 = troncon(["Route de Bieully"], [5.6, 45.46], [5.601, 45.46]);
    const near252 = troncon(["Route de Bieully"], [5.7, 45.46], [5.701, 45.46]);
    const cadastralPaths = [
      cadastral(VOIE_COMMUNALE, 15, "Route de Bieully", [
        [5.6, 45.4601],
        [5.601, 45.4601],
      ]),
      cadastral(VOIE_COMMUNALE, 252, "Route de Bieully", [
        [5.7, 45.4601],
        [5.701, 45.4601],
      ]),
    ];

    const { matches } = matchEntriesToTroncons(
      buildCadastralEntries(cadastralPaths),
      [near252, near15],
      cadastralPaths,
    );

    expect(
      matches.map((m) => [m.entry.numero, m.troncons.map((t) => t.cleabs)]),
    ).toEqual([
      [15, [near15.cleabs]],
      [252, [near252.cleabs]],
    ]);
  });

  it("tolère une faute de frappe et l'ordre inversé des mots", () => {
    const t = troncon(["CHE RURAL DE SOUX SAIX A QUINCY"]);

    expect(
      matchedNames(
        [cadastral(CHEMIN_RURAL, null, "Chemin de Quincy à Sous-Saix")],
        [t],
      ),
    ).toEqual({ "Chemin de Quincy à Sous-Saix": [t.cleabs] });
  });
});

describe("assembleLocalPathsBySemantic", () => {
  it("enchaîne les tronçons de même nom en une voie, sans géométrie cadastrale", async () => {
    const first = troncon(
      ["CHE RURAL DIT DES CLOS"],
      [5.6, 45.46],
      [5.601, 45.46],
    );
    const second = troncon(
      ["CHE RURAL DIT DES CLOS"],
      [5.601, 45.46],
      [5.602, 45.46],
    );
    const other = troncon(
      ["CHE RURAL DIT DU CRUZ"],
      [5.7, 45.46],
      [5.701, 45.46],
    );

    const { paths } = await assembleLocalPathsBySemantic(
      [first, second, other],
      [
        cadastral(CHEMIN_RURAL, 3, "Chemin des Clos", [
          [5.6, 45.46],
          [5.602, 45.46],
        ]),
      ],
    );

    expect(paths).toHaveLength(1);
    expect(paths[0]).toMatchObject({ numero: 3, nom: "Chemin des Clos" });
    expect(paths[0].segments.map((s) => s.sourceRef).sort()).toEqual(
      [first.cleabs, second.cleabs].sort(),
    );
  });

  it("écarte l'homonyme d'un autre hameau, loin des libellés de la voie", async () => {
    const near = troncon(
      ["CHE RURAL DIT DES CLOS"],
      [5.6, 45.46],
      [5.601, 45.46],
    );
    const far = troncon(["CHE RURAL DIT DES CLOS"], [5.6, 45.5], [5.601, 45.5]);

    const { paths, matchedIndexes } = await assembleLocalPathsBySemantic(
      [near, far],
      [
        cadastral(CHEMIN_RURAL, null, "Chemin des Clos", [
          [5.6, 45.46],
          [5.601, 45.46],
        ]),
      ],
    );

    expect(paths.flatMap((p) => p.segments.map((s) => s.sourceRef))).toEqual([
      near.cleabs,
    ]);
    expect([...matchedIndexes]).toEqual([0]);
  });

  it("garde tout le réseau d'une voie (embranchements, morceaux) sans segment de jonction", async () => {
    // Route en T (tronc + antenne) et un morceau isolé à ~150 m, tous du même nom.
    const tronc1 = troncon(["RTE D'ANGLAY"], [5.6, 45.46], [5.601, 45.46]);
    const tronc2 = troncon(["RTE D'ANGLAY"], [5.601, 45.46], [5.602, 45.46]);
    const antenne = troncon(["RTE D'ANGLAY"], [5.601, 45.46], [5.601, 45.4605]);
    const morceau = troncon(["RTE D'ANGLAY"], [5.604, 45.46], [5.605, 45.46]);

    const { paths } = await assembleLocalPathsBySemantic(
      [tronc1, antenne, morceau, tronc2],
      [
        cadastral(VOIE_COMMUNALE, 25, "Route d'Anglay", [
          [5.6, 45.46],
          [5.605, 45.46],
        ]),
      ],
    );

    expect(paths).toHaveLength(1);
    expect(paths[0].key).toBe("VOIE_COMMUNALE|25");
    expect(paths[0].segments.map((s) => s.source)).not.toContain("MANUEL");
    expect(paths[0].segments.map((s) => s.sourceRef).sort()).toEqual(
      [tronc1, tronc2, antenne, morceau].map((t) => t.cleabs).sort(),
    );
    // Le plus long enchaînement (le tronc) vient en premier.
    expect(
      paths[0].segments
        .slice(0, 2)
        .map((s) => s.sourceRef)
        .sort(),
    ).toEqual([tronc1.cleabs, tronc2.cleabs].sort());
  });

  it("n'écarte que le morceau homonyme lointain, pas toute la voie", async () => {
    const near = troncon(
      ["CHE RURAL DIT DES CLOS"],
      [5.6, 45.46],
      [5.601, 45.46],
    );
    const branch = troncon(
      ["CHE RURAL DIT DES CLOS"],
      [5.601, 45.46],
      [5.601, 45.464],
    );
    const far = troncon(["CHE RURAL DIT DES CLOS"], [5.6, 45.5], [5.601, 45.5]);

    const { paths } = await assembleLocalPathsBySemantic(
      [near, branch, far],
      [
        cadastral(CHEMIN_RURAL, null, "Chemin des Clos", [
          [5.6, 45.46],
          [5.601, 45.46],
        ]),
      ],
    );

    // L'antenne de ~440 m s'éloigne du libellé mais tient au tronçon proche : gardée.
    expect(
      paths.flatMap((p) => p.segments.map((s) => s.sourceRef)).sort(),
    ).toEqual([near.cleabs, branch.cleabs].sort());
  });
});

describe("prettifyBdTopoName", () => {
  it("développe les abréviations et remet la casse des noms en capitales", () => {
    expect(prettifyBdTopoName("CHE RURAL DE BOSHE A CHATILLON")).toBe(
      "Chemin Rural de Boshe à Chatillon",
    );
    expect(prettifyBdTopoName("CHE RURAL DIT D'ACODEX")).toBe(
      "Chemin Rural Dit d'Acodex",
    );
    expect(prettifyBdTopoName("Route de Serravaz")).toBe("Route de Serravaz");
  });
});

describe("assembleLocalPathsFromBdTopoNames", () => {
  const existing = (
    classement: LocalPathClassement,
    numero: number | null,
    nom: string | null,
    troncons: BdTopoTronconCandidate[] = [],
  ) => ({
    key: `existing|${classement}|${numero}|${nom}`,
    classement,
    numero,
    nom,
    segments: troncons.map((t) => ({
      path: t.path,
      source: "BD_TOPO" as const,
      sourceRef: t.cleabs,
      type: t.suggestedType,
      revetement: t.suggestedRevetement,
      largeurMoyenne: null,
    })),
  });
  const identities = (
    paths: { classement: string; numero: number | null; nom: string | null }[],
  ) => paths.map((p) => [p.classement, p.numero, p.nom]);

  it("ajoute les chemins ruraux et VC nommés comme tels par la BD TOPO", async () => {
    const paths = await assembleLocalPathsFromBdTopoNames(
      [
        troncon(["CHE RURAL DIT DU MARTINET"], [5.6, 45.46], [5.601, 45.46]),
        troncon(["CHE RURAL DIT DU MARTINET"], [5.601, 45.46], [5.602, 45.46]),
        troncon(["Route de Serravaz", "VC 218"], [5.7, 45.46], [5.701, 45.46]),
        troncon(["CHE DE PEGNAT"], [5.8, 45.46], [5.801, 45.46]),
      ],
      [],
      [],
    );

    expect(identities(paths)).toEqual([
      [CHEMIN_RURAL, null, "Chemin du Martinet"],
      [VOIE_COMMUNALE, 218, "Route de Serravaz"],
    ]);
    expect(paths[0].segments).toHaveLength(2);
  });

  it("regroupe les morceaux disjoints d'une même VC en une voie, sans segment de jonction", async () => {
    const paths = await assembleLocalPathsFromBdTopoNames(
      [
        troncon(["VC 3"], [5.6, 45.46], [5.601, 45.46]),
        troncon(["VC 3"], [5.61, 45.46], [5.611, 45.46]),
      ],
      [],
      [],
    );

    expect(paths).toHaveLength(1);
    expect(paths[0].segments.map((s) => s.source)).toEqual([
      "BD_TOPO",
      "BD_TOPO",
    ]);
  });

  it("ne doublonne pas une voie déjà retenue (même nom ou même numéro)", async () => {
    const paths = await assembleLocalPathsFromBdTopoNames(
      [
        troncon(["CHE RURAL DIT DU CHABLE"]),
        troncon(["VC 12"]),
        troncon(["VC 13"]),
      ],
      [
        existing(CHEMIN_RURAL, null, "Chemin du Châble"),
        existing(VOIE_COMMUNALE, 12, "Voie de Viviers"),
      ],
      [],
    );

    expect(identities(paths)).toEqual([[VOIE_COMMUNALE, 13, null]]);
  });

  it("ignore les tronçons déjà utilisés par une voie", async () => {
    const used = troncon(["CHE RURAL DIT DES CLOS"]);

    const paths = await assembleLocalPathsFromBdTopoNames(
      [used],
      [existing(CHEMIN_RURAL, 3, "Chemin des Hauts", [used])],
      [],
    );

    expect(paths).toEqual([]);
  });

  it("reprend le numéro et le nom d'un libellé cadastral non assemblé", async () => {
    const paths = await assembleLocalPathsFromBdTopoNames(
      [troncon(["CHE RURAL DE SOUX SAIX A QUINCY"])],
      [],
      [cadastral(CHEMIN_RURAL, 7, "Chemin de Quincy à Sous-Saix")],
    );

    expect(paths.map((p) => [p.key, p.numero, p.nom])).toEqual([
      ["CHEMIN_RURAL|7~bdtopo", 7, "Chemin de Quincy à Sous-Saix"],
    ]);
  });
});
