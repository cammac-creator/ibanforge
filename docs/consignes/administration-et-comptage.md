# Admin keys, backups, migrations and the two counting tables (detail)

Taken from `AGENTS.md` as it stood on 13.12.2026 (`AGENTS-avant-20261219.md`, beside this file). The map keeps
the rules on production data, backups and the two counting tables in full; this page adds the module detail.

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

- **The page exports** (`npm run pages:export`, `pages:export-countries`,
  `scripts/capture-fold-response.ts`) refuse to run while a `RESTRICTED_*_OVERLAY_PATH` or a
  private register file (`XX_REGISTER_PATH`) is set (`scripts/public-export-guard.ts`), and
  `scripts/public-exports-family-free.test.ts` keeps the exported files free of the
  restricted family.
