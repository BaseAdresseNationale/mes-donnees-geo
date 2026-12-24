import type { LineString } from "geojson";
import { isLocalNetworkTroncon, type BdTopoTronconCandidate } from "./bd-topo";
import { completeWithCadastre } from "./local-path-cadastre-geometry";
import {
  assembleLocalPaths,
  type AssembledLocalPath,
  type CadastralRuralPathGeometry,
} from "./local-path-cadastre-matching";
import {
  assembleLocalPathsBySemantic,
  assembleLocalPathsFromBdTopoNames,
} from "./local-path-semantic-matching";

/**
 * Mode combiné : les voies dont le nom (ou le numéro de VC) se retrouve sur les tronçons BD
 * TOPO du réseau local sont assemblées d'après ce nom (tous les tronçons de ce nom, sans
 * segment de jonction). Les libellés d'une telle voie que ses tronçons ne longent pas sont
 * calés sur la géométrie et la complètent. Les libellés restants (voie sans nom en BD TOPO,
 * fragments de libellé…) sont calés sur la géométrie du filaire cadastral, parmi les
 * tronçons encore libres. Enfin, les tronçons restants que la BD TOPO nomme explicitement
 * "chemin rural" ou "voie communale" forment des voies supplémentaires, sauf si une voie
 * équivalente (même numéro ou même nom) a déjà été retenue. En dernier recours, là où aucun
 * tronçon BD TOPO ne double une voie cadastrale mais où une voie OSM (`osmWays`) confirme
 * qu'un chemin existe, le tracé cadastral lui-même est repris (source "cadastre").
 */
export async function assembleLocalPathsCombined(
  candidates: BdTopoTronconCandidate[],
  cadastralPaths: CadastralRuralPathGeometry[],
  osmWays: LineString[] = [],
): Promise<AssembledLocalPath[]> {
  const {
    paths: semanticPaths,
    matchedIndexes,
    uncoveredIndexes,
  } = await assembleLocalPathsBySemantic(
    candidates.filter(isLocalNetworkTroncon),
    cadastralPaths,
  );

  const used = new Set<string>();
  const markUsed = (paths: AssembledLocalPath[]) => {
    for (const path of paths) {
      for (const segment of path.segments) {
        if (segment.sourceRef) used.add(segment.sourceRef);
      }
    }
  };
  markUsed(semanticPaths);

  // La BD TOPO ne porte souvent le nom que sur une partie de la voie : les libellés que ses
  // tronçons ne longent pas sont calés sur la géométrie et complètent la même voie.
  const semantic: AssembledLocalPath[] = [];
  for (const path of semanticPaths) {
    const uncovered = uncoveredIndexes.get(path.key) ?? [];
    if (uncovered.length === 0) {
      semantic.push(path);
      continue;
    }
    const extra = await assembleLocalPaths(
      candidates.filter((candidate) => !used.has(candidate.cleabs)),
      uncovered.map((index) => cadastralPaths[index]),
    );
    markUsed(extra);
    semantic.push({
      ...path,
      segments: [...path.segments, ...extra.flatMap((e) => e.segments)],
    });
  }

  const geometric = await assembleLocalPaths(
    candidates.filter((candidate) => !used.has(candidate.cleabs)),
    cadastralPaths.filter((_, index) => !matchedIndexes.has(index)),
  );

  // Les clés servent de sélecteur d'import : elles doivent rester uniques.
  const keys = new Set(semantic.map((path) => path.key));
  const fromCadastre = [
    ...semantic,
    ...geometric.map((path) =>
      keys.has(path.key) ? { ...path, key: `${path.key}~geo` } : path,
    ),
  ];
  const fromBdTopo = await assembleLocalPathsFromBdTopoNames(
    candidates.filter(isLocalNetworkTroncon),
    fromCadastre,
    cadastralPaths,
  );
  return completeWithCadastre(
    [...fromCadastre, ...fromBdTopo],
    cadastralPaths,
    osmWays,
  );
}
