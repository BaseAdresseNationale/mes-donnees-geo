import "server-only";
import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import type { SessionUser } from "@/lib/auth/session";
import { isCommuneBal } from "./bal-access";
import { signDelegationToken } from "./delegation";
import { mesAdressesApiUrl } from "./server-client";

const UPSTREAM_TIMEOUT_MS = 60_000;

// Headers du navigateur transmis à l'API. Tout le reste (cookie notamment)
// est volontairement abandonné.
const FORWARDED_REQUEST_HEADERS = ["content-type", "accept", "accept-language"];
const FORWARDED_RESPONSE_HEADERS = ["content-type", "content-disposition"];

// Ressources de l'API accessibles via le proxy (2e segment après "v2").
// Pour voies / numeros / toponymes, c'est l'API qui vérifie que l'entité
// appartient bien à la commune du JWT.
const ALLOWED_RESOURCES = new Set([
  "bases-locales",
  "voies",
  "numeros",
  "toponymes",
  "signalements",
  "commune",
]);

// Vérifie que le chemin demandé (après /api/communes/{code}/adresses/bal/{balId}/)
// est autorisé.
// Exemples OK : v2/voies/abc, v2/bases-locales/{balId}/voies
// Refusés : v2/admin/..., v2/bases-locales/search, v2/bases-locales/{autreId}
export function isAllowedPath(balId: string, path: string[]): boolean {
  if (path.some((segment) => segment === "." || segment === "..")) {
    return false;
  }

  const [version, resource, resourceId] = path;
  if (version !== "v2" || !ALLOWED_RESOURCES.has(resource)) {
    return false;
  }

  if (resource === "bases-locales") {
    return resourceId === balId;
  }

  if (resource === "signalements") {
    return resourceId === balId;
  }

  return true;
}

async function toClientResponse(upstream: Response): Promise<Response> {
  const headers = new Headers();
  for (const name of FORWARDED_RESPONSE_HEADERS) {
    const value = upstream.headers.get(name);
    if (value) headers.set(name, value);
  }

  if (upstream.status === 204 || upstream.status === 304) {
    return new NextResponse(null, { status: upstream.status, headers });
  }

  // JSON, CSV, PDF, tuiles... : transmis tels quels
  return new NextResponse(upstream.body, { status: upstream.status, headers });
}

interface ForwardOptions {
  request: Request;
  session: SessionUser;
  /** Commune de l'URL, dont l'accès a déjà été vérifié. */
  codeCommune: string;
  balId: string;
  path: string[];
}

// Transmet la requête du navigateur à mes-adresses-api avec un JWT de
// délégation pour la commune (vérifiée par la route appelante).
export async function forwardToMesAdressesApi({
  request,
  session,
  codeCommune,
  balId,
  path,
}: ForwardOptions): Promise<Response> {
  if (!isAllowedPath(balId, path)) {
    return NextResponse.json({ error: "Route non autorisée" }, { status: 403 });
  }

  let authorization: string;
  try {
    if (!(await isCommuneBal(codeCommune, balId))) {
      return NextResponse.json({ error: "BAL introuvable" }, { status: 404 });
    }
    authorization = `Bearer ${await signDelegationToken(session, codeCommune)}`;
  } catch (error) {
    console.error("[api/adresses/bal] préparation de la requête", error);
    return NextResponse.json(
      { error: "mes-adresses-api indisponible" },
      { status: 502 },
    );
  }

  const { search } = new URL(request.url);
  const url = `${mesAdressesApiUrl()}/${path.map(encodeURIComponent).join("/")}${search}`;

  const headers = new Headers();
  for (const name of FORWARDED_REQUEST_HEADERS) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  headers.set("authorization", authorization);
  headers.set("x-request-id", randomUUID());

  try {
    const upstream = await fetch(url, {
      method: request.method,
      headers,
      body:
        request.method === "GET" || request.method === "HEAD"
          ? undefined
          : await request.arrayBuffer(),
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    return await toClientResponse(upstream);
  } catch (error) {
    console.error(`[api/adresses/bal] ${request.method} ${url}`, error);
    return NextResponse.json(
      { error: "mes-adresses-api indisponible" },
      { status: 502 },
    );
  }
}
