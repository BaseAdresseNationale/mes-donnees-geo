import { describe, expect, it } from "@jest/globals";
import type { LineString, Position } from "geojson";
import type { BdTopoTronconCandidate } from "../bd-topo";
import { createBranchPruner } from "./branches";
import { line as label, troncon as build } from "./test-builders";

const troncon = (cleabs: string, from: Position, to: Position) =>
  build(cleabs, [from, to]);

// Route est-ouest de ~310 m, embranchement au milieu (0,001° ≈ 78 m en longitude, 111 m en latitude).
const J: Position = [5.602, 45.46];
const ouest = troncon("OUEST", [5.6, 45.46], J);
const est = troncon("EST", J, [5.604, 45.46]);
const alongRoad = label([5.6, 45.46], [5.604, 45.46]);

const prune = (
  troncons: BdTopoTronconCandidate[],
  labels: LineString[],
  others: BdTopoTronconCandidate[] = [],
) =>
  createBranchPruner([...troncons, ...others])(troncons, labels).map(
    (t) => t.cleabs,
  );

describe("createBranchPruner", () => {
  it("retire l'accès à une maison et la bretelle que le libellé ne longe pas", () => {
    const acces = troncon("ACCES", J, [5.602, 45.4607]);
    const bretelle = troncon("BRETELLE", J, [5.602, 45.4596]);
    const rueVoisine = troncon("RUE", [5.602, 45.4596], [5.603, 45.459]);

    expect(
      prune([ouest, acces, bretelle, est], [alongRoad], [rueVoisine]),
    ).toEqual(["OUEST", "EST"]);
  });

  it("retire en entier une desserte faite de plusieurs tronçons", () => {
    const a = troncon("A", J, [5.602, 45.4605]);
    const b = troncon("B", [5.6025, 45.4608], [5.602, 45.4605]);

    expect(prune([ouest, est, a, b], [alongRoad])).toEqual(["OUEST", "EST"]);
  });

  it("garde une antenne que le libellé longe, ou trop longue pour une desserte", () => {
    const etiquetee = troncon("ETIQUETEE", J, [5.602, 45.4607]);
    const longue = troncon("LONGUE", J, [5.602, 45.457]);

    expect(
      prune(
        [ouest, est, etiquetee, longue],
        [alongRoad, label(J, [5.602, 45.4607])],
      ),
    ).toEqual(["OUEST", "EST", "ETIQUETEE", "LONGUE"]);
  });

  it("sans libellé à proximité, retire le cul-de-sac plutôt que la route qui continue", () => {
    const impasse = troncon("IMPASSE", J, [5.602, 45.4609]);
    const suite = troncon("SUITE", J, [5.6025, 45.46]);
    const rueVoisine = troncon("RUE", [5.6025, 45.46], [5.603, 45.459]);

    // L'impasse est plus longue que la suite : seule sa fin en cul-de-sac les départage.
    expect(
      prune(
        [ouest, impasse, suite],
        [label([5.6, 45.46], [5.6015, 45.46])],
        [rueVoisine],
      ),
    ).toEqual(["OUEST", "SUITE"]);
  });

  it("ne raccourcit pas une voie sans embranchement", () => {
    expect(prune([ouest, est], [label([5.6, 45.46], [5.6005, 45.46])])).toEqual(
      ["OUEST", "EST"],
    );
  });
});
