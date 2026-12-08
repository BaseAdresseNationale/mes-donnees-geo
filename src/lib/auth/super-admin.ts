import "server-only";

// Emails ProConnect de l'équipe support, séparés par des virgules.
// Relue à chaque appel : retirer un email révoque ses sessions en cours.
function superAdminEmails(): Set<string> {
  return new Set(
    (process.env.SUPER_ADMIN_EMAILS ?? "")
      .split(",")
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean),
  );
}

export function isSuperAdminEmail(email: string | undefined | null): boolean {
  if (!email) return false;
  return superAdminEmails().has(email.trim().toLowerCase());
}
