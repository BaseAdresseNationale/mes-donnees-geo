import { describe, expect, it } from "@jest/globals";
import type { Position } from "geojson";
import { LocalPathClassement } from "@/generated/prisma/browser";
import { label, troncon } from "./test-builders";
import { buildVoies, splitDistinctVoies } from "./voies";

const vc = { classement: LocalPathClassement.VOIE_COMMUNALE };
const at = (lng: number, lat = 45.46): Position[] => [
  [lng, lat],
  [lng + 0.001, lat],
];

describe("buildVoies", () => {
  it("fait une voie par numéro, quel que soit le nom, et y rattache les noms connus", () => {
    const voies = buildVoies([
      label("Chemin du Crôt", at(5.6), { ...vc, numero: 202 }),
      label("Route du Crôt", at(5.601), { ...vc, numero: 202 }),
      label("Route du Crôt", at(5.602), { ...vc, numero: 202 }),
      label(null, at(5.603), { ...vc, numero: 202 }),
      label("Chemin du Crôt", at(5.604), vc),
      label("Chemin de Cordon", at(5.7)),
    ]);

    expect(voies.map((v) => [v.key, v.labels.length, v.noms])).toEqual([
      ["VOIE_COMMUNALE|202", 5, ["Chemin du Crôt", "Route du Crôt"]],
      ["CHEMIN_RURAL||cordon", 1, ["Chemin de Cordon"]],
    ]);
  });

  it("ne fusionne pas des numéros différents, et rattache un homonyme au plus proche", () => {
    const voies = buildVoies([
      label("Route de Bieully", at(5.6), { ...vc, numero: 15 }),
      label("Route de Bieully", at(5.7), { ...vc, numero: 252 }),
      label("Route de Bieully", at(5.7, 45.4601), vc),
    ]);

    expect(voies.map((v) => [v.key, v.labels.length])).toEqual([
      ["VOIE_COMMUNALE|15", 1],
      ["VOIE_COMMUNALE|252", 2],
    ]);
  });

  it("réunit les écritures d'un même nom, mais pas des types de voie différents", () => {
    const voies = buildVoies([
      label("Chemin de Messy à St Denis", at(5.6)),
      label("Chemin de Messy à Saint-Denis", at(5.601)),
      label("Chemin de l'Arly", at(5.7), vc),
      label("Impasse de l'Arly", at(5.8), vc),
    ]);

    expect(voies.map((v) => v.labels.length)).toEqual([2, 1, 1]);
  });

  it("fait une voie anonyme par libellé sans nom ni numéro, pas des fragments", () => {
    const voies = buildVoies([
      label(null, at(5.6), { id: "Objet_1" }),
      label(null, at(5.6), { id: "Objet_2", fragment: true }),
      label("Chemin des Clos", at(5.7)),
    ]);

    expect(voies.map((v) => v.key)).toEqual([
      "CHEMIN_RURAL||clos",
      "CHEMIN_RURAL|anonyme|Objet_1",
    ]);
  });
});

describe("splitDistinctVoies", () => {
  const split = (
    second: string,
    options: { lng?: number; troncons?: Position[][] } = {},
  ) => {
    const [voie] = buildVoies([
      label("Chemin de l'Epinetterie", at(5.6), { numero: 47 }),
      label(second, at(options.lng ?? 5.61), { numero: 47 }),
      label(null, at((options.lng ?? 5.61) + 0.002), { numero: 47 }),
    ]);
    voie.troncons = (options.troncons ?? []).map((path, i) =>
      troncon(`T${i}`, path),
    );
    return splitDistinctVoies(voie);
  };

  it("sépare deux noms sans rapport que rien ne relie", () => {
    const voies = split("Chemin de la Barosserie", {
      troncons: [at(5.6), at(5.61)],
    });

    expect(
      voies.map((v) => [
        v.key,
        v.numero,
        v.labels.length,
        v.troncons.map((t) => t.cleabs),
      ]),
    ).toEqual([
      ["CHEMIN_RURAL|47|epinetterie", 47, 1, ["T0"]],
      ["CHEMIN_RURAL|47|barosserie", 47, 2, ["T1"]],
    ]);
  });

  it("garde entière une voie qui change de nom en chemin", () => {
    const relie: Position[] = [
      [5.601, 45.46],
      [5.61, 45.46],
    ];

    expect(split("Chemin de la Barosserie", { lng: 5.603 })).toHaveLength(1);
    expect(
      split("Chemin de la Barosserie", { troncons: [relie] }),
    ).toHaveLength(1);
  });

  it("garde entière une voie dont le nom est écrit autrement", () => {
    expect(split("Chemin de l'Epineterie à Clos")).toHaveLength(1);
  });
});
