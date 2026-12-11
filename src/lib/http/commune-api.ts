// URL d'une route API scopée à une commune : /api/communes/{code}/{path}.
// Les droits sur la commune sont vérifiés côté serveur par chaque route.
export function communeApiUrl(codeCommune: string, path: string): string {
  return `/api/communes/${encodeURIComponent(codeCommune)}/${path}`;
}
