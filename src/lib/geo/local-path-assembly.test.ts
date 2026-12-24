import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "@jest/globals";
import type { Position } from "geojson";
import {
  LocalPathClassement,
  LocalPathRevetement,
  LocalPathType,
} from "@/generated/prisma/browser";
import type { BdTopoTronconCandidate } from "./bd-topo";
import { assembleLocalPathsCombined } from "./local-path-assembly";
import {
  assembleLocalPaths,
  type CadastralRuralPathGeometry,
} from "./local-path-cadastre-matching";

const troncon = (
  cleabs: string,
  coordinates: Position[],
  options: { names?: string[]; classementAdministratif?: string } = {},
): BdTopoTronconCandidate => ({
  cleabs,
  nature: "Chemin",
  nomVoie: options.names?.[0] ?? null,
  names: options.names ?? [],
  classementAdministratif: options.classementAdministratif ?? null,
  longueur: 80,
  path: { type: "LineString", coordinates },
  suggestedType: LocalPathType.CHEMIN,
  suggestedRevetement: LocalPathRevetement.NON_REVETU,
  suggestedLargeurMoyenne: null,
});

const label = (
  numero: number | null,
  nom: string,
  coordinates: Position[],
): CadastralRuralPathGeometry => ({
  path: { type: "LineString", coordinates },
  classement: LocalPathClassement.CHEMIN_RURAL,
  numero,
  nom,
  libelle: nom,
});

describe("assembleLocalPathsCombined", () => {
  const named = troncon(
    "NOMME",
    [
      [5.6, 45.46],
      [5.601, 45.46],
    ],
    { names: ["CHE RURAL DIT DES CLOS"] },
  );
  const unnamed = troncon("SANS_NOM", [
    [5.6, 45.47],
    [5.6013, 45.47],
  ]);
  const cadastral = [
    label(3, "Chemin des Clos", named.path.coordinates),
    label(null, "Chemin de Cordon", unnamed.path.coordinates),
  ];

  it("apparie par le nom, puis par la géométrie les voies sans nom en BD TOPO", async () => {
    const paths = await assembleLocalPathsCombined([named, unnamed], cadastral);

    expect(
      Object.fromEntries(
        paths.map((path) => [
          path.nom,
          path.segments.map((segment) => segment.sourceRef),
        ]),
      ),
    ).toEqual({
      "Chemin des Clos": ["NOMME"],
      "Chemin de Cordon": ["SANS_NOM"],
    });
  });

  it("complète par la géométrie une voie dont la BD TOPO ne nomme qu'une partie", async () => {
    // Seul un tronçon porte le nom ; l'autre libellé de la voie longe un chemin sans nom.
    const ailleurs = troncon("AILLEURS", [
      [5.62, 45.46],
      [5.6213, 45.46],
    ]);

    const paths = await assembleLocalPathsCombined(
      [named, ailleurs],
      [cadastral[0], label(null, "Chemin des Clos", ailleurs.path.coordinates)],
    );

    expect(
      paths.map((path) => [
        path.key,
        path.segments.map((segment) => segment.sourceRef),
      ]),
    ).toEqual([["CHEMIN_RURAL|3", ["NOMME", "AILLEURS"]]]);
  });

  it("ne donne pas à la géométrie un tronçon déjà pris par le nom", async () => {
    // Le filaire sans nom longe aussi le tronçon nommé : il ne doit pas le reprendre.
    const paths = await assembleLocalPathsCombined(
      [named],
      [...cadastral, label(null, "Chemin de Cordon", named.path.coordinates)],
    );

    expect(paths.map((path) => path.nom)).toEqual(["Chemin des Clos"]);
  });

  it("n'apparie pas par le nom un tronçon de départementale", async () => {
    const departementale = troncon("D", named.path.coordinates, {
      names: ["CHE RURAL DIT DES CLOS"],
      classementAdministratif: "Départementale",
    });

    const paths = await assembleLocalPathsCombined(
      [departementale],
      [cadastral[0]],
    );

    // Seule la géométrie du filaire peut encore le retenir (clé « classement|numéro|nom »).
    expect(paths.map((path) => path.key)).toEqual([
      "CHEMIN_RURAL|3|chemin des clos",
    ]);
  });

  it("équivaut à la géométrie seule quand la BD TOPO ne porte aucun nom (commune 30228)", async () => {
    const fixture = JSON.parse(
      readFileSync(
        join(process.cwd(), "src/lib/geo/__fixtures__/commune-30228.json"),
        "utf8",
      ),
    ) as {
      candidates: BdTopoTronconCandidate[];
      cadastralPaths: CadastralRuralPathGeometry[];
    };

    const combined = await assembleLocalPathsCombined(
      fixture.candidates,
      fixture.cadastralPaths,
    );
    const geometric = await assembleLocalPaths(
      fixture.candidates,
      fixture.cadastralPaths,
    );

    expect(combined.map((path) => path.key)).toEqual(
      geometric.map((path) => path.key),
    );
  });
});
