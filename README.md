# mes-donnees-geo

Outil cartographique open source permettant aux communes françaises d'éditer leurs données géographiques (contours, voies locales, adresses, etc.) via une architecture **plugin** modulaire.

## Objectifs

- Permettre à chaque commune d'**activer/désactiver** des modules d'édition (« plugins ») selon ses besoins.
- Fournir une **interface accessible RGAA** basée sur l'UI Kit de La Suite numérique.
- S'authentifier via **ProConnect** (identité agent).
- Rester **souverain** : fonds de carte IGN Géoplateforme, MapLibre GL (pas de Mapbox), PostgreSQL/PostGIS.

## Stack technique

| Couche         | Choix                                                         |
| -------------- | ------------------------------------------------------------- |
| Framework      | Next.js 16 (App Router) + TypeScript                          |
| UI             | `@gouvfr-lasuite/ui-components` + `@gouvfr-lasuite/ui-tokens` |
| Cartographie   | MapLibre GL JS + Terra Draw                                   |
| Fonds de carte | IGN Géoplateforme (Plan v2, ortho)                            |
| Auth           | ProConnect (OIDC)                                             |
| Base           | PostgreSQL 16 + PostGIS 3                                     |
| ORM            | Prisma 7 (driver adapter `@prisma/adapter-pg`, ESM)           |

## Architecture plugin

Chaque type de données éditable est encapsulé dans un **plugin** implémentant le contrat `GeoPlugin` (voir [src/plugins/types.ts](src/plugins/types.ts)).

```mermaid
flowchart LR
    subgraph App
        Reg[Plugin Registry]
        Tabs[Onglets DSFR]
        Map[MapLibre]
        List[Liste accessible]
    end
    Reg --> Tabs
    Reg --> Map
    Reg --> List
    P1[demo] --> Reg
    P2[voies-locales] --> Reg
    P3[... futurs plugins] -.-> Reg
```

Un plugin déclare :

- son **identifiant**, son **label**, son **icône** ;
- les **types de géométries** qu'il gère (`Point`, `LineString`, `Polygon`) ;
- son **style de couche** MapLibre ;
- son **composant** de formulaire d'attributs ;
- ses **règles de validation** métier ;
- ses **scopes** requis (permissions).

Le **registre** central charge dynamiquement les plugins activés pour la commune connectée. L'onglet courant détermine la couche éditable + le panneau latéral.

## Plugins fournis (V1)

- **`voies-locales`** — Édition des voies locales (lignes) avec attributs (nom, revêtement, statut).

### Plugin `voies-locales`

Le plugin gère la CRUD des **voies locales** d'une commune. Un chemin est une
chaîne ordonnée de **segments** contigus (modèle normalisé : 1 chemin → N
segments) ; **chaque segment porte son propre tracé** (`LineString` GeoJSON) et
ses propres attributs (revêtement, type, état…).

Modèle métier :

- `LocalPath` : `id` (UUID v4) · `codeInsee` · `statut` (`draft` / `published` /
  `certified`) · `nom?` · `classement` (`chemin_rural` / `voie_communale`) ·
  `numero` · `dateDAffectation` (date, obligatoire, défaut = jour de création) ·
  `commentaire?` · `segments: LocalPathSegment[]`
- `LocalPathSegment` : `path: GeoJSON.LineString` · `ordre` · `type`
  (`chemin` / `impasse` / `tronçon` / `sentier` / `place` / `rue`, défaut
  `tronçon`) · `revetement` (`Revêtu` / `Empierré` / `Non revêtu`) · `etat`
  (`En projet` / `En construction` / `Bon` / `Moyen` / `Mauvais` /
  `Très mauvais`, défaut `Bon`) · `largeurMoyenne?` · `fermeALaCirculation?` ·
  `servitudes: LocalPathServitude[]` · `delimitation?` (`indéterminé` /
  `bornage` / `alignement individuel` / `plan d'alignement` / `plan parcellaire` /
  `aucune`) · `source` (`manuel` / `bd_topo`) · `sourceRef?`
- champs base entity (`createdAt`, `updatedAt`, `deletedAt?`)

Persistance :

- Table `rural_paths` (niveau chemin) et table `rural_path_segments` (niveau
  segment) avec :
  - colonne `path JSONB` (source de vérité, lecture/écriture Prisma) ;
  - colonne dérivée `path_geom geometry(LineString, 4326)` (PostGIS)
    maintenue par trigger et indexée en GIST — utilisée pour de futures
    requêtes spatiales (`$queryRaw` uniquement, `Unsupported` côté Prisma).
- Enums PostgreSQL `rural_path_status`, `rural_path_classement`,
  `rural_path_type`, `rural_path_revetement`, `rural_path_etat`,
  `rural_path_servitude`, `rural_path_delimitation` et `rural_path_source`.

Routes Next :

- `/[codeCommune]/voies-locales` — **liste** des chemins (recherche par nom, filtre statut, bouton « Nouveau »).
- `/[codeCommune]/voies-locales/new` — **formulaire vierge**.
- `/[codeCommune]/voies-locales/[pathId]` — **formulaire pré-rempli**.

API serveur :

- `getLocalPaths(codeCommune)` / `getLocalPathById(codeCommune, id)` dans
  `src/lib/db/voies-locales.ts` (mapper Prisma → domaine, filtre `deleted_at IS NULL`).
- Mutations : `createLocalPath`, `updateLocalPath`, `softDeleteLocalPath`
  (le `DELETE` est un soft-delete via `deleted_at`).

Routes REST :

- `POST   /api/voies-locales` — créer un chemin.
- `PUT    /api/voies-locales/[pathId]` — mise à jour complète.
- `DELETE /api/voies-locales/[pathId]` — soft-delete.

Toutes ces routes exigent une session (`requireSession`) et sont scopées au
`codeInsee` de la session. La validation métier partagée
(`src/components/voies-locales/validation.ts`) est appelée en amont côté client
_et_ ré-appliquée côté serveur (defense in depth) : chaque segment est un
`LineString` valide, `type`/`revetement`/`etat`/`servitudes`/`delimitation` dans les
enums, `nom` ≤ 200 caractères, coordonnées dans WGS84.

Édition cartographique :

- Le formulaire utilise **Terra Draw** (`terra-draw` +
  `terra-draw-maplibre-gl-adapter`) attaché à l'instance MapLibre via
  `MapContext.mapRef`. Deux modes : `linestring` (tracer un nouveau segment)
  et `select` (déplacer/supprimer des vertices d'un segment existant).
- Chaque `LineString` dessinée devient un **segment** du chemin. Les attributs
  de chaque segment (type, revêtement, état, largeur, servitudes, délimitation,
  fermeture à la circulation) se saisissent dans l'accordéon du formulaire
  (revêtement par défaut `Non revêtu`). La sauvegarde envoie la liste ordonnée
  des segments via l'API REST ci-dessus.

## Authentification

Connexion **ProConnect** (OIDC, `openid-client`), puis calcul des droits par plugin :

- **adresses** : **Espace Opérateur** de La Suite territoriale (API `entitlements`), communes dont `can_admin_communes` contient le canal `channel_mesadresses` ;
- **voies-locales** : pas encore de service dans l'Espace Opérateur ; commune de l'organisation ProConnect, si son SIRET est celui d'une mairie (Sirene, catégorie juridique 7210) ;
- refus si l'Espace Opérateur invalide le SIRET (`oidc_valid: false`) ; sans aucune commune, la page `/acces-refuse` propose les opérateurs auprès desquels demander l'accès.

La session (cookie HttpOnly, SameSite=Lax, signé, 8 h) contient les communes autorisées et leurs plugins. Pages sous `/[codeCommune]` et routes sous `/api/communes/[codeCommune]` vérifient la commune de l'URL contre ces droits ; avec plusieurs communes, l'agent choisit sur `/communes`.

### mes-adresses-api (plugin adresses)

Le serveur appelle mes-adresses-api avec un **JWT de délégation** Ed25519 valable 5 minutes et limité à une commune, signé par `MES_ADRESSES_DELEGATION_PRIVATE_KEY` (identifiant `MES_ADRESSES_DELEGATION_KEY_ID`). La clé publique est déclarée côté API dans `MES_DONNEES_GEO_PUBLIC_KEYS` sous le même identifiant. Le navigateur passe par le proxy `/api/communes/[code]/adresses/bal/[balId]/…` et ne voit jamais le jeton.

### Mode support (super admin)

Les agents dont l'email ProConnect figure dans `SUPER_ADMIN_EMAILS` (liste séparée par des virgules) ne passent pas par la résolution SIRET → commune : après connexion, ils arrivent sur `/admin` pour choisir une commune (`POST /auth/admin/commune`), qui est alors écrite dans la session. Toutes les routes restent scopées à `session.communeInsee`, sans autre modification.

- Session limitée à 2 h ; retirer un email de la variable révoque immédiatement ses sessions.
- Connexions et changements de commune sont journalisés (`[auth]` dans les logs) ; l'email réel de l'agent reste transmis à mes-adresses-api (`x-acting-user`).
- Un bandeau « Mode support » est affiché dans l'en-tête ; la création de BAL est refusée (elle ajouterait l'agent comme administrateur de la BAL).

## Accessibilité (RGAA)

- Base UI La Suite numérique : contrastes, focus, ARIA de base couverts.
- **Carte** : navigation clavier complète (zoom, pan, sélection via `Tab`), **liste textuelle synchronisée** des entités affichées à côté de la carte, annonces `aria-live` pour les actions d'édition, labels explicites sur tous les outils de dessin.
- Audit RGAA prévu dès la V1.

## Mesure d'audience (Matomo)

Activée seulement si `NEXT_PUBLIC_MATOMO_URL` et `NEXT_PUBLIC_MATOMO_SITE_ID` sont renseignés (vides en local). Intégration via `@socialgouv/matomo-next` :

- **Pages vues** : [`MatomoAnalytics`](src/components/analytics/MatomoAnalytics.tsx), monté dans le layout racine, suit les navigations App Router.
- **Événements métier** : `trackEvent({ category, action, name?, value? })` depuis [`src/lib/analytics/matomo.ts`](src/lib/analytics/matomo.ts). La catégorie est l'identifiant du plugin (`voies-locales`, `adresses`…) ou `carte` pour les contrôles communs.
- **Conformité CNIL (exemption de consentement)** : pas de cookies, URLs sans query string, routes `/auth/*` exclues. Ne jamais envoyer de donnée personnelle (email, SIRET, nom) ni appeler `setUserId`. L'anonymisation de l'IP se configure côté instance Matomo.

## Démarrage rapide

```bash
npm install
cp .env.example .env.local
npm run dev
```

Ouvrir http://localhost:3006 et se connecter avec ProConnect (environnement d'intégration, voir `.env.example`).

### PostGIS (optionnel en dev)

```bash
docker compose up -d
```

### Base de données & migrations

Convention **base entity** : chaque table métier doit exposer `id UUID PK`,
`created_at`, `updated_at`, `deleted_at?`. Les triggers `touch_updated_at`
et le soft-delete via `deleted_at IS NULL` sont la norme.

Commandes utiles :

```bash
npx prisma migrate dev --name mon_changement   # dev : génère + applique
npx prisma migrate deploy                       # prod / CI
npx prisma generate                             # régénère src/generated/prisma
```

Les migrations liées à PostGIS (extensions, types `geometry`, triggers) sont
écrites manuellement en SQL (Prisma ne diff pas ces objets).

## Structure du dépôt

```
src/
├── app/                    Routes Next.js (App Router)
│   ├── auth/               Connexion ProConnect + droits Espace Opérateur
│   ├── carte/              Interface principale (onglets + carte)
│   └── api/                CRUD REST par plugin
├── components/             Composants partagés (Map, Layout…)
├── lib/                    Config, session, repository
└── plugins/                Plugins métier
    ├── registry.ts         Enregistrement des plugins
    ├── types.ts            Contrat GeoPlugin
    └── voies-locales/        Plugin voies locales
```

## Licence

MIT
