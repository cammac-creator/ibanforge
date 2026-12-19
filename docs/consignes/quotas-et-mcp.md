# Free allowances and the MCP tools (detail)

Taken from `AGENTS.md` as it stood on 13.12.2026 (`AGENTS-avant-20261219.md`, beside this file). Every figure is
read from the constants named here; the tests named here hold the texts.

## The trial and the "25s"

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

## The MCP tools

- The tool list of the hosted server is `MCP_TOOLS` in `src/mcp/inventory.ts`: the glama.json the API serves and the MCP server card read it, the `glama.json` at the root lists the tools of the stdio package (`mcp/src/index.ts`), and `src/routes/discovery.test.ts` holds both lists (since 19 November 2026).
- Since 19 November 2026 (Claude-Alain's choice « Les trois outils gratuits répondent toujours »), `validate_payment_reference`, `check_postal_address` and `check_swiss_qr_bill` are outside the keyless allowance of `/mcp` and `/mcp/directory` (not `/mcp/chatgpt`, where they still count): they cost no unit and answer past the cap, as their free REST routes do, up to an unannounced abuse guard per source and per hour (`MCP_UNMETERED_CALLS_PER_SOURCE_HOUR`, `src/routes/mcp-http.ts`) past which a request carrying them is refused at once, without touching the week's units; the set is `KEYLESS_UNMETERED_TOOLS` in `src/mcp/inventory.ts` (kept apart from `ALLOWANCE_EXEMPT_TOOLS`, which also takes a tool off the key meter), and `src/routes/mcp-http.free-tools.test.ts` holds the count, the guard and every text that names them.
- The description of a hosted `/mcp` tool states its price, never the free allowance: since 19 November 2026 (Claude-Alain's choice « Retirer seulement le doublon ») the keyless units, the key that needs no e-mail and where it goes are said once, in `MCP_INSTRUCTIONS` (`src/mcp/instructions.ts`), and `src/routes/mcp-http.test.ts` holds both halves. The sentences that commit (what is not checked, where the key goes, the price, the ceilings) of each of the eleven tools, in each copy (npm package, embedded stdio server, `/mcp`, `/mcp/directory`) and in the two READMEs, are held by `src/mcp/tool-commitments.test.ts`: prices read from `MCP_TOOLS`, itself held equal to the x402 paywall, ceilings from the constants. A frozen copy that lags (npm package, stdio server) goes into `KNOWN_LAGS` with its exact sentence; a hosted copy that drifts is corrected, never tolerated.
