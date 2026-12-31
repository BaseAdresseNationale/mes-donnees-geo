import { describe, expect, it } from "@jest/globals";
import type { LineString, Position } from "geojson";
import { traceFromCadastre } from "./cadastre-tracing";
import { label, line, troncon } from "./test-builders";
import type { Voie } from "./types";
import { buildVoies, createVoie } from "./voies";

const eastWest = (from: number, to: number, lat = 45.46): Position[] => [
  [from, lat],
  [to, lat],
];
const grange = (id: string, coordinates: Position[]) =>
  buildVoies([label("Chemin de Vers la Grange", coordinates, { id })])[0];
const routeDuLac = (path: Position[]): Voie => {
  const voie = createVoie({
    classement: "VOIE_COMMUNALE",
    numero: 1,
    nom: "Route du Lac",
  });
  voie.troncons.push(troncon("ROUTE", path));
  return voie;
};

async function trace(voies: Voie[], osm: LineString[]) {
  await traceFromCadastre(voies, osm);
  return voies.flatMap((voie) => voie.traces);
}

describe("traceFromCadastre", () => {
  it("reprend le tracé cadastral quand OSM confirme le chemin", async () => {
    const traces = await trace(
      [grange("Objet_1", eastWest(5.6, 5.605))],
      [line(...eastWest(5.5995, 5.6055, 45.46002))],
    );

    expect(traces).toMatchObject([
      { source: "CADASTRE", sourceRef: "Objet_1" },
    ]);
    expect(traces[0].path.coordinates).toEqual(eastWest(5.6, 5.605));
  });

  it("ne reprend rien sans voie OSM le long du libellé", async () => {
    expect(
      await trace(
        [grange("Objet_1", eastWest(5.6, 5.605))],
        [line(...eastWest(5.6, 5.605, 45.47))],
      ),
    ).toEqual([]);
  });

  it("ne complète une voie que là où la BD TOPO manque, raccord compris", async () => {
    const voie = grange("Objet_1", eastWest(5.6, 5.606));
    voie.troncons.push(troncon("T", eastWest(5.6, 5.603)));

    const [{ path }, ...others] = await trace(
      [voie],
      [line(...eastWest(5.599, 5.607))],
    );

    expect(others).toEqual([]);
    expect(path.coordinates[0]).toEqual([5.603, 45.46]);
    expect(path.coordinates.at(-1)).toEqual([5.606, 45.46]);
  });

  it("ne reprend qu'une fois un chemin étiqueté plusieurs fois", async () => {
    const [voie] = buildVoies([
      label("Chemin A", eastWest(5.601, 5.604, 45.46001), { id: "Court" }),
      label("Chemin A", eastWest(5.6, 5.605), { id: "Long" }),
    ]);

    const traces = await trace([voie], [line(...eastWest(5.5995, 5.6055))]);

    expect(traces.map((segment) => segment.sourceRef)).toEqual(["Long"]);
  });

  it("rejoint en son milieu la route sur laquelle le chemin débouche", async () => {
    // Le libellé traverse la route (à 5.605) puis s'arrête 3 m plus loin.
    const [{ path }] = await trace(
      [
        routeDuLac([
          [5.605, 45.459],
          [5.605, 45.461],
        ]),
        grange("Objet_1", eastWest(5.6, 5.60504)),
      ],
      [line(...eastWest(5.599, 5.606))],
    );

    const [lng, lat] = path.coordinates.at(-1)!;
    expect(lng).toBeCloseTo(5.605, 6);
    expect(lat).toBeCloseTo(45.46, 6);
    expect(path.coordinates.every(([x]) => x <= 5.6050001)).toBe(true);
  });

  it("s'accroche à l'extrémité du tronçon décalé qu'il prolonge", async () => {
    const voie = grange("Objet_1", eastWest(5.6, 5.61));
    voie.troncons.push(troncon("T", eastWest(5.605, 5.61, 45.46006)));

    const [{ path }] = await trace([voie], [line(...eastWest(5.599, 5.611))]);

    expect(path.coordinates.at(-1)).toEqual([5.605, 45.46006]);
  });

  it("laisse libre un bout que rien ne prolonge", async () => {
    // OSM s'arrête à 5.603, loin de tout tracé.
    const [{ path }] = await trace(
      [
        routeDuLac(eastWest(5.61, 5.612)),
        grange("Objet_1", eastWest(5.6, 5.612)),
      ],
      [line(...eastWest(5.599, 5.603))],
    );

    expect(path.coordinates[0]).toEqual([5.6, 45.46]);
    expect(path.coordinates.at(-1)![0]).toBeLessThan(5.6033);
  });
});
