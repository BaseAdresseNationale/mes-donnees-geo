import { NextResponse } from "next/server";
import { getSession, setSession } from "@/lib/auth/session";
import { ESPACE_OPERATEUR_PLUGINS } from "@/lib/espace-operateur/access";
import { fetchCommuneName, isValidInseeCode } from "@/lib/geo/commune";
import { resolveAppUrl } from "@/lib/http/request-url";

// Choix de la commune sur laquelle l'équipe support travaille.
export async function POST(request: Request): Promise<Response> {
  const session = await getSession();
  if (!session?.superAdmin) {
    return NextResponse.json({ error: "Accès refusé" }, { status: 403 });
  }

  const formData = await request.formData();
  const codeInsee = String(formData.get("codeInsee") ?? "").trim();
  if (!isValidInseeCode(codeInsee)) {
    return NextResponse.json({ error: "Code INSEE invalide" }, { status: 422 });
  }

  let nom: string | null;
  try {
    nom = await fetchCommuneName(codeInsee);
  } catch (error) {
    console.error("[auth/admin/commune]", error);
    return NextResponse.json(
      { error: "API Géo indisponible" },
      { status: 502 },
    );
  }
  if (!nom) {
    return NextResponse.json({ error: "Commune inconnue" }, { status: 404 });
  }

  console.info(
    `[auth] super admin ${session.email} bascule sur la commune ${codeInsee} (${nom})`,
  );

  // Une seule commune à la fois, avec tous les plugins soumis à l'Espace
  // Opérateur : le support agit comme un agent de cette commune (y compris
  // auprès de mes-adresses-api, via le JWT de délégation).
  await setSession({
    ...session,
    communes: { [codeInsee]: [...ESPACE_OPERATEUR_PLUGINS] },
  });

  return NextResponse.redirect(resolveAppUrl(request, `/${codeInsee}`), {
    status: 303,
  });
}
