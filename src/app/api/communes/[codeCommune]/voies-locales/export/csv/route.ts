import { NextResponse } from "next/server";
import {
  authorizeCommuneRequest,
  type CommuneRouteParams,
} from "@/lib/auth/commune-access";
import { getLocalPaths } from "@/lib/db/voies-locales";
import { LocalPathStatus } from "@/generated/prisma/client";
import { buildExportRows, toCsv } from "@/lib/export/voies-locales-export";

export async function GET(
  _request: Request,
  { params }: CommuneRouteParams,
): Promise<Response> {
  const { codeCommune } = await params;
  const session = await authorizeCommuneRequest(codeCommune, "voies-locales");
  if (session instanceof Response) return session;

  const paths = await getLocalPaths(codeCommune, {
    statut: LocalPathStatus.QUALIFIEE,
  });
  const csv = toCsv(buildExportRows(paths));

  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="voies-locales-${encodeURIComponent(codeCommune)}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
