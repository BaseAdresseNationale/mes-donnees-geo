import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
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

  return (
    <AdminPageContent
      user={{ email: session.email, fullName: fullName || session.email }}
      currentCommune={
        session.communeInsee
          ? { codeInsee: session.communeInsee, nom: session.communeName }
          : null
      }
    />
  );
}
