# Deployment, versions and commands (detail)

Taken from `AGENTS.md` as it stood on 13.12.2026 (`AGENTS-avant-20261219.md`, beside this file), without the
history. The map (`AGENTS.md` at the root) keeps the rules; this page keeps the detail. When a test named here
and this page disagree, the test is right.

## One Node version per area (rule 3 of the map)

**3. One Node version per area.** Node 22 at the root: `better-sqlite3` ships no linux-x64
prebuild for the ABI of Node 24, so 24 breaks the production image. Node 24 under
`frontend/`. Node 20 for testing `mcp/`, which advertises `engines: node >=18`, and
`sdks/typescript/`; the MCP server's own image (`mcp/Dockerfile`, built by Glama) runs
Node 22, because 20 is end-of-life and 22 ships the same npm 10 as that job. CI runs each
in its own job. Every image pins an exact patch of its line: 22.x for the API and the MCP
image, 24.x for the site (`FROM node:22.x.y-slim`, `FROM node:24.x.y-slim`), bumped by
Dependabot's docker entries (`/`, `/frontend`, `/mcp`), which ignore majors; never go back
to a floating `22-slim` or `24-slim` (`scripts/dockerfile-node-pin.test.ts`).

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

The site left Vercel on 27 October 2026 and the Vercel project was deleted on 10 November 2026: no `vercel`
command, alias, promotion, preview or way back exists any more. A stale `.vercel/` link (ignored by git) still
sits at the root and under `frontend/`; never run `vercel` there.

## Environment

- **`.env.example` lists every variable `src/` reads**, save the exceptions named in
  `scripts/env-example.test.ts`, which compares the two both ways, example values of the
  tunables included. In production the
  API refuses to start without `IP_HASH_SECRET` (or `SESSION_SECRET`), `CORS_ORIGIN`, and
  `X402_ENABLED=true` with `WALLET_ADDRESS` unless `IBANFORGE_FREE_MODE=true`.

## Handing a pull request to the integrator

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
