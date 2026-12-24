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
    expect(paths).toHaveLength(41);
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

  it("ne laisse séparés que des morceaux distants de plus de 200 m", () => {
    // Entre deux segments consécutifs non contigus commence un autre morceau de la voie :
    // à moins de 200 m, la jonction l'aurait relié.
    const ruptures = paths.flatMap((path) =>
      path.segments.slice(1).flatMap((segment, index) => {
        const previous = path.segments[index].path.coordinates;
        const gap = segmentLength([
          previous[previous.length - 1],
          segment.path.coordinates[0],
        ]);
        return gap >= 2 && gap <= 200
          ? [`${path.key} (segment ${index + 1}, ${Math.round(gap)} m)`]
          : [];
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

  it("indique la couverture des voies calées partiellement", () => {
    const partielles = paths.filter((path) => (path.couverture ?? 1) < 0.8);

    expect(partielles.length).toBeGreaterThan(0);
    expect(partielles.every((path) => (path.couverture ?? 0) > 0)).toBe(true);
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

describe("assembleLocalPaths (variantes d'écriture d'un même nom)", () => {
  it("réunit « St Denis » et « Saint-Denis » pour caler un tronçon qu'ils se partagent", async () => {
    const coordinates: Position[] = [
      [5.6, 45.46],
      [5.609, 45.46],
    ];
    const sentier: BdTopoTronconCandidate = {
      cleabs: "SENTIER",
      nature: "Sentier",
      nomVoie: null,
      longueur: segmentLength(coordinates),
      path: { type: "LineString", coordinates },
      suggestedType: LocalPathType.SENTIER,
      suggestedRevetement: LocalPathRevetement.NON_REVETU,
      suggestedLargeurMoyenne: null,
    };
    const label = (nom: string, from: number, to: number) => ({
      path: {
        type: "LineString" as const,
        coordinates: [
          [from, 45.46],
          [to, 45.46],
        ],
      },
      numero: null,
      nom,
      libelle: `Chemin rural ${nom}`,
      classement: LocalPathClassement.CHEMIN_RURAL,
    });

    // Le libellé « Saint-Denis » couvre le milieu du sentier, « St Denis » ses deux bouts.
    const paths = await assembleLocalPaths(
      [sentier],
      [
        label("Chemin de Messy à St Denis", 5.6, 5.603),
        label("Chemin de Messy à Saint-Denis", 5.603, 5.606),
        label("Chemin de Messy à St Denis", 5.606, 5.609),
      ],
    );

    expect(paths.map((path) => path.segments.map((s) => s.sourceRef))).toEqual([
      ["SENTIER"],
    ]);
  });

  it("cale seule une variante quand la réunion des variantes n'est pas validée", async () => {
    const coordinates: Position[] = [
      [5.6, 45.46],
      [5.603, 45.46],
    ];
    const chemin: BdTopoTronconCandidate = {
      cleabs: "CHEMIN",
      nature: "Chemin",
      nomVoie: null,
      longueur: segmentLength(coordinates),
      path: { type: "LineString", coordinates },
      suggestedType: LocalPathType.CHEMIN,
      suggestedRevetement: LocalPathRevetement.NON_REVETU,
      suggestedLargeurMoyenne: null,
    };
    const label = (nom: string, lat: number) => ({
      path: {
        type: "LineString" as const,
        coordinates: [
          [5.6, lat],
          [5.603, lat],
        ],
      },
      numero: null,
      nom,
      libelle: `Chemin rural ${nom}`,
      classement: LocalPathClassement.CHEMIN_RURAL,
    });

    // « d'en bas » n'a aucun tronçon en face : réunies, les deux variantes sont couvertes à 50 %.
    const paths = await assembleLocalPaths(
      [chemin],
      [
        label("Chemin de Vérage d'en-bas", 45.46),
        label("Chemin de Vérage d'en bas", 45.47),
      ],
    );

    expect(paths.map((path) => [path.nom, path.segments.length])).toEqual([
      ["Chemin de Vérage d'en-bas", 1],
    ]);
  });
});

describe("assembleLocalPaths (calage partiel)", () => {
  const chemin = (cleabs: string, from: number, to: number) => {
    const coordinates: Position[] = [
      [from, 45.46],
      [to, 45.46],
    ];
    return {
      cleabs,
      nature: "Chemin",
      nomVoie: null,
      longueur: segmentLength(coordinates),
      path: { type: "LineString" as const, coordinates },
      suggestedType: LocalPathType.CHEMIN,
      suggestedRevetement: LocalPathRevetement.NON_REVETU,
      suggestedLargeurMoyenne: null,
    };
  };
  // Libellé d'environ 1 km : seule une partie a un tronçon BD TOPO en face.
  const label = {
    path: {
      type: "LineString" as const,
      coordinates: [
        [5.6, 45.46],
        [5.613, 45.46],
      ],
    },
    numero: null,
    nom: "Chemin des Brans",
    libelle: "Chemin rural des Brans",
    classement: LocalPathClassement.CHEMIN_RURAL,
  };

  it("retient un tracé fidèle qui ne couvre qu'une partie du libellé", async () => {
    const paths = await assembleLocalPaths([chemin("C", 5.6, 5.604)], [label]);

    expect(paths).toHaveLength(1);
    expect(paths[0].couverture).toBeGreaterThan(0.25);
    expect(paths[0].couverture).toBeLessThan(0.4);
  });

  it("ignore un recouvrement de moins de 100 m", async () => {
    const paths = await assembleLocalPaths([chemin("C", 5.6, 5.601)], [label]);

    expect(paths).toEqual([]);
  });
});
