import "server-only";
import type { LineString } from "geojson";
import bbox from "@turf/bbox";
import { BdTopoService } from "./bd-topo";
import { CadastreService } from "./cadastre";
import { assembleLocalPaths } from "./local-path-import/assembly";
import type { AssembledLocalPath } from "./local-path-import/types";
import { OsmService } from "./osm";

// Marge autour des libellés cadastraux pour la requête OSM (~100 m).
const OSM_BBOX_MARGIN_DEGREES = 0.001;

export interface CommuneAssembly {
  paths: AssembledLocalPath[];
  /**
   * OSM n'a pas répondu : les chemins absents de la BD TOPO, dont il devait confirmer
   * l'existence, manquent au résultat.
   */
  osmUnavailable: boolean;
}

async function findOsmWays(lines: LineString[]): Promise<LineString[] | null> {
  if (lines.length === 0) return [];
  const [west, south, east, north] = bbox({
    type: "GeometryCollection",
    geometries: lines,
  });
  try {
    return await OsmService.findWaysInBbox([
      west - OSM_BBOX_MARGIN_DEGREES,
      south - OSM_BBOX_MARGIN_DEGREES,
      east + OSM_BBOX_MARGIN_DEGREES,
      north + OSM_BBOX_MARGIN_DEGREES,
    ]);
  } catch (error) {
    console.warn("OSM indisponible : import sans tracé cadastral", error);
    return null;
  }
}

export async function assembleForCommune(
  codeInsee: string,
): Promise<CommuneAssembly> {
  const [candidates, toponyms] = await Promise.all([
    BdTopoService.findTronconsForCommune(codeInsee),
    CadastreService.findLocalPathToponymsForCommune(codeInsee, {
      includeUnclassified: true,
    }),
  ]);
  const labels = toponyms.map((feature) => ({
    path: feature.geometry,
    ...feature.properties,
    id: feature.id === undefined ? undefined : String(feature.id),
  }));
  // OSM ne sert qu'à confirmer le tracé des voies classées.
  const osmWays = await findOsmWays(
    labels
      .filter((label) => label.classement !== null)
      .map((label) => label.path),
  );
  return {
    paths: await assembleLocalPaths(candidates, labels, osmWays ?? []),
    osmUnavailable: osmWays === null,
  };
}
