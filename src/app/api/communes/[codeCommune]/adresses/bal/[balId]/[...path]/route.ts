import { NextResponse } from "next/server";
import {
  authorizeCommuneRequest,
  type CommuneRouteParams,
} from "@/lib/auth/commune-access";
import { forwardToMesAdressesApi } from "@/lib/api-bal/proxy";

// Identifiant de BAL au format ObjectId (24 caractères hexadécimaux)
const BAL_ID_RE = /^[0-9a-f]{24}$/i;

// Proxy vers mes-adresses-api :
// /api/communes/{code}/adresses/bal/{balId}/v2/... -> {API}/v2/...
async function handler(
  request: Request,
  { params }: CommuneRouteParams<{ balId: string; path: string[] }>,
): Promise<Response> {
  const { codeCommune, balId, path } = await params;
  const session = await authorizeCommuneRequest(codeCommune, "adresses");
  if (session instanceof Response) return session;

  if (!BAL_ID_RE.test(balId)) {
    return NextResponse.json({ error: "Identifiant invalide" }, { status: 400 });
  }

  return forwardToMesAdressesApi({
    request,
    session,
    codeCommune,
    balId,
    path,
  });
}

export const GET = handler;
export const POST = handler;
export const PUT = handler;
export const PATCH = handler;
export const DELETE = handler;
