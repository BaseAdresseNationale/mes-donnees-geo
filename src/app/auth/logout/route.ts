import { NextResponse } from "next/server";
import { clearSession, getSession } from "@/lib/auth/session";
import {
  buildProConnectEndSessionUrl,
  proConnectConfig,
} from "@/lib/auth/proconnect";
import {
  clearRejectedLoginIdToken,
  readRejectedLoginIdToken,
} from "@/lib/auth/oidc-transient";
import { resolveAppUrl } from "@/lib/http/request-url";

export async function POST(request: Request): Promise<Response> {
  const session = await getSession();
  const idToken = session?.idToken ?? (await readRejectedLoginIdToken());
  await clearSession();
  await clearRejectedLoginIdToken();

  if (idToken) {
    const config = await proConnectConfig();
    const endSessionUrl = buildProConnectEndSessionUrl(config, idToken);

    if (endSessionUrl) {
      return NextResponse.redirect(endSessionUrl, { status: 303 });
    }
  }

  return NextResponse.redirect(resolveAppUrl(request, "/"), { status: 303 });
}
