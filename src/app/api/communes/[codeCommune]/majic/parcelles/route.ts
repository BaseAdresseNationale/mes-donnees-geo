import { NextResponse } from "next/server";
import {
  authorizeCommuneRequest,
  type CommuneRouteParams,
} from "@/lib/auth/commune-access";
import { findMajicParcelles } from "@/lib/majic/client";

export async function GET(
  _request: Request,
  { params }: CommuneRouteParams,
): Promise<Response> {
  const { codeCommune } = await params;
  const session = await authorizeCommuneRequest(codeCommune);
  if (session instanceof Response) return session;

  try {
    return NextResponse.json(await findMajicParcelles(codeCommune));
  } catch (error) {
    console.error("Erreur lors de la récupération des parcelles MAJIC", error);
    return NextResponse.json(
      { error: "Impossible de récupérer les parcelles MAJIC" },
      { status: 502 },
    );
  }
}
