import type { LineString, Position } from "geojson";
import {
  LocalPathClassement,
  LocalPathRevetement,
  LocalPathType,
} from "@/generated/prisma/browser";
import type { BdTopoTronconCandidate } from "../bd-topo";
import { metersBetween } from "./geometry";
import type { CadastralLabel } from "./types";

// Constructeurs partagés par les tests. À 45,46° N : 0,001° ≈ 78 m en longitude, 111 m en latitude.

export const line = (...coordinates: Position[]): LineString => ({
  type: "LineString",
  coordinates,
});

export const troncon = (
  cleabs: string,
  coordinates: Position[],
  options: Partial<BdTopoTronconCandidate> = {},
): BdTopoTronconCandidate => ({
  cleabs,
  nature: "Chemin",
  nomVoie: options.names?.[0] ?? null,
  names: [],
  classementAdministratif: null,
  longueur: coordinates
    .slice(1)
    .reduce((sum, p, i) => sum + metersBetween(coordinates[i], p), 0),
  path: line(...coordinates),
  suggestedType: LocalPathType.CHEMIN,
  suggestedRevetement: LocalPathRevetement.NON_REVETU,
  suggestedLargeurMoyenne: null,
  ...options,
});

export const label = (
  nom: string | null,
  coordinates: Position[],
  options: Partial<CadastralLabel> = {},
): CadastralLabel => ({
  path: line(...coordinates),
  numero: null,
  nom,
  libelle: nom ?? "Chemin",
  classement: LocalPathClassement.CHEMIN_RURAL,
  ...options,
});

export const cleabsOf = (troncons: BdTopoTronconCandidate[] = []): string[] =>
  troncons.map((t) => t.cleabs).sort();
