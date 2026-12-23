# Handover — what this repository actually is

Written 10 September 2026, from a full read of the code, the delivery chain, the data
sources and four months of project memory. `AGENTS.md` at the root is the contract: eleven
rules, the commands, the work in flight. **If this document and `AGENTS.md` disagree,
`AGENTS.md` wins.** This one explains *why* the rules exist and where the ground is soft.

Everything here is verifiable from a clone. Business figures, customer facts and internal
correspondence are deliberately absent: the repository is public, and `docs/internal/` —
which holds them — is gitignored and never published.

---

## 1. Three things that surprise everyone

**The IBAN parsing is not in this repository.** `src/lib/iban.ts` is a twenty-five line
adapter. Mod-97, the per-country length table, the BBAN split and the BIC format check
live in an npm package consumed under the alias `iban-core` (`package.json`, aliased
because this repository is itself called `ibanforge` and a bare import would resolve to
its own build). The local safety net is `src/lib/iban-core-contract.test.ts`, which
imports through the product's own façades so a broken re-export fails too. The dependency
is pinned to an exact version on purpose: a stray `npm install` must not be able to swap
the validation rules under production.

**The order of `src/app.ts` is the business model.** Middlewares are mounted in an order
where swapping two lines would mint free credit bundles with a fully green suite. The file
says so at the top, `buildApp()` is exported so the assembly can be tested rather than
assumed, and `src/app.test.ts` pins it with 28 cases. Read that file's header before
touching anything in it.

**A miss can be a lie.** The whole product turns on one distinction, described in section
3. Getting it wrong does not produce an error; it produces a confident wrong answer to a
payment engine.

---

## 2. The architecture, in one page

| Zone | Path | Node | Deployed by |
|---|---|---|---|
| The API — Hono, TypeScript, SQLite | `src/`, `scripts/`, `data/` | 22 | Railway, on every push to `main` |
| The site and operator dashboard — Next.js | `frontend/` | 24 | `deploy-site.yml`: an image built on GitHub, run on the server in Switzerland since 27 October 2026 (§6) |
| The published packages | `mcp/`, `sdks/`, `integrations/` | 20 in CI; the MCP image, 22 | tag-triggered workflows |

Node 22 at the root is not caution: `better-sqlite3` publishes no linux-x64 prebuild for
the ABI of Node 24, and the slim image has no compiler, so the production image would not
build. Node 24 under `frontend/` is not a preference either — that lockfile is the one
where npm 10 and npm 11 resolve different trees, and pinning the runner is what stopped a
month of red CI.

**Three SQLite databases.** `data/bic.sqlite` (reference data, opened read-only at
runtime, rebuilt monthly, tracked in git) · `data/compliance.sqlite` (sanctions, SEPA and
VoP registries, read-only, tracked) · `data/stats.sqlite` (keys, quotas, credits, request
log, the whole CRM — the only writable one, gitignored, created and migrated by the
application itself at boot, living on a Railway volume).

Do not regenerate the two tracked databases unless that is exactly the task. They are
binaries; two branches that both reseed one produce a conflict that cannot be merged.

**The runtime surface.** Paid routes go through x402 (USDC on Base) or an API key or
prepaid credits: single validation, batch, BIC lookup, compliance, Swiss clearing, UK firm
lookup, and the credit bundles themselves. Free routes: format check, IBAN structure,
payment-reference check, postal address check, Swiss QR-bill check, demo, test-IBAN
generation, and all key management. Beyond `/v1`, everything is free: landing page,
health, `llms.txt`, the OpenAPI contract, the agent-discovery files under `/.well-known/`,
and the MCP endpoints. The admin doors must not be confused: a bearer token for statistics,
and for the `/v1/admin/*` surface either `ADMIN_SECRET`, which opens every route, or a scoped
key that opens only its family's list (`SCOPED_ADMIN_KEYS`). Both pass through
`authorizeAdmin(c)` in `src/lib/admin-auth.ts`, the first line of every admin route, which
also writes each pass to `admin_calls` (`src/lib/admin-journal.ts`). The site reads its key
only through `siteAdminKey()` (`frontend/lib/admin-key.ts`): `SITE_ADMIN_TOKEN` when it is
set, `ADMIN_SECRET` otherwise, a fallback its comment calls transitional. Programs scheduled
outside this repository call admin routes with the scoped key of their family (§8).

---

## 3. The verdict on a bank code — read this before touching `enrich.ts`

`bank_code_check` answers one question: *does this bank code exist, and who holds it?*
Three statuses, six reasons, both closed enumerations in `src/lib/bank-code-schema.ts`.

Two maps in `src/lib/enrich.ts` decide the weight of the answer:

- **`NATIONAL_REGISTERS`** means *a miss proves non-existence*. A code absent from one of
  these answers `not_in_register` / `not_allocated` with `authoritative: true` — which a
  payment engine reads as "do not send". Adding a country here is a claim, not a coverage
  improvement.
- **`NON_EXHAUSTIVE_REGISTERS`** means *a hit names the holder, a miss says nothing*. A hit
  answers `verified` with `authoritative: false`; a miss falls through untouched to
  whatever the country received before the register existed.

**The trap.** `decideBankCode` computes `const registerDown = !!national` from the first
map. So putting a partial register in `NATIONAL_REGISTERS` breaks two things at once: a
miss becomes "this code does not exist", *and* every miss reports "we could not consult the
register" about a register that answered. The second is the subtler lie — it describes us
as broken instead of describing the beneficiary as dead. The code fell into this once and
the docstring records it; San Marino was caught on the way in.

Related invariants:

- **A failed lookup is never dressed as a refusal.** `checkBankCode` wraps the decision and
  turns any throw into `unavailable` / `lookup_failed`. Its docstring is the best page of
  doctrine in the repository. Meanwhile `lookupNationalCode` is deliberately written
  *without* a catch: a `catch { return null }` there once produced confident
  `not_allocated` verdicts on real banks from a schema drift.
- **A retired code was allocated.** Answering "not in register" for a merged bank would be
  a bigger lie than answering `verified` with a qualification, so retirement and successor
  travel with the answer.
- **A bank code can be variable length.** One country allocates prefixes of one to four
  digits; slicing a fixed three would read the largest bank's `1` as `123` and deny it.
  Resolution is by longest allocated prefix over the whole BBAN.
- **A code map derived from BIC prefixes is circular.** One country's map turned out to be,
  every row of it, the first four letters of its own BIC — so a fabricated IBAN came back
  `verified` naming a corporate treasury as a bank. Hence `issuer.iban_issuer`, and a type
  we cannot support becomes `null` rather than defaulting to `bank`.

---

## 4. Invariants worth knowing before the first commit

Each one is a failure already paid for. The code marks them with 🚨; the tests that hold
them are named beside each.

| Invariant | Held by |
|---|---|
| Middleware order — a paid route must not be reachable before the paywall | `src/app.test.ts` |
| Format guards mount *after* x402, so a bare crawler GET gets 402 (the invitation to pay) and not 400 (which reads as "broken") | `src/app.test.ts` |
| A POST with an empty body keeps its 402 — that is how x402 catalogues probe us | `src/app.test.ts` |
| A presented key, even a broken one, never falls back into the anonymous trial | `src/app.test.ts` |
| x402 must not fail open: production refuses to start without a wallet, unless free mode is explicitly on | boot check in `src/index.ts` |
| A 402 must never dress a facilitator outage — the honest answer is 5xx | `src/app.test.ts` |
| No submitted identifier is ever persisted: query values and path secrets are redacted from logs | request logger in `src/app.ts` |
| Quota is published only after the refund; 4xx refunds, 5xx does not, so an outage cannot hide | `src/middleware/api-key.ts` |
| The batch quote and the batch handler must read the body the same way | `src/middleware/x402.ts` |
| Never hardcode a dataset size — read it live | `src/lib/dataset-facts.ts` |
| A number travels with the code that applies it (the keyless trial constants are a leaf module for this reason) | `src/lib/trial.ts` |
| Every field an MCP handler can emit must be named in the output schema, or the SDK silently strips it | `scripts/mcp-parity.test.ts` |
| One version number across all release files | `scripts/version-lock.test.ts` |
| Any enum value quoted in the docs must exist in the code that emits it | `src/lib/docs-enums.test.ts` |
| Every example e-mail published anywhere is driven through the real signup route | `src/routes/example-emails.test.ts` |
| Every private frontend route answers 401 without a session — routes are discovered by glob, so a new one is enrolled the day it lands | `frontend/app/api/private-routes-auth.test.ts` |
| The three message catalogues have identical keys and identical interpolations | `frontend/lib/messages-parity.test.ts` |
| The Stripe account also carries another project's payments: the dashboard headline "Collected" counts packs + subscriptions + audits only, never `autre`; net, payouts and balance are account-wide because Stripe does not split them by product. A subscription renewal is recorded once, from `invoice.paid` with `billing_reason = subscription_cycle` — never the first invoice, whose amount already sits on the key | `src/lib/stripe-revenue.test.ts`, `src/routes/stripe-webhook.invoice.test.ts`, `frontend/lib/dashboard/stripe-revenue.test.ts` |
| A card pack's credits leave on a full refund or a dispute, and come back only when the dispute that took them closes without loss (`won`, `warning_closed`): never more than was taken, once, never while a second dispute or a partial refund blocks it (`reinstate_blocked`). The Stripe endpoint must stay subscribed to `charge.refunded`, `charge.dispute.created` and `charge.dispute.closed`, or these movements silently stop | `src/routes/stripe-webhook.clawback.test.ts`, `src/routes/stripe-webhook.dispute-closed.test.ts` |
| Each scoped key opens its list and no other admin route, and no source file checks the admin header by hand | `src/routes/admin-routes-auth.test.ts` |
| The copy written before a schema migration holds exactly `PAID_STATE_TABLES` | `src/lib/db.test.ts` |
| The data robots keep their three jobs, and no job that can write runs dependency code | `scripts/workflow-hardening.test.ts` |
| `.env.example` documents every variable `src/` reads, and nothing else, save the exceptions the test names | `scripts/env-example.test.ts` |
| No exported site file carries the restricted family, and the exports refuse a private overlay | `scripts/public-exports-family-free.test.ts` |
| The customer account (`/v1/account/*`, page `/account`) never reads `api_keys` on `code` or `session`, so it cannot tell whether an address has keys; one `invalid_code` for every unusable code; the `ifs_` session token lives only in an `HttpOnly; SameSite=Strict` cookie scoped to `/v1/account`, stored hashed, and is never accepted as an API key. Its two tables are outside the backup and must stay covered by `scripts/forget-customer.cjs` | `src/routes/account.*.test.ts`, `src/lib/account.*.test.ts`, `scripts/forget-customer.account.test.ts` |

**Three runtime ledgers live in memory, per instance**: the keyless trial, MCP sessions,
and the rate limiter. The API therefore cannot run multiple instances without
externalising them. That is an architectural ceiling, not a bug — know it before promising
horizontal scaling.

---

## 5. Data, sources and the obligations they carry

`docs/data-sources.md` is the authority: every source, what it gives, under which licence
or written permission, with the sentence quoted and the date it was read. **Read it before
touching any register.** Four rules distilled from it:

1. **Look for the licence closest to the data** — the file, its technical sheet, its
   download page — before the site's general terms. They routinely disagree, in both
   directions. An assumed licence is worse than an unknown one: it stops anyone checking.
2. **Some sources impose an exact credit line and a notice to reproduce in full on every
   response built from their data.** That is a permission condition, not a freshness nicety:
   a credit that rots is a breach. The pattern to copy is the guard test that fails when
   the month shown differs from the month loaded (`src/routes/pra-attribution.test.ts`).
3. **Un refus ferme complètement une source** : aucune de ses données ne doit entrer dans
   le dépôt ou l'API. AusPayNet a explicitement refusé la réutilisation proposée de son CSV
   BSB ; la restriction datée figure dans `docs/data-sources.md`.
4. **A register's own robots file is respected as policy.** One central bank names our
   crawler; that is not something to "fix" with a user-agent rotation.

**Un registre qui fait foi se relit plus souvent que le mensuel.** Depuis le 25.09.2026, le
registre tchèque (ČNB) est relu chaque jour par `.github/workflows/refresh-cz-register.yml` :
la ČNB publie ses éditions à l'avance et pas toujours le 1er, et un code absent y vaut refus.
Ce workflow peut donc pousser `data/bic.sqlite` sur `main` n'importe quel jour (seulement quand
le contenu tchèque change) : `git fetch` et rebase avant chaque push, comme toujours. Il
partage le groupe de concurrence `bic-sqlite-writer` avec `refresh-bic.yml`. Un échec de
lecture garde l'édition en place et fait passer le run au rouge avec une alerte Telegram.
La bascule vers une édition annoncée se fait à la requête, à minuit heure de Prague
(`activeTable()`, `src/lib/national-registers.ts`). Un prochain registre à publication non
mensuelle suit le même modèle.

Depuis le 22.12.2026, il y a **cinq écrivains** : le registre allemand (Bankleitzahlendatei de la
Bundesbank, édition trimestrielle vers le 7 mars, juin, septembre et décembre) est relu chaque
mercredi par `.github/workflows/refresh-de-register.yml`, dans le même groupe : registre BLZ, BIC
allemands ajoutés, méthodes de clé et export des pages /blz. `scripts/de-register-diff.ts` refuse
tout autre changement ; retirer ou corriger une ligne de l'annuaire BIC reste au mensuel.

Depuis le 25.09.2026 (PR 260), l'Italie (Banca d'Italia) est le premier registre **partiel**
qui connaît aussi les codes radiés : rangée dans `NON_EXHAUSTIVE_REGISTERS`, jamais dans
`NATIONAL_REGISTERS`, elle ne produit aucun refus. Un code radié répond `verified` avec
`retired: true`, `retired_on` et `superseded_by` (successeur légal), `bic: null`. Relue chaque
jeudi par `.github/workflows/refresh-it-register.yml`, dans le même groupe `bic-sqlite-writer` :
il y a donc **trois écrivains** de `data/bic.sqlite` (mensuel, tchèque, italien), et GitHub ne
garde qu'un run en attente par groupe ; un run annulé n'alerte pas. Cas possible le 1er d'un
mois qui tombe un jeudi.

Depuis le 29.10.2026 (décision de Claude-Alain : « relire le fichier SIX chaque semaine »), il y a
**quatre écrivains** : le clearing suisse (SIX BankMaster) est aussi relu chaque lundi par
`.github/workflows/refresh-ch-clearing.yml`, seul (`npm run db:seed-ch`), dans le même groupe.
`scripts/ch-clearing-diff.ts` n'y laisse commiter que la table `ch_clearing`, et seulement quand
son contenu change hors de `valid_on` et `updated_at` (la date du fichier SIX avance chaque jour
ouvrable ; la compter redéploierait l'API chaque semaine pour rien) ; il refuse un fichier plus
ancien que celui commité. Il ne touche pas `bic_entries` : un BIC que SIX vient d'attribuer est
servi par `validate_iban` et `lookup_ch_clearing` dès la relecture, mais `lookup_bic` ne le trouve
(`found: false`, avec déjà l'adresse SIX dans `postal_address`) qu'au mensuel suivant. Le 1er du
mois, il ne relit rien : le mensuel relit SIX ce jour-là, et un commit hebdomadaire passé avant
lui ferait buter son `git pull --rebase` sur le binaire.

Known gaps a newcomer should expect to work on, in order:

- **The `NOTICE` file requires a verbatim attribution sentence for the BIC-to-LEI mapping
  table, and no served surface carries it.** Add it to the surfaces that expose that data
  and pin it with a guard test. While you are there, `NOTICE` itself describes the
  sanctions sources inaccurately.
- **Two countries are served as authoritative registers without their terms ever having
  been read**, and neither appears in `docs/data-sources.md`. Authoritative means a miss
  says "do not send". Instruct the licences or downgrade the claim.
- **Several served datasets have no licence entry at all**, including the composite bank
  code map that answers for most of the world. Their provenance is only visible in a build
  script header.
- **The figures in `docs/data-sources.md` have drifted from the databases.** Recount before
  quoting.

---

## 6. The delivery chain, and what it does not protect

**A push to `main` deploys the API to production.** Railway builds and swaps the container
without consulting CI; measured, the new container is live about forty seconds after the
push. There is no staging. On a service with a volume the previous container is stopped
first, so a container that fails to boot is an outage, not a non-event — that happened once
for thirteen minutes, from a devDependency imported at runtime and therefore absent under
`npm ci --omit=dev`. The guard added since is `scripts/check-runtime-deps.ts`, plus a CI
job that builds the production image and boots it.

**`main` is protected only against force-push and deletion** (repository ruleset "main : pas de
force-push, pas de suppression"). It requires no pull request and no status check: the rule "never
push to `main`" is the protection for everything else. Requiring the CI context on `main` would
block the integrator, which merges locally and pushes the merge commit, and the five data robots
that commit to `main`; it needs a bypass designed for both before it can be switched on. CodeQL
default setup scans the repository since 6 October 2026.

**The release tags and the publications are under the owner's control since chantier C13
(audit of 10 November 2026, OPS-22).** Two repository settings, created on 10 November 2026
before the workflows naming them reached `main` (`RELEASING.md` gives the commands to read
them back and to rebuild them): the environment `publication` (one required reviewer, the
owner; only `main` and the tags `v*.*.*`, `java-v*`, `dotnet-v*`, `n8n-v*` may deploy to it),
in which every job that publishes to a registry runs, so a pushed tag or a dispatch waits
"Waiting for review" until he approves it; and a tag ruleset on `refs/tags/v*` and
`refs/tags/*-v*` that forbids deleting or moving a release tag. Two limits: GitHub creates an
environment named by a workflow that does not exist yet *without* protection rules, so the
environment must exist before a publishing workflow runs; and a required reviewer can approve
through the REST API, so an agent acting under the owner's identity could approve its own run.
The approval stops an accidental tag, not a determined agent holding his token.

**Five data robots commit to `main`**, and therefore deploy: the `refresh-*.yml` workflows
(the monthly reference rebuild, the weekly compliance refresh, the Czech, Italian and Swiss
clearing re-reads, §5). Their quality gates have caught real problems, but they guard the
*data*, not the *deployment*. Each robot runs in three jobs (audit of 10 November 2026):
the work, read-only, installing with `--ignore-scripts`; the publication, the only job
allowed to write, which checks the handed-over files and commits exactly the declared paths
without running any dependency code; and the report (heartbeat, alert on any failure).
`scripts/workflow-hardening.test.ts` reads the YAML and refuses a step back.

**The site follows the robots that write `frontend/` (since chantier C13, OPS-28).** A robot
pushes with the run's own token, and GitHub starts no workflow from such a push: until
10 November 2026 the API served the new data within a minute while the pages kept the old
ones until the next human change under `frontend/`. `deploy-site.yml` now also listens to the
completion of the three robots whose `COMMITTED_PATHS` reach `frontend/` (`workflow_run`, by
their `name:`, successful runs only). Two guarantees, whatever starts a run. The site never
goes back: runs are serialized by one workflow-level concurrency group, `resolve` included,
and every run builds the head of `main` read when it starts, never the commit of its
trigger. A pending run replaced by a newer one (GitHub keeps one per group) loses nothing:
its replacement ships a `main` that contains its commit. A robot's run deploys when the
version the site serves (`x-site-version`) differs from `main` on `frontend/` or
`CHANGELOG.md`, and also when that version cannot be read or found: one deployment too many,
never one too few. A robot whose last job fails after its push (the heartbeat, say) does not
start it; the next run catches up. Renaming a robot, or giving another robot a path under
`frontend/`, must update that list; `scripts/workflow-hardening.test.ts` compares the two and
runs the decision as written.

**How the site goes online.** `deploy-site.yml` builds the image on GitHub (the server never
builds), boots it and reads a few pages, pushes it to GitHub's container registry tagged by
commit, then ships it over an SSH key whose only allowed command is `deploy <sha>`; on the
server it runs behind the entry gate. Since 11 November 2026 it lives on a Docker network of
its own there, which only the entry gate (Caddy) joins, so the server's other programs no
longer reach it; the site's deployment script and the probe re-create that link when it is
missing. Proof of a site deployment: the "Deploy site (VPS)"
run of the commit is green, and `https://ibanforge.com/` answers `x-site-version` equal to
the first 12 characters of that commit (`frontend/next.config.ts`). Never start that run
yourself, least of all from a branch: what it ships goes to production. There is no preview deployment of any
kind, so a dashboard page is checked locally on invented data, or after publication. No
image built before the data withdrawal (merge `75bba7df`, 26 September 2026) may be served
again: it carries the withdrawn registers (`supprimer-image-site.yml` deletes such a version
from the registry). History: until 27 October 2026 the site ran on Vercel, whose domain
aliases overrode its production tracking; the Vercel project was deleted on 10 November
2026, and with it every `vercel` command, alias, preview and way back.

**Releases are four independent tag namespaces**, not one gesture: the main tag publishes
two npm packages, PyPI, the MCP registry and the GitHub release; separate tags publish the
Java, .NET and n8n artefacts, each with its own version line. `RELEASING.md` lists the
files that must carry the same number. Since chantier C13 (10 November 2026) the npm steps
are no longer `continue-on-error`: the main release workflow used to **succeed while
publishing nothing** on npm; it now fails, before PyPI, the MCP registry and the tag, and its
last step refuses a version without its npm provenance attestation (`n8n-publish.yml` does the
same). Provenance has been present since `ibanforge-mcp` and `@ibanforge/sdk` 1.8.1 and
`n8n-nodes-ibanforge` 0.1.2: those versions came out of the workflows through trusted
publishing. The job that publishes holds `contents: read` and the OIDC token only; the tag and
the GitHub release are a second job, the only one allowed to write, which runs no dependency
code. Every action of the four publishing workflows is pinned to a commit, npm, build and
twine to exact versions, and the n8n lockfile is tracked (`RELEASING.md`, "What is pinned").
When a job runs in an environment, the OIDC token it presents to a registry names that
environment: npm's documentation does not say whether a trusted publisher saved without one
accepts it, so each npm trusted publisher must name `publication` (`RELEASING.md`, step 0a).

History, kept for the record (no longer the procedure):

Measured on 15 September 2026, releasing 1.6.0: the documented order then worked and was the
only one that did. `npm publish --access public` by hand from `mcp/` and from `sdks/typescript/`
(the granular token in the operator's `~/.npmrc`), **then** `gh workflow run
release-publish.yml --ref main -f version=1.6.0`, which uploaded PyPI, published the MCP
Registry (it validates that the npm version exists first), created the tag at the commit it
checked out and the GitHub release. The trusted publisher was not registered on npmjs.com yet,
so the two npm steps of the workflow ended in "already on npm — skipping". Revoking that
granular token on npmjs.com, once a release has gone through the approved path, is OPS-23#1:
the owner's gesture, not done by C13.
One command that does not do what it looks like: `npm --prefix <dir> publish` publishes the
package of the **current** directory, not `<dir>`.

**Pull requests from Codex are integrated by a loop, not by hand (since 15 September 2026).**
A watcher on the integrator's Mac polls the repository every five minutes and starts a pass of
the main Claude Code session when a pull request is ready. For each ready pull request on a
`codex/` branch (not a draft, every GitHub
check green) it runs the mechanical controls (`docs/internal/integration/integrateur.py`, private:
forbidden files, lockfile rewrites, public-repository leaks, sensitive paths), reads the diff
itself, merges `--no-ff` into `main` in the main working tree, replays the local checks for the
areas touched — `next build` included — and resets the tree if anything
is red. After the push it waits for the CI run of `main`, for the API container to restart and
answer `ok` on `/health`, when the site is touched for the "Deploy site (VPS)" run of that
commit and the matching `x-site-version`, and for one piece of content that only exists after
the change to be served. Only then
does it record the milestone, write the coordination sheet and notify. If the API stops
answering after a merge, it reverts the merge commit at once; if `main` goes red, it merges
nothing else until it is green again. Three labels carry the state: `integrateur:en-cours`,
`integrateur:a-corriger` (a public comment says what to fix; lifted automatically when a new
commit lands), `integrateur:attente-claude-alain` (prices, quotas, registers, legal texts,
infrastructure). What the loop expects from a pull request is in `AGENTS.md`, section "Handing a
pull request to the integrator". The loop merges nothing from Dependabot and publishes no
package.

---

## 7. What a green suite does not prove

The root suite is hermetic: no test reaches the network, the two tracked databases are
opened read-only so a write would throw, and a setup file gives every test file its own
empty stats database. That last part exists because Vitest 4 removed the option that used
to serialise the suite and **ignored it in silence**, after which three consecutive runs
failed on three different files, none reproducible alone.

Three ways a green run can mean nothing:

- **Roughly ninety-five cases are `skipIf`-ed on whether the reference data is actually
  seeded locally.** On an unseeded database whole families vanish, in green. Read the skip
  count, not the colour.
- **The root suite does not cover `mcp/`, `sdks/` or `frontend/`.** Each has its own CI job.
  Running vitest from the repository root while intending to test the site runs the API
  suite instead and reports thousands of passing tests, none of them the site's. Frontend
  tests run **from** `frontend/`.
- **No React component is tested.** The failure class this codebase knows best — a client
  component importing a module that pulls in the database driver — passes typecheck, passes
  lint, passes vitest, and only breaks at build. That is why CI runs `next build` (job
  `frontend-build`) and builds the site's image (job `site-image`) on every pull request.

---

## 8. Traps already paid for

**Server/client boundary (Next.js).** Never `Intl`, `toLocaleString` or
`toLocaleDateString` in a client component: WebKit formats differently from Node and
Chromium, React throws a hydration mismatch **in Safari only**, and its recovery re-renders
the root element and wipes the class the inline script had set — killing every rule keyed
on it. Format through strings (`frontend/lib/format-grouped.ts`), and for Swiss time
through `frontend/lib/crm/zurich.ts`, which writes the daylight-saving rule out by hand
for exactly this reason. Check in WebKit, not only in Chrome.

**`dynamicParams`.** Setting it to `false` on the locale layout cascades onto every
dynamic segment beneath it, and once made the entire long tail of register pages answer
404 in production while the sitemap listed them all. It is now explicitly `true`, with the
reason written next to it.

**Every stored timestamp is UTC.** The API records in UTC, the mail sync files the UTC
date, scheduled sends carry the UTC minute. Displayed raw to a Swiss reader, a scheduled
departure looks late, and a late automatic send looks like an outage. Store UTC, display
Swiss.

**Two timestamp formats coexist** in the writable database — SQLite's default with a space,
and full ISO from application inserts. Comparing one to the other silently matches nothing,
and a naive conversion produces an invalid date and a 500 in production with green local
tests.

**A WAL database never copies alone.** Reading only the `.db` gives the state of the last
checkpoint: valid, coherent, and stale, with no error. Copy all three files or query in
place.

**Parallel sessions share this repository.** Fetch before every push — except when local
`main` carries a merge commit, where `git pull --rebase` flattens the merge and reopens
resolved conflicts; use `git fetch` then `git merge --ff-only`. Never check out another
branch in the main working tree; use a worktree. In a worktree, `frontend/node_modules` must be a
**copy** (an APFS clone, `cp -Rc`, costs nothing), never a symlink: `next.config.ts` pins
Turbopack's root on `frontend/`, and `next build` refuses a link that points outside it
(`Symlink [project]/node_modules is invalid, it points out of the filesystem root`). A
symlink at the worktree root for the API's `node_modules` is fine. And `.gitignore` must say `node_modules`
without a trailing slash, or an agent's symlink gets committed and replaces the real
directory at merge time.

**Programs scheduled outside this repository call the admin routes** with the scoped key of
their family (`SCOPED_ADMIN_KEYS`, §2). A pull request that
changes the path, the method, the status code or the shape of the body of an admin route can
break them with every test green; a route one of them starts calling must enter its family's
list.

**The file audit upload is a public door that does heavy work on the API's single thread.**
Never describe on GitHub — pull request, commit, comment, test name — the shape, size or
measurements of a file that is costly to read, and never send a hostile file to production
to prove a fix. In `src/lib/audit-file.ts` a measurement that is not a finite number counts
as a refusal (`within()`). `GET /health` → `event_loop` shows the cost of such work, and
`loop:blocked` alerts after five minutes of freezes of one second or more.

**The site's content security policy is enforced** (`frontend/next.config.ts`, since
11 November 2026). A new script, font, image or browser network call that is not in it is
blocked by the browser, and nothing shows on the server: check a page that adds a source in
a real browser.

**After a failed opening of `stats.sqlite`, the migration is replayed in a request.** The
whole migration runs in one transaction; when it fails, the next call that opens the
database replays it, inside the request that makes that call, at most once per 30 seconds
(`STATS_REOPEN_RETRY_MS`, `src/lib/db.ts`). The copy of the paid state written before a
schema change (`src/lib/pre-migration-copy.ts`) has exactly the tables of
`PAID_STATE_TABLES`, the list the encrypted nightly backup exports.

**A comment is a public surface.** Reasoning stays, quantity goes. This class has been
purged repeatedly and comes back through test fixtures and through directories the previous
sweep did not look at. A commit message cannot be rewritten once pushed, and the message
that *repairs* such a leak must not describe what it removed.

**Railway can miss a push.** It normally creates its deployment within a second of the push
to `main`, without waiting for CI. On 28.09.2026 it created none for a merge whose checks were
all green: the site went live, the API kept serving the previous commit, and `preuves`
reported `redemarrage_observe: false` with an uptime older than the push. At the time `railway.toml` had
no watch patterns, so this was a lost trigger, not a filter. Do not `railway redeploy` (it
replays the *previous* deployment: the uptime resets, the code stays old) and do not
`railway up` (a second delivery circuit from the local tree). Push the next commit to `main`
(a handover note is enough), then rerun `preuves` on that commit.

---

## 9. Work in flight

**The key tier data layer landed on 15 September (lot 2 of the no-e-mail key programme).**
`api_keys` now carries `tier` (`anonymous | email | claimed | paid`, default `email`, which is true
for every key born before the column), `claimed_at` and `claim_method` (the date and the door of a
PROOF — a verified 6-digit code or a qualifying payment — never set retroactively, because nobody can
know after the fact which historical key actually proved its mailbox), `email_norm` (the form on
which "one person, one free key" is measured: `+tag` dropped everywhere, dots dropped on gmail only),
`origin_prefix` (the lineage that survives `/rotate`) and `shield_episode`. Two append-only journals
the caller cannot erase: `key_claims` and `key_settlements`. Read
`src/lib/api-keys.ts` before touching any of it; four rules distilled from it:

1. **`generateApiKey` is the only place a free key is minted, and it writes its own
   `key_creations` row inside the same transaction.** Do not add a second `recordKeyCreation`
   call in a handler: the creation breaker counts those rows, and a doubled row arms it at half
   the real volume. Paid rails (`generateCreditKey`, `generateStripeKey`, `generateOemKey`) write
   none: a burst of purchases is not abuse.
2. **Rotation does NOT copy the birth row** — it carries `origin_prefix` instead, and moves
   `key_settlements` along with `api_usage`. A copy per `/rotate` (a public route with no cap)
   would let anyone arm the breaker at will; a settlement left behind would let a rotated key
   buy the promotion again.
3. **Every write that targets a key goes by `key_hash`, never by `key_prefix`.** The prefix had
   no uniqueness in the inherited database (a guarded unique index now exists, and the mint
   redraws on collision), and an `UPDATE` without `LIMIT` on a non-unique column promotes every
   row of that prefix.
4. **A migration block that backfills from later columns is placed after them.** The tier block
   sits after the `x402_payment_ref` migration on purpose: placed inside the earlier `keyCols`
   block it would throw `no such column` on a fresh database and the API would not boot.
   `src/lib/db-schema.test.ts` opens a fresh database, an April-shaped one and one with duplicate
   prefixes, and is the only test that catches a misplaced block.

The backup format moved to 2 with a READABLE range `[1, 2]`: bumping without a range would have
made every dump taken before this day unrestorable, on a database that has no other backup; not
bumping would have made a truncated dump indistinguishable from an old one. Restore order matters:
start the service once so the migration runs, then restore.

**The keyless trial moved into the database on 15 September (lot 4).** `trial_ledger` (one row per
UTC day and per source bucket) and `trial_daily` (the aggregate the breaker will calibrate on) replace
the in-memory counter that a redeploy used to reset. The bucket is `hashIp(normalizeIpForGuard(ip))`
— IPv6 collapsed to its /64 first, so one subscriber is one bucket, computed once in
`src/lib/ledger-bucket.ts` for both doors (REST and MCP). The allowance is `REST_TRIAL_DAILY_LIMIT`
(25) in `src/lib/trial.ts`; every published figure derives from it and
`src/lib/trial-figures-static.test.ts` caps the lines that still spell a number. What to know:
`countDailyUnits` short-circuits in memory once a bucket is over the limit (no write per refused
call), falls back to memory with `degraded: true` when the database refuses, and the hourly tick in
`src/index.ts` snapshots yesterday, sweeps the ledger and reviews its volume — in that order.
`effectiveTrialLimit()` in `src/middleware/anonymous-trial.ts` is the single hook for a stricter
limit under alert; it is deliberately not wired until the daily peak has been measured
(`GET /v1/admin/trial?days=14`, `peak_hour_buckets`). Proof of the port: a keyless call that answers
402 keeps answering 402 across a redeploy.

**Since 24 September the REST trial is counted by the WEEK** (Claude-Alain's decision: 25 a
day was too much). `REST_TRIAL_WEEKLY_LIMIT` (25) per source and per ISO week in UTC, reset on
Monday 00:00 UTC for everyone at once. The decision reads a table of its own, `trial_weekly`
(`week` = the Monday as `YYYY-MM-DD`, `bucket`, `units`), through `countWeeklyTrialUnits`,
which writes the `rest:<h>` row of the day in the same transaction. Why not sum the daily rows
since Monday: `snapshotTrialDay(yesterday)` runs every hour and only abstains on an EMPTY day,
so REST rows kept for a week would have made the tick after the first one overwrite
`mcp_buckets`, `init_buckets` and `rest_attempts_uncounted` with zeros every day; and a sum per
source on a `(day, bucket)` key scans the whole week. So `trial_ledger`, `trial_daily` and the
MCP daily ceilings behave exactly as before; `rest_over_limit` now reads "sources that spent
the whole week in one day". The `trial` block says `calls_used_this_week`,
`calls_left_this_week`, `weekly_limit`, `resets` and `resets_at`; the daily names were removed
(no published package read them). `X-Trial-Reset` is the ISO instant, `X-Trial-Period: week`.

**The same evening, the keyless MCP access moved to the week as well** (Claude-Alain's
decision). `MCP_WEEKLY_LIMIT` in `src/lib/mcp-limits.ts` (25; renamed from `MCP_DAILY_LIMIT` so
that no forgotten use keeps compiling under a daily name) is spent per source and per ISO week
in UTC through the same `trial_weekly` table, in a bucket of its own: the bare hash `<h>`,
beside the trial's `rest:<h>`. The two allowances never share. What stays REST-only filters on
the `rest:` prefix (`rest_attempts_uncounted`, the admin week total, which now shows
`mcp_this_week` beside it). The daily rows are still written for `trial_daily`; only the
ceiling on MCP session openings (`init:<h>`, `MCP_SESSIONS_PER_IP_DAY`) stays daily, because it
bounds container memory rather than a free offer. Since 8 October 2026 it counts only the
openings without a valid key: a session opened with a valid key is neither counted on the address
nor refused (the Claude connectors all leave from Anthropic's addresses, so a client with a key was
refused because of everybody else). The memory bound moves to the key instead: at most
`MCP_LIVE_SESSIONS_PER_KEY` live sessions per key in the store, the least recently used session of
that same key closed first (`owner` in `createMcpSessionStore`, the key hash as an eviction label,
never for billing). An unknown, revoked or absent key keeps the per-address path. `GET /v1` serves `mcp_weekly_limit` and
`mcp_period`; `GET /mcp` adds `mcp_resets` and `mcp_resets_at`. The npm package
`ibanforge-mcp` writes none of these figures, nor their period: a published package stays
frozen until its next release, so its README and the instructions it serves point to
`rate-limits.yml` and `GET /v1`, and `mcp/src/published-text.test.ts` refuses a quota figure or
period in anything it serves.

**The cohort radar sees anonymous keys since 15 September (lot 6), in report mode.** A second pass
in `src/lib/cohort-radar-server.ts` loads anonymous and claimed keys with its OWN query (the e-mail
loader's `no_recredit = 0` and `monthly_limit IS NULL` clauses are false by construction for an
anonymous key — copying it would silently scan nothing), finds the global burst first
(`findBurst`: the longest uninterrupted run, never the first trigger), then groups by anchor
(User-Agent, or network when the UA is empty) within that burst only. It cuts nothing on its own:
`IBANFORGE_REVOCATION_ENABLED` is absent in production; `CLAIM_REPAIR_LANDED` in
`src/lib/tiers.ts` is `true` since the same day (lot 6b): `/v1/keys/claim` recognises a key cut for
a burst (`findBurstRevokedKey`, the one inactive key it accepts) and a successful claim restores it
and raises it in one transaction (`restoreBurstRevocation`) — so switching the flag on is the only
step left before automatic cuts, and it is a decision, not a deploy. Three rules
to keep: a cohort seen from fewer than `BREAKER_MIN_DISTINCT_SOURCES` (5) networks is never cut
automatically, so a single-IP farm — which is also what a corporate NAT looks like — is reported
and cut by hand (`POST /v1/admin/cohorts/cut`); a cut key answers 402 `key_revoked_burst` through the
x402 rail, never a bare 403, with the claim route named first; and every cut writes its previous
balance to `key_revocations` in the same transaction (`GET /v1/admin/key-revocations`, hash never
served). The breaker (lot 5) arms the radar through three bare `kv_state` strings —
`creation_breaker:armed`, `creation_breaker:armed_at`, `creation_breaker:episode_id` — plus
`cohort_scan_due`; it imports `BREAKER_MIN_DISTINCT_SOURCES` and `BREAKER_WINDOW_MINUTES` from
`src/lib/cohort-radar.ts` rather than redeclaring them. The backup format is 3 (readable `[1, 2, 3]`)
so that a dump taken before the journal existed stays distinguishable from a truncated one.

**The trial is measured per key lineage since 15 September (lot M).** `api_keys.lineage_hash` is the
`key_hash` of the key that was born; `rotateApiKey` copies it, so a lineage survives rotation, and
`lineage_facts` keeps ONE row per lineage with every "first" written once (`COALESCE`, so replaying a
fact changes nothing): first business 2xx and its canonical route, first call outside the demo panel,
second-week return, settlements, the paid key linked to the same holder when the match is
unambiguous. The recorder runs in the tracking middleware of `src/app.ts` after `recordRequest`, only
when a key was presented, only for the billable families (`isBillableCall`, matched on the
normalised route, never on a textual prefix), and costs one write per lineage, per context and per
UTC day; it never throws. The context comes from the request header `X-IBANforge-Context` (`demo`
from the site's first-call panel, anything else is `unknown` — never inferred as "production"); the
header is in the CORS allow-list, and removing it there silently breaks the panel at preflight.
`GET /v1/admin/funnel?since=YYYY-MM-DD&days=28` serves the six indicators of the measurement contract
with denominators restricted to lineages that have the required hindsight (`pending` otherwise) and
`null` instead of a percentage when the denominator is empty. Three limits are printed in the
response itself: MCP tool calls are not activations (they land under `/mcp`, outside the billable
families), `paid_key_delivered` is almost always 1 by construction, and rows reconstituted at
migration are flagged `backfilled = 1` and excluded from every denominator. The migration reads
`request_log` once, at the first boot after the deploy, under its own try/catch. Backup format 4.

**The whole first wave shipped on 15 September, then went through the adversarial review the
programme brief required (four lenses, one reflection-tier agent each).** What the review changed the
same day, and why it matters to whoever touches these modules next:

- **Verification codes are budgeted per (recipient, network) and per recipient domain**
  (`challengeSendAllowed` in `src/lib/key-creation-guard.ts`). Counted per recipient alone, the
  anti-mail-bombing cap was the weapon: three codes posted by a stranger to a victim's address locked
  that address out of any code for a day. The per-domain cap (public mailbox providers exempt) is
  also what bounds a catch-all domain: a farm that spends a domain name used to get the six-digit
  proof of mailbox for free and without limit, and that proof exempts a key from the breaker's shield,
  from both radar passes and from any cut. That yield existed before the programme; the review made
  it visible, the domain cap bounds it, and the two remaining levers (a global hourly cap on claims,
  a smaller per-network cap on anonymous creations) are decisions, not code.
- **The manual cut honours the diversity guard unless `force: true` is in the body**
  (`cutCohortNow`). The report and the alert invite the operator to paste an anchor into
  `POST /v1/admin/cohorts/cut`, and the anchor they paste is sometimes the one the automatic pass had
  just spared (`below_source_floor`): a lone newcomer under a generic User-Agent, or a whole corporate
  NAT. Cutting is now a written decision, never an omission.
- **The e-mail pass of the cohort radar loads on `tier = 'email'`, not on quota columns.** Its
  historical `no_recredit = 0 AND monthly_limit IS NULL` described "an ordinary free key" only as long
  as nothing else wrote those columns; the breaker's shield does, and the lift writes an explicit 200,
  so every key that had been through an alert left both passes for good, silently.
- **A long burst window (60 keys in 6 hours)** in `ANON_BURST_WINDOWS`: a farm that spaces one
  creation every three minutes never formed a 30-second burst and left the anonymous pass before any
  grouping, whatever its User-Agent.
- **`key_creations` is in the backup (format 6).** Without it a restored volume made every restored
  key invisible to the breaker and the radar, hence irrevocable: the one place where the single birth
  row invariant was silently undone.
- **The lineage measurement counts consecutive write failures and `lineage:blind` says so**; a
  database refusing writes used to produce a funnel full of zeros that nothing could tell from
  "nobody activates". `closeAll()` also resets the lineage day cache.
- The consent atoms no longer describe the second-wave rails (an MCP approval tool, a card checkout
  on the API) as existing: they say "planned, not available yet" and point at what exists (packs by
  card on the pricing page, in USDC through the API). An agent that reads a route which answers 404
  learns that the documentation lies.

What the review confirmed and left alone: a key already in service never falls to the radar (only a
key born inside the burst window can), rotation carries everything, a settlement is counted once, a
manual cut on a single-network cohort is possible only with `force`, and the breaker cannot be armed
"permanently" without renewing dozens of fresh networks a day — its bound and its automatic lift are
the right answers there.

**Dashboard numbers now render identically on both sides (#182, 11 September).** Five client
components — `status-by-path-table`, `live-health-strip`, `usage-chart`, `stacked-bar-chart` and
the CRM `freshness-badge` — used `toLocaleString`, `toLocaleDateString` or `Intl.DateTimeFormat`.
Node and WebKit ship different ICU data, so the server wrote `121 773` (narrow no-break space)
where Safari wrote `121'773`, and React reported a hydration mismatch (#418) on every dashboard
page, in French and German only. They now go through `frontend/lib/format-grouped.ts`,
`frontend/lib/crm/format.ts` and `frontend/lib/crm/zurich.ts`, which are pure and locale-explicit.
`frontend/lib/dashboard/number-rendering.test.ts` locks it: it stubs the native formatter to
return two *different* strings and asserts the rendered HTML is byte-identical, and it fails the
badge if `Intl.DateTimeFormat` is constructed at all. **The rule this encodes: a client component
never calls a native locale formatter.** Verified on the served site — the served dashboard
JavaScript contains zero `toLocale*` calls, against nine before.

**Observed business responses and returning days (#183, 11 September).** `src/lib/service-usage.ts`
adds a `service_usage` block, version 1, to the existing private route `/v1/admin/activation`.
No new endpoint, no new collection, no migration, no browser identifier. Read it before quoting
any of its three numbers:

- **The unit is an account that can be attributed, not a person, not a sale, not a visitor.** An
  account is a normalised e-mail gathering its retained keys, including keys deactivated by a
  rotation. A key prefix claimed by more than one account is dropped *before* internal and generic
  accounts are excluded, so a key shared between an internal and an external account is never
  credited to the external one.
- **A business response is a 2xx on a billable route**, reusing `buildBillableFilter` and excluding
  literal OpenAPI path parameters. A negative IBAN verdict returned with HTTP 200 counts: the
  measure is "the service answered", not "the answer was yes".
- **`first_observed_accounts` means the first business response still present in the retained
  traces**, not the first ever. A purge moves that date. Say "first observed", never "new".
- **`returning_accounts` is at least two distinct UTC days inside the window**, unioned across the
  account's keys. **Two dates are not a D+7 retention figure**, and the two subsets overlap — never
  add them together.
- The frontend guard `frontend/lib/dashboard/service-usage.ts` recomputes the expected window from
  `observed_until` and `period_days` and refuses the whole reading on any mismatch. **An older or
  incoherent API renders "unavailable", never three zeros.** Keep that property: a zero that is
  really an outage is the failure mode this card exists to avoid.
- Calls with no attributable key, generic accounts and the hosted MCP are out of scope, and no
  visit → account → purchase link is delivered by this lot.

Measured on the served API, not locally: 162–235 ms per read on both windows, twelve concurrent
reads all successful, and no failure under the full parallel load a dashboard render produces.

✅ **The dashboard's private blocks used to vanish together, and the cause was our own rate
limiter.** One dashboard render fires about fifteen private reads. Three renders inside the same
minute crossed the 100-requests-per-minute-per-IP ceiling, and every call after that came back
429, so all `ADMIN_SECRET`-fed blocks turned to "unavailable" at once. **The API's own logs showed
nothing**: that 429 leaves `rateLimitMiddleware` before any route can write to `request_log`, so
`/v1/admin/activation` showed zero 5xx, a 4 ms average and a motionless 401 counter while the
screen was visibly broken. Half a day was spent looking on the wrong side of the wire.

Fixed on 11 September: an authenticated private read is exempt from the per-IP limiter, because
rate-limiting a call that already carries its secret protects nothing — a caller without the
secret is stopped by the 401. **The exemption is conditioned on a VALID secret, never on the path
alone**, so an unauthenticated or wrong-secret caller is limited exactly as before and the
brute-force protection is intact. Verified on the served site: 18 consecutive renders, zero
degraded, against 4 in 15 before.

Two things were repaired along the way and are worth knowing:

- `ADMIN_SECRET` and `STATS_TOKEN` on the site host each carried a trailing newline that the API
  host did not have (43 vs 42 characters, 65 vs 64). Both are now byte-identical to the API's.
  This was **not** the cause of the outage above, but a header value with a newline is a latent
  trap, and the two values had silently diverged.
- Do not read a one-off "unavailable" card as a defect of the measure behind it. The fallback was
  checked on the served site and is correct: the title, the sentence saying no zero is inferred,
  and not a single digit.


**The report purchase path, hardened on 10 September (#180).** Worth reading before touching
`src/lib/audit-jobs.ts`, `src/routes/audit.ts` or the Stripe webhook, because several of its
guarantees are easy to undo by accident:

- **One Checkout reservation per report.** Creation carries a stable idempotency key derived from
  the report id, so a retry after a network cut reuses the same session instead of opening a
  second one. Before this, a second session could leave the first payer unable to download what
  they had paid for.
- **The first genuinely paid session is fixed atomically with the sale**, and the sale row
  outlives the report file. A different session paying afterwards is an *incident*, reported as
  such: no second delivery is performed and no refund is claimed. The confirmation e-mail links
  the session that actually paid, not the one carried by the event.
- **One receipt per payment**, keyed by a hash of the session id, so a retried webhook does not
  send a second message and does not silence the next incident.
- **Card only, and a Checkout that expires five minutes before the report does.** A first
  creation is refused when less than thirty minutes remain. The two-hour unpaid and twenty-four
  hour paid retention windows are unchanged. Enabling a deferred payment method here would sell
  access to a file that will be gone before the money arrives.
- **Notifications are sent after the local receipt, with no outbox.** A cut just after that
  receipt can lose the message: never promise guaranteed e-mail delivery.
- The audit statistics now sum the **amounts actually recorded** in Swiss francs, keep a known
  zero distinct from an unknown amount, and count foreign-currency payments out separately. They
  are not a revenue ledger and do not reconstruct history.
- The migration that carries this is additive: the column is in the create statement and added by
  a guarded `ALTER TABLE`. An older build ignores it — but rolling back must not restore the old
  behaviour of one new session per click.

**Sales indicators, 10 September (#181).** A private route, `GET /v1/admin/pack-sales`, sums the
payment amounts actually retained on credit keys, grouped by payment reference, excluding granted
and internal keys — a key rotation is no longer a sale. It reads key metadata only: no wallet, no
chain call. The dashboard tile and its detail share one read and one formatter, so they cannot
disagree, and the figure does not depend on the wallet card being reachable. The frontend guard
refuses a payload from an older API — wrong version, wrong scope, or counts that do not add up —
and the page then says the amount is unavailable rather than showing a catalogue total.
**This number is neither profit nor a complete ledger**: it excludes subscription renewals, file
audits, refunds, fees and costs, and the copy on the page says so.

**A pre-existing hydration bug, measured on 10 September.** The operator dashboard raises React
error #418 in French and German, never in English, because some numbers are grouped one way by
the server and another way by the browser. It reproduces on the deployment *before* that day's
work as well, so it is older than any of it. This is the failure class this codebase knows best;
the fix is to route those numbers through `frontend/lib/format-grouped.ts`, as the wallet card now
does.

**Landed on 10 September, after this file was written.** Two branches prepared by a second
agent were reviewed, merged and published: the address timetables and the API comparison in
three languages (#178), and the subscription link that a key rotation used to drop (#177).
Both are on `main`, the API runs the merged commit and both domains serve the new site. The
comparison had been claiming that Java and .NET have no SDK, which stopped being true; the
timetable pages still announced an EPC deadline the EPC has since postponed. Neither change
touches prices, quotas or the signup path.

**A ninth register (Greece), taken up again from `main` on 7 October 2026.** Written
permission for reuse "in its API responses" was granted on 8 September under two conditions:
an exact credit line, and an Important Note reproduced in full on every response carrying
that data. The first attempt (local branches `registre-gr-*`, 9 September, never pushed)
treated the country as an *authoritative* register and wrote the codes into the public
database, an export and one static page per code: both wrong, the first because the file
lists credit institutions only, the second because the permission covers API responses, the
scope of the ABBL letter that led to the private Luxembourg file. Those branches are not to
be revived. The register now follows the Luxembourg model: a private file named by
`GR_REGISTER_PATH` (`src/lib/gr-register.ts`, `scripts/seed-gr-register.ts`), a partial
path in `enrich.ts` (a hit names the holder, a miss falls through to the composite map),
the credit and the full note in `bank_code_check.register`. Dormant until the main session
places the file and the variable in production.

**Estonia, Montenegro and Serbia, from their authorities (8 and 10 October 2026).** Three partial registers on
the Greek model: private files named by `EE_REGISTER_PATH`, `ME_REGISTER_PATH` and `RS_REGISTER_PATH`
(`src/lib/ee-register.ts`, `me-register.ts`, `rs-register.ts`, `scripts/seed-ee-register.ts`,
`seed-me-register.ts`, `seed-rs-register.ts`), never `data/bic.sqlite` and never a file of the repository. The
letters asked to reuse these codes "in our API responses, one entry per request"; the permissions received on
5 October (Finantsinspektsioon), 7 October (Central Bank of Montenegro) and 9 October (National Bank of Serbia)
say yes to that use, and publishing the tables was not requested. A hit is `verified` / `confirmed` /
`authoritative: false` with the source and dates in `bank_code_check.register`; a miss keeps its previous
answer; without the variables nothing changes. The Estonian BIC is Eesti Pangaliit's, joined by us
(`curated_map`); the Montenegrin and Serbian BICs are the central banks' (`national_register`). The Serbian list
is a PDF read with `pdftotext` (poppler); its company registration number stays in the private file and is
never served. Putting the files and the variables in production, and proving `EE382200221020145685`,
`ME25510000012345678920` and `RS35160000012345678956` online, is the main session's step; nothing re-reads the
pages automatically (`--check` does it by hand). Details, dates and the codes left out on purpose:
`docs/data-sources.md`, sections of 8 and 10 October 2026.

**Précision reçue le 14 septembre 2026.** La HBA confirme que HEBIC ne couvre pas les
établissements de paiement et de monnaie électronique émettant des IBAN grecs ; elle renvoie
à la Bank of Greece pour leurs codes. Le traitement partiel reste donc obligatoire avant
intégration. Elle confirme aussi qu'aucune date exacte de publication n'est fournie : citer
l'édition et la date de consultation séparément, sans inventer de date. Les conditions
actualisées, ainsi que les réponses de la NBS, de Betaalvereniging Nederland et d'AusPayNet,
sont consignées dans `docs/data-sources.md`. Cette mise à jour ne modifie aucun registre.

**Moving the site off Vercel: done on 27 October 2026** (§6). On 10 September a standalone
`next start` server built from the migration branch answered the unprefixed English routes
with a redirect to their own address; read on 11 November 2026, the served site answers
`/compare` and `/docs/structured-addresses` with 200. Still: do not delete the SEO redirects
on a hunch, because locale detection means an unprefixed URL legitimately serves a different
language depending on the browser.

**The keyless trial is twenty-five calls a week since 24 September, with no e-mail and no
key** (twenty-five a day from 15 September, lot 4 of the "key without e-mail" chantier). The constant is used
properly inside `src/`; the surfaces that still write the number by hand are counted by
`src/lib/trial-figures-static.test.ts`, whose cap only goes down. The README and the
onboarding page were the last two to say ten (fixed 16 September).

**Versions 1.6.0 and 1.7.0 were both released on 15 September 2026.** 1.6.0 carried PR 197
(the MCP output schemas now match what the enrichment serves, so the official client stops
rejecting valid answers; the npm package bounds its requests and no longer expands a refused
batch; both SDKs create a key without an address; the two audit tools of the npm package ship
with it). 1.7.0 carried the **device grant** (RFC 8628): `src/lib/device-grant.ts` holds the
whole quota guard, `src/routes/device-grant.ts` the five routes, `frontend/app/[locale]/device/`
the approval page, and the two tools `request_api_key` / `poll_api_key` live on the three MCP
surfaces (the remote one calls the module directly with a mutable per-session call context and
binds the remembered `device_code` to the network fingerprint that opened it; the npm package
and the stdio server of this repository relay over HTTPS). Two things to know before touching
it: the per-network daily budget is **shared in both directions** with `POST /v1/keys/generate`
(a pending request is a promised key, and `generate` reads the same sum), and `device_codes`
must never enter the backup (it holds the key in clear until the single collection). The
adversarial review of the lot found no blocker; its seven findings were fixed the same evening
(revocation with `deactivated_at`, the race between two approval tabs, the 404 delays counted
in `pollsInFlight`, a token issued without a row, the extension capped at two lifetimes, the
`device:polls` probe, the 429 in the contract). Spec: `docs/internal/…/spec-04-device-grant-mcp.md`
(internal); what is still an extension is listed there (§2.8 session cap and max-fair eviction,
the farm replay).

**The measurement now follows agent identities** (same evening, after the device grant).
`lineage_facts` gained `first_success_client` and `last_success_client`, a client family taken
from a closed list (`src/lib/lineage-clients.ts`, derived from the User-Agent prefixes the SDKs
and the npm package actually send; the User-Agent itself is never stored). Two daily aggregate
tables, `device_grant_daily` and `mcp_remote_daily` (`src/lib/agent-entry-daily.ts`), are
incremented by the routes and the purge at the moment a decision is taken, because
`device_codes` is purged after 24 hours and the remote MCP surface logs no tool name — they
are the only durable trace of the device rail and of the keyless MCP top of funnel, which is
why they entered the backup (format 7) while `trial_daily`, recomputable from its ledger, did
not. `GET /v1/admin/funnel` keeps every key it had and adds `by_birth_source` (capped at
twelve named doors plus `(other)`), `by_first_client` (ten buckets that partition the cohort,
including `(unknown)` for lineages activated before the family was recorded and `(none)` for
lineages never activated) and a `device` block (counters, the chain from opened to delivered to
born lineages, the three indicators, and `mcp_remote` with its note: calls without identity,
never counted as activations). Since 23 December 2026 it also adds `first_result_24h_split`: the same
cohort in two halves, keys born from a direct API call (where the crawlers that try every route land)
and every other door. Read the two side by side; a person can arrive through either. One dead attribution path was found and repaired on the way:
a key born from a verified e-mail code never went through `claimKey`, so its lineage never got
`claim_method` and a card purchase could not be linked to it; `recordLineageBirth` now reads
both fields from `api_keys`. On the first production read `device_grant_daily` starts empty
while device lineages already exist, so the `chain` ratios come back `null` and
`not_yet_measurable` rather than zero.

**Agents launched in a worktree may start behind the announced revision.** Observed on
15 September: a worktree created for a reviewer opened at the base commit, not at the head the
brief named. Every brief now asks the agent to check `git rev-parse HEAD` first and to move to
the named revision itself. A heredoc that is not quoted (`<<EOF` instead of `<<'EOF'`) executes
the backticks of the brief it writes; quote it and substitute variables with `sed` afterwards.

**The UK firm lookup answers 503** (`not_configured`) until two environment variables are
set. It was built blind, with a one-day cache and no stale grace because the described
usage promises exactly that, plus a test that fails if any CRM module imports the client.

**Full audit of 16 September 2026.** Five read-only audits (security, data and registers,
product and revenue, code and delivery, production operations) live in
`docs/internal/audit-2026-09-16/` with an HTML report beside the roadmap. What they changed the
same day: the daily backup of the paid state on the VPS had refused the new export format since
that morning (fixed and re-run), the ops feed cursor is now AES-encrypted instead of XOR-masked
(consecutive cursors carried the throughput), the key-delivery alert closes itself again after a
delivered key, the bazaar extension carries the `schema` the x402 core requires, the UK firm
route leaves the OpenAPI contract while the FCA credential is absent, `localhost` is no longer an
accepted CORS origin in production, the forget-customer script covers every table that stores an
address (guarded by a discovery test, like the admin routes now are), `next build` and the IBAN
registry drift run in CI, and `main` refuses force-pushes and deletion. What still waits for a
decision is listed in the report.

**The decisions of that same evening, and their mechanics.** The entry credit pack costs $4
(a new Stripe Payment Link with the same `bundle: 1k` metadata; the $5 link is deactivated), and
the creditor file audit is sold in US dollars: the API fields `price_chf` became `price` plus
`currency`, the two audit tables gained a `currency` column by migration (`CHF` for the rows of
before, `USD` since), and the admin statistics count dollars and francs separately, never
added. Pro subscribers have a Stripe customer portal (login page, cancellation at period end),
cited in §3 of the Terms (version 1.5). Finland moved from `NATIONAL_REGISTERS` to
`NON_EXHAUSTIVE_REGISTERS`: its list is a hand transcription that nothing refreshes, so a miss
falls through to the composite answer instead of a denial; it goes back up once the list is
re-read. Four permission letters left for the Austrian, Belgian and Finnish registers and for
EBA CLEARING (`docs/data-sources.md`, section of 16/09). And the backup is finally tested:
`npm run backup:restore-test <paid-state.json>` replays a dump on a throwaway database and
compares what came back to what the file announces; a launchd job on the operator's Mac runs
it on the first of each month and reports on Telegram.

**Le bulletin du lundi, première étape (28 septembre 2026, PR 288).** `GET /v1/admin/bulletin?week=`
(secret d'administration, jamais en cache) et la page `/dashboard/bulletin` relisent en lecture
seule ce qui tourne déjà, bloc par bloc, chacun avec sa source : la ligne de la semaine du
tableau des portes, les PR fusionnées dans `main` (API publique de GitHub, jeton facultatif
`GITHUB_TOKEN` du radar des forums, cache d'une heure), les battements et les alertes
d'`ops-alert`, l'âge des sources de l'annuaire, les BIC introuvables (lus dans `operations` :
`request_log` ne garde pas le code cherché) et le radar des forums. Un bloc illisible dit
« non lu », jamais zéro. **Piège :** plusieurs clés d'`ops-alert` ne se referment jamais, faute
d'`opsOk` (`x402:facilitator`, `stripe:refund:<achat>` et les autres clés par achat ou par
session) ; le bulletin range à part celles qu'aucun échec n'a réécrites depuis 7 jours
(`ALERT_STALE_DAYS`), sinon sa pastille resterait rouge à vie, et il les affiche sans leur
identifiant (`alertName`). Suite prévue dans la passation privée : historique des alertes
(`ops_alert_log`), propositions et réponses, dépôt des veilles, puis le message Telegram du lundi
réduit à une ligne et au lien.

---

## 10. Known debts, by weight

**Heavy.** `main` requires no pull request while a push deploys production (§6) · no
component tests over the largest client-side surface · the missing verbatim attribution
of section 5 · two authoritative registers with uninstructed licences.

**Medium.** A key rotated *before* 10 September carries no subscription link, because the
rotation used to drop it: `deactivateBySubscription` cannot find such a key, so a cancellation
leaves it working. The fix protects every rotation from now on and deliberately repairs
nothing retroactively. How many keys are in that state cannot be read from this repository,
and the repair — matching old keys back to their subscription — is a decision with money on
both sides, not a cleanup to run quietly · the npm release path does not do what the
documentation says · the release
workflow can go green while publishing nothing · `src/routes/api-keys.ts` and
`src/lib/stats.ts` each mix two trades in one very large file, which is exactly how two
agents collide · the free-tier quota is retyped in three files · the writable database's
real schema lives in code while `src/db/schema.sql` still carries a dead four-table version
of it · the site's server side (the deployment script behind the forced command, the entry
gate, the site's environment) lives outside this repository, so the site cannot be stood up
from a clone alone · several Dependabot pull requests sit green and unmerged, and
the frontend limit has been hit before, which silently stops security updates too.

**Light but worth a line.** The comparison page states a competitor's Standard plan as 60 000
requests **per month** for $99. Re-read on 10 September, that vendor's own API page reads
"$99/month (billed annually)" and "60 000 requests / year" — the same price over a period twelve
times longer. The figure predates the September rewrite, which only reformulated the line around
it, and a single automated read of a page driven by a monthly/annual toggle and a volume slider
is not enough to overwrite a claim about a named third party. Check it by eye with the toggle set
to monthly, then correct or confirm — the page invites corrections in writing, so leaving it
wrong costs more than the fix · four versions were published without a git tag, which makes the
release notes of their successors wrong · one SDK is on the artifact repository but absent
from its public search index · a handful of orphaned frontend components and one dead
module that still carries a hostname · two independent implementations of "the Swiss day"
coexist.

**Watched by hand: SheetJS (`xlsx`).** The audit route parses uploaded spreadsheets with
it, and it does not come from the npm registry: SheetJS stopped publishing there at 0.18.5,
a version with known advisories. Its version is held at the root, in two places that move
together: `package.json` (the tarball URL on `cdn.sheetjs.com`, the version in the file
name) and `package-lock.json` (the same URL and its `integrity` hash). Dependabot will never
open a pull request for a new SheetJS release. Security alerts do reach it: the dependency
graph lists it as `pkg:npm/xlsx` at the locked version, and the advisories filed against
the npm `xlsx` package were matched and closed when it moved to the CDN tarball; a problem
SheetJS announces only on its own tracker would not. So watch
`https://git.sheetjs.com/sheetjs/sheetjs/tags.rss` (the version list is
`https://cdn.sheetjs.com/xlsx.lst`); to move, change the URL in `package.json`, run
`npm install` at the root so the lockfile entry follows, then `npm run check`, whose
audit-file tests build real workbooks with it.

Security posture, for context: an internal adversarial review in September found no
critical issue; four low-weight items are dated and tracked in `docs/internal/`. Do not
publish an open finding — describe the class, never the payload.

---

## 11. Where to start

1. `AGENTS.md` — the rules. It wins over this document.
2. `src/lib/enrich.ts`, the two register maps and the docstring above them — section 3.
3. `docs/data-sources.md` — before touching any register.
4. `RELEASING.md` — before touching any version number.
5. Sections 8 and 9 here, so you neither repeat a paid-for mistake nor restart work in
   flight.

Two reflexes to install before the first line of code. Before announcing anything is fixed,
deployed or live, run the command that shows it and paste the output: a successful push is
not proof of deployment, a clean tree is not proof of deletion, and a green CI is not proof
that the production image boots. And before declaring an access missing, try it and quote
the failure.


## 12. Espace de travail CRM — refonte du 15 septembre 2026

La navigation protégée utilise une barre latérale à partir de 1 100 px et une barre basse
sur téléphone. Les styles et les couleurs de travail restent limités au layout du dashboard.
La vue d’ensemble conserve sa route et accepte `view=today|revenue|growth|service` ; un ancien
lien ouvre `today`. Le paramètre `period=7|30|90` reste attaché au passage entre les vues.
Les conversations à traiter apparaissent avant le résumé des revenus. Les sections détaillées
ne déclenchent leurs lectures que dans la vue qui les utilise. Les alertes de collecte périmée,
les refus de paiement et la distinction entre zéro et donnée indisponible restent visibles.

Contacts propose quatre files permanentes, une recherche et deux filtres explicites. Les
compteurs des files respectent la population et la précision choisies, avant la recherche.
Les actions de ligne passent par un menu visible au toucher ; le balayage caché est retiré.
Les règles de sélection, de gel de l’ordre pendant une lecture, de garde du brouillon et
les routes de mutation restent celles des modules CRM existants. Courrier ouvre la fiche
depuis toute la ligne. Clients sépare recherche, filtrage et tri, et utilise `formatGrouped`
pour garder les nombres identiques entre Node et WebKit.

Recette locale avec données entièrement fictives, sans copie de base ou de secret de production.
Les tests dédiés couvrent les liens vue/période, les compteurs filtrés, les files vides,
l’accès aux actions et le rendu des nombres dans les trois langues. La publication et la
recette finale sur le domaine authentifié restent à l’intégrateur principal. L’ancienne
boucle de redirection anglaise du serveur Next local (section 9) reste hors de ce chantier.

## 13. Accueil : la revue resserrée (couverture, sept chapitres, fin)

Le 28 septembre 2026, Claude-Alain a choisi pour l'accueil la maquette « La revue » (direction D,
l'éditorial : une seule chose géante à la fois, l'ambre sur le détail en cours, le vert et le rouge
aux seuls verdicts). Le soir même, trouvant la page en ligne trop longue et les illustrations de
la lentille redondantes, il a approuvé sa version resserrée (maquette M3) : toute la page en un
numéro court, basculée d'un coup dans les trois langues. `frontend/app/[locale]/page.tsx`
(marque `data-landing="home-v4"`) suit cet ordre : la couverture (et, dès 1 100 px, un sommaire
des sept chapitres), 01 le film (`#mod97`), 02 l'IBAN lu partie par partie (`#anatomy`), 03 un vrai
contrôle sans inscription (`#try`), 04 trois façons en une scène (`#ways`), 05 couverture et
confiance (`#coverage`), 06 tarifs et échéance suisse (`#pricing`), 07 questions (`#faq`, avec son
JSON-LD `FAQPage`), la fin. Chaque chapitre a la même tête (`ChapterHead`, `revue-parts.tsx` :
filet, numéro en creux, surtitre, titre, chapeau) et une seule figure. Plus aucune lentille : le
seul reflet restant est le sol de lumière du film. Tout le style vit dans `components/home/revue.css`
(préfixe `rv-`) ; `home.css`, la lentille (`lens-hero`, `lens-gallery`, `lens.css`, le moteur 3D),
le ruban des intégrations et l'anatomie de septembre sont retirés. `components/lens/` ne garde que
`response.ts` (la lecture d'une réponse du testeur) et `assets.ts` (le sol de lumière du film).

- **Les lignes qui remplissent leur colonne sont mesurées une fois, jamais au chargement.**
  `components/home/revue-cover-fit.ts` porte le titre de couverture (une taille par ligne), le
  titre de la fin (trois lignes au téléphone, deux dès 760 px, une taille par disposition), le
  compteur du fichier de 04 (le plafond du petit audit, groupé comme la langue l'écrit : espace
  fine en français et en allemand, virgule en anglais) et « Commerzbank. » de 04. Toutes les
  largeurs viennent de `frontend/scripts/measure-cover-fit.mjs` (avec `PLAYWRIGHT_MODULE`, contre
  un `next start` local), qui lit la table telle quelle et imprime les entrées entières. Chaque
  entrée garde le texte mesuré (`measured`) ; `revue-cover-fit.test.ts` compare les lignes aux
  messages ET à ce texte, dans les trois langues, et le compteur à `lib/audit-tiers.ts` et à
  `formatGrouped`. Un texte changé sans nouvelle mesure fait échouer la suite. Pendant le
  chargement de la police, une ligne du titre ne passe jamais à la ligne (la police de secours
  est 30 % plus large ; un titre coupé puis refermé à l'arrivée de Bebas faisait sauter tout le
  premier écran) ; seulement si une ligne dépasse encore une fois tout chargé, `CoverTitleGuard`
  (`revue-motion.tsx`) la laisse se couper. La même garde relâche, dans ce seul cas, le titre de
  la fin, les groupes insécables des titres de chapitre, le compteur (qui rétrécit) et les liens ou
  chemins d'API insécables d'un paragraphe qui déborde (`.rv-souple`). Elle lit la mise en page,
  pas l'état des polices : WebKit ne signale pas une police bloquée comme échouée. Contrôle payé le
  28/09 : toutes polices bloquées, fr, en, de, 390 et 1 280 px, deux moteurs, plus aucun texte hors
  de sa colonne ; polices retardées de 2,5 s, décalage de 0 à 0,016 au téléphone (la tête du
  chapitre 01, au ras du premier écran, se rééquilibre à l'arrivée de Bebas), 0,0002 au plus à
  1 280 px.
- **Le film** (`revue-film.tsx`) rejoue les trois réponses réellement rendues par l'API le 26
  septembre 2026 ; il n'appelle pas l'API. Si le verdict ou les libellés de l'API changent, mettre
  à jour `home.film.*` et les clés de `home.demo.*` qu'il lit (`verdictOk`, `tab0` à `tab2`,
  `checksum`, `noteFix`, `noBank`, `pause`, `play`, `caption`). Tout son texte est rendu côté
  serveur, chiffres déjà formatés (règle 8). Il suit maintenant directement la couverture : au
  téléphone, sa scène fait `150cqi` (585 px à 390), mêmes plans, moins de noir.
- **Les moteurs de mouvement ne passent jamais avant la première peinture.** `revue-film-engine.ts`
  et `revue-scenes-engine.ts` (GSAP, la courbe de `revue-ease.ts`) ne se chargent qu'une fois la
  page chargée et le navigateur au repos (`revue-idle.ts`), et jamais sous mouvement réduit. Le
  film les chargeait à son approche, 600 px ; placé juste sous la couverture, il faisait passer
  GSAP avant la plus grande peinture d'un téléphone (Lighthouse, 28/09).
- **La mesure des lignes géantes du film se fait au repos** (`revue-fit.ts`) : trois langues, donc
  une mesure au chargement, sans effet sur la mise en page. Piège payé le 28/09 : sous mouvement
  réduit, `globals.css` donne à chaque propriété une transition de 0,01 ms ; un gabarit de mesure
  restylé après son premier calcul de style rendait encore son ancienne taille (17 px au lieu de
  100). Un gabarit se construit entièrement avant d'entrer dans la page. Et les lettres géantes
  montent en se resserrant (`--rvap`) : une mesure tombée pendant ce resserrement calait le
  verdict trop grand ; `probeLike` retire la part animée de l'espacement qu'il recopie.
- **Une marge posée sur une seule classe ne s'applique pas aux paragraphes du film** : `.rv-d p
  { margin: 0 }` l'emporte sur `.rv-d__…`. L'air sous l'IBAN de « Vérifier la saisie » passe par
  deux classes, `.rv-d .rv-d__saisie`. Pour toucher la marge d'un de ces paragraphes, mesurer la
  valeur calculée avant et après.
- **Une requête de conteneur ne style jamais son propre conteneur.** `.rv-couv`, `.rv-chap` et
  `.rv-fin` sont des conteneurs (`rv`) : ce qui change avec la largeur (marges, gouttières, air
  au-dessus d'un chapitre) se règle sur les éléments intérieurs (`.rv-grille`, d'où
  `.rv-chap__corps` tire son air). Jamais sur `.rv-page`, la racine : le confinement de taille
  ferait de la page le bloc conteneur de tout élément fixe qu'elle contient.
- **03, l'essai** (`revue-essai.tsx`) fait l'appel réel du testeur de la lentille, sans la 3D : le
  relais existant `/api/playground`, seulement sur un geste (un envoi ou un exemple), les quatre
  exemples, une requête périmée ignorée, abandon après 12 s, une saisie qui efface la réponse, rien
  de stocké. Sans JavaScript, ses boutons restent désactivés : un `<noscript>` (`home.lens.hero.noJs`) dit pourquoi
  et renvoie à `api.ibanforge.com/v1/demo`, une vraie réponse lisible par n'importe quel navigateur. Au repos, les trois lignes attendent avec « À vérifier », « À identifier », « À
  rechercher » ; la vraie réponse monte à leur place. `revue-essai-model.ts` la lit par le verdict
  partagé du playground (`lensResponse`, `lib/playground-verdict.ts`) : un format valide ne confirme
  pas une banque, une absence dans une source partielle ne devient jamais un refus, « Ne pas
  envoyer » seulement quand un registre national refuse le code ou qu'une clé nationale échoue. La
  source, sa date et chaque crédit ou réserve reçus s'affichent en entier (la source du BIC une
  seule fois quand c'est la même). Sous `next start`, le relais refuse `localhost` : un contrôle
  de navigateur intercepte `**/api/playground` avec des réponses enregistrées.
- **04, la scène** (`revue-voies.tsx`, moteur `createWays`) raconte une fois « Un IBAN » (Commerzbank.
  dans l'API), « Un fichier entier » (le compteur roule jusqu'au plafond du petit audit, les lignes
  signalées se barrent), « Vos outils » (la même réponse dans l'API, le tableur et l'agent), puis
  reste sur 03 ; un interrupteur choisit une façon et arrête l'enchaînement. Son image fixe est le
  fichier (`data-voie="1"`), sans script comme sous mouvement réduit, où les interrupteurs montrent
  l'image fixe de leur façon. React ne la rend qu'une fois : le moteur ne bouge que des boîtes et
  n'écrit que le compteur, dans une couche que React laisse vide (`.rv-f__roule`). Une scène déjà à
  l'écran quand son moteur arrive garde son image fixe pour de bon (rien d'affiché n'est caché
  après coup) : c'est pourquoi elle se prépare au repos du navigateur, encore hors écran. Sans
  cela, un saut vers `#try` depuis la couverture la posait à l'écran avant son moteur, et elle ne
  jouait jamais (constaté le 28/09 à 1 280 px).
- **Les entrées** (filet, numéro, titre mot par mot, chapeau, chiffres de 05, trait rouge de la fin)
  sont en CSS, déclenchées une fois par `RevueMotion` : deux gestes seulement, la montée par masque
  et la mise au point, sur `cubic-bezier(.2, .8, .2, 1)`. Rien n'est caché sans ce script, ni sous
  mouvement réduit, ni ce qui est déjà à l'écran quand il s'exécute.
- **Les titres découpés en mots gardent leurs vraies espaces** ; les groupes qui ne doivent pas se
  séparer sont liés par une espace insécable dans les messages (« lu partie par partie », « oder
  in Ihren »…), et un mot à trait d'union ne se coupe pas dans un surtitre (`KeepHyphenated`). Un
  groupe insécable trop long sort de sa colonne sans que la page défile (`overflow-x: clip` sur la
  racine) : le titre allemand de 04 débordait ainsi de 44 px à 1 280 px. Contrôler les langues aux
  largeurs réelles, texte par texte, pas seulement la largeur de la page. En français, les
  ponctuations hautes des textes affichés portent leur espace insécable (« ? », « : »).
- **Les chiffres de la page ne se tapent pas.** 89 vient de `SUPPORTED_COUNTRIES`, 8 et 6 du
  compte des codes de `home.coverage.registerCodes` et `keyCodes`, 0,4 de `P50_PROCESSING_MS`, les
  quotas de `data/onboarding.json`, les prix de Pro et des packs des messages, les deux paliers de
  l'audit de `frontend/lib/audit-tiers.ts`, que `audit-tiers.test.ts` compare à `src/lib/audit-file.ts`
  lu comme texte. La page `/audit` les lit aussi, dans la page et dans ses données structurées (07/10/2026) ; les
  phrases qui citent un prix ou un plafond (titre, description, étapes) ne peuvent pas appeler la constante :
  `audit-tiers.test.ts` vérifie qu'elles ne citent que ces prix et chaque plafond groupé comme la langue l'écrit.
  Le quota de Pro des tarifs vient de `PRO_MONTHLY_UNITS` (`lib/pricing-estimate.ts`), groupé par `formatGrouped`
  (« 10 000 » en allemand aussi, plus « 10.000 »).
- **Mesure** : le film émet `forge:station` 0 et 3 (`film:start`, `film:end` au tableau de bord) ;
  ces deux lignes ont affiché zéro du 27 au 28/09/2026, le film qui les émettait ayant été retiré :
  ce n'est pas une panne de collecte. Aller à la faute de frappe cale la boucle dans le noir de fin
  SANS événements (`seek(NOIR)`). Les
  trois exemples portent `film:example-a`, `-b`, `-c`. Les portes gardent leurs noms : `cta:key-hero`,
  `cta:key-pricing`, `cta:key-final` (chaque bouton de clé est un `GetKeyButton`, porte `site-home`),
  `cta:try-hero`, `cta:try-pricing`, `cta:journey-api` (l'envoi de l'essai), `cta:journey-audit`,
  `cta:docs`, `cta:audit`, `cta:agents`, `cta:pricing`, `cta:pricing-pro`, `cta:pricing-packs`,
  `cta:rules`, `cta:docs-final` ; `cta:audit-pricing` naît (la ligne de l'audit dans les tarifs),
  `cta:audit-deadline` disparaît avec le bandeau de l'échéance. Le tableau de bord les range dans l'ordre de la page et
  les nomme (`landing-doors-card.tsx`, `dashboard.overview.fresh.doors.names`, `dashboard.audience.actionNames`,
  07/10/2026) ; les portes de l'ancien accueil y gardent un nom « Ancien accueil » tant qu'elles restent dans la
  fenêtre de 30 jours.
  Depuis le 28/10/2026, les achats et l’audit sont nommés dans les trois langues :
  `cta:buy-pack-1k`, `cta:buy-pack-5k`, `cta:buy-pack-25k`, `cta:buy-pro`, `cta:buy-audit`,
  `cta:oem-mail`, `cta:buy-topup-1k`, `cta:buy-topup-5k`, `cta:buy-topup-25k`,
  `cta:buy-pro-on-key`, `cta:audit-upload`, `cta:audit-sample`, `cta:audit-from-qr`.
  Le marqueur `audit_upload_ch` reste dans le détail des audits suisses, sans entrer dans
  les totaux d’opérations ni les agrégats journaliers et horaires ; les lectures écartent
  aussi ses anciennes lignes agrégées, sans réécriture de l’historique.
- Les codes de registres et de clés nationales que la page écrit (`home.coverage.registerCodes`,
  `home.coverage.keyCodes`, `home.problem.bankWhat`, la FAQ) sont comparés au code par
  `src/lib/positioning.test.ts`, dans les trois langues. Les promesses publiques de la page sont
  tenues par sa garde « the home page » : la copie SWIFT est figée depuis janvier 2018 et ne se dit
  jamais « relue chaque mois » ; seule la validation « ne stocke aucun IBAN » ; l'aperçu gratuit de
  l'audit montre les premières lignes signalées, jamais « chaque constat » ; aucun paquet ni
  complément n'est dit publié ou en revue sans preuve (le complément Sheets s'en tient à
  « installation manuelle »). La ligne des sources garde le crédit contractuel « Bank of England
  (List of Banks, <mois>) » (`docs/data-sources.md`).
- Pour un focus au clavier qui change une mise en page, réagir à `:has(:focus-visible)`, jamais à
  `:focus-within` : sous Chrome, Edge et Firefox, un clic de souris donne aussi le focus au lien
  (vécu avec l'ancien ruban des intégrations, le 27/09).
- La porte `site-home` compte à part les clés prises depuis l'accueil. Une porte se déclare à
  trois endroits qui doivent rester en phase : `frontend/lib/key-origin.ts` (`doorForPath`),
  `src/lib/key-origins.ts` (`KEY_ORIGIN_DOORS`) et `src/lib/door-board.ts` (son libellé).
- Retirés le 07/10/2026 : les styles `.forge` et `.reveal` de `globals.css` (226 règles, enlevées par sélecteur),
  `components/reveal.tsx`, quatre images de la lentille dans `public/brand/lens/` (seul `finale-*`, le sol du film,
  reste, et `components/lens/assets.ts` ne nomme plus que lui), et 67 clés de `home.*` que seule l'ancienne page
  lisait (`home.lens.hero` hors celles de l'essai et `noJs`, `home.lens.gallery` hors le surtitre, le titre et les
  noms des trois façons, `home.reviewed`, `home.integrations.sub`, `pause` et `play`, `home.coverage.fact0Text` et
  `fact1*` à `fact3*`, `home.problem.anatomyCaption`, `home.audiences.eyebrow` et `title`, `home.deadline.heading`
  et `band`, les clés `home.demo.*` que ni le film ni l'essai ne lisent). Restent sans usage, hors de cette liste :
  `components/forge/` sauf `cta-beacon.tsx` (importé par `conditional-shell.tsx`), `lib/forge/` et la clé
  `home.hero.demo` (encore chargée dans `LAYOUT_CLIENT_MESSAGES`) ; leur retrait libérerait la dépendance `three`,
  à faire avec le lot des dépendances.

Le vitest du site couvre `lib/`, `app/` et `components/` (`components/**/*.test.ts`) ; un test placé
ailleurs ne tourne pas, et son absence ressemble à un succès. Il tourne sans DOM : les composants se
testent par leur rendu serveur (`renderToStaticMarkup`), le mouvement se prouve dans un navigateur.
