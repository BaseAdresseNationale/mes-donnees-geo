import "server-only";
import {
  Prisma,
  LocalPathSource as LocalPathSourceEnum,
  LocalPathStatus as LocalPathStatusEnum,
} from "@/generated/prisma/client";
import { prisma } from "./prisma";
import {
  isCompleteLocalPath,
  missingRequiredFields,
} from "@/components/voies-locales/types";
import type {
  CompleteLocalPath,
  LocalPath,
  LocalPathClassement,
  LocalPathDeletionReason,
  LocalPathDelimitation,
  LocalPathEtat,
  LocalPathGestionnaire,
  LocalPathRevetement,
  LocalPathSegment,
  LocalPathServitude,
  LocalPathSource,
  LocalPathStatus,
  LocalPathType,
} from "@/components/voies-locales/types";

const SELECT = {
  id: true,
  codeInsee: true,
  statut: true,
  nom: true,
  classement: true,
  numero: true,
  gestionnaire: true,
  dateDAffectation: true,
  commentaire: true,
  deletionReason: true,
  createdAt: true,
  updatedAt: true,
  segments: {
    where: { deletedAt: null },
    orderBy: { ordre: "asc" },
    select: {
      id: true,
      ordre: true,
      path: true,
      type: true,
      revetement: true,
      largeurMoyenne: true,
      etat: true,
      fermeALaCirculation: true,
      servitudes: true,
      delimitation: true,
      source: true,
      sourceRef: true,
    },
  },
} as const;

type SegmentRow = {
  id: string;
  ordre: number;
  path: unknown;
  type: LocalPathType;
  revetement: LocalPathRevetement;
  largeurMoyenne: number | null;
  etat: LocalPathEtat;
  fermeALaCirculation: boolean | null;
  servitudes: LocalPathServitude[];
  delimitation: LocalPathDelimitation | null;
  source: LocalPathSource;
  sourceRef: string | null;
};

type Row = {
  id: string;
  codeInsee: string;
  statut: LocalPathStatus;
  nom: string | null;
  classement: LocalPathClassement | null;
  numero: number | null;
  gestionnaire: LocalPathGestionnaire | null;
  dateDAffectation: Date;
  commentaire: string | null;
  deletionReason: LocalPathDeletionReason | null;
  segments: SegmentRow[];
  createdAt: Date;
  updatedAt: Date;
};

function toDomainSegment(row: SegmentRow): LocalPathSegment {
  return {
    id: row.id,
    ordre: row.ordre,
    path: row.path as GeoJSON.LineString,
    type: row.type,
    revetement: row.revetement,
    etat: row.etat,
    servitudes: row.servitudes,
    source: row.source,
    ...(row.largeurMoyenne != null
      ? { largeurMoyenne: row.largeurMoyenne }
      : {}),
    ...(row.fermeALaCirculation != null
      ? { fermeALaCirculation: row.fermeALaCirculation }
      : {}),
    ...(row.delimitation != null ? { delimitation: row.delimitation } : {}),
    ...(row.sourceRef != null ? { sourceRef: row.sourceRef } : {}),
  };
}

function toDomain(row: Row): LocalPath {
  return {
    id: row.id,
    codeInsee: row.codeInsee,
    statut: row.statut,
    ...(row.nom != null ? { nom: row.nom } : {}),
    ...(row.classement != null ? { classement: row.classement } : {}),
    ...(row.numero != null ? { numero: row.numero } : {}),
    ...(row.gestionnaire != null ? { gestionnaire: row.gestionnaire } : {}),
    dateDAffectation: row.dateDAffectation.toISOString().slice(0, 10),
    ...(row.commentaire != null ? { commentaire: row.commentaire } : {}),
    ...(row.deletionReason != null
      ? { deletionReason: row.deletionReason }
      : {}),
    segments: row.segments.map(toDomainSegment),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function findLocalPaths(
  where: Prisma.LocalPathWhereInput,
): Promise<LocalPath[]> {
  const rows = await prisma.localPath.findMany({
    where: { ...where, deletedAt: null },
    orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
    select: SELECT,
  });
  return rows.map((r) => toDomain(r as unknown as Row));
}

export async function getLocalPaths(codeCommune: string): Promise<LocalPath[]> {
  return findLocalPaths({ codeInsee: codeCommune });
}

/** Voies qualifiées, seules publiables et exportables. */
export async function getQualifiedLocalPaths(
  codeCommune: string,
): Promise<CompleteLocalPath[]> {
  const paths = await findLocalPaths({
    codeInsee: codeCommune,
    statut: LocalPathStatusEnum.QUALIFIEE,
  });
  return paths.filter(isCompleteLocalPath);
}

/** Voies supprimées avec un motif parmi `ids` (seules les suppressions motivées sont publiées). */
export async function getDeletedLocalPathsWithReason(
  codeCommune: string,
  ids: string[],
): Promise<CompleteLocalPath[]> {
  if (ids.length === 0) return [];
  const rows = await prisma.localPath.findMany({
    where: {
      id: { in: ids },
      codeInsee: codeCommune,
      deletedAt: { not: null },
      deletionReason: { not: null },
    },
    select: SELECT,
  });
  return rows
    .map((r) => toDomain(r as unknown as Row))
    .filter(isCompleteLocalPath);
}

function statutFor(input: LocalPathWriteInput): LocalPathStatus {
  return missingRequiredFields(input).length === 0
    ? LocalPathStatusEnum.QUALIFIEE
    : LocalPathStatusEnum.A_QUALIFIER;
}

/** Qualifie les voies de `ids` dont le classement et le numéro sont renseignés. */
export async function qualifyLocalPaths(
  codeCommune: string,
  ids: string[],
): Promise<number> {
  if (ids.length === 0) return 0;
  const result = await prisma.localPath.updateMany({
    where: {
      id: { in: ids },
      codeInsee: codeCommune,
      deletedAt: null,
      statut: LocalPathStatusEnum.A_QUALIFIER,
      classement: { not: null },
      numero: { not: null },
    },
    data: { statut: LocalPathStatusEnum.QUALIFIEE },
  });
  return result.count;
}

export async function getLocalPathById(
  codeCommune: string,
  id: string,
): Promise<LocalPath | null> {
  const row = await prisma.localPath.findFirst({
    where: { id, codeInsee: codeCommune, deletedAt: null },
    select: SELECT,
  });
  return row ? toDomain(row as unknown as Row) : null;
}

export interface LocalPathSegmentWriteInput {
  path: GeoJSON.LineString;
  type: LocalPathType;
  revetement: LocalPathRevetement;
  largeurMoyenne: number | null;
  etat: LocalPathEtat;
  fermeALaCirculation: boolean | null;
  servitudes: LocalPathServitude[];
  delimitation: LocalPathDelimitation | null;
  source?: LocalPathSource;
  sourceRef?: string | null;
}

export interface LocalPathWriteInput {
  nom: string | null;
  classement: LocalPathClassement | null;
  numero: number | null;
  gestionnaire: LocalPathGestionnaire | null;
  /** Date au format YYYY-MM-DD. */
  dateDAffectation: string;
  commentaire: string | null;
  segments: LocalPathSegmentWriteInput[];
}

function segmentsCreateData(segments: LocalPathSegmentWriteInput[]) {
  return segments.map((seg, i) => ({
    ordre: i,
    path: seg.path as unknown as Prisma.InputJsonValue,
    type: seg.type,
    revetement: seg.revetement,
    largeurMoyenne: seg.largeurMoyenne,
    etat: seg.etat,
    fermeALaCirculation: seg.fermeALaCirculation,
    servitudes: seg.servitudes,
    delimitation: seg.delimitation,
    source: seg.source ?? LocalPathSourceEnum.MANUEL,
    sourceRef: seg.sourceRef ?? null,
  }));
}

/** Crée une voie : qualifiée si son classement et son numéro sont renseignés. */
export async function createLocalPath(
  codeCommune: string,
  input: LocalPathWriteInput,
): Promise<LocalPath> {
  const row = await prisma.localPath.create({
    data: {
      codeInsee: codeCommune,
      nom: input.nom,
      statut: statutFor(input),
      classement: input.classement,
      numero: input.numero,
      gestionnaire: input.gestionnaire,
      dateDAffectation: new Date(`${input.dateDAffectation}T00:00:00Z`),
      commentaire: input.commentaire,
      segments: { create: segmentsCreateData(input.segments) },
    },
    select: SELECT,
  });
  return toDomain(row as unknown as Row);
}

/**
 * Remplace une voie, qualifiée dès que son classement et son numéro sont renseignés. Une voie
 * déjà qualifiée, peut-être publiée, ne redevient pas incomplète : `null` dans ce cas, comme
 * pour une voie introuvable.
 */
export async function updateLocalPath(
  codeCommune: string,
  id: string,
  input: LocalPathWriteInput,
): Promise<LocalPath | null> {
  const statut = statutFor(input);
  return prisma.$transaction(async (tx) => {
    const ownership = await tx.localPath.updateMany({
      where: {
        id,
        codeInsee: codeCommune,
        deletedAt: null,
        ...(statut === LocalPathStatusEnum.A_QUALIFIER ? { statut } : {}),
      },
      data: {
        nom: input.nom,
        statut,
        classement: input.classement,
        numero: input.numero,
        gestionnaire: input.gestionnaire,
        dateDAffectation: new Date(`${input.dateDAffectation}T00:00:00Z`),
        commentaire: input.commentaire,
      },
    });
    if (ownership.count === 0) return null;

    // Le formulaire renvoie l'intégralité des segments à chaque sauvegarde :
    // on remplace entièrement la collection plutôt que de diffé les segments.
    await tx.localPathSegment.deleteMany({ where: { localPathId: id } });
    if (input.segments.length > 0) {
      await tx.localPathSegment.createMany({
        data: segmentsCreateData(input.segments).map((seg) => ({
          ...seg,
          localPathId: id,
        })),
      });
    }

    const row = await tx.localPath.findUnique({
      where: { id },
      select: SELECT,
    });
    return row ? toDomain(row as unknown as Row) : null;
  });
}

export async function softDeleteLocalPath(
  codeCommune: string,
  id: string,
  deletionReason: LocalPathDeletionReason | null = null,
): Promise<boolean> {
  const result = await prisma.localPath.updateMany({
    where: { id, codeInsee: codeCommune, deletedAt: null },
    data: { deletedAt: new Date(), deletionReason },
  });
  return result.count > 0;
}

/** Références externes (ex. cleabs BD TOPO) déjà importées et non supprimées pour cette commune/source. */
export async function getImportedSourceRefs(
  codeCommune: string,
  source: LocalPathSource | LocalPathSource[],
): Promise<Set<string>> {
  const rows = await prisma.localPathSegment.findMany({
    where: {
      source: Array.isArray(source) ? { in: source } : source,
      deletedAt: null,
      localPath: { codeInsee: codeCommune, deletedAt: null },
    },
    select: { sourceRef: true },
  });
  return new Set(
    rows.map((r) => r.sourceRef).filter((ref): ref is string => ref != null),
  );
}

export interface LocalPathImportSegmentInput extends LocalPathSegmentWriteInput {
  source: LocalPathSource;
  sourceRef: string | null;
}

export interface LocalPathImportInput {
  nom: string | null;
  /** `null` : la commune le renseigne en qualifiant la voie. */
  classement: LocalPathClassement | null;
  /** Numéro porté par la source, `null` sinon : la commune numérote elle-même la voie. */
  numero: number | null;
  segments: LocalPathImportSegmentInput[];
}

/**
 * Crée un lot de chemins brouillon à partir d'une source externe. Chaque chemin porte
 * N segments (portions de tronçons découpées + éventuels comblements), chaque segment
 * conservant sa propre `source`/`sourceRef`.
 */
export async function createLocalPathsFromImport(
  codeCommune: string,
  inputs: LocalPathImportInput[],
  transaction?: Prisma.TransactionClient,
): Promise<LocalPath[]> {
  if (inputs.length === 0) return [];
  if (!transaction) {
    return prisma.$transaction(
      (tx) => createLocalPathsFromImport(codeCommune, inputs, tx),
      { timeout: 60_000 },
    );
  }

  return Promise.all(
    inputs.map((input) =>
      transaction.localPath.create({
        data: {
          codeInsee: codeCommune,
          nom: input.nom,
          statut: LocalPathStatusEnum.A_QUALIFIER,
          classement: input.classement,
          numero: input.numero,
          segments: { create: segmentsCreateData(input.segments) },
        },
        select: SELECT,
      }),
    ),
  ).then((rows) => rows.map((r) => toDomain(r as unknown as Row)));
}
