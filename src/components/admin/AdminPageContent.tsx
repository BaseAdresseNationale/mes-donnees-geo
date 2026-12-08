"use client";

import { useCallback, useRef, useState } from "react";
import Link from "next/link";
import { AppLayout } from "@/layouts/AppLayout";
import AutocompleteInput, {
  type SearchItemType,
} from "@/components/common/autocomplete";

interface GeoApiCommune {
  code: string;
  nom: string;
  codeDepartement?: string;
}

interface AdminPageContentProps {
  user: { email: string; fullName: string };
  currentCommune: { codeInsee: string; nom: string } | null;
}

async function searchCommunes(
  query: string,
  signal: AbortSignal,
): Promise<SearchItemType<GeoApiCommune>[]> {
  if (query.length < 2) return [];
  const url = new URL("https://geo.api.gouv.fr/communes");
  url.searchParams.set(/^\d/.test(query) ? "code" : "nom", query);
  url.searchParams.set("fields", "code,nom,codeDepartement");
  url.searchParams.set("limit", "10");
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`API Géo indisponible (${res.status})`);
  const communes = (await res.json()) as GeoApiCommune[];
  return communes.map((commune) => ({
    ...commune,
    id: commune.code,
    label: `${commune.nom} (${commune.codeDepartement ?? "?"}) — ${commune.code}`,
  }));
}

export function AdminPageContent({
  user,
  currentCommune,
}: AdminPageContentProps) {
  const formRef = useRef<HTMLFormElement>(null);
  const codeInseeRef = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState("");

  const handleSelect = useCallback(
    (commune?: SearchItemType<GeoApiCommune> | null) => {
      if (!commune || !codeInseeRef.current) return;
      codeInseeRef.current.value = commune.code;
      // Hors du stateReducer de downshift, qui peut s'exécuter pendant un rendu.
      setTimeout(() => {
        setStatus(`Ouverture de ${commune.nom}…`);
        formRef.current?.requestSubmit();
      });
    },
    [],
  );

  return (
    <AppLayout user={user} hideLeftPanelOnDesktop>
      <main
        id="contenu"
        style={{ padding: "2rem", maxWidth: "640px", margin: "0 auto" }}
      >
        <h1>Mode support</h1>
        <p>Choisissez la commune sur laquelle intervenir :</p>

        <form ref={formRef} action="/auth/admin/commune" method="post">
          <input ref={codeInseeRef} type="hidden" name="codeInsee" />
          <AutocompleteInput
            placeholder=""
            onSearch={searchCommunes}
            onSelect={handleSelect}
            noResultsMessage="Aucune commune ne correspond à votre recherche"
            inputProps={{
              fullWidth: true,
              hideLabel: true,
              placeholder: "Breux-sur-Avre",
            }}
          />
        </form>
        {currentCommune && (
          <p>
            Commune actuelle :{" "}
            <Link href={`/${currentCommune.codeInsee}`}>
              {currentCommune.nom} ({currentCommune.codeInsee})
            </Link>
          </p>
        )}
        <p role="status" aria-live="polite">
          {status}
        </p>
      </main>
    </AppLayout>
  );
}
