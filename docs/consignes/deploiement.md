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

- **The API**: Railway builds and restarts it on every push to `main`, without waiting for CI. Its service settings (Dockerfile build, watched paths, health check, restart policy, volume mount) live in `.railway/railway.ts` since 20 November 2026, because Railway stops reading `railway.toml` on 1 December 2026. Railway does not read that file at deploy time: a change reaches production only through `railway config plan` (read the whole plan), then `railway config apply`, run from the root of `~/ibanforge` by the session that merges the change. Never apply a plan that announces anything "to destroy", that touches the volume (its size and region included) or its mount, or that changes the domain, the source or the number of replicas when that is not the purpose of the change (a wanted change of the number of replicas or of the size of the volume touches the price, and SQLite on a volume cannot take a second replica: it stays Claude-Alain's decision): the file describes the whole project, and what it omits is deleted. A variable that exists on Railway and is not named in the file is DELETED by the next apply (the plan says "Delete variable"): any variable set on Railway, `RESTRICTED_WITHDRAWN` included, is added to the file in the same move, by name with `preserve()`, never its value. `scripts/dockerfile-watch-patterns.test.ts` holds the file against the Dockerfile.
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
- **The data robots**: the `refresh-*.yml`, each in three jobs: the work, read-only,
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

## From a green pull request to production

Rule 1 of the map says who merges and on what conditions. What exists to do it:

- `gh pr merge <N> --merge` (never `--squash`: `git revert -m 1` needs the merge commit), then
  `git -C ~/ibanforge pull --ff-only`; or the private tool below (`prendre`, `fusionner`, `pousser`, `liberer`), which
  merges in the main working tree and replays the local checks there unless told `--sans-controles`. While a pull request
  carries `integrateur:en-cours`, do nothing with git in `~/ibanforge`: the tool resets that tree.
- A branch up to date with `main` matters because nothing else tests the merged state before it is online: neither
  Railway nor the site's workflow waits for CI.
- Proof: `python3 ~/ibanforge/docs/internal/integration/integrateur.py preuves <merge sha> --zones api,site --attendu "<url>=<text>"`
  waits for the CI of `main`, for the restart of the API, for the "Deploy site (VPS)" run and `x-site-version`, then
  looks for a text that only exists after the change. Start it right after the merge: launched later, it no longer sees
  the restart of the API. Give it only the zones that redeploy: the API for the `watchPatterns` of `.railway/railway.ts`,
  the site for `frontend/` and `CHANGELOG.md`. Two merges pushed a few minutes apart: the second replaces the
  served version before the first is proved.
- Way back: `integrateur.py revenir <merge sha> --motif "…"` (revert and push) needs a local `main` that is clean and
  equal to `origin/main`.
- `controle` refuses Dependabot's pull requests (unknown author): their fixes are brought into a branch of ours. `hono`,
  Stripe, x402 and `better-sqlite3` hold the keys, the money and the database: their bumps are read apart.

**An agent that stops at the pull request** (Codex, the visibility pass): branch `codex/<subject>-<yyyymmdd>`, base
`main`, not a draft, all checks green, a description in French that says what changed, what was tested and, if the
site is touched, one text to look for online. The session that asked for the work merges it. Without one, a watcher on the
Mac mini looks at GitHub every five minutes and files a request that Claude-Alain opens himself with a word (it starts
nothing alone since 23 October 2026); the skill `/ibanforge-integrer` does the rest. The watcher sees `codex/` branches only.

| Label | Meaning |
|---|---|
| `integrateur:en-cours` | being merged; do not push to that branch until the label goes |
| `integrateur:a-corriger` | a public comment names what must change; push the fix on the same branch, the label is lifted on the next pass |
| `integrateur:attente-claude-alain` | price, quota, register, legal text or infrastructure without a dated decision: his |
