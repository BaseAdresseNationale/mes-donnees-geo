import { isLocalNetworkTroncon, type BdTopoTronconCandidate } from "./bd-topo";
import {
  assembleLocalPaths,
  joinPathsAcrossGaps,
  type AssembledLocalPath,
  type CadastralRuralPathGeometry,
} from "./local-path-cadastre-matching";
import {
  assembleLocalPathsBySemantic,
  assembleLocalPathsFromBdTopoNames,
} from "./local-path-semantic-matching";

/**
 * Mode combiné : les voies dont le nom (ou le numéro de VC) se retrouve sur les tronçons BD
 * TOPO du réseau local sont assemblées d'après ce nom. Les libellés restants (voie sans nom
 * en BD TOPO, fragments de libellé…) sont calés sur la géométrie du filaire cadastral, parmi
 * les tronçons que le matching sémantique n'a pas utilisés. Enfin, les tronçons restants que la
 * BD TOPO nomme explicitement "chemin rural" ou "voie communale" forment des voies
 * supplémentaires, sauf si une voie équivalente (même numéro ou même nom) a déjà été retenue.
 */
export async function assembleLocalPathsCombined(
  candidates: BdTopoTronconCandidate[],
  cadastralPaths: CadastralRuralPathGeometry[],
): Promise<AssembledLocalPath[]> {
  const { paths: semanticPaths, matchedIndexes } =
    await assembleLocalPathsBySemantic(
      candidates.filter(isLocalNetworkTroncon),
      cadastralPaths,
    );
  const semantic = joinPathsAcrossGaps(semanticPaths);

  const used = new Set(
    semantic.flatMap((path) =>
      path.segments.flatMap((segment) =>
        segment.sourceRef ? [segment.sourceRef] : [],
      ),
    ),
  );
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
  return [...fromCadastre, ...fromBdTopo];
}
