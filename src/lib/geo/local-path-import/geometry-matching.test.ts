import { describe, expect, it } from "@jest/globals";
import type { Position } from "geojson";
import type { BdTopoTronconCandidate } from "../bd-topo";
import {
  matchByGeometry,
  matchFragments,
  TronconNetwork,
} from "./geometry-matching";
import { cleabsOf, label, troncon } from "./test-builders";
import type { CadastralLabel } from "./types";
import { buildVoies } from "./voies";

const eastWest = (from: number, to: number, lat = 45.46): Position[] => [
  [from, lat],
  [to, lat],
];

async function match(
  labels: CadastralLabel[],
  troncons: BdTopoTronconCandidate[],
) {
  const voies = buildVoies(labels);
  await matchByGeometry(voies, new TronconNetwork(troncons));
  return Object.fromEntries(
    voies.map((voie) => [voie.noms[0], cleabsOf(voie.troncons)]),
  );
}

describe("matchByGeometry", () => {
  it("retient un tronçon dont le libellé ne couvre qu'une partie", async () => {
    expect(
      await match(
        [label("Chemin A", eastWest(5.6, 5.6008))],
        [troncon("LONG", eastWest(5.6, 5.6013))],
      ),
    ).toEqual({ "Chemin A": ["LONG"] });
  });

  it("suit le libellé sans prendre les rues qu'il croise", async () => {
    expect(
      await match(
        [label("Chemin A", eastWest(5.6, 5.604))],
        [
          troncon("OUEST", eastWest(5.6, 5.602)),
          troncon("EST", eastWest(5.602, 5.604)),
          troncon("TRAVERSE", [
            [5.602, 45.46],
            [5.602, 45.462],
          ]),
        ],
      ),
    ).toEqual({ "Chemin A": ["EST", "OUEST"] });
  });

  // Tronçon décalé de ~20 m au milieu, entre deux tronçons bien alignés.
  const detour = (from: number, to: number) =>
    troncon("PONT", [
      [from, 45.46],
      [from + (to - from) * 0.25, 45.46],
      [from + (to - from) * 0.35, 45.4602],
      [from + (to - from) * 0.85, 45.4602],
      [to, 45.46],
    ]);

  it("garde le tronçon mal aligné qui relie deux morceaux de la voie", async () => {
    expect(
      await match(
        [label("Chemin A", eastWest(5.6, 5.61))],
        [
          troncon("OUEST", eastWest(5.6, 5.604)),
          detour(5.604, 5.606),
          troncon("EST", eastWest(5.606, 5.61)),
        ],
      ),
    ).toEqual({ "Chemin A": ["EST", "OUEST", "PONT"] });
  });

  it("ne perd pas les deux morceaux si le pont est trop long pour être retenu", async () => {
    expect(
      await match(
        [label("Chemin A", eastWest(5.6, 5.61))],
        [
          troncon("OUEST", eastWest(5.6, 5.602)),
          detour(5.602, 5.608),
          troncon("EST", eastWest(5.608, 5.61)),
        ],
      ),
    ).toEqual({ "Chemin A": ["EST", "OUEST"] });
  });

  it("accepte un calage partiel d'au moins 100 m, pas moins", async () => {
    expect(
      await match(
        [
          label("Chemin A", eastWest(5.6, 5.613)),
          label("Chemin B", eastWest(5.6, 5.613, 45.47)),
        ],
        [
          troncon("300M", eastWest(5.6, 5.604)),
          troncon("78M", eastWest(5.6, 5.601, 45.47)),
        ],
      ),
    ).toEqual({ "Chemin A": ["300M"], "Chemin B": [] });
  });

  it("prolonge une voie sur la partie de son libellé qu'elle ne longe pas encore", async () => {
    const [voie] = buildVoies([label("Chemin A", eastWest(5.6, 5.61))]);
    voie.troncons = [troncon("DEJA", eastWest(5.6, 5.607))];

    await matchByGeometry(
      [voie],
      new TronconNetwork([troncon("RESTE", eastWest(5.607, 5.61))]),
    );

    expect(cleabsOf(voie.troncons)).toEqual(["DEJA", "RESTE"]);
  });

  it("sert d'abord la voie entièrement calée", async () => {
    expect(
      await match(
        [
          label("Chemin Partiel", eastWest(5.6, 5.613)),
          label("Chemin Complet", eastWest(5.6, 5.604)),
        ],
        [troncon("DISPUTE", eastWest(5.6, 5.604))],
      ),
    ).toEqual({ "Chemin Partiel": [], "Chemin Complet": ["DISPUTE"] });
  });
});

describe("matchFragments", () => {
  it("retient le chemin sous un fragment, pas la route ni le chemin éloigné", () => {
    const fragment = (lat: number) =>
      label(null, eastWest(5.6004, 5.6006, lat), { fragment: true });
    const network = new TronconNetwork([
      troncon("CHEMIN", eastWest(5.6, 5.6013)),
      troncon("ROUTE", eastWest(5.6, 5.6013, 45.47), {
        nature: "Route à 1 chaussée",
      }),
      troncon("LOIN", eastWest(5.6, 5.6013, 45.48)),
    ]);

    const matches = matchFragments([fragment(45.46), fragment(45.47)], network);

    expect([...matches.values()].map(cleabsOf)).toEqual([["CHEMIN"]]);
  });
});
