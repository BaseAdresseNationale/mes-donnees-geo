import { NextResponse } from "next/server";
import {
  authorizeCommuneRequest,
  type CommuneRouteParams,
} from "@/lib/auth/commune-access";
import {
  getCommuneSettings,
  upsertCommuneSettings,
} from "@/lib/db/commune-settings";
import { listAllPlugins } from "@/plugins/registry";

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

  const knownIds = new Set(listAllPlugins().map((p) => p.id));
  let disabledPlugins: string[] | undefined;
  if (body.disabledPlugins !== undefined) {
    if (
      !Array.isArray(body.disabledPlugins) ||
      !body.disabledPlugins.every(
        (id): id is string => typeof id === "string" && knownIds.has(id),
      )
    ) {
      return NextResponse.json(
        {
          error:
            "disabledPlugins doit contenir des identifiants de plugins connus.",
        },
        { status: 422 },
      );
    }
    disabledPlugins = Array.from(new Set(body.disabledPlugins));
  }

  const updated = await upsertCommuneSettings(codeCommune, {
    disabledPlugins,
  });
  return NextResponse.json(updated);
}
