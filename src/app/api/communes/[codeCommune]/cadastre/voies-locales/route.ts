import { NextResponse } from "next/server";
import type { FeatureCollection, LineString } from "geojson";
import {
  authorizeCommuneRequest,
  type CommuneRouteParams,
} from "@/lib/auth/commune-access";
import {
  CadastreService,
  type CadastralLocalPathProperties,
} from "@/lib/geo/cadastre";

export async function GET(
  _request: Request,
  { params }: CommuneRouteParams,
): Promise<Response> {
  const { codeCommune } = await params;
  const session = await authorizeCommuneRequest(codeCommune, "voies-locales");
  if (session instanceof Response) return session;

  try {
    const featureCollection: FeatureCollection<
      LineString,
      CadastralLocalPathProperties
    > = {
      type: "FeatureCollection",
      features:
        await CadastreService.findLocalPathToponymsForCommune(codeCommune),
    };

    return NextResponse.json(featureCollection);
  } catch (error) {
    console.error(
      "Erreur lors de la récupération des voies locales cadastrales",
      error,
    );
    return NextResponse.json(
      { error: "Impossible de récupérer les voies locales cadastrales" },
      { status: 502 },
    );
  }
}
