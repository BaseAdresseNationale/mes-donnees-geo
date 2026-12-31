import { describe, expect, it } from "@jest/globals";
import type { Position } from "geojson";
import { freeEnds } from "./segment-graph";

const seg = (...coordinates: Position[]) => ({ coordinates });
const summary = (segments: { coordinates: Position[] }[]) =>
  freeEnds(segments).map(({ index, atStart }) => [index, atStart]);

describe("freeEnds", () => {
  it("donne les deux extrémités d'une chaîne", () => {
    expect(
      summary([seg([0, 45], [0.001, 45]), seg([0.001, 45], [0.002, 45])]),
    ).toEqual([
      [0, true],
      [1, false],
    ]);
  });

  it("donne une extrémité par antenne d'un réseau", () => {
    expect(
      summary([
        seg([0, 45], [0.001, 45]),
        seg([0.001, 45], [0.002, 45]),
        seg([0.001, 45], [0.001, 45.001]),
      ]),
    ).toEqual([
      [0, true],
      [1, false],
      [2, false],
    ]);
  });

  it("fait apparaître deux bouts libres quand on retire un segment du milieu", () => {
    expect(
      summary([seg([0, 45], [0.001, 45]), seg([0.002, 45], [0.003, 45])]),
    ).toEqual([
      [0, true],
      [0, false],
      [1, true],
      [1, false],
    ]);
  });

  it("tolère un écart de moins de 2 m à une jonction", () => {
    expect(
      summary([seg([0, 45], [0.001, 45]), seg([0.00101, 45], [0.002, 45])]),
    ).toEqual([
      [0, true],
      [1, false],
    ]);
  });

  it("retient le début et la fin d'une boucle fermée", () => {
    expect(
      summary([
        seg([0, 45], [0.001, 45]),
        seg([0.001, 45], [0.001, 45.001]),
        seg([0.001, 45.001], [0, 45]),
      ]),
    ).toEqual([
      [0, true],
      [2, false],
    ]);
  });
});
