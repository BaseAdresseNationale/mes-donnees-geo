import { NextResponse } from "next/server";
import {
  authorizeCommuneRequest,
  type CommuneRouteParams,
} from "@/lib/auth/commune-access";
import { getBdTopoImportJob } from "@/lib/db/bd-topo-import-jobs";

export async function GET(
  _request: Request,
  { params }: CommuneRouteParams<{ jobId: string }>,
): Promise<Response> {
  const { codeCommune, jobId } = await params;
  const session = await authorizeCommuneRequest(codeCommune, "voies-locales");
  if (session instanceof Response) return session;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(jobId)) {
    return NextResponse.json({ error: "Tâche introuvable" }, { status: 404 });
  }
  const job = await getBdTopoImportJob(codeCommune, jobId);
  if (!job) {
    return NextResponse.json({ error: "Tâche introuvable" }, { status: 404 });
  }
  return NextResponse.json(job, { headers: { "Cache-Control": "no-store" } });
}