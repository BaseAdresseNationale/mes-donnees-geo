import { requireCommuneAccess } from "@/lib/auth/commune-access";
import { LocalPathImportBdTopo } from "@/components/voies-locales/import/LocalPathImportBdTopo";

export default async function LocalPathImportBdTopoPage({
  params,
}: {
  params: Promise<{ codeCommune: string }>;
}) {
  const { codeCommune } = await params;
  await requireCommuneAccess(codeCommune, "voies-locales");

  return <LocalPathImportBdTopo codeCommune={codeCommune} />;
}
