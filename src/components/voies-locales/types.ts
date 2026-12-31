export {
  LocalPathStatus,
  LocalPathRevetement,
  LocalPathType,
  LocalPathClassement,
  LocalPathEtat,
  LocalPathServitude,
  LocalPathDelimitation,
  LocalPathGestionnaire,
  LocalPathDeletionReason,
  LocalPathSource,
} from "@/generated/prisma/browser";
import type {
  LocalPathStatus,
  LocalPathRevetement,
  LocalPathType,
  LocalPathClassement,
  LocalPathEtat,
  LocalPathServitude,
  LocalPathDelimitation,
  LocalPathGestionnaire,
  LocalPathDeletionReason,
  LocalPathSource,
} from "@/generated/prisma/browser";

export type LocalPathSegment = {
  id: string;
  ordre: number;
  path: GeoJSON.LineString;
  type: LocalPathType;
  revetement: LocalPathRevetement;
  largeurMoyenne?: number;
  etat: LocalPathEtat;
  fermeALaCirculation?: boolean;
  servitudes: LocalPathServitude[];
  delimitation?: LocalPathDelimitation;
  source: LocalPathSource;
  sourceRef?: string;
};

export type LocalPath = {
  id: string;
  codeInsee: string;
  statut: LocalPathStatus;
  nom?: string;
  /** Absent tant que la voie n'est pas qualifiée. */
  classement?: LocalPathClassement;
  /** Absent tant que la voie n'est pas qualifiée. */
  numero?: number;
  gestionnaire?: LocalPathGestionnaire;
  /** Date au format YYYY-MM-DD. */
  dateDAffectation: string;
  commentaire?: string;
  deletionReason?: LocalPathDeletionReason;
  segments: LocalPathSegment[];
  createdAt: string;
  updatedAt: string;
};

/** Voie dont les champs obligatoires à la publication sont renseignés. */
export type CompleteLocalPath = LocalPath & {
  classement: LocalPathClassement;
  numero: number;
};

/** Champs obligatoires à la publication qui manquent à une voie. */
export function missingRequiredFields(path: {
  classement?: LocalPathClassement | null;
  numero?: number | null;
}): string[] {
  return [
    ...(path.classement == null ? ["classement"] : []),
    ...(path.numero == null ? ["numéro"] : []),
  ];
}

export function isCompleteLocalPath(
  path: LocalPath,
): path is CompleteLocalPath {
  return missingRequiredFields(path).length === 0;
}

export const REVETEMENT_LABELS: Record<LocalPathRevetement, string> = {
  REVETU: "Revêtu",
  EMPIERRE: "Empierré",
  NON_REVETU: "Non revêtu",
};

export const TYPE_LABELS: Record<LocalPathType, string> = {
  CHEMIN: "Chemin",
  IMPASSE: "Impasse",
  TRONCON: "Tronçon",
  SENTIER: "Sentier",
  PLACE: "Place",
  RUE: "Rue",
};

export const CLASSEMENT_LABELS: Record<LocalPathClassement, string> = {
  CHEMIN_RURAL: "Chemin rural",
  VOIE_COMMUNALE: "Voie communale",
};

export const UNCLASSIFIED_LABEL = "Sans classement";

export function classementLabel(
  classement: LocalPathClassement | null | undefined,
): string {
  return classement ? CLASSEMENT_LABELS[classement] : UNCLASSIFIED_LABEL;
}

export const ETAT_LABELS: Record<LocalPathEtat, string> = {
  EN_PROJET: "En projet",
  EN_CONSTRUCTION: "En construction",
  BON: "Bon",
  MOYEN: "Moyen",
  MAUVAIS: "Mauvais",
  TRES_MAUVAIS: "Très mauvais",
};

export const SERVITUDE_LABELS: Record<LocalPathServitude, string> = {
  INTERET_COMMUNAUTAIRE: "Intérêt communautaire",
  PDIPR: "PDIPR",
  DFCI: "DFCI",
  DESSERTE_FORESTIERE: "Desserte forestière",
  HALAGE: "Halage",
  PASSAGE_LONGITUDINAL: "Passage longitudinal",
  AUTRE_SERVITUDE: "Autre servitude",
};

export const DELIMITATION_LABELS: Record<LocalPathDelimitation, string> = {
  INDETERMINE: "Indéterminé",
  BORNAGE: "Bornage",
  ALIGNEMENT_INDIVIDUEL: "Alignement individuel",
  PLAN_D_ALIGNEMENT: "Plan d'alignement",
  PLAN_PARCELLAIRE: "Plan parcellaire",
  AUCUNE: "Aucune",
};

export const GESTIONNAIRE_LABELS: Record<LocalPathGestionnaire, string> = {
  COMMUNE: "Commune",
  DEPARTEMENT: "Département",
  REGION: "Région",
  ETAT: "État",
  EPCI: "EPCI",
  VNF: "VNF",
  PRIVE: "Privé",
  CONCESSIONNAIRE: "Concessionnaire",
  ONF: "ONF",
  GRAND_PORT_MARITIME: "Grand port maritime",
  PORT_AUTONOME: "Port autonome",
  SECTION_DE_COMMUNE: "Section de commune",
  COLLECTIVITE_STATUT_PARTICULIER: "Collectivité à statut particulier",
  COLLECTIVITE_TERRITORIALE_UNIQUE: "Collectivité territoriale unique",
  COLLECTIVITE_OUTRE_MER: "Collectivité d'outre-mer",
  COLLECTIVITE_SUI_GENERIS: "Collectivité sui generis",
};

export const DELETION_REASON_LABELS: Record<LocalPathDeletionReason, string> = {
  ANNEXE: "Annexé",
  ACCAPARE: "Accaparé",
  APPROPRIE: "Approprié",
  DISPARU: "Disparu",
  INEXISTANT: "Inexistant",
};

export const REVETEMENT_COLORS: Record<LocalPathRevetement, string> = {
  REVETU: "#2b2b2b",
  EMPIERRE: "#c98a3f",
  NON_REVETU: "#8a5a2b",
};

export const CLASSEMENT_COLORS: Record<LocalPathClassement, string> = {
  CHEMIN_RURAL: "#18753c",
  VOIE_COMMUNALE: "#0063cb",
};

export const UNCLASSIFIED_COLOR = "#a558a0";

export const SOURCE_LABELS: Record<LocalPathSource, string> = {
  MANUEL: "Saisie manuelle",
  BD_TOPO: "Import BD TOPO",
  CADASTRE: "Import cadastre",
};
