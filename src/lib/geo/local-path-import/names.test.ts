import { describe, expect, it } from "@jest/globals";
import { isSameName, prettifyBdTopoName } from "./names";

describe("isSameName", () => {
  it.each([
    ["Chemin du Châble", "CHE RURAL DIT DU CHABLE"],
    ["Chemin de Quincy à Sous-Saix", "CHE RURAL DE SOUX SAIX A QUINCY"],
    ["Chemin de Messy à St Denis", "Chemin de Messy à Saint-Denis"],
  ])("« %s » = « %s »", (a, b) => {
    expect(isSameName(a, b)).toBe(true);
  });

  it.each([
    ["Chemin de Méran", "Chemin du Péray"],
    ["Chemin des Brans", "Chemin des Brand"],
    ["Chemin de Lapraz", "Chemin de Traz"],
    ["Chemin de l'Arly", "Impasse de l'Arly"],
  ])("« %s » ≠ « %s »", (a, b) => {
    expect(isSameName(a, b)).toBe(false);
  });
});

describe("prettifyBdTopoName", () => {
  it.each([
    ["CHE RURAL DE BOSHE A CHATILLON", "Chemin Rural de Boshe à Chatillon"],
    ["CHE RURAL DIT D'ACODEX", "Chemin Rural Dit d'Acodex"],
    ["Route de Serravaz", "Route de Serravaz"],
  ])("« %s » → « %s »", (name, expected) => {
    expect(prettifyBdTopoName(name)).toBe(expected);
  });
});
