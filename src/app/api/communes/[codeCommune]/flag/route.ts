import { NextResponse } from "next/server";
import { getCommuneFlag } from "@/lib/api/blason-commune";
import {
  authorizeCommuneRequest,
  type CommuneRouteParams,
} from "@/lib/auth/commune-access";

export async function GET(
  _request: Request,
  { params }: CommuneRouteParams,
): Promise<Response> {
  const { codeCommune } = await params;
  const session = await authorizeCommuneRequest(codeCommune);
  if (session instanceof Response) return session;

  const flagUrl = await getCommuneFlag(codeCommune);
  return NextResponse.json(flagUrl);
}
