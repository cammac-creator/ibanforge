# The restricted family, the private overlay and the private registers (detail)

Taken from `AGENTS.md` as it stood on 13.12.2026 (`AGENTS-avant-20261219.md`, beside this file). The map keeps
every prohibition (section "Data"); this page keeps the members, how to reload, withdraw and pull, and the
private-file registers. Members are listed ONCE in code, in `src/lib/restricted-family.ts`: when this page and
that constant disagree, the constant is right.

## Members, merge at start-up, reload and withdrawal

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

## The pull of the overlay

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
  served today may be missing (`members_lost`, or `release_older` when the refused file is
  also older than the served one: the refusal is the same), a
  neighbour is written then renamed onto the file named by `RESTRICTED_*_OVERLAY_PATH`, and
  that database is reloaded at once. Any failure keeps what is served. Both variables
  unset: no network call, no alert, `GET /health` → `restricted_overlays.pull` is `off`;
  otherwise it gives the state, the last attempt and success, the latest release, and for
  each database the release and generation date of the served file, never the repository
  name nor the token. Alerts, closed on their own: `overlay:pull` (no successful pull for
  24 h), `overlay:pull:stale` (latest release older than 9 days, or a file older than 9 days
  for compliance, 35 for BIC, or missing). Still open, both are repeated once every 7 days at
  most. To withdraw: remove both pull variables first,
  then withdraw the overlay as above.

## Partial registers served from a private file of their own

- A partial register served from a private file of its own (LU, GR, EE, ME, RS) is unknown to `registerCoverage()`: a new one goes by hand into `privateRegister()` of `scripts/export-country-pages.ts` and into `PRIVATE_FILE_REGISTERS` of `src/lib/positioning.test.ts`. Greece is the exception in the export: by the decision of 7 October 2026 the HEBIC index is served by the API only, so `privateRegister()` leaves it out on purpose, and every text that names the index carries the Important Note of the Hellenic Bank Association in full (`src/lib/positioning.test.ts`).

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

**Replacing one of the five private-file registers (LU, GR, EE, ME, RS), since 23 December 2026.** Build the file
with its `scripts/seed-<country>-register.ts` outside any repository, then `PUT /v1/admin/private-registers/<country>`
with the full admin key (`railway run`, never printed). The route writes only beside the path the country's variable
already names, runs the file through the schema the answers use, and refuses: any date of the file going back
(publication, edition, page, reading day), a future date, any lost code unless `?accept_loss=` gives their exact
number (read the reason first: a bank that lost its licence, or a truncated page), and an unreadable served file unless
`&repair=1`, which then compares with the previous copy (`&unchecked=1` on top when that copy is unreadable too).
The previous file stays beside it (`.previous`); `POST …/<country>/restore` swaps the two: read `GET` before
replaying it after a lost answer, a second call swaps back. `GET /v1/admin/private-registers` gives dates, counts and fingerprints. The
answers name codes, never print them in a public log. No SSH key, no restart. **A register withdrawn at its owner's
request also loses its `.previous` and `.rejected` files.**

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

## Withdrawing one member (rule of 28 October 2026)

Each member names its `origin`; `RESTRICTED_WITHDRAWN=<origin or member>`
on the server withdraws it at the restart Railway does on a variable change (state
`withdrawn`, named by `GET /health` → `restricted_overlays.<base>.withdrawn`, a typo under
`withdrawn_unmatched`), then the member leaves the family within 48 hours.
