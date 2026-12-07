import { NextResponse } from "next/server";
import type { Feature, FeatureCollection, LineString } from "geojson";
import { LocalPathClassement } from "@/generated/prisma/browser";
import {
  authorizeCommuneRequest,
  type CommuneRouteParams,
} from "@/lib/auth/commune-access";
import {
  CadastreService,
  type CadastralRuralPathProperties,
} from "@/lib/geo/cadastre";

type CadastralLocalPathProperties = CadastralRuralPathProperties & {
  classement: LocalPathClassement;
};

export async function GET(
  _request: Request,
  { params }: CommuneRouteParams,
): Promise<Response> {
  const { codeCommune } = await params;
  const session = await authorizeCommuneRequest(codeCommune, "voies-locales");
  if (session instanceof Response) return session;

  try {
    const [ruralPaths, voiesCommunales] = await Promise.all([
      CadastreService.findRuralPathToponymsForCommune(codeCommune),
      CadastreService.findVoieCommunaleToponymsForCommune(codeCommune),
    ]);

    const tag = (
      features: Feature<LineString, CadastralRuralPathProperties>[],
      classement: LocalPathClassement,
    ): Feature<LineString, CadastralLocalPathProperties>[] =>
      features.map((feature) => ({
        ...feature,
        properties: { ...feature.properties, classement },
      }));

    const featureCollection: FeatureCollection<
      LineString,
      CadastralLocalPathProperties
    > = {
      type: "FeatureCollection",
      features: [
        ...tag(ruralPaths, LocalPathClassement.CHEMIN_RURAL),
        ...tag(voiesCommunales, LocalPathClassement.VOIE_COMMUNALE),
      ],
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
