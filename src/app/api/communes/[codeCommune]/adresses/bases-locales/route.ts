import { NextResponse } from "next/server";
import {
  authorizeCommuneRequest,
  type CommuneRouteParams,
} from "@/lib/auth/commune-access";
import { createCommuneBal, listCommuneBals } from "@/lib/api-bal/bal-access";

const NOM_MAX_LENGTH = 200;

// Liste des BAL de la commune.
export async function GET(
  _request: Request,
  { params }: CommuneRouteParams,
): Promise<Response> {
  const { codeCommune } = await params;
  const session = await authorizeCommuneRequest(codeCommune, "adresses");
  if (session instanceof Response) return session;

  try {
    const bals = await listCommuneBals(codeCommune);
    return NextResponse.json(bals);
  } catch (error) {
    console.error("[api/adresses/bases-locales] GET", error);
    return NextResponse.json(
      { error: "mes-adresses-api indisponible" },
      { status: 502 },
    );
  }
}

// Création d'une BAL pour la commune de l'URL (droits vérifiés) : seul le nom
// vient du corps de la requête ; l'API reçoit un JWT de délégation de la
// commune, signé avec l'identité de la session.
export async function POST(
  request: Request,
  { params }: CommuneRouteParams,
): Promise<Response> {
  const { codeCommune } = await params;
  const session = await authorizeCommuneRequest(codeCommune, "adresses");
  if (session instanceof Response) return session;

  // Pas de création de BAL en mode support (repris de main). La raison
  // d'origine (email de l'agent support enregistré comme administrateur de la
  // BAL) a disparu avec les emails de BAL : à confirmer.
  if (session.superAdmin) {
    return NextResponse.json(
      { error: "Création de BAL impossible en mode support" },
      { status: 403 },
    );
  }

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
    return NextResponse.json(bal, { status: 201 });
  } catch (error) {
    console.error("[api/adresses/bases-locales] POST", error);
    return NextResponse.json(
      { error: "mes-adresses-api indisponible" },
      { status: 502 },
    );
  }
}
