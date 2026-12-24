import { describe, expect, it } from "@jest/globals";
import type { LineString, Position } from "geojson";
import {
  LocalPathClassement,
  LocalPathRevetement,
  LocalPathSource,
  LocalPathType,
} from "@/generated/prisma/browser";
import { completeWithCadastre } from "./local-path-cadastre-geometry";
import type {
  AssembledLocalPath,
  CadastralRuralPathGeometry,
} from "./local-path-cadastre-matching";

// Ligne est-ouest à la latitude donnée (0,001° de longitude ≈ 78 m).
const line = (lat: number, from: number, to: number): LineString => ({
  type: "LineString",
  coordinates: [
    [from, lat],
    [to, lat],
  ] as Position[],
});

const label = (
  id: string,
  path: LineString,
  numero: number | null = null,
): CadastralRuralPathGeometry => ({
  id,
  path,
  numero,
  nom: "Chemin de Vers la Grange",
  libelle: "Chemin rural dit de Vers la Grange",
  classement: LocalPathClassement.CHEMIN_RURAL,
});

const sources = (paths: AssembledLocalPath[]) =>
  paths.map((path) => [
    path.key,
    path.segments.map((segment) => [segment.source, segment.sourceRef]),
  ]);

describe("completeWithCadastre", () => {
  it("reprend le tracé cadastral d'une voie sans BD TOPO quand OSM confirme le chemin", async () => {
    const paths = await completeWithCadastre(
      [],
      [label("Objet_1", line(45.46, 5.6, 5.605))],
      [line(45.46002, 5.5995, 5.6055)],
    );

    expect(sources(paths)).toEqual([
      [
        "CHEMIN_RURAL||grange vers~cadastre",
        [[LocalPathSource.CADASTRE, "Objet_1"]],
      ],
    ]);
    expect(paths[0]).toMatchObject({
      nom: "Chemin de Vers la Grange",
      classement: LocalPathClassement.CHEMIN_RURAL,
    });
  });

  it("ne reprend rien sans voie OSM le long du libellé", async () => {
    const paths = await completeWithCadastre(
      [],
      [label("Objet_1", line(45.46, 5.6, 5.605))],
      [line(45.47, 5.6, 5.605)],
    );

    expect(paths).toEqual([]);
  });

  it("ne complète une voie partielle que là où la BD TOPO manque", async () => {
    const bdTopo: AssembledLocalPath = {
      key: "CHEMIN_RURAL|7|chemin de vers la grange",
      numero: 7,
      nom: "Chemin de Vers la Grange",
      classement: LocalPathClassement.CHEMIN_RURAL,
      segments: [
        {
          path: line(45.46, 5.6, 5.603),
          source: LocalPathSource.BD_TOPO,
          sourceRef: "TRONROUT1",
          type: LocalPathType.CHEMIN,
          revetement: LocalPathRevetement.NON_REVETU,
          largeurMoyenne: null,
        },
      ],
      couverture: 0.5,
    };

    const paths = await completeWithCadastre(
      [bdTopo],
      [label("Objet_1", line(45.46, 5.6, 5.606), 7)],
      [line(45.46, 5.599, 5.607)],
    );

    expect(sources(paths)).toEqual([
      [
        bdTopo.key,
        [
          [LocalPathSource.BD_TOPO, "TRONROUT1"],
          [LocalPathSource.CADASTRE, "Objet_1"],
        ],
      ],
    ]);
    // Seule la moitié est du libellé est reprise, raccordée à l'extrémité du tronçon.
    const { coordinates } = paths[0].segments[1].path;
    expect(coordinates[0]).toEqual([5.603, 45.46]);
    expect(coordinates.every(([lng]) => lng >= 5.603)).toBe(true);
  });

  it("ne reprend qu'une fois un chemin étiqueté plusieurs fois", async () => {
    const paths = await completeWithCadastre(
      [],
      [
        label("Objet_1", line(45.46, 5.6, 5.605)),
        label("Objet_2", line(45.46001, 5.601, 5.604)),
      ],
      [line(45.46, 5.5995, 5.6055)],
    );

    expect(sources(paths)).toEqual([
      [
        "CHEMIN_RURAL||grange vers~cadastre",
        [[LocalPathSource.CADASTRE, "Objet_1"]],
      ],
    ]);
  });

  describe("raccord au tracé existant", () => {
    const voieBdTopo = (path: LineString, nom: string): AssembledLocalPath => ({
      key: `CHEMIN_RURAL||${nom}`,
      numero: null,
      nom,
      classement: LocalPathClassement.CHEMIN_RURAL,
      segments: [
        {
          path,
          source: LocalPathSource.BD_TOPO,
          sourceRef: "TRONROUT1",
          type: LocalPathType.CHEMIN,
          revetement: LocalPathRevetement.NON_REVETU,
          largeurMoyenne: null,
        },
      ],
    });
    const cadastreOf = (paths: AssembledLocalPath[]) =>
      paths
        .flatMap((path) => path.segments)
        .find((segment) => segment.source === LocalPathSource.CADASTRE)!.path
        .coordinates;

    it("suit le libellé jusqu'à une route qu'il rejoint en son milieu", async () => {
      // Route nord-sud à 5.605 : le libellé la traverse puis s'arrête 3 m plus loin.
      const route: LineString = {
        type: "LineString",
        coordinates: [
          [5.605, 45.459],
          [5.605, 45.461],
        ],
      };

      const paths = await completeWithCadastre(
        [voieBdTopo(route, "Route du Lac")],
        [label("Objet_1", line(45.46, 5.6, 5.60504))],
        [line(45.46, 5.599, 5.606)],
      );

      const end = cadastreOf(paths).at(-1)!;
      expect(end[0]).toBeCloseTo(5.605, 6);
      expect(end[1]).toBeCloseTo(45.46, 6);
      expect(cadastreOf(paths).every(([lng]) => lng <= 5.6050001)).toBe(true);
    });

    it("s'accroche à l'extrémité du tronçon décalé qu'il prolonge", async () => {
      // Tronçon décalé de ~7 m au nord du libellé, qui commence à 5.605.
      const paths = await completeWithCadastre(
        [voieBdTopo(line(45.46006, 5.605, 5.61), "Chemin de Vers la Grange")],
        [label("Objet_1", line(45.46, 5.6, 5.61))],
        [line(45.46, 5.599, 5.611)],
      );

      expect(cadastreOf(paths).at(-1)).toEqual([5.605, 45.46006]);
    });

    it("laisse libre un bout que rien ne prolonge", async () => {
      // OSM s'arrête à 5.603, loin de tout tracé.
      const paths = await completeWithCadastre(
        [voieBdTopo(line(45.46, 5.61, 5.612), "Route du Lac")],
        [label("Objet_1", line(45.46, 5.6, 5.612))],
        [line(45.46, 5.599, 5.603)],
      );

      expect(cadastreOf(paths)[0]).toEqual([5.6, 45.46]);
      expect(cadastreOf(paths).at(-1)![0]).toBeLessThan(5.6033);
    });
  });
});
