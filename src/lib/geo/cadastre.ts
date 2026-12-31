import { gunzipSync } from "zlib";
import type { Feature, FeatureCollection, Geometry, LineString } from "geojson";
import { LocalPathClassement } from "@/generated/prisma/browser";
import {
  isRuralPathFragment,
  isRuralPathLabel,
  isUnclassifiedPathLabel,
  isVoieCommunaleLabel,
  normalizePartsOrder,
  parseLocalPathLabel,
} from "./local-path-import/labels";

interface ParcelleProperties {
  id: string;
  commune: string;
  prefixe: string;
  section: string;
  numero: string;
  contenance: number;
  arpente: boolean;
  created: string;
  updated: string;
}

type ParcellesCollection = FeatureCollection<Geometry, ParcelleProperties>;

interface ZonCommuniFeature {
  type: "Feature";
  id: string;
  properties: Record<string, string>;
  geometry: LineString;
  extraProperties?: { labels?: { parts?: string[] } };
}

interface ZonCommuniCollection {
  type: "FeatureCollection";
  features: ZonCommuniFeature[];
}

export interface CadastralRuralPathProperties {
  /** Libellé brut tel qu'affiché sur le plan (ex. "Chemin rural n° 108 dit de la Barosserie"). */
  libelle: string;
  numero: number | null;
  /** Partie nominale seule (ex. "de la Barosserie"), sans "Chemin rural n°X dit". */
  nom: string | null;
  /**
   * Libellé réduit à un seul mot ("Chemin" ou "rural") : certaines communes éclatent
   * "Chemin rural" en plusieurs features. Sans nom ni numéro, ce n'est qu'un indice de
   * localisation, à rapprocher des tronçons BD TOPO.
   */
  fragment?: boolean;
}

export interface CadastralLocalPathProperties extends CadastralRuralPathProperties {
  /** `null` : le plan nomme un chemin sans dire s'il est rural ou communal. */
  classement: LocalPathClassement | null;
}

// Codes commune DOM (971-978, 986-988) sur 3 chiffres, sinon 2 (dont Corse "2A"/"2B").
function departementCodeFromCommune(codeCommune: string): string {
  return /^9[78]/.test(codeCommune)
    ? codeCommune.slice(0, 3)
    : codeCommune.slice(0, 2);
}

const URL_API_CADASTRE: string =
  process.env.URL_API_CADASTRE || "https://cadastre.data.gouv.fr/bundler/";

const URL_CADASTRE_RAW: string =
  process.env.URL_CADASTRE_RAW ||
  "https://cadastre.data.gouv.fr/data/etalab-cadastre";

const CADASTRE_RAW_MILLESIME: string =
  process.env.CADASTRE_RAW_MILLESIME || "latest";

export class CadastreService {
  private static async request(url: string): Promise<any> {
    const res = await fetch(`${URL_API_CADASTRE}${url}`);

    if (!res.ok) {
      const error = await res.json();
      throw new Error(error.message);
    }

    return res.json();
  }

  public static findCadastreCommune(
    codeCommune: string,
  ): Promise<ParcellesCollection> {
    return this.request(
      `/cadastre-etalab/communes/${codeCommune}/geojson/parcelles`,
    );
  }

  // "Zone de communication" (EDIGEO) : habillage du plan portant les libellés
  // de voies/chemins, absent de l'API bundler (parcelles/sections/bâtiments only).
  private static async fetchZonCommuni(
    codeCommune: string,
  ): Promise<ZonCommuniCollection> {
    const codeDepartement = departementCodeFromCommune(codeCommune);
    const url =
      `${URL_CADASTRE_RAW}/${CADASTRE_RAW_MILLESIME}/geojson/communes/` +
      `${codeDepartement}/${codeCommune}/raw/pci-${codeCommune}-zoncommuni.json.gz`;

    const res = await fetch(url);
    if (res.status === 404) {
      return { type: "FeatureCollection", features: [] };
    }
    if (!res.ok) {
      throw new Error(`Requête cadastre (zoncommuni) échouée (${res.status}).`);
    }

    const buffer = Buffer.from(await res.arrayBuffer());
    return JSON.parse(gunzipSync(buffer).toString("utf-8"));
  }

  /**
   * Habillage cadastral (zoncommuni) dont le libellé désigne un chemin rural ou une voie
   * communale, en un seul téléchargement.
   *
   * @param options.includeUnclassified Ajoute les chemins dont le libellé ne dit pas le statut.
   */
  public static async findLocalPathToponymsForCommune(
    codeCommune: string,
    { includeUnclassified = false }: { includeUnclassified?: boolean } = {},
  ): Promise<Feature<LineString, CadastralLocalPathProperties>[]> {
    const { features } = await this.fetchZonCommuni(codeCommune);

    const collect = (
      classement: LocalPathClassement | null,
      isMatch: (parts: string[] | undefined) => boolean,
      isFragment: (parts: string[]) => boolean = () => false,
    ): Feature<LineString, CadastralLocalPathProperties>[] =>
      features
        .filter((feature) => isMatch(feature.extraProperties?.labels?.parts))
        .map((feature) => {
          const parts = normalizePartsOrder(
            feature.extraProperties!.labels!.parts!,
            classement,
          );
          const { numero, nom } = parseLocalPathLabel(parts, classement);
          return {
            type: "Feature",
            id: feature.id,
            properties: {
              libelle: parts.join(" "),
              numero,
              nom,
              classement,
              fragment: isFragment(parts),
            },
            geometry: feature.geometry,
          };
        });

    return [
      ...collect(
        LocalPathClassement.CHEMIN_RURAL,
        isRuralPathLabel,
        isRuralPathFragment,
      ),
      ...collect(
        LocalPathClassement.VOIE_COMMUNALE,
        // Un libellé ne compte qu'une fois : le chemin rural prime en cas d'ambiguïté.
        (parts) => isVoieCommunaleLabel(parts) && !isRuralPathLabel(parts),
      ),
      ...(includeUnclassified ? collect(null, isUnclassifiedPathLabel) : []),
    ];
  }
}
