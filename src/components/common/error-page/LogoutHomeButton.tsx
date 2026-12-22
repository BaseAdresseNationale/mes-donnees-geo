"use client";

import { Button } from "@gouvfr-lasuite/ui-components";

// « Retour à l'accueil » qui termine aussi la session ProConnect, pour pouvoir
// se reconnecter avec un autre compte.
export function LogoutHomeButton() {
  return (
    <form action="/auth/logout" method="post">
      <Button
        type="submit"
        icon={<span className="material-icons">undo</span>}
      >
        Retour à l&apos;accueil
      </Button>
    </form>
  );
}
