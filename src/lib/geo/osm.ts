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

const OVERPASS_TIMEOUT_SECONDS = 60;
// Overpass, service public partagé, est souvent saturé quelques secondes (429, 502, 504).
const RETRY_DELAYS_MS = [2_000, 5_000, 15_000];

interface OverpassResponse {
  elements?: { type: string; geometry?: { lat: number; lon: number }[] }[];
  /** Présent quand la requête a été interrompue : `elements` est alors incomplet. */
  remark?: string;
}

export type Bbox = [number, number, number, number];

async function requestOverpass(query: string): Promise<OverpassResponse> {
  const res = await fetch(URL_OVERPASS, {
    method: "POST",
    headers: {
      "User-Agent": USER_AGENT,
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ data: query }),
    signal: AbortSignal.timeout((OVERPASS_TIMEOUT_SECONDS + 10) * 1000),
  });
  if (!res.ok) {
    throw new Error(`Requête OSM (Overpass) échouée (${res.status}).`);
  }
  const data = (await res.json()) as OverpassResponse;
  if (data.remark) {
    throw new Error(`Requête OSM (Overpass) interrompue : ${data.remark}`);
  }
  return data;
}

export class OsmService {
  /**
   * Tracés des voies OSM (hors grands axes) dans l'emprise `[ouest, sud, est, nord]`. Échoue
   * après plusieurs tentatives infructueuses.
   */
  public static async findWaysInBbox([west, south, east, north]: Bbox): Promise<
    LineString[]
  > {
    const query =
      `[out:json][timeout:${OVERPASS_TIMEOUT_SECONDS}];` +
      `way["highway"]["highway"!~"^(${EXCLUDED_HIGHWAYS})$"](${south},${west},${north},${east});` +
      "out geom;";
    for (let attempt = 0; ; attempt++) {
      try {
        const { elements = [] } = await requestOverpass(query);
        return elements.flatMap(({ type, geometry }) =>
          type === "way" && geometry && geometry.length >= 2
            ? [
                {
                  type: "LineString" as const,
                  coordinates: geometry.map(({ lon, lat }) => [lon, lat]),
                },
              ]
            : [],
        );
      } catch (error) {
        if (attempt >= RETRY_DELAYS_MS.length) throw error;
        await new Promise((resolve) =>
          setTimeout(resolve, RETRY_DELAYS_MS[attempt]),
        );
      }
    }
  }
}
