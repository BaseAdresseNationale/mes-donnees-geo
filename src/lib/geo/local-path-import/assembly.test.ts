import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "@jest/globals";
import type { Position } from "geojson";
import { LocalPathClassement } from "@/generated/prisma/browser";
import type { BdTopoTronconCandidate } from "../bd-topo";
import { assembleLocalPaths } from "./assembly";
import { label, line, troncon } from "./test-builders";
import type { AssembledLocalPath, CadastralLabel } from "./types";

const eastWest = (from: number, to: number, lat = 45.46): Position[] => [
  [from, lat],
  [to, lat],
];
const summary = (paths: AssembledLocalPath[]) =>
  Object.fromEntries(
    paths.map((path) => [
      path.key,
      path.segments.map((segment) => segment.sourceRef),
    ]),
  );

describe("assembleLocalPaths", () => {
  const clos = { names: ["CHE RURAL DIT DES CLOS"] };

  it("complète une même voie par le nom, la géométrie puis le cadastre", async () => {
    const paths = await assembleLocalPaths(
      [
        troncon("PAR_LE_NOM", eastWest(5.6, 5.602), clos),
        troncon("PAR_LA_GEOMETRIE", eastWest(5.62, 5.622)),
      ],
      [
        label("Chemin des Clos", eastWest(5.6, 5.602), { numero: 3 }),
        label("Chemin des Clos", eastWest(5.62, 5.622)),
        label("Chemin des Clos", eastWest(5.64, 5.642), { id: "Objet_1" }),
      ],
      [line(...eastWest(5.64, 5.642))],
    );

    expect(summary(paths)).toEqual({
      "CHEMIN_RURAL|3": ["PAR_LE_NOM", "PAR_LA_GEOMETRIE", "Objet_1"],
    });
    expect(paths[0]).toMatchObject({
      numero: 3,
      nom: "Chemin des Clos",
      couverture: 1,
      grandAxe: null,
    });
  });

  it("n'attribue pas deux fois un tronçon", async () => {
    const paths = await assembleLocalPaths(
      [troncon("NOMME", eastWest(5.6, 5.602), clos)],
      [
        label("Chemin des Clos", eastWest(5.6, 5.602)),
        label("Chemin de Cordon", eastWest(5.6, 5.602)),
      ],
      [],
    );

    expect(summary(paths)).toEqual({ "CHEMIN_RURAL||clos": ["NOMME"] });
  });

  it("ne donne à un libellé anonyme que ce que les voies identifiées ont laissé", async () => {
    const paths = await assembleLocalPaths(
      [
        troncon("PARTAGE", eastWest(5.6, 5.602)),
        troncon("SEUL", eastWest(5.62, 5.622)),
      ],
      [
        label(null, eastWest(5.6, 5.602), { id: "Objet_1" }),
        label(null, eastWest(5.62, 5.622), { id: "Objet_2" }),
        label("Chemin de Cordon", eastWest(5.6, 5.61)),
      ],
      [],
    );

    expect(summary(paths)).toEqual({
      "CHEMIN_RURAL||cordon": ["PARTAGE"],
      "CHEMIN_RURAL|anonyme|Objet_2": ["SEUL"],
    });
  });

  it("reprend le numéro de la BD TOPO à défaut du cadastre, sans en inventer", async () => {
    const vc = { classement: LocalPathClassement.VOIE_COMMUNALE };
    const paths = await assembleLocalPaths(
      [
        troncon("VC12", eastWest(5.6, 5.604), { names: ["VC 12"] }),
        troncon("VC7", eastWest(5.62, 5.624), { names: ["VC 7"] }),
        troncon("COURT", eastWest(5.64, 5.641), { names: ["VC 9"] }),
        troncon("LONG", eastWest(5.641, 5.646)),
      ],
      [
        label("Route du Lac", eastWest(5.6, 5.604), vc),
        label("Route du Four", eastWest(5.62, 5.624), vc),
        label("Route du Pont", eastWest(5.7, 5.704), {
          ...vc,
          numero: 7,
          id: "Objet_1",
        }),
        label("Route du Col", eastWest(5.64, 5.646), vc),
      ],
      [line(...eastWest(5.7, 5.704))],
    );

    expect(
      Object.fromEntries(paths.map((path) => [path.nom, path.numero])),
    ).toEqual({
      "Route du Lac": 12,
      "Route du Four": null,
      "Route du Pont": 7,
      "Route du Col": null,
    });
  });

  it("propose les chemins sans classement sur les seuls tronçons locaux restants", async () => {
    const unclassified = { classement: null };
    const paths = await assembleLocalPaths(
      [
        troncon("CLASSE", eastWest(5.6, 5.602), clos),
        troncon("LIBRE", eastWest(5.62, 5.622)),
        troncon("PAR_LE_NOM", eastWest(5.622, 5.624), {
          names: ["Chemin de la Brasque"],
        }),
        troncon("DEPARTEMENTALE", eastWest(5.64, 5.642), {
          classementAdministratif: "Départementale",
        }),
      ],
      [
        label("Chemin des Clos", eastWest(5.6, 5.602)),
        label("Chemin du Four", eastWest(5.6, 5.602), unclassified),
        label("Chemin de la Brasque", eastWest(5.62, 5.622), unclassified),
        label("Chemin de Signes", eastWest(5.64, 5.642), unclassified),
        label("Chemin de l'Hubac", eastWest(5.66, 5.662), unclassified),
      ],
      [line(...eastWest(5.66, 5.662))],
    );

    expect(summary(paths)).toEqual({
      "CHEMIN_RURAL||clos": ["CLASSE"],
      "SANS_CLASSEMENT||brasque": ["PAR_LE_NOM", "LIBRE"],
    });
    expect(paths[1]).toMatchObject({
      classement: null,
      numero: null,
      nom: "Chemin de la Brasque",
    });
  });

  it("ne relie pas deux voies voisines aux noms proches", async () => {
    const paths = await assembleLocalPaths(
      [
        troncon("MERAN", eastWest(5.6, 5.602)),
        troncon("PERAY", eastWest(5.603, 5.605)),
      ],
      [
        label("Chemin de Méran", eastWest(5.6, 5.602)),
        label("Chemin du Péray", eastWest(5.603, 5.605)),
      ],
      [],
    );

    expect(summary(paths)).toEqual({
      "CHEMIN_RURAL||meran": ["MERAN"],
      "CHEMIN_RURAL||peray": ["PERAY"],
    });
  });

  it("mesure la part du filaire cadastral que le tracé suit", async () => {
    const [path] = await assembleLocalPaths(
      [troncon("T", eastWest(5.6, 5.605))],
      [label("Chemin des Brans", eastWest(5.6, 5.61))],
      [],
    );

    expect(path.couverture).toBeGreaterThan(0.45);
    expect(path.couverture).toBeLessThan(0.6);
  });

  it("garde une voie calée sur une départementale, mais la signale", async () => {
    const departementale = {
      classementAdministratif: "Départementale",
      numeroRoute: "D308",
    };
    const paths = await assembleLocalPaths(
      [
        troncon("D", eastWest(5.6, 5.604), departementale),
        troncon(
          "CROISEE",
          [
            [5.622, 45.459],
            [5.622, 45.461],
          ],
          departementale,
        ),
      ],
      [
        label("Route du Crôt", eastWest(5.6, 5.604), {
          classement: LocalPathClassement.VOIE_COMMUNALE,
          numero: 202,
        }),
        label("Chemin qui traverse", eastWest(5.62, 5.624), { id: "Objet_1" }),
      ],
      [line(...eastWest(5.62, 5.624))],
    );

    expect(summary(paths)).toEqual({
      "VOIE_COMMUNALE|202": ["D"],
      "CHEMIN_RURAL||qui traverse": ["Objet_1"],
    });
    expect(paths[0].grandAxe?.numeros).toEqual(["D308"]);
    expect(paths[0].grandAxe?.longueur).toBeCloseTo(312, 0);
    expect(paths[1].grandAxe).toBeNull();
  });
});

// Commune 30228 : tronçons BD TOPO et libellés cadastraux réels, restreints aux tronçons
// proches d'un libellé et sans leurs noms.
describe("assembleLocalPaths (commune 30228)", () => {
  let paths: AssembledLocalPath[];

  beforeAll(async () => {
    const fixture = JSON.parse(
      readFileSync(
        join(process.cwd(), "src/lib/geo/__fixtures__/commune-30228.json"),
        "utf8",
      ),
    ) as {
      candidates: BdTopoTronconCandidate[];
      cadastralPaths: CadastralLabel[];
    };
    paths = await assembleLocalPaths(
      fixture.candidates,
      fixture.cadastralPaths,
      [],
    );
  });

  it("donne une voie, et une clé, par numéro", () => {
    expect(paths.length).toBeGreaterThan(30);
    expect(new Set(paths.map((path) => path.key)).size).toBe(paths.length);
    const numeros = paths.flatMap(({ classement, numero }) =>
      numero === null ? [] : [`${classement}|${numero}`],
    );
    expect(new Set(numeros).size).toBe(numeros.length);
  });

  it("n'utilise chaque tronçon qu'une fois, sans segment inventé", () => {
    const segments = paths.flatMap((path) => path.segments);

    expect(new Set(segments.map((s) => s.source))).toEqual(
      new Set(["BD_TOPO"]),
    );
    expect(new Set(segments.map((s) => s.sourceRef)).size).toBe(
      segments.length,
    );
  });

  it("suit le chemin n°23 par le tronçon mal aligné qui en relie deux morceaux", () => {
    const plateau = paths.find((path) => path.key === "CHEMIN_RURAL|23")!;

    expect(plateau.nom).toBe("Chemin du Plateau de Saint-Nicolas");
    expect(plateau.segments.map((segment) => segment.sourceRef)).toContain(
      "TRONROUT0000000027894925",
    );
    expect(plateau.couverture).toBeGreaterThan(0.9);
  });
});
