import type { LineString } from "geojson";

// OpenStreetMap ne sert qu'à vérifier qu'un chemin existe sur le terrain : aucune donnée OSM
// (géométrie, attribut, identifiant) n'est conservée ni publiée — licence ODbL.

const URL_OVERPASS: string =
  process.env.URL_OVERPASS || "https://overpass-api.de/api/interpreter";

// Overpass refuse les requêtes anonymes (HTTP 406) : il faut s'identifier.
const USER_AGENT =
  "mes-donnees-geo (https://github.com/BaseAdresseNationale/mes-donnees-geo)";

// Grands axes : jamais une voie communale ni un chemin rural.
const EXCLUDED_HIGHWAYS =
  "motorway|motorway_link|trunk|trunk_link|primary|primary_link|secondary|secondary_link|construction|proposed|platform|raceway|bus_guideway|elevator|corridor";

const OVERPASS_TIMEOUT_SECONDS = 120;

interface OverpassWay {
  type: "way";
  geometry?: { lat: number; lon: number }[];
}

export type Bbox = [number, number, number, number];

export class OsmService {
  /** Tracés des voies OSM (hors grands axes) dans l'emprise `[ouest, sud, est, nord]`. */
  public static async findWaysInBbox([west, south, east, north]: Bbox): Promise<
    LineString[]
  > {
    const query =
      `[out:json][timeout:${OVERPASS_TIMEOUT_SECONDS}];` +
      `way["highway"]["highway"!~"^(${EXCLUDED_HIGHWAYS})$"](${south},${west},${north},${east});` +
      "out geom;";
    const res = await fetch(URL_OVERPASS, {
      method: "POST",
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "application/json",
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ data: query }),
      signal: AbortSignal.timeout((OVERPASS_TIMEOUT_SECONDS + 30) * 1000),
    });
    if (!res.ok) {
      throw new Error(`Requête OSM (Overpass) échouée (${res.status}).`);
    }
    const data = (await res.json()) as { elements?: OverpassWay[] };
    return (data.elements ?? []).flatMap((element) =>
      element.type === "way" && element.geometry && element.geometry.length >= 2
        ? [
            {
              type: "LineString" as const,
              coordinates: element.geometry.map(({ lon, lat }) => [lon, lat]),
            },
          ]
        : [],
    );
  }
}
