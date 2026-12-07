import { notFound } from "next/navigation";
import { requireCommuneAccess } from "@/lib/auth/commune-access";
import { getLocalPathById, getLocalPaths } from "@/lib/db/voies-locales";
import { LocalPathForm } from "@/components/voies-locales/form/LocalPathForm";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function LocalPathDetailPage({
  params,
}: {
  params: Promise<{ codeCommune: string; pathId: string }>;
}) {
  const { codeCommune, pathId } = await params;
  await requireCommuneAccess(codeCommune, "voies-locales");
  if (!UUID_RE.test(pathId)) notFound();

  const localPath = await getLocalPathById(codeCommune, pathId);
  if (!localPath) notFound();

  const allPaths = await getLocalPaths(codeCommune);
  const otherPaths = allPaths.filter((p) => p.id !== localPath.id);

  return (
    <LocalPathForm
      codeCommune={codeCommune}
      initial={localPath}
      otherPaths={otherPaths}
    />
  );
}
