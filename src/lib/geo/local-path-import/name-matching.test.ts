import { describe, expect, it } from "@jest/globals";
import type { Position } from "geojson";
import { LocalPathClassement } from "@/generated/prisma/browser";
import type { BdTopoTronconCandidate } from "../bd-topo";
import {
  findTronconsByName,
  matchByName,
  matchExplicitBdTopoNames,
} from "./name-matching";
import { cleabsOf, label, troncon } from "./test-builders";
import type { CadastralLabel, TronconAssignment } from "./types";
import { buildVoies } from "./voies";

const vc = (numero: number | null = null) => ({
  classement: LocalPathClassement.VOIE_COMMUNALE,
  numero,
});
const HERE: Position[] = [
  [5.6, 45.46],
  [5.601, 45.46],
];
const named = (
  cleabs: string,
  names: string[],
  coordinates: Position[] = HERE,
) => troncon(cleabs, coordinates, { names });

const byVoie = (matches: TronconAssignment) =>
  Object.fromEntries(
    [...matches].map(([voie, troncons]) => [voie.key, cleabsOf(troncons)]),
  );

describe("findTronconsByName", () => {
  const find = async (
    labels: CadastralLabel[],
    troncons: BdTopoTronconCandidate[],
  ) => byVoie(await findTronconsByName(buildVoies(labels), troncons));

  it("rapproche les noms abrégés, dans le désordre ou avec une faute", async () => {
    expect(
      await find(
        [
          label("Chemin du Châble", HERE),
          label("Chemin de Lamouille à Roche-Palud", HERE),
          label("Chemin de Quincy à Sous-Saix", HERE),
          label("Route de Maillet", HERE, vc(205)),
        ],
        [
          named("A", ["CHE RURAL DIT DU CHABLE"]),
          named("B", ["CHE RURAL DE ROCHE-PALUD A LAMOUILLE"]),
          named("C", ["CHE RURAL DE SOUX SAIX A QUINCY"]),
          named("D", ["RTE DE MAILLET"]),
        ],
      ),
    ).toEqual({
      "CHEMIN_RURAL||chable": ["A"],
      "CHEMIN_RURAL||lamouille palud roche": ["B"],
      "CHEMIN_RURAL||quincy saix sous": ["C"],
      "VOIE_COMMUNALE|205": ["D"],
    });
  });

  it("apparie une VC par son numéro, même sous un autre nom", async () => {
    expect(
      await find(
        [label("Voie de Viviers", HERE, vc(12))],
        [named("A", ["VC 12"]), named("B", ["VC 13"])],
      ),
    ).toEqual({ "VOIE_COMMUNALE|12": ["A"] });
  });

  it("n'attribue pas un tronçon d'une autre VC, d'un autre type ni d'une départementale", async () => {
    expect(
      await find(
        [
          label("Route d'Anglay", HERE, vc(11)),
          label("Chemin de l'Arly", HERE),
          label("Chemin de la Combe", HERE),
          label("Route du Lac", HERE, vc(7)),
        ],
        [
          named("AUTRE_VC", ["RTE D'ANGLAY", "VC 25"]),
          named("IMPASSE", ["IMP DE L'ARLY"]),
          named("ROUTE", ["RTE DE LA COMBE"]),
          troncon("DEPARTEMENTALE", HERE, {
            names: ["RTE DU LAC"],
            classementAdministratif: "Départementale",
          }),
        ],
      ),
    ).toEqual({});
  });

  it("sépare le chemin rural et la voie communale de même nom", async () => {
    expect(
      await find(
        [
          label("Chemin de la Combe", HERE),
          label("Route de la Combe", HERE, vc(3)),
        ],
        [
          named("RURAL", ["CHE RURAL DIT DE LA COMBE"]),
          named("ROUTE", ["RTE DE LA COMBE"]),
        ],
      ),
    ).toEqual({
      "VOIE_COMMUNALE|3": ["ROUTE"],
      "CHEMIN_RURAL||combe": ["RURAL"],
    });
  });

  it("départage deux VC homonymes par la distance", async () => {
    const there: Position[] = [
      [5.7, 45.46],
      [5.701, 45.46],
    ];
    expect(
      await find(
        [
          label("Route de Bieully", HERE, vc(15)),
          label("Route de Bieully", there, vc(252)),
        ],
        [
          named("LOIN", ["Route de Bieully"], there),
          named("PRES", ["Route de Bieully"]),
        ],
      ),
    ).toEqual({
      "VOIE_COMMUNALE|15": ["PRES"],
      "VOIE_COMMUNALE|252": ["LOIN"],
    });
  });
});

describe("matchByName", () => {
  it("écarte la desserte et le morceau homonyme lointain, garde le reste", async () => {
    const name = ["CHE RURAL DIT DES CLOS"];
    const voies = buildVoies([
      label("Chemin des Clos", [
        [5.6, 45.46],
        [5.604, 45.46],
      ]),
    ]);

    const matches = await matchByName(voies, [
      named("DEBUT", name, [
        [5.6, 45.46],
        [5.602, 45.46],
      ]),
      named("FIN", name, [
        [5.602, 45.46],
        [5.604, 45.46],
      ]),
      named("DESSERTE", name, [
        [5.602, 45.46],
        [5.602, 45.4607],
      ]),
      named("MORCEAU", name, [
        [5.605, 45.46],
        [5.606, 45.46],
      ]),
      named("AUTRE_HAMEAU", name, [
        [5.6, 45.5],
        [5.601, 45.5],
      ]),
    ]);

    expect(byVoie(matches)).toEqual({
      "CHEMIN_RURAL||clos": ["DEBUT", "FIN", "MORCEAU"],
    });
  });
});

describe("matchExplicitBdTopoNames", () => {
  it("crée les voies que seule la BD TOPO nomme chemin rural ou VC", () => {
    const matches = matchExplicitBdTopoNames(
      [],
      [
        named("A", ["CHE RURAL DIT DU MARTINET"]),
        named("B", ["CHE RURAL DIT DU MARTINET"]),
        named("SANS_NUMERO", ["Voie communale de Serravaz"]),
        named("C", ["Route de Serravaz", "VC 218"]),
        named("ORDINAIRE", ["CHE DE PEGNAT"]),
      ],
    );

    expect(byVoie(matches)).toEqual({
      "VOIE_COMMUNALE|218": ["C", "SANS_NUMERO"],
      "CHEMIN_RURAL||martinet": ["A", "B"],
    });
    expect([...matches.keys()].map((voie) => voie.noms[0])).toEqual([
      "Route de Serravaz",
      "Chemin du Martinet",
    ]);
  });

  it("complète la voie du cadastre sans tronçon, pas celle qui en a déjà", () => {
    const voies = buildVoies([
      label("Chemin du Châble", HERE),
      label("Voie de Viviers", HERE, vc(12)),
    ]);
    const viviers = voies.find((voie) => voie.numero === 12)!;
    viviers.troncons.push(troncon("DEJA", HERE));

    const matches = matchExplicitBdTopoNames(voies, [
      named("A", ["CHE RURAL DIT DU CHABLE"]),
      named("B", ["VC 12"]),
    ]);

    expect(byVoie(matches)).toEqual({ "CHEMIN_RURAL||chable": ["A"] });
    expect(voies).toContain([...matches.keys()][0]);
  });
});
