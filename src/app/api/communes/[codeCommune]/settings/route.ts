import { NextResponse } from "next/server";
import {
  authorizeCommuneRequest,
  type CommuneRouteParams,
} from "@/lib/auth/commune-access";
import {
  getCommuneSettings,
  upsertCommuneSettings,
} from "@/lib/db/commune-settings";

export async function GET(
  _request: Request,
  { params }: CommuneRouteParams,
): Promise<Response> {
  const { codeCommune } = await params;
  const session = await authorizeCommuneRequest(codeCommune);
  if (session instanceof Response) return session;

  const settings = await getCommuneSettings(codeCommune);
  return NextResponse.json(settings);
}

interface UpdatePayload {
  disabledPlugins?: unknown;
}

export async function PUT(
  request: Request,
  { params }: CommuneRouteParams,
): Promise<Response> {
  const { codeCommune } = await params;
  const session = await authorizeCommuneRequest(codeCommune);
  if (session instanceof Response) return session;

  let body: UpdatePayload;
  try {
    body = (await request.json()) as UpdatePayload;
  } catch {
    return NextResponse.json({ error: "JSON invalide" }, { status: 400 });
  }

  // L'agent ne règle que les plugins auxquels il a accès sur cette commune
  const allowedIds = new Set<string>(session.communes[codeCommune]);
  let disabledPlugins: string[] | undefined;
  if (body.disabledPlugins !== undefined) {
    if (
      !Array.isArray(body.disabledPlugins) ||
      !body.disabledPlugins.every(
        (id): id is string => typeof id === "string" && allowedIds.has(id),
      )
    ) {
      return NextResponse.json(
        {
          error:
            "disabledPlugins doit contenir des plugins autorisés sur cette commune.",
        },
        { status: 422 },
      );
    }
    // Les plugins hors de ses droits gardent leur état actuel
    const current = await getCommuneSettings(codeCommune);
    const kept = current.disabledPlugins.filter((id) => !allowedIds.has(id));
    disabledPlugins = Array.from(new Set([...kept, ...body.disabledPlugins]));
  }

  const updated = await upsertCommuneSettings(codeCommune, {
    disabledPlugins,
  });
  return NextResponse.json(updated);
}
