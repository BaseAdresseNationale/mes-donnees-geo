import { requireCommuneAccess } from "@/lib/auth/commune-access";
import { LocalPathList } from "@/components/voies-locales/list/LocalPathsList";
import { LocalPathsOnboardingTour } from "@/components/voies-locales/list/LocalPathsOnboardingTour";
import { getLocalPaths } from "@/plugins/voies-locales";
import { getPublicationOverview } from "@/lib/db/publications";

export default async function LocalPathsListPage({
  params,
}: {
  params: Promise<{ codeCommune: string }>;
}) {
  const { codeCommune } = await params;
  await requireCommuneAccess(codeCommune, "voies-locales");
  const [localPaths, publication] = await Promise.all([
    getLocalPaths(codeCommune),
    getPublicationOverview(codeCommune),
  ]);

  return (
    <>
      <LocalPathsOnboardingTour
        codeCommune={codeCommune}
        hasLocalPaths={localPaths.length > 0}
      />
      <LocalPathList
        codeCommune={codeCommune}
        localPaths={localPaths}
        publication={publication}
      />
    </>
  );
}
