import { redirect } from "next/navigation";
import { requireCommuneAccess } from "@/lib/auth/commune-access";
import { getCommuneBalsForClient } from "@/lib/api-bal/bal-access";

export default async function AdressesPage({
  params,
}: {
  params: Promise<{ codeCommune: string }>;
}) {
  const { codeCommune } = await params;
  const session = await requireCommuneAccess(codeCommune, "adresses");
  // Liste déjà en cache après l'appel du layout, triée du plus récent au plus ancien
  const bals = await getCommuneBalsForClient(session, codeCommune);

  // Par défaut : la BAL publiée, sinon le brouillon le plus récent
  const defaultBal =
    bals?.find((bal) => bal.status === "published") ??
    bals?.find((bal) => bal.status === "draft");

  if (defaultBal) {
    redirect(`/${codeCommune}/adresses/${defaultBal.id}`);
  }

  return <div>Sélectionnez une Base Adresse Locale</div>;
}
