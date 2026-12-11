import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import { fetchCommuneName } from "@/lib/geo/commune";
import { AdminPageContent } from "@/components/admin/AdminPageContent";

export const metadata = {
  title: "Mode support — choix de la commune",
};

export default async function AdminPage() {
  const session = await getSession();
  if (!session?.superAdmin) redirect("/");

  const fullName = [session.givenName, session.familyName]
    .filter(Boolean)
    .join(" ")
    .trim();

  const [codeInsee] = Object.keys(session.communes);
  const nom = codeInsee
    ? ((await fetchCommuneName(codeInsee).catch(() => null)) ?? codeInsee)
    : null;

  return (
    <AdminPageContent
      user={{ email: session.email, fullName: fullName || session.email }}
      currentCommune={codeInsee && nom ? { codeInsee, nom } : null}
    />
  );
}
