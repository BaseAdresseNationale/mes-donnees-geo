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

Le plugin gère la CRUD des **voies locales** d'une commune. Un chemin est un
ensemble ordonné de **segments** (modèle normalisé : 1 chemin → N segments) :
le plus souvent une chaîne contiguë, mais aussi un réseau avec embranchements ou
plusieurs morceaux disjoints (ex. une voie importée de la BD TOPO avec tous les
tronçons qui portent son nom). **Chaque segment porte son propre tracé**
(`LineString` GeoJSON) et ses propres attributs (revêtement, type, état…).

Modèle métier :

- `LocalPath` : `id` (UUID v4) · `codeInsee` · `statut` (`a_qualifier` /
  `qualifiee`) · `nom?` · `classement?` (`chemin_rural` / `voie_communale`) ·
  `numero?` · `dateDAffectation` (date, obligatoire, défaut = jour de création) ·
  `commentaire?` · `segments: LocalPathSegment[]`. `classement` et `numero` ne peuvent
  manquer qu'à une voie `a_qualifier` (contrainte `local_paths_qualifiee_complete`) :
  seules les voies `qualifiee` sont publiées et exportées, avec ces deux champs
  obligatoires. Une voie enregistrée avec les deux devient `qualifiee`, et ne peut plus
  les perdre.
- `LocalPathSegment` : `path: GeoJSON.LineString` · `ordre` · `type`
  (`chemin` / `impasse` / `tronçon` / `sentier` / `place` / `rue`, défaut
  `tronçon`) · `revetement` (`Revêtu` / `Empierré` / `Non revêtu`) · `etat`
  (`En projet` / `En construction` / `Bon` / `Moyen` / `Mauvais` /
  `Très mauvais`, défaut `Bon`) · `largeurMoyenne?` · `fermeALaCirculation?` ·
  `servitudes: LocalPathServitude[]` · `delimitation?` (`indéterminé` /
  `bornage` / `alignement individuel` / `plan d'alignement` / `plan parcellaire` /
  `aucune`) · `source` (`manuel` / `bd_topo` / `cadastre`) · `sourceRef?`
  (cleabs BD TOPO, ou identifiant du libellé cadastral pour `cadastre` : tracé
  repris du plan cadastral là où la BD TOPO manque, si OpenStreetMap confirme
  l'existence du chemin — aucune donnée OSM n'est conservée)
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

Import (`src/lib/geo/local-path-import/`) : la liste des voies est établie une fois à
partir des libellés du plan cadastral (une voie par numéro, à défaut par nom ; un
« Chemin rural » sans nom ni numéro est une voie anonyme, servie en dernier), puis
chaque étape leur attribue ce que les précédentes n'ont pas trouvé :

1. les tronçons BD TOPO qui portent leur nom ou leur numéro (`name-matching.ts`), sans
   les dessertes (`branches.ts`) ;
2. ceux qui longent leurs libellés restants (`geometry-matching.ts`) ;
3. ceux que la BD TOPO nomme « chemin rural » ou « VC », quitte à créer une voie ;
4. le tracé cadastral, là où OpenStreetMap confirme un chemin (`cadastre-tracing.ts`).

Les chemins que le cadastre nomme sans dire s'ils sont ruraux ou communaux (« Chemin de la
Brasque ») sont proposés à part, sans classement et non sélectionnés : certains peuvent être
privés. Ils viennent après toutes les voies classées et ne prennent que des tronçons BD TOPO
restés libres, hors départementales (`matchUnclassified`). Les chemins d'exploitation,
départementaux ou de halage sont exclus.

Une voie qui change de nom en chemin reste entière, mais des noms différents que rien ne
relie sur le terrain donnent des voies distinctes, même si le cadastre leur attribue le
même numéro (`splitDistinctVoies`).

Une voie sans numéro au cadastre prend celui que porte l'essentiel de ses tronçons BD TOPO
(« VC 12 »), à défaut elle est importée sans numéro : aucun n'est inventé, c'est à la
commune de la numéroter.

Tous les seuils sont dans `settings.ts`. Une voie qui suit une départementale est
gardée mais signalée. Si OpenStreetMap ne répond pas, l'étape 4 est sautée : l'écran
prévient que la liste est incomplète et l'aperçu n'est pas conservé.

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
- Un nouveau segment part d'une **extrémité libre** du chemin (extrémité de
  segment qu'aucun autre segment ne rejoint, à 2 m près) : les deux bouts d'une
  chaîne, chaque antenne d'un réseau, chaque bout d'un morceau. N'importe quel
  segment peut être supprimé (le chemin peut alors devenir discontinu), et le
  déplacement d'une extrémité est répercuté sur tous les segments qui la
  partagent.

## Authentification

En développement, l'auth ProConnect est **stubbée** : `POST /auth/login` crée une session locale avec une identité fictive. En production, on branche le vrai flux OIDC ProConnect (`openid-client`).

Cookie de session HttpOnly + SameSite=Lax, signé. Le type du cookie et son échéance (8 h, 2 h en mode support) sont signés et vérifiés par le serveur à chaque requête. La déconnexion inscrit l'identifiant de la session dans la table `revoked_sessions`, ce qui ferme aussi ses copies ; les lignes expirées sont purgées chaque nuit.

### Mode support (super admin)

Les agents dont l'email ProConnect figure dans `SUPER_ADMIN_EMAILS` (liste séparée par des virgules) ne passent pas par la résolution SIRET → commune : après connexion, ils arrivent sur `/admin` pour choisir une commune (`POST /auth/admin/commune`), qui est alors écrite dans la session. Toutes les routes restent scopées à `session.communeInsee`, sans autre modification.

- Session limitée à 2 h, sans prolongation au changement de commune ; retirer un email de la variable révoque immédiatement ses sessions.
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

Ouvrir http://localhost:3006. Cliquer sur « Se connecter » (stub ProConnect).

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
│   ├── auth/               Endpoints ProConnect (stub)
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
