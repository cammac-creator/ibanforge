# Working on IBANforge

IBAN validation and BIC lookup API: Claude-Alain's main commercial project. The API runs on Railway, the site
(`frontend/`) on an Infomaniak server in Switzerland. One map for every agent. Detail: `docs/consignes/` (see
`OU-VA-LE-RESTE.md`); the why: `docs/handover.md`, sections 1-8 and 10; live state and his decisions: the
project's private ETAT and DECISIONS files.

## The rules that are not negotiable

1. Never push to `main`. A push to `main` deploys the API to production without waiting for CI; there is no
staging. Work on a branch, open a pull request, let CI go green. Merging belongs to the main Claude Code session
alone (its integration pass merges and pushes `main`); any other agent stops at a green pull request. `main` requires no pull request: the rule is the protection.

2. This repository is public. No customer's or prospect's name, real e-mail address, personal address of
Claude-Alain or real activity figure (accounts, calls, revenue, reply rates, a customer's dated behaviour) in code, comments, fixtures, docs or
commit messages, which cannot be rewritten once pushed. Fixtures: `acme@example.com`, `Société Alpha`,
`alpha.example.net`. The reasoning stays, the quantity goes. The git hooks know few patterns: never bypass them
(`--no-verify`), never declare a scan complete. `docs/internal/` is never published nor quoted.

3. One Node version per area: 22 at the root (24 breaks `better-sqlite3`), 24 under `frontend/`, 20 to test
`mcp/` and `sdks/typescript/`; every image pins an exact patch (`scripts/dockerfile-node-pin.test.ts`).

4. `npm run check` before every commit. Frontend tests run **from** `frontend/` (at the root vitest finds
nothing and exits zero). A file under `frontend/` never imports statically from outside it (the site's image
holds only that folder). Never `npm run check | grep …` then `&& git push`: the pipe hides a
failure.

5. Prettier on `src/**/*.ts` is a CI gate: `--write` your new files there, never across `frontend/`.

6. Do not regenerate `data/bic.sqlite` unless that is the task: two branches cannot both reseed it. It is read-only at runtime. Never commit a `package-lock.json` rewrite that changes no dependency.

7. Never deploy, publish, or touch infrastructure. No `railway`, `npm publish`, `gh release` or DNS; never
start "Deploy site (VPS)" yourself, least of all from a branch. Sole exception: the main Claude Code session, for
the Railway step below; it publishes no package either (`RELEASING.md`, run by a human). Never print or commit a secret. No
preview deployment: check the site locally. No site built before the data withdrawal (merge `75bba7df`,
26.09.2026), nor any older stored image, may ever be served again.

8. No `Intl`, `toLocaleString` or `toLocaleDateString` in a client component: WebKit formats differently
from Node and the hydration mismatch wipes the class on `<html>`. Use the helpers of `frontend/lib/`.

9. Absolute paths in shell commands.

10. Leave other people's work alone: branches, worktrees under `.claude/` and stashes. `git fetch` and rebase
before every push; never push while Claude-Alain publishes on npm. If you break `main`, fix or revert at once.

11. Aucune donnée personnelle brute de la production ne passe par un assistant de code (décision de
Claude-Alain du 06.10.2026). Claude Code et Codex tournent sous des abonnements qu'aucun contrat de
sous-traitance ne couvre, alors que le DPA (puce 4.5) réserve l'accès à la production à l'exploitant. Donc :
jamais `railway logs` (le journal de bord de Railway porte les adresses IP en clair) ; jamais une requête qui
affiche une ligne de `stats.sqlite` portant une adresse e-mail, une adresse IP, une empreinte d'IP, une clé, un
portefeuille ou un agent utilisateur ; jamais l'ouverture d'un fichier de `~/ibanforge-backups/` ni de l'export
`/v1/admin/backup`. De la base, seulement des comptes et des totaux, par un script en lecture seule qui n'imprime
que des nombres. Pour voir une ligne précise, c'est Claude-Alain qui regarde. `/health`, les routes publiques et
le CRM restent permis.
Only Claude's settings refuse part of this; Codex and the shell have no barrier: this text is the protection.
Counting on production: numbers and closed lists only, never a grouping on a free field (referrers included).

## Production data: backups and the two counting tables

- The nightly backup (encrypted) and the pre-migration copy hold `PAID_STATE_TABLES` and nothing else. A
  migration cannot be rewound.
- `answer_sources_daily` holds exactly `day, country, family, count`: never a key or its prefix, an IP address or
  its hash, a user agent, a time of day, an IBAN, a bank code, a BIC or a bank name. It is never joined or crossed
  with `operations`, `request_log` or any table that carries a key, an IP address or a time, in SQL, in a script
  or in a page: on a quiet day a cell of 1 would tie a source family to a key prefix, which the decision of
  19 November 2026 ruled out. A new column there is a change of the policy, not of the code.
- `page_views_daily` holds exactly `day, page, locale, count` (`page` from `PAGE_TEMPLATES`). The browser posts
  only to the site's own `POST /api/pv`, never to the API (the reader's address would reach `request_log` and the
  host's journal); never add a header, an address or an agent of the reader to the site's batch. The table is
  never joined or crossed with `operations`, `request_log`, `api_keys`, `web_events` or any table that carries a
  key, an IP address, a referrer or a time. A new column
  there is a change of the policy, not of the code.
- Their tests read only the SQL of this repository: an ad hoc counting script is held by this text alone.

## Data: what is served, what never enters this repository

- **Collecte, décision du 06.11.2026 : agir, puis traiter les demandes de retrait.** Utiliser les informations publiques disponibles sans demander d'autorisation préalable ni programmer de relance pour l'obtenir. Une absence d'accord ou un simple refus d'autorisation ne suffit pas à déclencher un retrait préventif. Une demande claire du propriétaire de retirer les informations ou de cesser leur usage ou leur diffusion déclenche le retrait sous 48 heures, quel que soit son vocabulaire. Vérifier son périmètre et le résultat. Les règles de surcouche privée, de données personnelles, d'accès et d'intégration restent applicables ; aucun retrait déjà demandé n'est annulé automatiquement.
- **The data rule of 28 October 2026 ("go pour B").** Data whose terms are non-commercial, "all rights reserved"
  or "written consent", whose owner is silent, or that a competitor compiled, is SERVED, source cited, without a
  permission letter by default; a written "stop" from its owner is followed within 48 hours. It never enters this
  repository, an npm package or a site export: it comes from the private overlay only, as a member of the
  restricted family. Never extract a competitor's site actively (invented IBANs sent to its validator) without
  Claude-Alain's explicit consent. `RESTRICTED_WITHDRAWN=<origin or member>` withdraws a member at the next
  restart.
- The family is listed ONCE, in `src/lib/restricted-family.ts` (reload, withdraw, pull: `surcouche.md`). Never commit an overlay file or a merged copy,
  never write one inside any git repository, never add a table or a source to the family anywhere but that
  constant, never let a public workflow download or commit the family. Deleting the private file alone is NOT a
  rollback. Without the overlay, an answer that needs the family says "not consulted", never "no". The pull's
  private repository name and token are written nowhere in this repository, and `/health` never returns them.
- Private-file registers (LU, GR, EE, ME, RS) never enter `data/bic.sqlite`, an export or a page. Every text naming
  the Greek HEBIC index carries the Important Note of the Hellenic Bank Association in full; the Serbian company
  registration number is never served. The old local branches `registre-gr-api`, `registre-gr-site` and
  `registre-gr-fix` (9 September) wrote the codes into the public database and are not to be revived.
- A partial register never goes into `NATIONAL_REGISTERS` (`src/lib/enrich.ts`: there a miss proves
  non-existence). Read `docs/data-sources.md` before touching a register: credit lines and notices are owed.

## What stays with Claude-Alain, what he delegated

- His: the list of the card he chose on 20.11.2026 (« Oui, et pareil à l'avenir »), a price, a quota, a legal
  text, a new page or feature, a message to someone, a spending; and an npm publication (03.12). Publishing jobs wait in the GitHub
  environment `publication` for his approval, each time; no agent approves one, not even through the API. A
  Railway change of replicas or volume size is his too (price; SQLite cannot take a second replica).
- Delegated: fixing what is wrong or broken and security updates, told after with proof (20.11). 30.11:
  « Continue à développer de manière autonome. check les sources nouvelles de data à exploiter. » (data sources
  only). 03.12: « tu as mon accord total et tout les feu vert pour faire toi meme » (visibility towards AI
  assistants). 27.11, customer account: « il faut toujours que ce soit à l'avantage du client ». Otherwise, no
  new construction until his January review (20.11, « Rien de neuf : mesurer »).
- 04.11: visibility and prospecting passes, bounded by their mandate (`AGENTS.md` of their private folder under
  `docs/internal/`). Its one-off script `envois/envoyer.py` is never run again: it would mail third parties twice.
- Every IBANforge mail leaves from an `@ibanforge.com` address (26.10.2026), never a personal mailbox, a reply to
  an old thread included; the CRM's send and draft routes refuse any other sender.

## Deployment and its proof

- The API: `.railway/railway.ts` reaches production only by `railway config plan` (read it whole), then
  `railway config apply`, from the repository root, by the main session. Never apply a plan that announces anything "to destroy", that touches
  the volume (size and region included) or its mount, or that changes the domain, the source or the number of replicas when that is not the
  purpose: what the file omits is deleted. A variable set on Railway and absent from the file is DELETED by the
  next apply: add it in the same move, by name with `preserve()`, never its value. `railway variables` without a
  filter prints secrets.
- The site: proof is the green "Deploy site (VPS)" run of the commit and `https://ibanforge.com/` answering
  `x-site-version` equal to the commit's first 12 characters. "Switzerland" for the data centre, never a city.
- No Vercel since 10.11.2026: never run `vercel` (a stale `.vercel/` link remains).

## Traps no test catches

- Programs outside this repository call `/v1/admin/…` (one door, `authorizeAdmin`; keys in `SCOPED_ADMIN_KEYS`):
  a changed path, method, status or body breaks them silently.
- Audit file upload: never describe on GitHub the shape or size of a costly file; never send a hostile file to production.
- A new browser source enters the CSP (`frontend/next.config.ts`). x402 never fails open. No hardcoded counts in
  a served surface. The "25s" never share a sentence. The checksum lives in `iban-core` (`npm:ibanforge`).

## Who does what

The main Claude Code session integrates, deploys, owns production data, registers and the delivery chain. A
second agent says which files it takes and hands a ready `codex/` pull request to the integration pass
(`deploiement.md`). `integrateur:attente-claude-alain`: prices, quotas, registers, legal texts,
infrastructure, his unless a dated decision covers it. The integrator never merges Dependabot, `vps-migration`
or `registre-gr-*` branches: those belong to other circuits or other sessions. `frontend/AGENTS.md` is written
by `next dev`: leave it. One private roadmap; never a second.
