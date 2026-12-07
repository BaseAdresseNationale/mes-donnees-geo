import { NextResponse } from "next/server";
import {
  authorizeCommuneRequest,
  type CommuneRouteParams,
} from "@/lib/auth/commune-access";
import { createLocalPath } from "@/lib/db/voies-locales";
import { validateLocalPathInput } from "@/components/voies-locales/validation";

export async function POST(
  request: Request,
  { params }: CommuneRouteParams,
): Promise<Response> {
  const { codeCommune } = await params;
  const session = await authorizeCommuneRequest(codeCommune, "voies-locales");
  if (session instanceof Response) return session;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "JSON invalide" }, { status: 400 });
  }

  const validation = validateLocalPathInput(body);
  if (!validation.ok) {
    return NextResponse.json({ error: validation.error }, { status: 422 });
  }

  const created = await createLocalPath(codeCommune, validation.data);
  return NextResponse.json(created, { status: 201 });
}
