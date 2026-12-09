import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "@jest/globals";
import { lineString } from "@turf/helpers";
import turfLength from "@turf/length";
import type { Position } from "geojson";
import {
  LocalPathClassement,
  LocalPathRevetement,
  LocalPathSource,
  LocalPathType,
} from "@/generated/prisma/browser";
import type { BdTopoTronconCandidate } from "./bd-topo";
import {
  assembleLocalPaths,
  type AssembledLocalPath,
  type CadastralRuralPathGeometry,
} from "./local-path-cadastre-matching";

// Commune 30228 : tronçons BD TOPO (WFS) et habillage cadastral (zoncommuni) réels,
// restreints aux tronçons situés à proximité d'un filaire cadastral.
const fixture = JSON.parse(
  readFileSync(
    join(process.cwd(), "src/lib/geo/__fixtures__/commune-30228.json"),
    "utf8",
  ),
) as {
  candidates: BdTopoTronconCandidate[];
  cadastralPaths: CadastralRuralPathGeometry[];
};

function lengthOf(path: AssembledLocalPath): number {
  return path.segments.reduce(
    (sum, segment) => sum + segmentLength(segment.path.coordinates),
    0,
  );
}

function segmentLength(coordinates: Position[]): number {
  return turfLength(lineString(coordinates), { units: "meters" });
}

describe("assembleLocalPaths (commune 30228)", () => {
  let paths: AssembledLocalPath[];

  beforeAll(async () => {
    paths = await assembleLocalPaths(
      fixture.candidates,
      fixture.cadastralPaths,
    );
  });

  it("reconstitue les voies de la commune", () => {
    expect(paths).toHaveLength(33);
  });

  it("donne une clé unique à chaque voie", () => {
    expect(new Set(paths.map((path) => path.key)).size).toBe(paths.length);
  });

  it("est déterministe", async () => {
    const again = await assembleLocalPaths(
      fixture.candidates,
      fixture.cadastralPaths,
    );
    expect(again.map((path) => path.key)).toEqual(
      paths.map((path) => path.key),
    );
    expect(again.map(lengthOf)).toEqual(paths.map(lengthOf));
  });

  it("réunit le chemin n°23 du Plateau de Saint-Nicolas en une seule voie", () => {
    const plateau = paths.filter(
      (path) => path.nom === "Chemin du Plateau de Saint-Nicolas",
    );

    expect(plateau).toHaveLength(1);
    const [voie] = plateau;
    expect(voie.numero).toBe(23);
    expect(voie.classement).toBe(LocalPathClassement.CHEMIN_RURAL);
    expect(lengthOf(voie)).toBeGreaterThan(3270);
    expect(lengthOf(voie)).toBeLessThan(3285);
  });

  it("relie le trou BD TOPO du Plateau par un seul segment manuel court", () => {
    const voie = paths.find(
      (path) => path.nom === "Chemin du Plateau de Saint-Nicolas",
    )!;
    const manuels = voie.segments.filter(
      (segment) => segment.source === LocalPathSource.MANUEL,
    );

    expect(manuels).toHaveLength(1);
    expect(segmentLength(manuels[0].path.coordinates)).toBeLessThan(50);
  });

  it("emprunte le tronçon BD TOPO qui relie les deux morceaux de 872 m et 376 m", () => {
    const voie = paths.find(
      (path) => path.nom === "Chemin du Plateau de Saint-Nicolas",
    )!;

    expect(voie.segments.map((segment) => segment.sourceRef)).toContain(
      "TRONROUT0000000027894925",
    );
  });

  it("limite les segments manuels à 200 m", () => {
    const manuels = paths.flatMap((path) =>
      path.segments.filter(
        (segment) => segment.source === LocalPathSource.MANUEL,
      ),
    );

    expect(manuels.length).toBeGreaterThan(0);
    for (const segment of manuels) {
      expect(segmentLength(segment.path.coordinates)).toBeLessThanOrEqual(200);
      expect(segment.sourceRef).toBeNull();
    }
  });

  it("produit des chaînes de segments contiguës", () => {
    const ruptures = paths.flatMap((path) =>
      path.segments.slice(1).flatMap((segment, index) => {
        const previous = path.segments[index].path.coordinates;
        const gap = segmentLength([
          previous[previous.length - 1],
          segment.path.coordinates[0],
        ]);
        return gap < 2 ? [] : [`${path.key} (segment ${index + 1})`];
      }),
    );

    expect(ruptures).toEqual([]);
  });

  it("n'utilise chaque tronçon BD TOPO qu'une seule fois", () => {
    const refs = paths.flatMap((path) =>
      path.segments.flatMap((segment) =>
        segment.sourceRef ? [segment.sourceRef] : [],
      ),
    );

    expect(new Set(refs).size).toBe(refs.length);
  });

  it("ne retient que des voies couvrant au moins 80 % du filaire cadastral", () => {
    const peuCouvertes = paths
      .filter((path) => (path.couverture ?? 0) < 0.8)
      .map((path) => path.key);

    expect(peuCouvertes).toEqual([]);
  });

  it("complète les noms manquants avec ceux de la BD TOPO", () => {
    const noms = paths.map((path) => path.nom);

    expect(noms).toContain("Chemin du Roullet");
    expect(noms).toContain("Chemin de Campagnac");
    expect(paths.filter((path) => !path.nom)).toHaveLength(1);
  });
});

describe("assembleLocalPaths (fragments de libellé)", () => {
  const troncon = (
    cleabs: string,
    nature: string,
    lat: number,
  ): BdTopoTronconCandidate => {
    const coordinates: Position[] = [
      [5.6, lat],
      [5.6013, lat],
    ];
    return {
      cleabs,
      nature,
      nomVoie: null,
      longueur: segmentLength(coordinates),
      path: { type: "LineString", coordinates },
      suggestedType: LocalPathType.CHEMIN,
      suggestedRevetement: LocalPathRevetement.NON_REVETU,
      suggestedLargeurMoyenne: null,
    };
  };
  const fragment = (lat: number): CadastralRuralPathGeometry => ({
    path: {
      type: "LineString",
      coordinates: [
        [5.6004, lat + 0.00002],
        [5.6006, lat + 0.00002],
      ],
    },
    numero: null,
    nom: null,
    libelle: "Chemin",
    classement: LocalPathClassement.CHEMIN_RURAL,
    fragment: true,
  });

  it("retient le chemin sous un fragment, pas la route", async () => {
    const paths = await assembleLocalPaths(
      [
        troncon("CHEMIN", "Chemin", 45.46),
        troncon("ROUTE", "Route à 1 chaussée", 45.47),
      ],
      [fragment(45.46), fragment(45.47)],
    );

    expect(paths).toHaveLength(1);
    expect(paths[0].classement).toBe(LocalPathClassement.CHEMIN_RURAL);
    expect(paths[0].segments.map((segment) => segment.sourceRef)).toEqual([
      "CHEMIN",
    ]);
  });

  it("ignore un fragment éloigné de tout chemin", async () => {
    const paths = await assembleLocalPaths(
      [troncon("CHEMIN", "Chemin", 45.46)],
      [fragment(45.48)],
    );

    expect(paths).toEqual([]);
  });
});

describe("assembleLocalPaths (libellé partiel et réseau ramifié)", () => {
  const troncon = (
    cleabs: string,
    coordinates: Position[],
  ): BdTopoTronconCandidate => ({
    cleabs,
    nature: "Chemin",
    nomVoie: null,
    longueur: segmentLength(coordinates),
    path: { type: "LineString", coordinates },
    suggestedType: LocalPathType.CHEMIN,
    suggestedRevetement: LocalPathRevetement.NON_REVETU,
    suggestedLargeurMoyenne: null,
  });
  const label = (coordinates: Position[]): CadastralRuralPathGeometry => ({
    path: { type: "LineString", coordinates },
    numero: 1,
    nom: "Chemin de l'Étoile",
    libelle: "Chemin rural n°1 dit de l'Étoile",
    classement: LocalPathClassement.CHEMIN_RURAL,
  });

  it("retient un tronçon dont le libellé ne couvre qu'une partie", async () => {
    const paths = await assembleLocalPaths(
      [
        troncon("LONG", [
          [5.6, 45.46],
          [5.6013, 45.46],
        ]),
      ],
      [
        label([
          [5.6, 45.46],
          [5.6008, 45.46],
        ]),
      ],
    );

    expect(paths).toHaveLength(1);
    expect(paths[0].segments.map((segment) => segment.sourceRef)).toEqual([
      "LONG",
    ]);
  });

  it("extrait les branches d'une étoile, pas seulement le meilleur chemin", async () => {
    const centre: Position = [5.601, 45.46];
    const branches = {
      EST: [centre, [5.602, 45.46]],
      OUEST: [centre, [5.6, 45.46]],
      NORD: [centre, [5.601, 45.4607]],
    };
    const paths = await assembleLocalPaths(
      Object.entries(branches).map(([cleabs, coordinates]) =>
        troncon(cleabs, coordinates),
      ),
      Object.values(branches).map(label),
    );

    const refs = paths
      .flatMap((path) => path.segments.map((segment) => segment.sourceRef))
      .filter(Boolean);
    expect(refs.sort()).toEqual(["EST", "NORD", "OUEST"]);
  });
});
