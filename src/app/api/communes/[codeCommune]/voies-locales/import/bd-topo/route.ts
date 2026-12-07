import { after, NextResponse } from "next/server";
import {
  authorizeCommuneRequest,
  type CommuneRouteParams,
} from "@/lib/auth/commune-access";
import { getCachedBdTopoPreviewJob } from "@/lib/db/bd-topo-preview-cache";
import {
  createBdTopoImportJob,
  getPendingBdTopoPreviewJob,
  runBdTopoPreviewJob,
  runBdTopoImportJob,
} from "@/lib/db/bd-topo-import-jobs";

const MAX_SELECTION = 500;

function acceptedJob(codeCommune: string, id: string): Response {
  const statusUrl = `/api/communes/${encodeURIComponent(codeCommune)}/voies-locales/import/bd-topo/jobs/${id}`;
  return NextResponse.json(
    { jobId: id, statusUrl },
    {
      status: 202,
      headers: { Location: statusUrl, "Cache-Control": "no-store" },
    },
  );
}

export async function GET(
  _request: Request,
  { params }: CommuneRouteParams,
): Promise<Response> {
  const { codeCommune } = await params;
  const session = await authorizeCommuneRequest(codeCommune, "voies-locales");
  if (session instanceof Response) return session;

  const cached = await getCachedBdTopoPreviewJob(codeCommune);
  if (cached) return acceptedJob(codeCommune, cached.id);
  const pending = await getPendingBdTopoPreviewJob(codeCommune);
  if (pending) return acceptedJob(codeCommune, pending.id);
  const job = await createBdTopoImportJob(codeCommune, "preview");
  if (!job) {
    const concurrent = await getPendingBdTopoPreviewJob(codeCommune);
    if (concurrent) return acceptedJob(codeCommune, concurrent.id);
    return NextResponse.json(
      { error: "La reconstitution est momentanément indisponible. Réessayez." },
      { status: 503 },
    );
  }
  after(() => runBdTopoPreviewJob(job.id, codeCommune));
  return acceptedJob(codeCommune, job.id);
}

export async function POST(
  request: Request,
  { params }: CommuneRouteParams,
): Promise<Response> {
  const { codeCommune } = await params;
  const session = await authorizeCommuneRequest(codeCommune, "voies-locales");
  if (session instanceof Response) return session;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "JSON invalide" }, { status: 400 });
  }

  const keys = (body as { keys?: unknown } | null)?.keys;
  if (
    !Array.isArray(keys) ||
    keys.length === 0 ||
    keys.length > MAX_SELECTION ||
    !keys.every(
      (k): k is string =>
        typeof k === "string" && k.length > 0 && k.length <= 200,
    )
  ) {
    return NextResponse.json(
      { error: "Sélection invalide (clés de chemins attendues)." },
      { status: 422 },
    );
  }

  const job = await createBdTopoImportJob(codeCommune);
  if (!job) {
    return NextResponse.json(
      { error: "Un import est déjà en cours pour cette commune." },
      { status: 409 },
    );
  }
  after(() => runBdTopoImportJob(job.id, codeCommune, keys));
  return acceptedJob(codeCommune, job.id);
}
