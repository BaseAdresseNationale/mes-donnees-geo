import type { LineString } from "geojson";
import turfLength from "@turf/length";
import { lineString } from "@turf/helpers";
import { LocalPathRevetement, LocalPathType } from "@/generated/prisma/browser";

const URL_API_BD_TOPO_WFS: string =
  process.env.URL_API_BD_TOPO_WFS || "https://data.geopf.fr/wfs/ows";

// Nature BD TOPO -> valeurs par défaut de qualification (l'utilisateur les corrige ensuite).
const NATURE_TYPE: Record<string, LocalPathType> = {
  Chemin: LocalPathType.CHEMIN,
  Sentier: LocalPathType.SENTIER,
};
const NATURE_REVETEMENT: Record<string, LocalPathRevetement> = {
  Chemin: LocalPathRevetement.NON_REVETU,
  Sentier: LocalPathRevetement.NON_REVETU,
  "Route empierrée": LocalPathRevetement.EMPIERRE,
};

// Grands axes : ils ne sont pas censés porter une voie communale ni un chemin rural.
const MAJOR_AXIS_CLASSEMENTS = new Set([
  "Autoroute",
  "Nationale",
  "Départementale",
]);

export function isLocalNetworkTroncon(
  candidate: Pick<BdTopoTronconCandidate, "classementAdministratif">,
): boolean {
  return !MAJOR_AXIS_CLASSEMENTS.has(candidate.classementAdministratif ?? "");
}

export interface BdTopoTronconCandidate {
  cleabs: string;
  nature: string;
  nomVoie: string | null;
  /** Tous les noms distincts portés par le tronçon (BAN et collaboratifs, gauche et droite). */
  names?: string[];
  /** `cpx_classement_administratif` : "Départementale", "Nationale", "Autoroute"… */
  classementAdministratif?: string | null;
  /** Numéro de route classée (ex. "D308"). */
  numeroRoute?: string | null;
  longueur: number;
  path: LineString;
  suggestedType: LocalPathType;
  suggestedRevetement: LocalPathRevetement;
  suggestedLargeurMoyenne: number | null;
}

interface WfsProperties {
  cleabs?: string;
  nature?: string;
  nom_voie_ban_gauche?: string;
  nom_voie_ban_droite?: string;
  nom_collaboratif_gauche?: string;
  nom_collaboratif_droite?: string;
  cpx_classement_administratif?: string | null;
  cpx_numero?: string | null;
  largeur_de_chaussee?: number;
  prive?: boolean;
}

interface WfsGeometry {
  type: string;
  coordinates: [number, number, number?][];
}

interface WfsFeatureCollection {
  features: { properties: WfsProperties; geometry: WfsGeometry }[];
  numberMatched?: number | string;
}

const WFS_PAGE_SIZE = 5000;
// Garde-fou contre une boucle infinie si le serveur ignore STARTINDEX.
const WFS_MAX_PAGES = 50;

function firstNonEmpty(...values: (string | undefined)[]): string | null {
  for (const v of values) {
    if (v && v.trim().length > 0) return v.trim();
  }
  return null;
}

function distinctNames(properties: WfsProperties): string[] {
  const names = [
    properties.nom_voie_ban_gauche,
    properties.nom_voie_ban_droite,
    properties.nom_collaboratif_gauche,
    properties.nom_collaboratif_droite,
  ].flatMap((name) => (name && name.trim() ? [name.trim()] : []));
  return [...new Set(names)];
}

function toCandidate(
  properties: WfsProperties,
  geometry: WfsGeometry,
): BdTopoTronconCandidate | null {
  if (!properties.cleabs || geometry.type !== "LineString") return null;

  // BD TOPO renvoie des coordonnées 3D (avec altitude) ; nos tracés sont en 2D (WGS84 lng/lat).
  const coordinates: [number, number][] = geometry.coordinates.map(
    ([lng, lat]) => [lng, lat],
  );
  if (coordinates.length < 2) return null;

  const path: LineString = { type: "LineString", coordinates };
  const nature = properties.nature ?? "";

  return {
    cleabs: properties.cleabs,
    nature,
    names: distinctNames(properties),
    classementAdministratif: properties.cpx_classement_administratif ?? null,
    numeroRoute: properties.cpx_numero ?? null,
    nomVoie: firstNonEmpty(
      properties.nom_voie_ban_gauche,
      properties.nom_voie_ban_droite,
      properties.nom_collaboratif_gauche,
      properties.nom_collaboratif_droite,
    ),
    longueur: turfLength(lineString(coordinates), { units: "meters" }),
    path,
    suggestedType: NATURE_TYPE[nature] ?? LocalPathType.TRONCON,
    suggestedRevetement:
      NATURE_REVETEMENT[nature] ?? LocalPathRevetement.REVETU,
    suggestedLargeurMoyenne:
      typeof properties.largeur_de_chaussee === "number"
        ? Math.round(properties.largeur_de_chaussee)
        : null,
  };
}

async function requestGetFeature(
  cqlFilter: string,
): Promise<BdTopoTronconCandidate[]> {
  const candidates: BdTopoTronconCandidate[] = [];
  const seen = new Set<string>();
  let startIndex = 0;

  for (let page = 0; page < WFS_MAX_PAGES; page++) {
    const url = new URL(URL_API_BD_TOPO_WFS);
    url.searchParams.set("SERVICE", "WFS");
    url.searchParams.set("VERSION", "2.0.0");
    url.searchParams.set("REQUEST", "GetFeature");
    url.searchParams.set("TYPENAMES", "BDTOPO_V3:troncon_de_route");
    url.searchParams.set("OUTPUTFORMAT", "application/json");
    url.searchParams.set("SRSNAME", "EPSG:4326");
    url.searchParams.set("COUNT", String(WFS_PAGE_SIZE));
    url.searchParams.set("STARTINDEX", String(startIndex));
    // Un tri stable est nécessaire pour que la pagination ne perde ni ne duplique de features.
    url.searchParams.set("SORTBY", "cleabs");
    url.searchParams.set("CQL_FILTER", cqlFilter);

    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`Requête BD TOPO (WFS) échouée (${res.status}).`);
    }
    const data = (await res.json()) as WfsFeatureCollection;
    if (data.features.length === 0) break;

    for (const feature of data.features) {
      const candidate = toCandidate(feature.properties, feature.geometry);
      if (candidate && !seen.has(candidate.cleabs)) {
        seen.add(candidate.cleabs);
        candidates.push(candidate);
      }
    }

    startIndex += data.features.length;
    const matched = Number(data.numberMatched);
    if (Number.isFinite(matched) && startIndex >= matched) break;
  }
  return candidates;
}

export class BdTopoService {
  /**
   * Tronçons de route BD TOPO dont la commune (côté gauche ou droit) est `codeInsee`.
   * `insee_commune_gauche`/`insee_commune_droite` sont les seuls attributs de filtrage
   * disponibles sur ce featureType (pas d'INTERSECTS nécessaire).
   */
  public static findTronconsForCommune(
    codeInsee: string,
  ): Promise<BdTopoTronconCandidate[]> {
    const escaped = codeInsee.replace(/'/g, "''");
    return requestGetFeature(
      `insee_commune_gauche='${escaped}' OR insee_commune_droite='${escaped}'`,
    );
  }
}
