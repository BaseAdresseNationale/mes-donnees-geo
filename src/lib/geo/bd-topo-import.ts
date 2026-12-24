import "server-only";
import type { LineString } from "geojson";
import bbox from "@turf/bbox";
import { BdTopoService } from "./bd-topo";
import { CadastreService } from "./cadastre";
import { assembleLocalPathsCombined } from "./local-path-assembly";
import type { AssembledLocalPath } from "./local-path-cadastre-matching";
import { OsmService, type Bbox } from "./osm";

// Marge autour des libellés cadastraux pour la requête OSM (~100 m).
const OSM_BBOX_MARGIN_DEGREES = 0.001;

// OSM ne sert qu'à confirmer l'existence des chemins sans tronçon BD TOPO : s'il est
// indisponible, l'import se fait sans cette étape.
async function findOsmWays(lines: LineString[]): Promise<LineString[]> {
  if (lines.length === 0) return [];
  const [west, south, east, north] = bbox({
    type: "FeatureCollection",
    features: lines.map((geometry) => ({
      type: "Feature",
      properties: {},
      geometry,
    })),
  });
  const extent: Bbox = [
    west - OSM_BBOX_MARGIN_DEGREES,
    south - OSM_BBOX_MARGIN_DEGREES,
    east + OSM_BBOX_MARGIN_DEGREES,
    north + OSM_BBOX_MARGIN_DEGREES,
  ];
  try {
    return await OsmService.findWaysInBbox(extent);
  } catch (error) {
    console.warn("OSM indisponible : import sans tracé cadastral", error);
    return [];
  }
}

export async function assembleForCommune(
  codeInsee: string,
): Promise<AssembledLocalPath[]> {
  const [candidates, toponyms] = await Promise.all([
    BdTopoService.findTronconsForCommune(codeInsee),
    CadastreService.findLocalPathToponymsForCommune(codeInsee),
  ]);
  const cadastralPaths = toponyms.map((feature) => ({
    path: feature.geometry,
    ...feature.properties,
    id: feature.id === undefined ? undefined : String(feature.id),
  }));
  const osmWays = await findOsmWays(cadastralPaths.map((c) => c.path));
  return assembleLocalPathsCombined(candidates, cadastralPaths, osmWays);
}
