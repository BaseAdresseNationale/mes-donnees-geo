import { NextResponse } from "next/server";
import {
  authorizeCommuneRequest,
  type CommuneRouteParams,
} from "@/lib/auth/commune-access";
import { getLocalPaths } from "@/lib/db/voies-locales";
import { LocalPathStatus } from "@/generated/prisma/client";
import { buildExportRows, toGeoJson } from "@/lib/export/voies-locales-export";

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
  const geojson = toGeoJson(buildExportRows(paths));

  return new Response(JSON.stringify(geojson), {
    headers: {
      "Content-Type": "application/geo+json; charset=utf-8",
      "Content-Disposition": `attachment; filename="voies-locales-${encodeURIComponent(codeCommune)}.geojson"`,
      "Cache-Control": "no-store",
    },
  });
}
