import { NextResponse } from "next/server";
import {
  authorizeCommuneRequest,
  type CommuneRouteParams,
} from "@/lib/auth/commune-access";
import { createCommuneBal, listCommuneBals } from "@/lib/api-bal/bal-access";
import { stripToken } from "@/lib/api-bal/proxy";

const NOM_MAX_LENGTH = 200;

// Liste des BAL de la commune (sans les tokens).
export async function GET(
  _request: Request,
  { params }: CommuneRouteParams,
): Promise<Response> {
  const { codeCommune } = await params;
  const session = await authorizeCommuneRequest(codeCommune, "adresses");
  if (session instanceof Response) return session;

  try {
    const bals = await listCommuneBals(session, codeCommune);
    return NextResponse.json(stripToken(bals));
  } catch (error) {
    console.error("[api/adresses/bases-locales] GET", error);
    return NextResponse.json(
      { error: "mes-adresses-api indisponible" },
      { status: 502 },
    );
  }
}

// Création d'une BAL pour la commune de l'URL (droits vérifiés) : seul le nom
// vient du corps de la requête, l'email est tiré de la session.
export async function POST(
  request: Request,
  { params }: CommuneRouteParams,
): Promise<Response> {
  const { codeCommune } = await params;
  const session = await authorizeCommuneRequest(codeCommune, "adresses");
  if (session instanceof Response) return session;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "JSON invalide" }, { status: 400 });
  }

  const nom =
    body && typeof body === "object" && "nom" in body ? body.nom : undefined;
  if (typeof nom !== "string" || !nom.trim() || nom.length > NOM_MAX_LENGTH) {
    return NextResponse.json({ error: "Nom invalide" }, { status: 422 });
  }

  try {
    const bal = await createCommuneBal(session, codeCommune, nom.trim());
    return NextResponse.json(stripToken(bal), { status: 201 });
  } catch (error) {
    console.error("[api/adresses/bases-locales] POST", error);
    return NextResponse.json(
      { error: "mes-adresses-api indisponible" },
      { status: 502 },
    );
  }
}
