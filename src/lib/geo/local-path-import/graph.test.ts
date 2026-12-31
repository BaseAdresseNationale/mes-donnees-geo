import { describe, expect, it } from "@jest/globals";
import { orderTroncons } from "./graph";
import { troncon } from "./test-builders";

const summary = (steps: ReturnType<typeof orderTroncons>) =>
  steps.map((step) => `${step.reversed ? "-" : ""}${step.troncon.cleabs}`);

describe("orderTroncons", () => {
  it("enchaîne et oriente le tronc, puis la branche, puis les autres morceaux", () => {
    const morceau = troncon("MORCEAU", [
      [5.61, 45.46],
      [5.6105, 45.46],
    ]);
    const branche = troncon("BRANCHE", [
      [5.601, 45.46],
      [5.601, 45.4603],
    ]);
    const debut = troncon("DEBUT", [
      [5.6, 45.46],
      [5.601, 45.46],
    ]);
    const finInversee = troncon("FIN", [
      [5.602, 45.46],
      [5.601, 45.46],
    ]);

    expect(
      summary(orderTroncons([morceau, branche, debut, finInversee])),
    ).toEqual(["DEBUT", "-FIN", "BRANCHE", "MORCEAU"]);
  });

  it("garde les tronçons en boucle fermée", () => {
    const acces = troncon("ACCES", [
      [5.6, 45.46],
      [5.601, 45.46],
    ]);
    const boucle = troncon("BOUCLE", [
      [5.601, 45.46],
      [5.602, 45.46],
      [5.602, 45.461],
      [5.601, 45.46],
    ]);

    expect(summary(orderTroncons([acces, boucle]))).toEqual([
      "ACCES",
      "BOUCLE",
    ]);
    expect(summary(orderTroncons([boucle]))).toEqual(["BOUCLE"]);
  });
});
