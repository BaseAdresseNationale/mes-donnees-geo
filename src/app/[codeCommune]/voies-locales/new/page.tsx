import { requireCommuneAccess } from "@/lib/auth/commune-access";
import { getLocalPaths } from "@/lib/db/voies-locales";
import { LocalPathForm } from "@/components/voies-locales/form/LocalPathForm";

export default async function LocalPathNewPage({
  params,
}: {
  params: Promise<{ codeCommune: string }>;
}) {
  const { codeCommune } = await params;
  await requireCommuneAccess(codeCommune, "voies-locales");
  const otherPaths = await getLocalPaths(codeCommune);

  return (
    <LocalPathForm
      codeCommune={codeCommune}
      otherPaths={otherPaths}
    />
  );
}
