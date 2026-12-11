import Link from "next/link";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import { fetchCommuneName } from "@/lib/geo/commune";
import { listAllPlugins } from "@/plugins/registry";

export const metadata = {
  title: "Choisir une commune",
};

// Choix de la commune pour un agent qui a des droits sur plusieurs communes
// (Espace Opérateur). Les droits viennent de la session, jamais de l'URL.
export default async function CommunesPage() {
  const session = await getSession();
  if (!session) redirect("/");

  const pluginLabels = new Map(listAllPlugins().map((p) => [p.id, p.label]));
  const communes = await Promise.all(
    Object.entries(session.communes).map(async ([code, plugins]) => ({
      code,
      nom: (await fetchCommuneName(code).catch(() => null)) ?? code,
      plugins: plugins.map((id) => pluginLabels.get(id) ?? id),
    })),
  );
  communes.sort((a, b) => a.nom.localeCompare(b.nom, "fr"));

  return (
    <main
      id="contenu"
      style={{ padding: "2rem", maxWidth: "640px", margin: "0 auto" }}
    >
      <h1>Choisir une commune</h1>
      <p>Vous avez accès aux communes suivantes :</p>
      <ul>
        {communes.map((commune) => (
          <li key={commune.code}>
            <Link href={`/${commune.code}`}>
              {commune.nom} ({commune.code})
            </Link>{" "}
            : {commune.plugins.join(", ")}
          </li>
        ))}
      </ul>
      <form action="/auth/logout" method="post" style={{ marginTop: "2rem" }}>
        <button type="submit">Se déconnecter</button>
      </form>
    </main>
  );
}
