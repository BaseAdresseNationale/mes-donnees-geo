import type {
  LocalPathClassement,
  LocalPathRevetement,
  LocalPathSource,
  LocalPathType,
} from "@/generated/prisma/browser";

export interface ImportSegmentResponse {
  path: GeoJSON.LineString;
  source: LocalPathSource;
  sourceRef?: string | null;
  type: LocalPathType;
  revetement: LocalPathRevetement;
  largeurMoyenne: number | null;
}

/** Voie locale cadastrale constituée (nom/numéro + N segments), prête à importer. */
export interface AssembledLocalPathResponse {
  key: string;
  numero: number | null;
  nom: string | null;
  /** `null` : le cadastre ne donne pas le statut du chemin, la commune devra le renseigner. */
  classement: LocalPathClassement | null;
  segments: ImportSegmentResponse[];
  longueur: number;
  alreadyImported: boolean;
  /** Part (0..1) du filaire cadastral suivie par le tracé ; `null` sans libellé cadastral. */
  couverture: number | null;
  /** Portion qui suit une départementale (ou un plus grand axe) : classement à vérifier. */
  grandAxe: { numeros: string[]; longueur: number } | null;
}

/** Voies reconstituées pour une commune, proposées à l'import. */
export interface LocalPathImportPreview {
  paths: AssembledLocalPathResponse[];
  /** OSM n'a pas répondu : les chemins absents de la BD TOPO manquent. */
  osmUnavailable: boolean;
}
