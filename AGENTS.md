# Working on IBANforge

Instructions for any coding agent opening this repository. Codex reads this file;
Claude Code reads `CLAUDE.md` next to it. **The two must say the same thing** — if you
change a rule here, change it there.

**`docs/handover.md` is the long version**: why each rule below exists, how the bank-code
verdict works, what a green test suite does not prove, the traps already paid for, the work
in flight and the known debts. Read this file first, that one before your first commit.

IBANforge is an IBAN validation and BIC lookup API. Three areas live in one repository:

| Area | Path | Runs on | Deployed by |
|---|---|---|---|
| The API (Hono, TypeScript, SQLite) | `src/`, `scripts/`, `data/` | Node 22 | Railway, on every push to `main` |
| The website and dashboard (Next.js) | `frontend/` | Node 24 | a container image built by `.github/workflows/deploy-site.yml`, run on an Infomaniak server in Switzerland (see below) |
| The published packages | `mcp/`, `sdks/`, `integrations/` | Node 20 in CI; the MCP image, Node 22 | a tagged release workflow, never by hand |

---

## The rules that are not negotiable

**1. Never push to `main`.** A push to `main` deploys the API to production. There is no
staging. Work on a branch, open a pull request, let CI go green, and let a human merge.
`main` carries a ruleset that forbids force-push and deletion (since 2026), but it requires no pull
request and no review: for everything else, the rule is the protection.

**2. This repository is public.** Never write a customer's or prospect's name, a real
e-mail address, or a real activity figure (accounts, calls served, revenue, reply rates)
into code, comments, test fixtures, documentation or commit messages. A pushed commit
message cannot be rewritten. Invented fixtures only: `acme@example.com`, `Société Alpha`,
`alpha.example.net`. Public bank names and public bank codes are data, and are fine.
The reasoning stays, the quantity goes: "measured on the real mailbox, N of M were bots"
becomes "close to a third were automation".

**3. One Node version per area.** Node 22 at the root: `better-sqlite3` ships no linux-x64
prebuild for the ABI of Node 24, so 24 breaks the production image. Node 24 under
`frontend/`. Node 20 for testing `mcp/`, which advertises `engines: node >=18`, and
`sdks/typescript/`; the MCP server's own image (`mcp/Dockerfile`, built by Glama) runs
Node 22, because 20 is end-of-life and 22 ships the same npm 10 as that job. CI runs each
in its own job. Every image pins an exact patch of its line: 22.x for the API and the MCP
image, 24.x for the site (`FROM node:22.x.y-slim`, `FROM node:24.x.y-slim`), bumped by
Dependabot's docker entries (`/`, `/frontend`, `/mcp`), which ignore majors; never go back
to a floating `22-slim` or `24-slim` (`scripts/dockerfile-node-pin.test.ts`).

**4. `npm run check` before every commit** (typecheck, prettier, lint, tests, runtime
dependency check). Frontend tests run **from** `frontend/`: at the root, vitest finds
nothing and exits zero, which reads like success.
A file under `frontend/`, tests included, never imports statically from outside `frontend/`: the site's
Docker image copies only that folder (plus `CHANGELOG.md`): on 28.10.2026 CI stayed green and the deployment
failed. Since then the `site-image` job of `ci.yml` builds that image on every pull request. A test may read API code at run time; a page or a route never reads outside `frontend/` (except
`CHANGELOG.md`, which the image copies for the feeds).
`scripts/frontend-image-imports.test.ts` enforces the import part.

**5. Prettier on `src/**/*.ts` is a CI gate.** Run `npx prettier --write` on every file you
create under `src/` or `scripts/`. Do **not** run it across `frontend/`: that tree does not
follow the root config and a blanket `--write` reformats hundreds of lines you did not
write.

**6. Do not regenerate `data/bic.sqlite`** unless your task is exactly that. It is a
tracked 35 MB binary; two branches that both reseed it produce a conflict that cannot be
merged. Same for `package-lock.json`: never commit a rewrite that changes no dependency.

**7. Never deploy, publish, or touch infrastructure.** No `railway`, no `npm publish`, no
`gh release`, no DNS, and never start the "Deploy site (VPS)" workflow yourself, least of
all from a branch: what it ships goes to production. Releases follow `RELEASING.md` and are
run by a human. Never print a secret; the repository holds none, and none should ever enter
it. There is no preview deployment of any kind: check the site locally (`next build`,
`next start`); what goes online is proven after publication (see "Deployment and its
proof"). No version of the site built before the data withdrawal (merge `75bba7df`,
26.09.2026) may ever be served again: it carries the withdrawn registers. That holds for
any older site image still stored (`supprimer-image-site.yml` deletes one).

**8. No `Intl`, `toLocaleString` or `toLocaleDateString` in a client component.** WebKit
formats differently from Node, React blows up on the hydration mismatch and wipes the
class on `<html>`. Format through the helpers in `frontend/lib/`.

**9. Absolute paths in shell commands.** Never `cd somewhere && grep -rn foo src/`. The
permission guard cannot tell where a relative path points and stops to ask a human who is
not watching.

**10. Leave other people's work alone.** Several agents and sessions share this repository.
Branches, worktrees under `.claude/`, and stashes belong to whoever made them. `git fetch`
before every push. If you break `main`, fix it or revert it immediately.

**11. Aucune donnée personnelle brute de la production ne passe par un assistant de code** (décision de
Claude-Alain du 06.10.2026). Claude Code et Codex tournent sous des abonnements qu'aucun contrat de
sous-traitance ne couvre, alors que le DPA (puce 4.5) réserve l'accès à la production à l'exploitant. Donc :
jamais `railway logs` (le journal de bord de Railway porte les adresses IP en clair) ; jamais une requête qui
affiche une ligne de `stats.sqlite` portant une adresse e-mail, une adresse IP, une empreinte d'IP, une clé, un
portefeuille ou un agent utilisateur ; jamais l'ouverture d'un fichier de `~/ibanforge-backups/` ni de l'export
`/v1/admin/backup`. De la base, seulement des comptes et des totaux, par un script en lecture seule qui n'imprime
que des nombres. Pour voir une ligne précise, c'est Claude-Alain qui regarde. `/health`, les routes publiques et
le CRM restent permis.

---

## Commands

```bash
npm ci                    # root deps (Node 22)
npm run check             # typecheck + prettier + lint + tests + runtime deps — the gate
npm run test              # vitest, tests live next to the source as *.test.ts
npm run dev               # API on :3000
npm run openapi:lint      # the contract

cd frontend && npm ci     # site deps (Node 24)
npx vitest run            # site tests, FROM frontend/
npx tsc --noEmit          # site typecheck
npm run build             # next build
```

---

## Deployment and its proof

- **The API**: Railway builds and restarts it on every push to `main`, without waiting for CI. Its service settings (Dockerfile build, watched paths, health check, restart policy, volume mount) live in `.railway/railway.ts` since 20 November 2026, because Railway stops reading `railway.toml` on 1 December 2026. Railway does not read that file at deploy time: a change reaches production only through `railway config plan` (read the whole plan), then `railway config apply`, run from the repository root by the main session. Never apply a plan that announces anything "to destroy", that touches the volume (its size and region included) or its mount, or that changes the domain, the source or the number of replicas when that is not the purpose of the change (a wanted change of the number of replicas or of the size of the volume touches the price, and SQLite on a volume cannot take a second replica: it stays Claude-Alain's decision): the file describes the whole project, and what it omits is deleted. A variable that exists on Railway and is not named in the file is DELETED by the next apply (the plan says "Delete variable"): any variable set on Railway, `RESTRICTED_WITHDRAWN` included, is added to the file in the same move, by name with `preserve()`, never its value. `scripts/dockerfile-watch-patterns.test.ts` holds the file against the Dockerfile.
- **The site** (`frontend/`), on an Infomaniak server in Switzerland since 27 October 2026:
  `.github/workflows/deploy-site.yml` builds a container image on GitHub and ships it over an
  SSH key that accepts a single command; on the server it runs behind the entry gate. It
  starts on a push to `main` under `frontend/` or `CHANGELOG.md`, and after a data robot that
  writes `frontend/`; runs are serialized, each one builds the head of `main`, and a robot's
  run decides from the version the site serves. **Proof of a site deployment**: the "Deploy
  site (VPS)" run of the commit is green, and `https://ibanforge.com/` answers
  `x-site-version` equal to the first 12 characters of that commit.
- Since 11 November 2026 the site lives on a Docker network of its own on the server, which
  only the entry gate (Caddy) joins: the server's other programs no longer reach it. The
  site's deployment script and the probe re-create that link when it is missing.
- The data centre's city is not established: write "Switzerland", never a city. Privacy
  Policy 1.9, DPA 1.7 and the Security and trust page describe the host, and
  `frontend/lib/trust.test.ts` keeps Vercel and Frankfurt out of them.
- **The data robots**: five `refresh-*.yml`, each in three jobs: the work, read-only,
  installing with `--ignore-scripts`; the publication, the only job that may write, which
  runs no dependency code; the report. `scripts/workflow-hardening.test.ts` holds that
  shape, and the list of robots `deploy-site.yml` follows. Since 18 November 2026 the
  monthly one, `refresh-bic.yml`, also re-reads `src/db/nl-psp.json` (Betaalvereniging) and
  `data/ch-localities.json` (swisstopo); a source that does not answer leaves its file and
  raises its own alarm after the commit, like the Czech register, and, since the same
  evening, the Bulgarian one; `scripts/workflow-hardening.test.ts` follows each alarm from its
  condition to the script that writes its output.
- **The packages**: every job that publishes to a registry runs in the GitHub environment
  `publication` and waits for Claude-Alain's approval, each time. No agent approves one, not
  even through the API. The four publishing workflows pin their actions to a commit
  (`RELEASING.md`).
- History: the site left Vercel on 27 October 2026 and the Vercel project was deleted on
  10 November 2026. No `vercel` command, alias, promotion, preview or way back exists any
  more; the dated Vercel rules (alias pinning, deployment protection, unbuilt `codex/**`
  branches, build machine) went with it.

---

## Rules born of the audit of 10 and 11 November 2026

- **Admin keys.** `authorizeAdmin(c)` (`src/lib/admin-auth.ts`) is the only door of the
  `/v1/admin/…` routes, on the first line of each route; on the site, `siteAdminKey()`
  (`frontend/lib/admin-key.ts`) is the only reader of the key. A new scoped key is one line
  of `SCOPED_ADMIN_KEYS`, never a comparison written in a route, and never a key that
  `isAdminAuthorized` accepts. The scoped keys: `BACKUP_TOKEN`, `SITE_ADMIN_TOKEN`,
  `MAIL_SYNC_TOKEN`, `MAIL_OUTREACH_TOKEN`, `PROSPECTING_TOKEN`, `INDICATORS_TOKEN`,
  `ADMIN_READ_TOKEN`, `BUREAU_CONTEXT_TOKEN`, `SENDER_KIND_TOKEN`; one set to the value of `ADMIN_SECRET` or of
  another key is ignored and raises `admin:scoped-key-reuse`. Every pass at the door is written
  to `admin_calls` (`src/lib/admin-journal.ts`), and some gestures alert
  (`src/lib/admin-alerts.ts`). `BUREAU_CONTEXT_TOKEN` (Claude-Alain's office, lot 3I,
  11.11.2026) opens one correspondent's card (`POST /v1/admin/correspondent`, the address in the
  body only, never echoed) and the two aggregates, NEVER `GET /v1/admin/keys`; a family can be
  capped per hour (`SCOPED_KEY_HOURLY_CEILINGS`, 120 for this one, 429 beyond).
  `SENDER_KIND_TOKEN` (13.12.2026, the server's mail triage) opens the same route only and is
  answered `{ version, kind }`, nothing else; same ceiling.
- **Programs scheduled outside this repository** call `/v1/admin/…` routes with the scoped
  key of their family. A pull request that changes the path, the method, the status code or
  the shape of the body of an admin route can break them without any test going red; a route
  one of them starts calling must enter its family's list in `SCOPED_ADMIN_KEYS`.
- **The file audit upload** (`src/lib/audit-file.ts`): never describe on GitHub (pull
  request, commit, comment, test name) the shape, size or measurements of a file that is
  costly to read, and never send a hostile file to production. A measurement that is not a
  finite number counts as a refusal (`within()`).
- **Backups and migrations.** The nightly backup is encrypted on the server. It holds the
  tables of `PAID_STATE_TABLES` (`src/lib/paid-state.ts`) and nothing else, and so does the
  copy written before a migration that changes the schema of `stats.sqlite`
  (`src/lib/pre-migration-copy.ts`). After a failed opening, the whole migration is replayed
  by the next call that opens the database, inside the request that makes it, at most once
  per 30 seconds (`STATS_REOPEN_RETRY_MS`, `src/lib/db.ts`). `GET /health` → `event_loop`
  says how long the API's single thread stayed blocked; `loop:blocked` alerts after five
  minutes of freezes of one second or more (`src/lib/loop-lag.ts`).
  `answer_sources_daily` (Privacy Policy 1.13, `src/lib/answer-sources.ts`) holds exactly
  `day, country, family, count`: never a key or its prefix, an IP address or its hash, a user
  agent, a time of day (no `created_at`), an IBAN, a bank code, a BIC or a bank name, and it is
  not paid state; `src/lib/answer-sources.test.ts` holds the column list. A new column there
  is a change of the policy, not of the code. `answer_sources_daily` is never joined or
  crossed with `operations`, `request_log` or any table that carries a key, an IP address or
  a time, in SQL, in a script or in a page: the two are read separately, or on a quiet day a
  cell of 1 would tie a source family to a key prefix, which the decision of 19 November 2026
  ruled out; `src/lib/answer-sources-isolation.test.ts` holds the SQL of `src/` and `scripts/`.
  `page_views_daily` (the visit counter, `src/lib/page-views.ts`, Privacy Policy 1.14) holds exactly
  `day, page, locale, count`: `page` is a TEMPLATE of the closed list `PAGE_TEMPLATES` (`/blz/:code`, never a
  bank code; anything else is `autre`), never a path copied from a request, and the row never carries an IP
  address or its hash, a user agent, a cookie, an identifier, a time of day (no `created_at`), a referrer, a
  query string, a key, an IBAN, a BIC or a bank code. It counts page views, not people. **The signal never
  leaves the site**: the browser posts `{page, locale}` to the site's own `POST /api/pv`
  (`frontend/app/api/pv/route.ts`, never to the API: a direct call would put the reader's address in
  `request_log` and in the host's journal); the site (`frontend/lib/page-views.ts`) files the path under its
  template, drops DNT, GPC, robots and scripts, logs and keeps nothing of the reader, adds up in memory and every
  45 seconds sends the API one batch, server to server, with the site's key and nothing else
  (`POST /v1/admin/page-views`, in `SCOPED_ADMIN_KEYS.SITE_ADMIN_TOKEN` and in `SKIP_TRACKING`, so no line of
  `request_log`; one `admin_calls` line per batch). The public `POST /v1/web/events` refuses `view:page`. Never
  add a header, an address or an agent of the reader to that batch. The table is never joined or crossed with
  `operations`, `request_log`, `api_keys`, `web_events` or any table that carries a key, an IP address, a referrer or
  a time. Tests: `src/lib/page-views.test.ts` (column list, closed list equal to the site's, whole application
  with the telemetry: `request_log` untouched), `frontend/lib/page-views.test.ts` and
  `frontend/app/api/pv/route.test.ts` (nothing identifying leaves for the API, robots, DNT, GPC, templates, routes
  on disk), `src/lib/answer-sources-isolation.test.ts` (the SQL). A new column there is a change of the policy,
  not of the code.
- **The site enforces a content security policy** (`frontend/next.config.ts`): a new source
  (script, font, image, network call from the browser) must enter it, or the page breaks in
  the browser while the server logs nothing.
- **`.env.example` lists every variable `src/` reads**, save the exceptions named in
  `scripts/env-example.test.ts`, which compares the two both ways, example values of the
  tunables included. In production the
  API refuses to start without `IP_HASH_SECRET` (or `SESSION_SECRET`), `CORS_ORIGIN`, and
  `X402_ENABLED=true` with `WALLET_ADDRESS` unless `IBANFORGE_FREE_MODE=true`.
- **The page exports** (`npm run pages:export`, `pages:export-countries`,
  `scripts/capture-fold-response.ts`) refuse to run while a `RESTRICTED_*_OVERLAY_PATH` or a
  private register file (`XX_REGISTER_PATH`) is set (`scripts/public-export-guard.ts`), and
  `scripts/public-exports-family-free.test.ts` keeps the exported files free of the
  restricted family.

---

## Where things live

- **Collecte, décision du 06.11.2026 : agir, puis traiter les demandes de retrait.** Utiliser les informations publiques disponibles sans demander d'autorisation préalable ni programmer de relance pour l'obtenir. Cette précision remplace le « sans lettre par défaut » du 28 octobre : les démarches d'autorisation ne sont plus lancées automatiquement. Une absence d'accord ou un simple refus d'autorisation ne suffit pas à déclencher un retrait préventif. Une demande claire du propriétaire de retirer les informations ou de cesser leur usage ou leur diffusion déclenche le retrait sous 48 heures, quel que soit son vocabulaire. Vérifier son périmètre et le résultat. Les règles de surcouche privée, de données personnelles, d'accès et d'intégration restent applicables ; aucun retrait déjà demandé n'est annulé automatiquement.
- `src/lib/enrich.ts` — the verdict on a bank code. `NATIONAL_REGISTERS` means *a miss
  proves non-existence*; `NON_EXHAUSTIVE_REGISTERS` means *a hit names the holder and a
  miss says nothing*. Putting a partial register in the first map is the trap this codebase
  has already fallen into once: `decideBankCode` reads `const registerDown = !!national`,
  so every miss would answer "we could not consult the register" about a register that
  answered.
- `src/lib/national-registers.ts`, `scripts/seed-national.ts` — the registers and their
  loaders. Each carries its source string and its `as_of`, and some carry licence
  conditions that must appear on every response built from them.
- `src/lib/trial.ts` — the keyless trial, in figures and in words. Every surface quotes
  these constants; none of them hardcodes the number. **The 25s never share a
  sentence.** The keyless trial is 25 validations a week (ISO week, UTC), on
  `POST /v1/iban/validate` only. The keyless access of the hosted `/mcp` transport is a
  separate allowance, `MCP_WEEKLY_LIMIT` in `src/lib/mcp-limits.ts`: 25 tool units a week per
  source address, a batch counting one per IBAN. The key that needs no e-mail is 25 requests a
  month, on every endpoint. Name the door, and announce the key by its 200 once claimed;
  `src/routes/free-doors-claims.test.ts` holds it. The npm package `ibanforge-mcp` quotes none
  of these figures: it is frozen until its next release, so it points to `rate-limits.yml` and
  `GET /v1` (`mcp/src/published-text.test.ts`).
- `frontend/lib/crm/sending-account.ts` — the one mailbox the dashboard writes from. Every mail
  of IBANforge leaves from an `@ibanforge.com` address, never from a personal mailbox, a reply
  to an old thread included (Claude-Alain's rule of 26 October 2026). The send and draft routes
  under `frontend/app/api/crm/` refuse any other sender before relaying.
- `src/middleware/x402.ts` — prices. `frontend/data/` — what the site pre-renders,
  exported from the API by `npm run pages:export` and `pages:export-countries`.
- `docs/data-sources.md` — every data source, its licence, and the permission we hold in
  writing. **Read it before touching a register.** Some sources impose an exact credit line
  and a notice that must be reproduced in full on every response.
- A partial register served from a private file of its own (LU, GR, EE, ME, RS) is unknown to `registerCoverage()`: a new one goes by hand into `privateRegister()` of `scripts/export-country-pages.ts` and into `PRIVATE_FILE_REGISTERS` of `src/lib/positioning.test.ts`. Greece is the exception in the export: by the decision of 7 October 2026 the HEBIC index is served by the API only, so `privateRegister()` leaves it out on purpose, and every text that names the index carries the Important Note of the Hellenic Bank Association in full (`src/lib/positioning.test.ts`).
- The tool list of the hosted server is `MCP_TOOLS` in `src/mcp/inventory.ts`: the glama.json the API serves and the MCP server card read it, the `glama.json` at the root lists the tools of the stdio package (`mcp/src/index.ts`), and `src/routes/discovery.test.ts` holds both lists (since 19 November 2026).
- Since 19 November 2026 (Claude-Alain's choice « Les trois outils gratuits répondent toujours »), `validate_payment_reference`, `check_postal_address` and `check_swiss_qr_bill` are outside the keyless allowance of `/mcp` and `/mcp/directory` (not `/mcp/chatgpt`, where they still count): they cost no unit and answer past the cap, as their free REST routes do, up to an unannounced abuse guard per source and per hour (`MCP_UNMETERED_CALLS_PER_SOURCE_HOUR`, `src/routes/mcp-http.ts`) past which a request carrying them is refused at once, without touching the week's units; the set is `KEYLESS_UNMETERED_TOOLS` in `src/mcp/inventory.ts` (kept apart from `ALLOWANCE_EXEMPT_TOOLS`, which also takes a tool off the key meter), and `src/routes/mcp-http.free-tools.test.ts` holds the count, the guard and every text that names them.
- The description of a hosted `/mcp` tool states its price, never the free allowance: since 19 November 2026 (Claude-Alain's choice « Retirer seulement le doublon ») the keyless units, the key that needs no e-mail and where it goes are said once, in `MCP_INSTRUCTIONS` (`src/mcp/instructions.ts`), and `src/routes/mcp-http.test.ts` holds both halves. The sentences that commit (what is not checked, where the key goes, the price, the ceilings) of each of the eleven tools, in each copy (npm package, embedded stdio server, `/mcp`, `/mcp/directory`) and in the two READMEs, are held by `src/mcp/tool-commitments.test.ts`: prices read from `MCP_TOOLS`, itself held equal to the x402 paywall, ceilings from the constants. A frozen copy that lags (npm package, stdio server) goes into `KNOWN_LAGS` with its exact sentence; a hosted copy that drifts is corrected, never tolerated.
- **The data rule of 28 October 2026 (Claude-Alain, "go pour B"): act first, correct if
  asked.** Data whose terms are non-commercial, "all rights reserved" or "written consent",
  whose owner is silent, or that a competitor compiled (ibancalculator.com, iban.es,
  internationalmoneytransfers.org), is SERVED, source cited, without waiting for a permission
  and without a permission letter by default; a written "stop" from its owner is followed
  within 48 hours. It never enters this repository, an npm package or a site export: it
  comes from the private overlay only, as a member of the restricted family below (the rule
  of 24 September becomes "out of the public repository, but served"). Never extract a
  competitor's site actively (invented IBANs sent to its validator) without Claude-Alain's
  explicit consent. Each member names its `origin`; `RESTRICTED_WITHDRAWN=<origin or member>`
  on the server withdraws it at the restart Railway does on a variable change (state
  `withdrawn`, named by `GET /health` → `restricted_overlays.<base>.withdrawn`, a typo under
  `withdrawn_unmatched`), then the member leaves the family within 48 hours.
- `src/lib/restricted-family.ts` — the data we may serve but not redistribute (EBA STEP2,
  NBP and OeNB directory rows, the AT, BE and SM registers, the PRA list, the UN list, both
  EPC registers, since 6 November 2026 the public FINMA register, member `finma_register`, read
  through OpenSwissData by `scripts/seed-finma-register.ts`, matched by identifiers only and
  never entering the score (`not_verified` never means unauthorised, and neither the FINMA
  warning list nor asset managers are ever read), and since 28 October 2026 the Swiss SECO list and the composite-map keys
  withdrawn on 29 September: TR, AE, BA, GE, KZ, MD, EE, RS and the rest of IT, ES and RO,
  served as a code-by-code `supplement` where the public map has no key, and the partial
  registers of Israel and Mongolia, `register_il` and `register_mn`, read from the Bank of
  Israel on data.gov.il and the Mongolbank participants PDF, and the Bank of Russia BIC
  directory, `register_ru` and `register_ru_licences`, on Claude-Alain's decision of 28
  October 2026 to name Russian banks only, free terms but kept out of this repository as a
  precaution; for a Russian bank the sanctions screen takes the default SWIFT BIC of every
  line of its licence, head office and branches (secondary BICs are neither served nor
  compared), each compared on its first six characters, see `bankKeys` in
  `src/lib/compliance.ts`), and since 18 November 2026 e-nettet's IBAN list for Denmark,
  the Faroe Islands and Greenland, `register_dk`, `register_fo` and `register_gl`, one origin
  `e-nettet.dk`, read by `scripts/seed-national-dk.ts`, a partial register dated by its
  edition that wins over the composite map where it answers, BIC included, and leaves those
  countries to the composite map without it, never naming the list (never "not consulted");
  the same day the `DK:` keys of `src/db/bic_data.json` it contradicted, then the `FO:9870`
  key (same bank, another BIC), left the public map; and, the same day, the list of
  participants in the payment systems of the Central Bank of the Republic of Türkiye,
  `register_tr`, origin `tcmb.gov.tr` (commercial use subject to its written permission),
  served only once the served overlay carries it (until the private chain has built it,
  `GET /health` names it under `restricted_overlays.bic.absent` and nothing changes),
  read from its PDF by `scripts/seed-national-tr.ts`, participants numbered below 0800
  only, each code stored as the IBAN carries it (a zero, then the four-digit participant
  code), no BIC, dated by the day of reading; it answers only AFTER the composite map, so a
  code the TBB keys (`map_tr`) carry keeps their answer, and Turkey stays out of
  `NATIONAL_REGISTERS` and `NON_EXHAUSTIVE_REGISTERS`; on the compliance check, without the
  TBB keys, a code the list alone names keeps the `bank_code_data_unavailable` floor; and, on
  30/11/2026, the lists of four central banks, origins `nationalbank.kz`, `nbg.gov.ge`,
  `bnm.md` and `bank.gov.ua` (none states reuse terms): `register_kz`, `register_ge`,
  `register_md`, `register_ua` and `register_ua_retired`, read by
  `scripts/seed-national-{kz,ge,md,ua}.ts`, partial lists (`NON_EXHAUSTIVE_REGISTERS`, never
  `not_allocated`), winning over the compiled keys of the composite map where they answer; the
  Ukrainian head offices the data set gives in liquidation go to the retired-codes table
  (`national_bank_codes_retired`, the Italian mechanism), and these four countries are NOT in
  `privateRegisterNotLoaded`: without the overlay they answer as before), listed ONCE, with
  each table's definition and how its rows are dated. Every answer read from the EPC
  registers carries "Source: European Payments Council" and the day they were extracted. In
  production it comes from a private file per database, named by
  `RESTRICTED_BIC_OVERLAY_PATH` and `RESTRICTED_COMPLIANCE_OVERLAY_PATH` (absolute paths on
  the Railway volume, `/app/data/…`), merged at start-up into a copy of the fresh public
  database (`src/lib/restricted-overlay.ts`, `restricted-overlay-runtime.ts`), member by
  member, the fresher data winning: the public rows are kept (`kept_public`) when they are
  newer, or undated and different. The last accepted file is kept beside the private one
  (`*.accepted.sqlite`) and served at start-up if the file named by the variable is refused
  or lacks a member it serves (a late member absent included), even when that file gains
  another; such a file never replaces it.
  To reload, replace the file atomically (write a neighbour, then `mv`): the API checks it
  within ten minutes, rebuilds only that database, and keeps what it serves if the new file
  fails its checks or would drop a member served today. State: `GET /health` →
  `restricted_overlays`. Build a file with `npm run overlay -- extract` (no download) or
  `npm run overlay:seed` (private refresh only). To withdraw: remove the variable, restart,
  check `off`, then delete `restricted-*.merged-*`, `restricted-*.accepted.sqlite` and the
  overlay in the old folder; deleting the private file alone is NOT a rollback. **Never**
  commit an overlay file or a merged copy, never write one inside any git repository (the
  script refuses, and `.gitignore` catches `restricted-*.sqlite*` and `*.merged-*.sqlite*`),
  never add a table or a source to the family anywhere but that constant, and never let a
  public workflow download or commit the family. Since the removal (step 6, 25 September
  2026) none of it is in this repository: the public seeders run without `SEED_FAMILY`
  (public mode; the variable only accepts `restricted`) and never download a member, the tracked databases are rebuilt without it
  (`npm run overlay -- strip`, no download) and `src/lib/public-base-family-free.test.ts`
  fails if a row comes back, the composite map no longer carries the AT, BE, LU, PL and FI
  keys (the PL, FI and LU keys and the Finnish list come back from the overlay: members
  `map_pl`, `map_fi`, `map_lu` and `register_fi`, `mayBeAbsent`, rebuilt by
  `scripts/seed-curated-map.ts`; `/health` lists under `restricted_overlays.bic.absent`
  those the served overlay lacks), and the /at, /be and /sm pages read the API on demand. Without the overlay, every answer that needs the family says "not
  consulted" (`national_register_unavailable`, `screened: false`, `*_unavailable` flags),
  never "no".
- `src/lib/restricted-overlay-pull.ts`: the API refreshes those files itself (step 5,
  since 25 September 2026). A private repository rebuilds the overlay weekly (compliance)
  and monthly (BIC), commits no data, and publishes a release: both files and a
  `manifest.json` (`src/lib/restricted-overlay-manifest.ts`: SHA-256, size, generation
  date, public commit, rows per member), after a quality gate (`npm run overlay -- check`,
  then `manifest --previous`: no file or member lost, no member down more than 10%). One
  source down at the monthly run no longer stops it: each family seeder reports each
  member (`scripts/seed-report.ts`), and a member whose source failed is carried over as is
  from the previous overlay placed at the output path, original dates kept
  (`scripts/restricted-carry-over.ts`), recorded in the file and the manifest
  (`carried_over`) and announced by a `::warning::` annotation; refused when no member
  refreshed, without a previous overlay, or when a carried-over row is older than 45 days
  or of unknown date, or its PRA list falls outside the seeder's window. With
  `RESTRICTED_OVERLAY_PULL_REPO` (owner/name, written nowhere in this repository) and
  `RESTRICTED_OVERLAY_PULL_TOKEN` (fine-grained, read-only Contents on that repository
  alone), the ten-minute watcher pulls the latest release every four hours plus up to
  thirty minutes of jitter (one hour after a failure, never at start-up); a file whose
  hash is already served, in place or accepted is never downloaded again; otherwise the
  download is capped, its hash checked, `inspectOverlay` must accept every member and none
  served today may be missing (`members_lost`), a
  neighbour is written then renamed onto the file named by `RESTRICTED_*_OVERLAY_PATH`, and
  that database is reloaded at once. Any failure keeps what is served. Both variables
  unset: no network call, no alert, `GET /health` → `restricted_overlays.pull` is `off`;
  otherwise it gives the state, the last attempt and success, the latest release, and for
  each database the release and generation date of the served file, never the repository
  name nor the token. Alerts, closed on their own: `overlay:pull` (no successful pull for
  24 h), `overlay:pull:stale` (latest release older than 9 days, or a file older than 9 days
  for compliance, 35 for BIC, or missing). To withdraw: remove both pull variables first,
  then withdraw the overlay as above.
---

## Work in progress, at 10 September 2026

**The Greek register (HEBIC), taken up again on 7 October 2026.** The Hellenic Bank
Association granted reuse "in its API responses" on 8 September, on two conditions: the exact
credit line, and its Important Note reproduced in full on every response carrying HEBIC data.
It is served like the Luxembourg register: from a PRIVATE file named by `GR_REGISTER_PATH`
(`src/lib/gr-register.ts`, built by `scripts/seed-gr-register.ts`, which refuses a path inside
a git repository), never from `data/bic.sqlite`, an export or a page. It is a PARTIAL
register (credit institutions only, the association said on 14 September): a hit names the
holder with the credit and the note in `bank_code_check.register`, a miss falls through to the
composite map, and Greece is in neither `NATIONAL_REGISTERS` nor `NON_EXHAUSTIVE_REGISTERS`.
Without the variable nothing changes; switching it on in production is the main session's
step. The old local branches `registre-gr-api`, `registre-gr-site` and `registre-gr-fix`
(9 September) wrote the codes into the public database and are not to be revived.

**The Estonian, Montenegrin and Serbian registers (8 and 10 October 2026).** Three PARTIAL registers, served
like the Greek one from PRIVATE files named by `EE_REGISTER_PATH`, `ME_REGISTER_PATH` and `RS_REGISTER_PATH`
(`src/lib/ee-register.ts`, `me-register.ts`, `rs-register.ts`): the Finantsinspektsioon identity codes (BIC
joined by code from the Eesti Pangaliit list), the RTGS banking identification codes of the Central Bank of
Montenegro, and the PDF list of the banks in the RTGS and clearing systems of the National Bank of Serbia. The
permissions cover API responses, one entry per request; the tables are not in this repository.
`scripts/seed-ee-register.ts`, `seed-me-register.ts` and `seed-rs-register.ts` (the last reads the PDF with
`pdftotext`) write the files under `docs/internal/registres-ee-me-2026-10-08/` (ignored by git; they refuse a
path git would track) or at the variable's path, and `--check` compares without writing. A hit names the holder
with the source and its dates in `bank_code_check.register`; a miss keeps the answer it had before, never
`not_allocated`; none of the three is in `NATIONAL_REGISTERS` or `NON_EXHAUSTIVE_REGISTERS`. Estonia and Serbia
stay in `UNLICENSED_MAP_COUNTRIES`; since 28 October 2026 their withdrawn composite keys come back from the
private overlay (members `map_ee`, `map_rs`), and the authority's list wins wherever it lists the code, even
without a BIC (`resolveBank` in `enrich.ts`). The Serbian
company registration number is kept in its file and never served. Without the variables nothing changes;
switching them on in production is the main session's step.

**The keyless trial is twenty-five calls a WEEK since 24 September** (Claude-Alain's
decision; it was twenty-five a day from 15 September). `REST_TRIAL_WEEKLY_LIMIT` in
`src/lib/trial.ts` reads 25, counted per source address (IPv6 per /64) and per ISO week in
UTC, reset on Monday 00:00 UTC, in the table `trial_weekly` of the service database. The
daily rows of `trial_ledger` are still written and still feed `trial_daily`. Since the
evening of the same day, the keyless MCP tool calls are counted by the week as well, in a
bucket of their own in the same table (`MCP_WEEKLY_LIMIT` in `src/lib/mcp-limits.ts`); the
two allowances never share. Only the ceiling on MCP session openings
(`MCP_SESSIONS_PER_IP_DAY`) stays daily. No e-mail and no key are required for those calls. The key that needs
no e-mail is another door, announced by its 200 requests a month once claimed. Every surface
that quotes a figure is meant to read the constants; `src/lib/trial-figures-static.test.ts`
refuses the trial's figure beside a day, refuses any MCP line still counted by the day, and
checks every weekly figure written by hand.

---

## Internal reports and the roadmap

`docs/internal/` is **ignored by git and never published**: it holds traffic and revenue
reality, correspondence, and prospect files. Nothing from it may be quoted in a commit, in
code, or in a public document.

Two conventions live there and matter to any agent:

- **One roadmap, one address.** `docs/internal/pages/feuille-de-route-2026-09-06.html` is
  the single roadmap. It is generated from
  `docs/internal/feuille-de-route/feuille-de-route-gen.py`: change a line in the lists,
  regenerate, keep the same filename. Never create a second roadmap beside it. Superseded
  documents carry an archive banner pointing back to it.
- **Every chantier gets its report.** A study, an audit or a decision produces one
  self-contained HTML page in `docs/internal/pages/`, named `<sujet>-<date>.html`, served
  locally. The roadmap lists them all. If you deliver a study, deliver its page.

---

## Who does what

The main Claude Code session integrates, deploys, and owns anything touching production
data, the registers, and the deployment chain. A second agent is welcome on isolated
chantiers and on reviewing pull requests. Two agents editing the same files at once is the
one failure mode this repository has already paid for: say which files you are taking
before you take them.

`frontend/AGENTS.md` is written and re-added automatically by `next dev`. Leave it there.

---

## Handing a pull request to the integrator (since 15 September 2026)

The main Claude Code session integrates automatically: a watcher on the integrator's Mac polls
this repository every five minutes (no terminal needed, no tokens spent while nothing is ready)
and starts an integration pass as soon as a pull request is ready; the pass takes each ready pull
request in turn, reads the diff,
merges it into `main` with the local checks (`next build` included), watches the deployment,
proves the change online, records a milestone on the private roadmap and tells Claude-Alain.
Since 11 November 2026 it proves the site only by the "Deploy site (VPS)" run of the commit
and `x-site-version`: it has no Vercel path and no witness file any more. Nothing is asked of him unless a rule says it is his decision.

What makes a pull request *ready*:

- branch named `codex/<subject>-<yyyymmdd>`, base `main`, **not a draft**, all GitHub checks green;
- a description in French that says what changed, what was tested (root check, frontend tests,
  `next build`, browser checks) and, if the site is touched, **one thing to verify online after
  publication** — a new sentence, a file with a content hash, a JSON field — that only exists after
  the change;
- the private folder `docs/internal/<subject>-<yyyy-mm-dd>/` with `PASSATION.md` and, when a
  roadmap milestone is expected, `ETAPE-PROPOSEE.json` (`titre`, `statut`, `resume`, `rapport`,
  `url_locale`, `version`, `integration`). The integrator registers it and stamps it
  `enregistre_le`.

What the integrator answers with:

| Label | Meaning | What to do |
|---|---|---|
| `integrateur:en-cours` | being merged, tested and published | nothing; do not push to that branch until the label goes |
| `integrateur:a-corriger` | a public comment names what must change | push the fix on the same branch; the label is lifted automatically on the next pass |
| `integrateur:attente-claude-alain` | prices, quotas, registers, legal texts, infrastructure: his decision | wait; he removes the label |

The integrator never merges Dependabot, `vps-migration` or `registre-gr-*` branches: those belong
to other circuits or other sessions. It never publishes a package: releases follow `RELEASING.md`.

The mechanics live in `docs/internal/integration/integrateur.py` (private, on the Mac) and the
judgement in the skill `/ibanforge-integrer` of the main Claude Code session.
