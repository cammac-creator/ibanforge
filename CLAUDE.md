# IBANforge

API de validation IBAN et lookup BIC/SWIFT avec micropaiements x402, interface MCP pour agents AI, données SEPA/VoP, classification émetteur (vIBAN detection), et indicateurs de risque compliance.

> 🤝 **`AGENTS.md`, à côté, dit la même chose pour les autres agents** (Codex le lit, pas ce
> fichier-ci) : règles dures, versions de Node par zone, travaux en cours, et les deux
> conventions internes (une seule feuille de route, un rapport HTML par chantier).
> **Une règle qui change ici change là-bas**, sinon deux agents travaillent sur deux lois.

## Stack

- **Runtime** : Node.js 22+ / TypeScript (20 est en fin de vie depuis le 2026-04-30 ; 24 est impossible tant que better-sqlite3 — `^13` aujourd'hui — ne publie pas de binaire linux-x64 pour l'ABI de Node 24, et `node:24-slim` n'a pas de compilateur). Une version de Node par zone : 22 pour l'API, 24 pour `frontend/`, 20 pour tester `mcp/`, qui annonce `engines: node >=18`, et `sdks/typescript/` ; l'image du serveur MCP (`mcp/Dockerfile`, construite par Glama) tourne en 22, parce que 20 est en fin de vie et que 22 livre le même npm 10 que ce job. Chaque image épingle un correctif exact de sa ligne : 22.x pour l'API et l'image MCP, 24.x pour le site (`FROM node:22.x.y-slim`, `FROM node:24.x.y-slim`), relevé par les entrées `docker` de Dependabot (`/`, `/frontend`, `/mcp`), qui ignorent les versions majeures ; ne jamais revenir à une étiquette flottante `22-slim` ou `24-slim` (`scripts/dockerfile-node-pin.test.ts`)
- **Framework** : Hono
- **Database** : SQLite (better-sqlite3) — `data/bic.sqlite` (121k+ BIC entries from GLEIF + SwiftCodes/MIT + SIX + EBA Step2 SCT + Bundesbank + NBP, plus 1,100+ Swiss clearing entries SIX — counts drift at each monthly refresh, read them live via `getEntryCount()` / `getChClearingCount()`), `data/stats.sqlite`
- **Payments** : x402/hono (USDC micropayments)
- **AI Agents** : MCP SDK (Model Context Protocol)
- **Deploy** : Docker → Railway (l'API) ; image Docker sur le serveur en Suisse (le site, voir Deployment)
- **Domain** : ibanforge.com

## Architecture

```
src/
  index.ts              # Entry point — Hono app + server
  types.ts              # Shared TypeScript types
  routes/
    iban-validate.ts    # POST /v1/iban/validate (single IBAN)
    iban-batch.ts       # POST /v1/iban/batch (up to 100)
    bic-lookup.ts       # GET /v1/bic/:code (BIC/SWIFT lookup)
    ch-clearing.ts      # GET /v1/ch/clearing/:iid (Swiss BC-Nummer lookup)
    health.ts           # GET /health
    stats.ts            # GET /stats
    landing.ts          # GET / (HTML landing page)
    demo.ts             # GET /v1/demo (free examples)
  lib/
    iban.ts             # ADAPTATEUR de 25 lignes seulement : mod97, longueurs et découpage BBAN
                        # vivent HORS de ce dépôt, dans le paquet npm aliasé `iban-core`
                        # (npm:ibanforge, publié depuis cammac-creator/iban-core).
                        # Filet local : src/lib/iban-core-contract.test.ts
    enrich.ts           # Post-validation enrichment (BIC, issuer, SEPA, risk, CH clearing)
    ch-clearing.ts      # Swiss BC-Nummer lookup, institution type detection
    issuers.ts          # EMI/neobank classification (85 known BIC8 mappings — the live count is served in /llms.txt)
    bic-validator.ts    # BIC format validation (ISO 9362)
    bic-lookup.ts       # BIC database queries
    countries.ts        # ISO country data (IBAN lengths, BBAN structures, SEPA zones, VoP, country risk)
    stats.ts            # Stats recording and queries
    db.ts               # Database connections
  middleware/
    x402.ts             # x402 payment middleware
  mcp/
    server.ts           # MCP server (validate_iban, batch_validate, lookup_bic, lookup_ch_clearing)
  db/
    schema.sql          # SQLite schema
    seed.ts             # GLEIF BIC-LEI data seeder
scripts/
  enrich-countries.ts   # Backfill country_name on existing data
  seed-bc-nummer.ts     # Download + seed SIX BankMaster CSV into bic.sqlite
data/
  bic.sqlite            # Pre-built BIC + Swiss clearing database (tracked in git)
  stats.sqlite          # API usage stats
```

## Conventions

- **Langue du code** : anglais (noms de variables, commentaires, commits)
- **Langue de communication** : toujours en francais avec Claude-Alain
- **Commits** : conventional commits (feat:, fix:, chore:, docs:)
- **Types** : strict TypeScript, pas de `any` sauf cas justifie
- **Erreurs** : Hono HTTPException pour les erreurs API, jamais de try/catch silencieux
- **Tests** : vitest, fichiers `*.test.ts` a cote du code source
- **Formatting** : prettier (voir .prettierrc)
- **Linting** : eslint (voir eslint.config.js)
- **Prenom** : Claude-Alain, jamais « Alain »
- **Les mails d'IBANforge partent d'une adresse `@ibanforge.com`**, jamais d'une boîte
  personnelle, réponse à un ancien fil comprise (règle de Claude-Alain du 26.10.2026). Une seule
  boîte d'envoi, `frontend/lib/crm/sending-account.ts` ; les routes d'envoi et de brouillon de
  `frontend/app/api/crm/` refusent tout autre expéditeur avant de relayer.
- **Les « 25 » ne partagent jamais une phrase.** L'essai sans clé, c'est 25 validations
  par semaine (semaine ISO, UTC), sur la seule `POST /v1/iban/validate`. L'accès sans clé du
  transport `/mcp` est une allocation séparée (`MCP_WEEKLY_LIMIT`, `src/lib/mcp-limits.ts`) :
  25 unités d'outil par semaine et par source, un lot comptant une unité par IBAN. La clé sans
  e-mail, c'est 25 requêtes par mois, sur tous les endpoints. Nommer la porte, annoncer la clé
  par ses 200 une fois réclamée ; `src/routes/free-doors-claims.test.ts` y veille. Le paquet npm
  `ibanforge-mcp` n'écrit aucun de ces chiffres : figé jusqu'à sa prochaine version, il renvoie
  à `rate-limits.yml` et à `GET /v1` (`mcp/src/published-text.test.ts`).

## 🚨 Ce dépôt est PUBLIC

Tout ce qui est commité est lisible par n'importe qui : le code, mais aussi les
**commentaires**, les **fixtures de test** et les **messages de commit**. Un
message de commit poussé ne se réécrit plus.

**Ne jamais écrire ici :**

- le nom ou l'adresse mail d'un client, d'un prospect, ou d'une personne chez
  eux, **y compris comme fixture de test** ;
- un chiffre tiré de l'activité réelle : nombre de prospects ou de réponses,
  appels servis, part d'automation dans l'entrant, montant encaissé,
  chronologie datée du comportement d'un client ;
- une adresse mail personnelle de Claude-Alain.

**Fixtures inventées, obligatoires :** `acme@example.com`, `Société Alpha`,
`alpha.example.net`.

**Le raisonnement se garde, la quantité se retire.** Un commentaire qui explique
pourquoi le code est écrit ainsi est de la documentation utile et doit survivre
sans son chiffre : « mesuré sur la vraie boîte, N entrants sur M étaient des
robots » devient « près d'un tiers des entrants était de l'automation ». Idiome
adopté : voir `frontend/lib/crm/automated.ts`.

Ne sont **pas** concernés, ce sont des chiffres produit publics : le quota du
palier gratuit, la taille de la base BIC, la couverture pays, les coûts
d'hébergement, les objectifs annoncés, le marketing écrit pour être publié.

⚠️ Cette classe a été purgée **sept fois** les 29 et 30/07/2026, et chaque
balayage se croyait complet en ne cherchant que ce que le précédent avait
trouvé. Elle revient surtout par les **fixtures de test** et par le `src/`, que
les balayages du frontend ne regardaient pas. Ne jamais déclarer ce balayage
terminé.

## 🚨 Données personnelles de la production (règle 11 d'`AGENTS.md`)

**Aucune donnée personnelle brute de la production ne passe par un assistant de code** (décision de
Claude-Alain du 06.10.2026). Claude Code et Codex tournent sous des abonnements qu'aucun contrat de
sous-traitance ne couvre, alors que le DPA (puce 4.5) réserve l'accès à la production à l'exploitant. Donc :
jamais `railway logs` (le journal de bord de Railway porte les adresses IP en clair) ; jamais une requête qui
affiche une ligne de `stats.sqlite` portant une adresse e-mail, une adresse IP, une empreinte d'IP, une clé, un
portefeuille ou un agent utilisateur ; jamais l'ouverture d'un fichier de `~/ibanforge-backups/` ni de l'export
`/v1/admin/backup`. De la base, seulement des comptes et des totaux, par un script en lecture seule qui n'imprime
que des nombres. Pour voir une ligne précise, c'est Claude-Alain qui regarde. `/health`, les routes publiques et
le CRM restent permis.

## ⚠️ Sessions parallèles sur ce dépôt

Plusieurs terminaux Claude travaillent souvent ici en même temps, parfois dans
`.claude/worktrees/`. Le 30/07/2026 ça a coûté deux pannes silencieuses, les
deux causées par des pushs concurrents sur `main`.

**1. `git fetch` puis rebase avant CHAQUE push.** Sans exception.

**2. Ne jamais pousser pendant que Claude-Alain publie sur npm.**
`npm version patch` modifie `package.json` et le lockfile, *puis* commite et
tague. Si l'arbre est sale à cet instant, il **ne touche pas à git du tout et
ne dit rien**. Le 30/07 : npm servait 1.4.1 pendant que le dépôt disait 1.4.0,
sans tag, donc sans mise à jour du registre MCP.

**3. Un `main` laissé rouge devient le problème de l'autre session.** Le 30/07,
un commit CRM est passé au rouge en héritant d'un désaccord de versions
introduit deux commits plus tôt. La session concernée a cherché la panne chez
elle. Si on casse `main`, on répare tout de suite ou on revert.

**4. Ne pas ranger le chantier d'une autre session.** Worktrees, branches et
stashes appartiennent à qui les a créés. Vérifier l'activité récente avant de
supposer qu'un worktree est mort :
`find .claude/worktrees/<nom> -type f -not -path "*/node_modules/*" -newermt "-1 day"`.

## API Endpoints

| Method | Path | Cost (USDC) | Description |
|--------|------|-------------|-------------|
| POST | /v1/iban/validate | 0.005 | Validate single IBAN + optional BIC lookup |
| POST | /v1/iban/batch | 0.002/IBAN (max $0.20 / batch of 100) | Validate up to 100 IBANs |
| GET | /v1/bic/:code | 0.003 | Lookup BIC/SWIFT code |
| GET | /v1/ch/clearing/:iid | 0.003 | Swiss BC-Nummer / IID clearing lookup |
| POST | /v1/iban/compliance | 0.02 | Sanctions (bank-BIC) + FATF + SEPA + VoP + risk score 0-100 |
| GET | /v1/demo | free | Example validations |
| GET | /health | free | Health check + stats |
| GET | /stats | admin | Detailed statistics — exige `Authorization: Bearer STATS_TOKEN`, jamais public |
| GET | / | free | Landing page |

## Commands

```bash
npm run dev          # Dev server with hot reload
npm run build        # TypeScript compilation
npm run start        # Production server
npm run test         # Run tests
npm run check        # typecheck + lint + test (pre-push)
npm run db:seed      # Seed BIC database from GLEIF
npm run db:enrich    # Backfill country names
npm run db:seed-ch   # Seed Swiss BC-Nummer from SIX BankMaster
npm run mcp          # Start MCP server for AI agents
```

## Deployment

- Push to `main` triggers Railway auto-deploy (l'API Hono), sans attendre la CI
- **Les réglages du service de l'API chez Railway** vivent dans `.railway/railway.ts` depuis le
  20.11.2026 (Railway cesse de lire `railway.toml` le 01.12.2026) : construction par le
  Dockerfile, chemins dont le changement redéploie l'API, contrôle de santé, politique de
  redémarrage, montage du volume. Railway ne lit PAS ce fichier au déploiement : un changement
  n'arrive en production que par `railway config plan` (lire le plan en entier), puis
  `railway config apply`, lancés depuis la racine par la session principale. Jamais un `apply`
  dont le plan annonce quoi que ce soit « to destroy », touche au volume (taille et région
  comprises) ou à son montage, ou change le domaine, la source ou le nombre de réplicas sans
  que ce soit le but du changement : le fichier décrit tout le projet, et ce qu'il omet est
  supprimé. Un changement voulu du nombre de réplicas ou de la taille du volume touche au
  prix (et SQLite sur un volume ne supporte pas un second réplica) : il reste la décision
  de Claude-Alain. Une variable
  posée chez Railway et absente du fichier est SUPPRIMÉE au `apply` suivant (le plan dit
  « Delete variable ») : toute variable posée chez Railway, `RESTRICTED_WITHDRAWN` comprise,
  s'ajoute au fichier dans le même geste, par son nom et `preserve()`, jamais sa valeur.
  `scripts/dockerfile-watch-patterns.test.ts` tient le fichier contre le Dockerfile.
- **Le site** (`frontend/`), sur un serveur Infomaniak en Suisse depuis le 27.10.2026 :
  `.github/workflows/deploy-site.yml` construit une image sur GitHub et l'expédie par une clé
  SSH qui n'accepte qu'une commande ; sur le serveur, elle tourne derrière la porte d'entrée. Il part
  sur une poussée sur `main` sous `frontend/` ou `CHANGELOG.md`, et après un robot de données
  qui écrit `frontend/` ; les passages sont sérialisés, chacun construit la tête de `main`, et
  celui d'un robot décide d'après la version que le site sert. **Preuve d'une mise en ligne du
  site** : le run « Deploy site (VPS) » du commit est vert, et `https://ibanforge.com/` répond
  `x-site-version` égal aux 12 premiers caractères de ce commit. **Jamais lancer ce run
  soi-même, encore moins depuis une branche** : ce qu'il expédie part en production.
- Depuis le 11.11.2026, le site vit sur un réseau Docker à lui sur le serveur, que seule la
  porte d'entrée (Caddy) rejoint : les autres programmes du serveur ne l'atteignent plus. Le
  script de déploiement du site et la sonde refont ce branchement s'il manque.
- La ville du centre de données n'est pas établie : écrire « Suisse », jamais une ville. La
  politique de confidentialité 1.9, le DPA 1.7 et la page Sécurité et confiance décrivent
  l'hébergement, et `frontend/lib/trust.test.ts` en tient Vercel et Francfort dehors.
- **Les robots de données** : cinq `refresh-*.yml`, chacun en trois jobs : le travail, en
  lecture seule, installé avec `--ignore-scripts` ; la publication, seul job qui peut écrire,
  qui ne lance aucun code de dépendance ; le rapport. `scripts/workflow-hardening.test.ts`
  tient cette forme, et la liste des robots que suit `deploy-site.yml`. Depuis le 18.11.2026,
  le robot mensuel, `refresh-bic.yml`, relit aussi `src/db/nl-psp.json` (Betaalvereniging) et
  `data/ch-localities.json` (swisstopo) ; une source qui ne répond pas laisse son fichier et
  lève sa propre alarme après le commit, comme le registre tchèque et, depuis le même soir, le
  registre bulgare ; `scripts/workflow-hardening.test.ts` suit chaque alarme de sa condition
  au script qui écrit sa sortie.
- **Les paquets** : chaque job qui publie sur un registre tourne dans l'environnement GitHub
  `publication` et attend l'approbation de Claude-Alain, à chaque fois. Aucun agent n'en
  approuve une, pas même par l'API. Les quatre workflows de publication épinglent leurs
  actions par empreinte de commit (`RELEASING.md`).
- **Aucun déploiement d'essai, d'aucune sorte** : le site se vérifie en local (`next build`,
  `next start`), la mise en ligne se prouve après publication.
- 🚨 **Jamais remettre en service une version du site construite avant la fusion `75bba7df`
  (26.09.2026, retrait des données sous conditions)** : elle porte les registres retirés (AT,
  BE, SM…). La règle vaut pour toute image ancienne du site encore gardée
  (`supprimer-image-site.yml` en supprime une).
- Histoire : le site a quitté Vercel le 27.10.2026 et le projet Vercel est supprimé depuis le
  10.11.2026. Plus aucune commande `vercel`, plus d'alias, de promotion, de preview ni de retour
  vers Vercel ; les règles datées qui le concernaient (épinglage des domaines, protection des
  déploiements, branches `codex/**` non construites, machine de construction) sont parties avec.
- Docker multi-stage build (builder for tsc, slim for runtime)
- Health check on /health with 30s timeout
- Pre-built SQLite databases included in Docker image

## Règles nées de l'audit des 10 et 11.11.2026

- **Clés d'administration.** `authorizeAdmin(c)` (`src/lib/admin-auth.ts`) est la seule porte
  des routes `/v1/admin/…`, en première ligne de chaque route ; côté site, `siteAdminKey()`
  (`frontend/lib/admin-key.ts`) est le seul lecteur de la clé. Une nouvelle clé limitée est une
  ligne de `SCOPED_ADMIN_KEYS`, jamais une comparaison écrite dans une route, ni une clé
  qu'accepte `isAdminAuthorized`. Les clés limitées : `BACKUP_TOKEN`, `SITE_ADMIN_TOKEN`,
  `MAIL_SYNC_TOKEN`, `MAIL_OUTREACH_TOKEN`, `PROSPECTING_TOKEN`, `INDICATORS_TOKEN`,
  `ADMIN_READ_TOKEN`, `BUREAU_CONTEXT_TOKEN`, `SENDER_KIND_TOKEN` ; une clé posée à la valeur d'`ADMIN_SECRET` ou
  d'une autre est ignorée et lève l'alerte `admin:scoped-key-reuse`. Chaque passage à la porte
  est écrit dans `admin_calls` (`src/lib/admin-journal.ts`), et certains gestes préviennent
  (`src/lib/admin-alerts.ts`). `BUREAU_CONTEXT_TOKEN` (le bureau de Claude-Alain, lot 3I,
  11.11.2026) ouvre la fiche d'UN correspondant (`POST /v1/admin/correspondent`, l'adresse dans
  le corps seulement, jamais redite) et les deux agrégats, JAMAIS `GET /v1/admin/keys` ; une
  famille peut être bornée à l'heure (`SCOPED_KEY_HOURLY_CEILINGS`, 120 pour elle, 429 au-delà).
  `SENDER_KIND_TOKEN` (13.12.2026, le tri du courrier sur le serveur) n'ouvre que cette route et n'y reçoit que `{ version, kind }`, même plafond.
- **Des programmes planifiés hors du dépôt** appellent des routes `/v1/admin/…` avec la clé
  limitée de leur famille. Une PR qui change le chemin, la méthode, le code de retour ou la
  forme du corps d'une route d'administration peut les casser sans qu'aucun test rougisse ;
  une route que l'un d'eux se met à appeler entre dans la liste de sa famille
  (`SCOPED_ADMIN_KEYS`).
- **Le dépôt de fichier d'audit** (`src/lib/audit-file.ts`) : ne jamais décrire sur GitHub
  (PR, commit, commentaire, nom de test) la forme, la taille ni les mesures d'un fichier
  coûteux à lire, et ne jamais envoyer un fichier hostile à la production. Une mesure qui
  n'est pas un nombre fini vaut un refus (`within()`).
- **Sauvegardes et migrations.** La sauvegarde nocturne est chiffrée sur le serveur. Elle
  porte les tables de `PAID_STATE_TABLES` (`src/lib/paid-state.ts`) et rien d'autre, comme la
  copie écrite avant une migration qui change le schéma de `stats.sqlite`
  (`src/lib/pre-migration-copy.ts`). Après une ouverture ratée, la migration entière est
  rejouée par l'appel suivant qui ouvre la base, dans la requête qui le fait, au plus une fois
  par 30 secondes (`STATS_REOPEN_RETRY_MS`, `src/lib/db.ts`). `GET /health` → `event_loop`
  dit combien de temps le fil unique de l'API est resté bloqué ; `loop:blocked` alerte après
  cinq minutes de gels d'une seconde ou plus (`src/lib/loop-lag.ts`).
  `answer_sources_daily` (politique de confidentialité 1.13, `src/lib/answer-sources.ts`)
  porte exactement `day, country, family, count` : jamais une clé ni son préfixe, une adresse
  IP ni son empreinte, un agent, une heure (pas de `created_at`), un IBAN, un code de banque,
  un BIC ni un nom de banque, et ce n'est pas un état payé ; `src/lib/answer-sources.test.ts`
  tient la liste des colonnes. Une colonne de plus y est un changement de la politique, pas
  du code. `answer_sources_daily` ne se joint et ne se croise jamais avec `operations`,
  `request_log` ni aucune table qui porte une clé, une adresse IP ou une heure, ni en SQL, ni
  dans un script, ni dans une page : les deux se lisent séparément, sinon, un jour calme, une
  cellule à 1 rattacherait une famille de source à un préfixe de clé, ce que la décision du
  19.11.2026 a écarté ; `src/lib/answer-sources-isolation.test.ts` tient le SQL de `src/` et
  de `scripts/`.
  `page_views_daily` (le compteur de visites, `src/lib/page-views.ts`, politique 1.14) porte
  exactement `day, page, locale, count` : `page` est un GABARIT de la liste fermée `PAGE_TEMPLATES`
  (`/blz/:code`, jamais un code de banque ; tout le reste est `autre`), jamais un chemin recopié d'une
  requête, et la ligne ne porte jamais une adresse IP ni son empreinte, un agent, un cookie, un identifiant,
  une heure (pas de `created_at`), un référent, une chaîne de requête, une clé, un IBAN, un BIC ni un code de
  banque. Il compte des affichages, pas des personnes. **Le signal ne quitte pas le site** : le navigateur
  poste `{page, locale}` à `POST /api/pv` du site lui-même (`frontend/app/api/pv/route.ts`, jamais à l'API : un
  appel direct mettrait l'adresse du lecteur dans `request_log` et dans le journal de l'hébergeur) ; le site
  (`frontend/lib/page-views.ts`) range le chemin sous son gabarit, écarte DNT, GPC, robots et scripts, ne garde ni
  ne journalise rien du lecteur, additionne en mémoire et toutes les 45 secondes envoie à l'API UN lot, de serveur
  à serveur, avec la clé du site et rien d'autre (`POST /v1/admin/page-views`, dans
  `SCOPED_ADMIN_KEYS.SITE_ADMIN_TOKEN` et dans `SKIP_TRACKING` : aucune ligne de `request_log`, une ligne
  d'`admin_calls` par lot). La route publique `POST /v1/web/events` refuse `view:page`. Jamais d'en-tête,
  d'adresse ni d'agent du lecteur dans ce lot. La table ne se joint et ne se croise jamais avec `operations`,
  `request_log`, `api_keys`, `web_events` ni aucune table qui porte une clé, une IP, un référent ou une heure.
  Tests : `src/lib/page-views.test.ts` (colonnes, liste fermée égale à celle du site, application complète avec la
  télémétrie : `request_log` intact), `frontend/lib/page-views.test.ts` et `frontend/app/api/pv/route.test.ts`
  (rien d'identifiant ne part vers l'API, robots, DNT, GPC, gabarits, routes du disque),
  `src/lib/answer-sources-isolation.test.ts` (le SQL). Une colonne de plus y est un changement de la politique,
  pas du code.
- **Le site applique une règle de sécurité du contenu** (`frontend/next.config.ts`) : toute
  source nouvelle (script, police, image, appel réseau du navigateur) doit y entrer, sinon la
  page casse dans le navigateur sans rien dire côté serveur.
- **Les exports de pages** (`npm run pages:export`, `pages:export-countries`,
  `scripts/capture-fold-response.ts`) refusent de tourner quand une `RESTRICTED_*_OVERLAY_PATH`
  ou un registre privé (`XX_REGISTER_PATH`) est posé (`scripts/public-export-guard.ts`), et
  `scripts/public-exports-family-free.test.ts` garde les fichiers exportés sans rien de la
  famille sous conditions.

## Environment Variables

`.env.example` documente chaque variable que `src/` lit, sauf les exceptions nommées dans
`scripts/env-example.test.ts`, qui compare les deux dans les deux sens, valeurs d'exemple des
réglages chiffrés comprises. En
production, l'API refuse de démarrer sans `IP_HASH_SECRET` (ou `SESSION_SECRET`), sans
`CORS_ORIGIN`, et sans `X402_ENABLED=true` avec `WALLET_ADDRESS`, sauf
`IBANFORGE_FREE_MODE=true`. `PORT` vaut 3000 par défaut ; `FACILITATOR_URL` a un défaut dans
le code.

## x402 Payment Notes

The middleware must NOT fail-open. If `WALLET_ADDRESS` is not set in production, the server should refuse to start rather than serving requests for free.

## Database

- `bic.sqlite` : 121k+ BIC entries (38k+ LEI-enriched via GLEIF; other sources: PeterNotenboom/SwiftCodes MIT, SIX Group, EBA Clearing STEP2 SCT, Bundesbank, NBP) + 1,100+ Swiss clearing entries from SIX BankMaster. Counts drift at each refresh — never hardcode them in served surfaces; use `getEntryCount()` / `getChClearingCount()` / `getLeiEnrichedCount()` (src/lib/bic-lookup.ts). Read-only at runtime. Refreshed monthly via `.github/workflows/refresh-bic.yml`.
- `stats.sqlite` : API usage tracking. Read-write.
- Both use WAL mode for concurrent access.
- Country names populated via `Intl.DisplayNames` API (no hardcoded list).
- Swiss clearing data includes BC-Nummern, SIC/euroSIC participation, QR-IID allocations, and institution classification.
- A partial register served from a private file of its own (LU, GR, EE, ME, RS) is unknown to `registerCoverage()`: a new one goes by hand into `privateRegister()` of `scripts/export-country-pages.ts` and into `PRIVATE_FILE_REGISTERS` of `src/lib/positioning.test.ts`. Greece is the exception in the export: by the decision of 7 October 2026 the HEBIC index is served by the API only, so `privateRegister()` leaves it out on purpose, and every text that names the index carries the Important Note of the Hellenic Bank Association in full (`src/lib/positioning.test.ts`).

### Règle du 28.10.2026 : agir d'abord, corriger si on nous le demande

**Précision du 06.11.2026, prioritaire :** utiliser les informations publiques disponibles sans demande d'autorisation préalable ni relance pour l'obtenir. Le « sans lettre par défaut » ci-dessous devient une consigne d'arrêt de ces démarches automatiques. Une absence d'accord ou un simple refus d'autorisation ne déclenche pas de retrait préventif. Une demande claire de retirer les informations ou de cesser leur usage ou leur diffusion se traite sous 48 heures, sans exiger un mot particulier ; vérifier son périmètre et le résultat. Surcouche privée, données personnelles, accès et intégration gardent leurs règles ; aucun retrait déjà demandé n'est annulé automatiquement.

Décision de Claude-Alain (« go pour B », `DECISIONS.md`) : une donnée « non commerciale »,
« tous droits réservés », « accord écrit », d'un propriétaire silencieux, ou compilée chez un
concurrent (ibancalculator.com, iban.es, internationalmoneytransfers.org) est SERVIE, source
citée, sans attendre de permission et sans lettre de permission par défaut ; un « arrêtez »
écrit de son propriétaire est suivi dans les 48 heures. Elle n'entre jamais dans ce dépôt, un
paquet npm ou un export du site : elle vient de la surcouche privée seulement, comme membre de
la famille ci-dessous (la règle du 24.09 devient « hors du dépôt public, mais servi »). Jamais
d'extraction active chez un concurrent (IBAN inventés envoyés à son validateur) sans son accord
explicite. Chaque membre nomme son `origin` ; `RESTRICTED_WITHDRAWN=<origine ou membre>` sur le
serveur le retire au redémarrage que Railway fait à chaque changement de variable (état
`withdrawn`, nommé par `GET /health` → `restricted_overlays.<base>.withdrawn`, une faute de
frappe sous `withdrawn_unmatched`), puis le membre quitte la famille dans les 48 heures.
Appliqué le 06.11 (son choix sur le registre FINMA) : `finma_register`, origine `finma.ch`, chaîne privée
hebdomadaire lue par le flux d'OpenSwissData (`scripts/seed-finma-register.ts`, `FINMA_REGISTER_URL`, jeton facultatif
`FINMA_REGISTER_TOKEN`), rapprochement par identifiants seulement, jamais un nom, jamais la liste d'alerte ni les
gestionnaires de fortune ; `compliance.finma_register` dit `not_verified`, jamais « non autorisé », et n'entre pas au score.
Appliqué le 28.10 : SECO (membre `seco`), registres partiels israélien et mongol (`register_il`,
`register_mn`, origines `boi.org.il` et `mongolbank.mn`), répertoire des BIK de la Banque de Russie
(`register_ru`, `register_ru_licences`, origine `cbr.ru`, décision « Nommer seulement » du 28.10 au soir :
conditions libres, tenu hors du dépôt par prudence ; la conformité y passe l'établissement entier aux
listes : le BIC SWIFT par défaut de chaque ligne de sa licence, sur ses six premiers caractères, voir
`bankKeys` dans `src/lib/compliance.ts`), clés TBB turques (`map_tr`) et clés retirées le 29.09
(`map_ae` … `map_ro`, en complément code par code : une clé publique ou officielle garde la
réponse ; en EE et RS, la liste de l'autorité gagne où elle répond). Chaque réponse lue dans
les registres EPC porte « Source: European Payments Council » et le jour d'extraction.
Appliqué le 18.11 : la liste IBAN d'e-nettet pour le Danemark, les îles Féroé et le Groenland
(`register_dk`, `register_fo`, `register_gl`, une seule origine `e-nettet.dk`, lue par
`scripts/seed-national-dk.ts`), registre partiel daté de son édition ; elle gagne sur la carte
composite où elle répond, BIC compris, et sans elle ces pays répondent par la carte composite,
sans nommer la liste (pas de « non consulté »). Le même jour, les clés `DK:` de
`src/db/bic_data.json` qu'elle contredisait, puis la clé `FO:9870` (même banque, autre BIC), ont
quitté la carte publique. Le même jour, la liste des participants des systèmes de paiement de la
banque centrale de Turquie (`register_tr`, origine `tcmb.gov.tr`, usage commercial soumis à son
accord écrit), servie seulement quand la surcouche servie la porte (tant que la chaîne privée ne
l'a pas construite, `GET /health` la nomme sous `restricted_overlays.bic.absent` et rien ne
change), lue dans son PDF par `scripts/seed-national-tr.ts` : participants numérotés sous
0800 seulement, chaque code stocké comme l'IBAN le porte (un zéro, puis le code de participant à
quatre chiffres), sans BIC, daté du jour de lecture ; elle ne répond qu'APRÈS la carte composite,
donc un code que portent les clés TBB (`map_tr`) garde leur réponse, et la Turquie reste hors de
`NATIONAL_REGISTERS` et de `NON_EXHAUSTIVE_REGISTERS` ; sur la conformité, sans les clés TBB, un
code que la liste nomme seule garde le plancher `bank_code_data_unavailable`. Le 30.11, les
listes des banques centrales du Kazakhstan, de la Géorgie, de la Moldavie et de l'Ukraine
(`register_kz`, `register_ge`, `register_md`, `register_ua`, `register_ua_retired`, origines
`nationalbank.kz`, `nbg.gov.ge`, `bnm.md`, `bank.gov.ua`, aucune condition lue), lues par
`scripts/seed-national-{kz,ge,md,ua}.ts` : listes PARTIELLES (jamais `not_allocated`), qui gagnent
sur les clés compilées de la carte composite là où elles répondent ; les banques têtes que le jeu
ukrainien dit en liquidation vont dans la table des codes radiés (`national_bank_codes_retired`,
le mécanisme de l'Italie) ; ces quatre pays ne sont PAS dans `privateRegisterNotLoaded` : sans la
surcouche, ils répondent comme avant.

### Surcouche privée des données sous conditions (depuis le 25.09.2026)

Ce qui peut être servi mais pas redistribué (lignes EBA STEP2, NBP et OeNB de l'annuaire,
registres AT, BE et SM, liste PRA, liste ONU, registres EPC, et depuis le 28.10.2026 la liste
SECO et les clés de la carte retirées le 29.09) est listé UNE fois, dans
`src/lib/restricted-family.ts`, avec la définition de chaque table et la façon de dater ses
lignes. En production, il vient d'un fichier privé par base, désigné par
`RESTRICTED_BIC_OVERLAY_PATH` et `RESTRICTED_COMPLIANCE_OVERLAY_PATH` (chemins absolus sur
le volume Railway, `/app/data/…`), fusionné au démarrage dans une copie de la base publique
fraîche (`src/lib/restricted-overlay.ts`, `restricted-overlay-runtime.ts`), membre par
membre, la donnée la plus fraîche l'emportant : le public est gardé (`kept_public`) quand il
est plus récent, ou non daté et différent. La dernière surcouche acceptée est gardée à côté
(`*.accepted.sqlite`) et servie au démarrage si le fichier de la variable est refusé ou perd
un membre qu'elle sert (un membre tardif absent compris), même s'il en gagne un autre ; un tel
fichier ne la remplace jamais.
Recharger : remplacer le fichier de façon atomique (voisin puis `mv`), l'API le contrôle en
dix minutes au plus, ne refusionne que cette base, et garde ce qu'elle sert si le nouveau est
refusé ou perdrait un membre servi. État : `GET /health` → `restricted_overlays`. Construire :
`npm run overlay -- extract` (sans téléchargement) ou `npm run overlay:seed` (circuit privé
seulement). Retirer : ôter la variable, redémarrer, vérifier `off`, puis effacer
`restricted-*.merged-*`, `restricted-*.accepted.sqlite` et la surcouche dans l'ancien dossier ;
effacer le seul fichier privé n'est PAS un retour arrière. **Jamais** commiter une surcouche
ni une copie fusionnée, jamais en écrire une dans un dépôt git (le script refuse ;
`.gitignore` attrape `restricted-*.sqlite*` et `*.merged-*.sqlite*`), jamais ajouter une table
ou une source à la famille ailleurs que dans cette constante. Même règle dans `AGENTS.md`.

**Le retrait (étape 6, 25.09.2026)** : plus rien de la famille dans ce dépôt, hors historique
git. Les seeders publics tournent sans `SEED_FAMILY` (mode public ; seule la valeur `restricted`
est admise) et ne téléchargent aucun membre ; les bases suivies se reconstruisent sans la famille (`npm run overlay -- strip`, sans
téléchargement) et `src/lib/public-base-family-free.test.ts` échoue si une ligne revient ; la
carte composite n'a plus les clés AT, BE, LU, PL et FI (les clés PL, FI et LU et la liste
finlandaise reviennent par la surcouche : membres `map_pl`, `map_fi`, `map_lu` et
`register_fi`, marqués `mayBeAbsent`, reconstruits par `scripts/seed-curated-map.ts` ;
`/health` nomme sous `restricted_overlays.bic.absent` ceux que la surcouche servie ne porte
pas) ; les
pages /at, /be et /sm lisent l'API à la demande. Sans surcouche,
chaque réponse qui dépend de la famille dit « non consulté », jamais « non ».

**Le tirage (étape 5, depuis le 25.09.2026)** : `src/lib/restricted-overlay-pull.ts`. Un dépôt
privé reconstruit la surcouche chaque semaine (conformité) et chaque mois (BIC), ne commite
aucune donnée, et publie une release : les deux fichiers et un `manifest.json`
(`src/lib/restricted-overlay-manifest.ts` : SHA-256, taille, date de génération, commit public,
lignes par membre), après une porte de qualité (`npm run overlay -- check`, puis `manifest
--previous` : aucun fichier ni membre perdu, aucun membre en baisse de plus de 10 %). Une
source en panne au passage mensuel ne l'arrête plus : chaque seeder de la famille rend compte
de chaque membre (`scripts/seed-report.ts`), et un membre dont la source a échoué est repris
tel quel de la surcouche précédente posée au chemin de sortie, dates d'origine gardées
(`scripts/restricted-carry-over.ts`), noté dans le fichier et le manifeste (`carried_over`) et
annoncé par une annotation `::warning::` ; refus si aucun membre n'est frais, sans surcouche
précédente, ou si une donnée reprise a plus de 45 jours ou une date inconnue, ou si sa liste
PRA sort de la fenêtre du seeder. Avec
`RESTRICTED_OVERLAY_PULL_REPO` (owner/name, écrit nulle part dans ce dépôt) et
`RESTRICTED_OVERLAY_PULL_TOKEN` (jeton à grain fin, lecture seule du contenu de ce seul dépôt),
la veille de dix minutes tire la dernière release toutes les quatre heures plus une gigue d'au
plus trente minutes (une heure après un échec, jamais au démarrage) ; un fichier dont
l'empreinte est déjà servie, en place ou acceptée n'est jamais retéléchargé ; sinon
téléchargement plafonné, empreinte vérifiée, `inspectOverlay` doit accepter chaque membre et
aucun membre servi ne doit y manquer (`members_lost`), un
voisin est écrit puis renommé sur le fichier de `RESTRICTED_*_OVERLAY_PATH`, et la base est
rechargée aussitôt. Tout échec garde ce qui est servi. Les deux variables absentes : aucun
appel réseau, aucune alerte, `GET /health` → `restricted_overlays.pull` vaut `off` ; sinon il
donne l'état, la dernière tentative et le dernier succès, la dernière release, et pour chaque
base la release et la date de génération du fichier servi, jamais le nom du dépôt ni le jeton.
Alertes, refermées seules : `overlay:pull` (aucun tirage réussi depuis 24 h),
`overlay:pull:stale` (dernière release de plus de 9 jours, ou fichier de plus de 9 jours pour
la conformité, 35 pour le BIC, ou absent). Retirer : ôter d'abord les deux variables du
tirage, puis retirer la surcouche comme ci-dessus.

## MCP Integration

The MCP server exposes tools for AI agents:
- `validate_iban` — Validate a single IBAN (includes Swiss clearing enrichment for CH/LI)
- `batch_validate_iban` — Validate multiple IBANs
- `lookup_bic` — Look up a BIC/SWIFT code
- `lookup_ch_clearing` — Look up a Swiss BC-Nummer / IID (institution, SIC, QR-IID)

Run with: `npm run mcp` (stdio transport)

The tool list of the hosted server is `MCP_TOOLS` in `src/mcp/inventory.ts`: the glama.json the API serves and the MCP server card read it, the `glama.json` at the root lists the tools of the stdio package (`mcp/src/index.ts`), and `src/routes/discovery.test.ts` holds both lists (since 19 November 2026).

The description of a hosted `/mcp` tool states its price, never the free allowance: since 19 November 2026 (Claude-Alain's choice « Retirer seulement le doublon ») the keyless units, the key that needs no e-mail and where it goes are said once, in `MCP_INSTRUCTIONS` (`src/mcp/instructions.ts`), and `src/routes/mcp-http.test.ts` holds both halves. The sentences that commit (what is not checked, where the key goes, the price, the ceilings) of each of the eleven tools, in each copy (npm package, embedded stdio server, `/mcp`, `/mcp/directory`) and in the two READMEs, are held by `src/mcp/tool-commitments.test.ts`: prices read from `MCP_TOOLS`, itself held equal to the x402 paywall, ceilings from the constants. A frozen copy that lags (npm package, stdio server) goes into `KNOWN_LAGS` with its exact sentence; a hosted copy that drifts is corrected, never tolerated.

Since 19 November 2026 (Claude-Alain's choice « Les trois outils gratuits répondent toujours »), `validate_payment_reference`, `check_postal_address` and `check_swiss_qr_bill` are outside the keyless allowance of `/mcp` and `/mcp/directory` (not `/mcp/chatgpt`, where they still count): they cost no unit and answer past the cap, as their free REST routes do, up to an unannounced abuse guard per source and per hour (`MCP_UNMETERED_CALLS_PER_SOURCE_HOUR`, `src/routes/mcp-http.ts`) past which a request carrying them is refused at once, without touching the week's units; the set is `KEYLESS_UNMETERED_TOOLS` in `src/mcp/inventory.ts` (kept apart from `ALLOWANCE_EXEMPT_TOOLS`, which also takes a tool off the key meter), and `src/routes/mcp-http.free-tools.test.ts` holds the count, the guard and every text that names them.

## Testing

```bash
npm run test         # Run all tests
npm run test:watch   # Watch mode
```

Tests live next to source files (`*.test.ts`). Use vitest with no special config needed.

🚨 Un fichier de `frontend/`, tests compris, n'importe jamais statiquement hors de `frontend/` : l'image Docker du
site ne copie que ce dossier (et `CHANGELOG.md`) : le 28.10.2026, la CI est restée verte et le déploiement a cassé. Depuis, le job
`site-image` de `ci.yml` construit cette image sur chaque PR. Un test
peut lire le code de l'API à l'exécution ; une page ou une route ne lit jamais hors de `frontend/` (sauf `CHANGELOG.md`,
que l'image copie pour les flux). La garde
`scripts/frontend-image-imports.test.ts` tient la partie « import » (règle 4 d'`AGENTS.md`).

## Remettre une PR à l'intégrateur (depuis le 15.09.2026)

La session principale Claude Code intègre **toute seule** : un veilleur sur le Mac de l'intégrateur
regarde ce dépôt toutes les cinq minutes (sans terminal ouvert, sans dépenser un jeton tant que rien
n'est prêt) et lance une passe dès qu'une PR est prête ; la passe prend chaque PR prête l'une après l'autre, relit le
diff, fusionne dans `main` avec les contrôles locaux (dont `next build`),
surveille le déploiement, prouve le changement en ligne, pose le jalon sur la feuille de route
privée et prévient Claude-Alain. On ne lui demande rien, sauf quand une règle dit que c'est à lui.
Depuis le 11.11.2026, il prouve le site par le seul run « Deploy site (VPS) » du commit et
`x-site-version` : il n'a plus de chemin Vercel ni de fichier témoin.

Ce qui rend une PR *prête* :

- branche `codex/<sujet>-<aaaammjj>`, base `main`, **pas un brouillon**, tous les contrôles GitHub
  verts ;
- une description en français : ce qui change, ce qui a été testé (check racine, tests du site,
  `next build`, contrôles navigateur) et, si le site est touché, **une chose à vérifier en ligne
  après publication** (une phrase nouvelle, un fichier à empreinte, un champ JSON) qui n'existe
  qu'après le changement ;
- le dossier privé `docs/internal/<sujet>-<aaaa-mm-jj>/` avec `PASSATION.md` et, si un jalon est
  attendu, `ETAPE-PROPOSEE.json` (`titre`, `statut`, `resume`, `rapport`, `url_locale`, `version`,
  `integration`). L'intégrateur l'enregistre et y écrit `enregistre_le`.

Ce que l'intégrateur répond, par étiquette :

| Étiquette | Sens | Quoi faire |
|---|---|---|
| `integrateur:en-cours` | fusion, tests et publication en cours | rien ; ne pas pousser sur cette branche tant que l'étiquette est là |
| `integrateur:a-corriger` | un commentaire public dit ce qui doit changer | pousser le correctif sur la même branche ; l'étiquette tombe seule à la passe suivante |
| `integrateur:attente-claude-alain` | prix, quotas, registres, textes légaux, infrastructure : sa décision | attendre ; il retire l'étiquette |

L'intégrateur ne fusionne jamais Dependabot, `vps-migration` ni `registre-gr-*` (autres circuits,
autres sessions) et ne publie jamais un paquet (`RELEASING.md`).

La mécanique : `docs/internal/integration/integrateur.py` (privé, sur le Mac). Le jugement : la
skill `/ibanforge-integrer` de la session principale. Page privée du journal :
`docs/internal/pages/integrateur.html` sur le port des pages internes.
