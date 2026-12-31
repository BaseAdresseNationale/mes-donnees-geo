import "server-only";
import { prisma } from "./prisma";
import { getImportedSourceRefs } from "./voies-locales";
import { LocalPathSource } from "@/components/voies-locales/types";
import type {
  AssembledLocalPathResponse,
  LocalPathImportPreview,
} from "@/components/voies-locales/import/types";

// Un aperçu incomplet (OSM indisponible) n'est réutilisé que le temps d'espacer les tentatives.
const INCOMPLETE_PREVIEW_TTL_MS = 5 * 60 * 1000;

function isStoredPreview(result: unknown): result is LocalPathImportPreview {
  if (result === null || typeof result !== "object") return false;
  const { paths, osmUnavailable } = result as Record<string, unknown>;
  return (
    typeof osmUnavailable === "boolean" &&
    Array.isArray(paths) &&
    paths.every(
      (path) =>
        path !== null &&
        typeof path === "object" &&
        Array.isArray(path.segments) &&
        path.segments.every(
          (segment: unknown) =>
            segment !== null &&
            typeof segment === "object" &&
            "sourceRef" in segment &&
            (segment.sourceRef === null ||
              typeof segment.sourceRef === "string") &&
            "type" in segment &&
            typeof segment.type === "string" &&
            "largeurMoyenne" in segment,
        ),
    )
  );
}

// Segments importés depuis une source externe, reconnaissables à leur `sourceRef`.
export const IMPORTED_SOURCES: LocalPathSource[] = [
  LocalPathSource.BD_TOPO,
  LocalPathSource.CADASTRE,
];

function isPathAlreadyImported(
  path: AssembledLocalPathResponse,
  importedRefs: Set<string>,
): boolean {
  const refs = path.segments
    .filter((segment) => IMPORTED_SOURCES.includes(segment.source))
    .map((segment) => segment.sourceRef)
    .filter((ref): ref is string => typeof ref === "string");
  return refs.length > 0 && refs.every((ref) => importedRefs.has(ref));
}

export function markAlreadyImported(
  paths: AssembledLocalPathResponse[],
  importedRefs: Set<string>,
): AssembledLocalPathResponse[] {
  return paths.map((path) => ({
    ...path,
    alreadyImported: isPathAlreadyImported(path, importedRefs),
  }));
}

function findLatestPreview(codeInsee: string) {
  return prisma.bdTopoImportJob.findFirst({
    where: { codeInsee, kind: "preview", status: "succeeded" },
    orderBy: { finishedAt: "desc" },
    select: { id: true, result: true, finishedAt: true },
  });
}

async function withImportStatus(
  codeInsee: string,
  preview: LocalPathImportPreview,
): Promise<LocalPathImportPreview> {
  const importedRefs = await getImportedSourceRefs(codeInsee, IMPORTED_SOURCES);
  return {
    ...preview,
    paths: markAlreadyImported(preview.paths, importedRefs),
  };
}

export async function getCachedBdTopoPreviewJob(codeInsee: string) {
  const job = await findLatestPreview(codeInsee);
  if (!job || !isStoredPreview(job.result)) return null;
  const age = Date.now() - (job.finishedAt?.getTime() ?? 0);
  if (job.result.osmUnavailable && age > INCOMPLETE_PREVIEW_TTL_MS) return null;
  return { id: job.id };
}

/**
 * Voies du dernier aperçu, même incomplet : à l'import, ce sont celles que l'utilisateur a
 * vues et sélectionnées. `alreadyImported` est mis à jour.
 */
export async function getCachedBdTopoPreviewPaths(
  codeInsee: string,
): Promise<AssembledLocalPathResponse[] | null> {
  const job = await findLatestPreview(codeInsee);
  if (!job || !isStoredPreview(job.result)) return null;
  return (await withImportStatus(codeInsee, job.result)).paths;
}

export async function refreshPreviewImportStatus(
  codeInsee: string,
  result: unknown,
) {
  return isStoredPreview(result) ? withImportStatus(codeInsee, result) : result;
}
