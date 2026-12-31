import type { LineString } from "geojson";
import type {
  LocalPathClassement,
  LocalPathRevetement,
  LocalPathSource,
  LocalPathType,
} from "@/generated/prisma/browser";
import type { BdTopoTronconCandidate } from "../bd-topo";

/** Libellé de voie du plan cadastral ("zoncommuni"), avec le filaire qui le porte. */
export interface CadastralLabel {
  path: LineString;
  numero: number | null;
  nom: string | null;
  libelle: string;
  /** `null` : le plan ne dit pas si le chemin est rural ou communal. */
  classement: LocalPathClassement | null;
  /** Libellé réduit à un mot ("Chemin" ou "rural") : simple indice de localisation. */
  fragment?: boolean;
  /** Identifiant de l'objet cadastral (ex. "Objet_1437565"), propre à un millésime. */
  id?: string;
}

/**
 * Voie en cours de reconstitution. La liste des voies est établie une fois, à partir du
 * cadastre ; chaque étape leur attribue ensuite des tronçons ou des tracés.
 */
export interface Voie {
  /**
   * Identité : `classement|numéro` (suivi des mots du nom si plusieurs voies partagent ce
   * numéro), à défaut `classement||mots du nom` ou `classement|anonyme|libellé`.
   */
  key: string;
  classement: LocalPathClassement | null;
  numero: number | null;
  /** Noms relevés, du plus fréquent au moins fréquent. */
  noms: string[];
  labels: CadastralLabel[];
  troncons: BdTopoTronconCandidate[];
  /** Portions reprises du tracé cadastral, là où la BD TOPO manque. */
  traces: AssembledSegment[];
}

/** Tronçons attribués à chaque voie par une étape. */
export type TronconAssignment = Map<Voie, BdTopoTronconCandidate[]>;

export interface AssembledSegment {
  path: LineString;
  source: LocalPathSource;
  sourceRef: string | null;
  type: LocalPathType;
  revetement: LocalPathRevetement;
  largeurMoyenne: number | null;
}

/** Portion de voie qui suit une départementale, une nationale ou une autoroute. */
export interface MajorAxisOverlap {
  /** Numéros des routes concernées (ex. "D308"), s'ils sont connus. */
  numeros: string[];
  longueur: number;
}

export interface AssembledLocalPath {
  /** Identité de la voie, unique dans la commune : sélecteur d'import. */
  key: string;
  numero: number | null;
  nom: string | null;
  /** `null` : à renseigner par la commune. */
  classement: LocalPathClassement | null;
  segments: AssembledSegment[];
  /** Part (0..1) du filaire cadastral longée par le tracé ; `null` sans libellé cadastral. */
  couverture: number | null;
  grandAxe: MajorAxisOverlap | null;
}
