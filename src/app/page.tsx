import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import { homePath } from "@/lib/auth/commune-access";
import { HomePageContent } from "@/components/home/HomePageContent";

export default async function HomePage() {
  const session = await getSession();

  if (session) {
    redirect(homePath(session));
  }

  return <HomePageContent />;
}
