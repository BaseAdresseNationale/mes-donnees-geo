"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Button,
  useToastProvider,
  VariantType,
} from "@gouvfr-lasuite/ui-components";
import { createBalClient } from "@/lib/api-bal/browser-client";
import { useCommune } from "@/contexts/CommuneContext";
import { publishBaseLocale } from "@/lib/api-bal/generated/sdk.gen";
import { trackEvent } from "@/lib/analytics/matomo";

// Message d'erreur renvoyé par mes-adresses-api (NestJS : string ou string[])
function apiErrorMessage(error: unknown): string | null {
  if (!error || typeof error !== "object") return null;
  const message = (error as { message?: unknown }).message;
  if (typeof message === "string" && message.trim()) return message;
  if (Array.isArray(message) && typeof message[0] === "string") {
    return message[0];
  }
  return null;
}

// Bouton « Publier » de la barre d'outils : publie la BAL entière.
// Une BAL déjà publiée est ensuite resynchronisée automatiquement par
// mes-adresses-api ; le détail des modifications à publier (événements)
// reviendra quand l'API les exposera.
export function BalPublishButton({ balId }: { balId: string }) {
  const router = useRouter();
  const { codeInsee: codeCommune } = useCommune();
  const { toast } = useToastProvider();
  const [pending, setPending] = useState(false);

  async function publish() {
    setPending(true);
    const { error, response } = await publishBaseLocale({
      client: createBalClient(codeCommune, balId),
      path: { baseLocaleId: balId },
    });
    setPending(false);

    if (error || !response?.ok) {
      toast(
        apiErrorMessage(error) ??
          (response?.status === 403
            ? "Cette Base Adresse Locale ne peut pas être publiée pour le moment."
            : "La publication a échoué."),
        VariantType.ERROR,
        { duration: 8000 },
      );
      return;
    }

    // Publication de la BAL entière : pas de nombre de modifications
    trackEvent({
      category: "adresses",
      action: "publication",
      name: "BAL publiée",
    });
    toast("Base Adresse Locale publiée.", VariantType.SUCCESS, {
      duration: 5000,
    });
    // Statut de la BAL (sélecteur) mis à jour
    router.refresh();
  }

  return (
    <Button
      color="brand"
      size="small"
      aria-label="Publier la Base Adresse Locale"
      disabled={pending}
      onClick={publish}
    >
      {pending ? "Publication en cours…" : "Publier"}
    </Button>
  );
}
