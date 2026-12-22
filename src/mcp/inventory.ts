/**
 * The one place that says which tools and which free endpoints exist.
 *
 * ## Why this file exists
 *
 * Audit of 2026-09-01 (DX-01, MCP-05, MCP-12, MCP-16, MCP-18) counted the MCP
 * tool inventory on every surface that publishes it and got FIVE different
 * answers for one product: 8 real tools, 7 on `GET /mcp` and the server card,
 * 7 claimed in prose by `/llms.txt`, 5 in the A2A agent card, 5 in the x402
 * document, and 5 (frozen at version 1.3.3 since 2026-07-03) in the static
 * `frontend/public/.well-known/mcp.json`.
 *
 * That is not five oversights, it is one oversight repeated: the two free
 * tools shipped on 2026-08-26 (`validate_payment_reference`,
 * `check_postal_address`) were wired into all three MCP servers and then into
 * no discovery document at all. They are the only tools that answer without a
 * key and without a payment, so the surfaces an agent reads FIRST were the
 * exact surfaces hiding the two doors it could walk through for free.
 *
 * Every document now derives its list from the table below, so a ninth tool
 * publishes itself everywhere or nowhere. `src/mcp/inventory.test.ts` fails
 * when a document drops one.
 *
 * ## Why counts are never written down
 *
 * "7 tools" and "5 tools" were literals, and a literal beside a moving list
 * always loses. Read the shape instead: `dataTools()` is the seven tools an
 * agent calls for data, and it is derived from `readOnly` rather than from a
 * hand-kept list, because `send_feedback` is the only tool that writes.
 *
 * ## Deliberately NOT the source of the tool schemas
 *
 * The input/output schemas and the long agent-facing descriptions stay in the
 * three MCP servers (`src/routes/mcp-http.ts`, `src/mcp/server.ts`,
 * `mcp/src/index.ts`), which is where a client that has already connected
 * reads them. This table carries only what a DISCOVERY document needs: the
 * name, a human title, the REST route behind the tool, the price, one
 * sentence, and whether the tool writes anything. Keeping it free of schemas
 * is what lets discovery routes import it without pulling in an MCP server.
 */
import { COMBINED_ADDRESS_CLAUSE } from '../lib/qr-bill-notice.js';

/** What a tool costs per call, in USDC, or `'free'` when no payment is required. */
export type ToolPrice = number | 'free';

export interface InventoryTool {
  /** The MCP tool name, identical on all three transports. */
  name: string;
  /** Human-readable title, matching the `annotations.title` of the MCP servers. */
  title: string;
  /** The REST route that serves the same answer, in the OpenAPI path spelling. */
  restRoute: string;
  /** USDC price per call, or `'free'`. Batch is priced per IBAN. */
  price: ToolPrice;
  /** One sentence, for documents that have room for a line and not a page. */
  description: string;
  /**
   * `false` only for tools that write. It is the discriminator that separates
   * the data tools from `send_feedback` without anyone counting to seven.
   */
  readOnly: boolean;
  /**
   * The slug this tool answers under in the `capabilities` list of
   * `/.well-known/agents.json`, whose vocabulary is capabilities rather than
   * tool names. `null` for tools a directory should not index as a capability
   * a caller can buy.
   */
  capability: string | null;
}

export const MCP_TOOLS: readonly InventoryTool[] = [
  {
    name: 'validate_iban',
    title: 'Validate IBAN',
    restRoute: 'POST /v1/iban/validate',
    price: 0.005,
    description:
      'Validate one IBAN and enrich it with the issuing bank, BIC, EMI/vIBAN class, SEPA + VoP reachability, risk indicators and Swiss BC-Nummer.',
    readOnly: true,
    capability: 'iban_validation',
  },
  {
    name: 'batch_validate_iban',
    title: 'Batch Validate IBANs',
    restRoute: 'POST /v1/iban/batch',
    price: 0.002,
    description:
      'Validate up to 100 IBANs in one call, with the same enrichment as a single validation.',
    readOnly: true,
    capability: 'batch_iban_validation',
  },
  {
    name: 'lookup_bic',
    title: 'Lookup BIC/SWIFT',
    restRoute: 'GET /v1/bic/{code}',
    price: 0.003,
    description:
      'Resolve a BIC/SWIFT code into the institution behind it: legal name, country, city, LEI and registered address where published.',
    readOnly: true,
    capability: 'bic_lookup',
  },
  {
    name: 'check_compliance',
    title: 'Compliance Check',
    restRoute: 'POST /v1/iban/compliance',
    price: 0.02,
    description:
      'Pre-flight compliance triage on an IBAN or a BIC: bank-level sanctions screening, FATF jurisdiction flag, SEPA Instant reachability, VoP participation and a 0-100 risk score.',
    readOnly: true,
    capability: 'sepa_compliance_check',
  },
  {
    name: 'lookup_ch_clearing',
    title: 'Swiss Clearing Lookup',
    restRoute: 'GET /v1/ch/clearing/{iid}',
    price: 0.003,
    description:
      'Resolve a Swiss BC-Nummer / IID into the institution, its seat address, its BIC and its full payment-rail participation including QR-IID.',
    readOnly: true,
    capability: 'swiss_clearing_lookup',
  },
  {
    name: 'validate_payment_reference',
    title: 'Validate Payment Reference',
    restRoute: 'GET|POST /v1/reference/validate',
    price: 'free',
    description:
      'Check a structured payment reference (RF/ISO 11649, Swiss QRR, Belgian OGM/VCS, Finnish viitenumero) against the dated document that publishes its rule.',
    readOnly: true,
    capability: 'payment_reference_validation',
  },
  {
    name: 'check_postal_address',
    title: 'Check ISO 20022 Postal Address',
    restRoute: 'POST /v1/address/check',
    price: 'free',
    description:
      "Check a structured ISO 20022 postal address against one payment rail's published rules (sps, hvps_plus or fedwire), each finding citing its source document.",
    readOnly: true,
    capability: 'postal_address_check',
  },
  {
    name: 'check_swiss_qr_bill',
    title: 'Check Swiss QR-bill Payload',
    restRoute: 'POST /v1/ch/qr-bill/check',
    price: 'free',
    description:
      'Check a Swiss QR-bill payload (the SPC text inside the QR code): header, creditor IBAN and QR-IBAN range, QRR/SCOR/NON reference checksums and their pairing with the IBAN, amount, currency, and whether the addresses are structured (type S) or still combined (type K): ' +
      COMBINED_ADDRESS_CLAUSE +
      '; a combined address comes back with a proposed structured form.',
    readOnly: true,
    capability: 'swiss_qr_bill_check',
  },
  {
    // The only tool that writes, hence the only one outside `dataTools()`.
    // It stays out of the server card and the A2A skills on purpose: a
    // directory crawler indexes capabilities a caller can buy, and a feedback
    // inbox is not one of them.
    name: 'send_feedback',
    title: 'Send Feedback to IBANforge',
    restRoute: 'POST /v1/feedback',
    price: 'free',
    description: 'Report incorrect data, without opening an account.',
    readOnly: false,
    capability: null,
  },
  // ── Le device grant (RFC 8628), livré le 15/09/2026 ───────────────────────
  //
  // Les deux seuls outils qui ÉCRIVENT en dehors de `send_feedback`, donc les
  // deux seuls autres à porter `readOnly: false`. Ils restent hors de
  // `dataTools()`, et c'est la bonne sémantique en plus d'être la règle du
  // fichier : « demander une clé » n'est pas une capacité qu'un annuaire doit
  // vendre, et les quatre documents qui ne listent que `dataTools()` (carte
  // MCP, carte A2A, document x402, agents.json) ne bougent donc pas.
  //
  // 🚨 `capability: null` est IMPOSÉ par `inventory.test.ts` pour tout outil
  // non `readOnly`, pas un choix de rédaction.
  {
    name: 'request_api_key',
    title: 'Request an IBANforge API key',
    restRoute: 'POST /v1/keys/device',
    price: 'free',
    description:
      'Open a key request a human approves in a browser, with no e-mail address and no account.',
    readOnly: false,
    capability: null,
  },
  {
    name: 'poll_api_key',
    title: 'Collect the approved IBANforge API key',
    restRoute: 'POST /v1/keys/device/token',
    price: 'free',
    description: 'Collect the key once a human has approved the request, handed over exactly once.',
    readOnly: false,
    capability: null,
  },
];

/**
 * The endpoints that answer with no key, no credit and no payment.
 *
 * `/.well-known/x402` used to advertise only `/v1/demo` plus its own metadata
 * routes, so an agent asking "what can I try before paying?" concluded there
 * was a demo and nothing else (audit 2026-09-01, DX-13 and MCP-18). These are
 * API endpoints, not documents: the discovery routes add their own metadata
 * paths around them.
 *
 * The count is deliberately not written here — it said "six" while the table
 * held six, and the table has since grown. Read the list.
 */
export interface FreeEndpoint {
  path: string;
  description: string;
}

export const FREE_ENDPOINTS: readonly FreeEndpoint[] = [
  {
    path: '/v1/iban/format',
    description: 'Free IBAN format check (mod-97 + country structure), no auth',
  },
  {
    path: '/v1/iban/structure',
    description: 'Free IBAN structural templates per country, no auth',
  },
  {
    path: '/v1/reference/validate',
    description:
      'Free structured payment reference validation (RF/ISO 11649, Swiss QRR, OGM/VCS, viitenumero), no auth',
  },
  {
    path: '/v1/address/check',
    description:
      'Free ISO 20022 postal address conformity check (sps, hvps_plus, fedwire), no auth',
  },
  { path: '/v1/demo', description: 'Free demo with example IBAN/BIC validations' },
  {
    path: '/v1/demo/{country}',
    description:
      'Free: the real validation of the fixed example IBAN of one country (two-letter code), no auth; never takes an IBAN',
  },
  { path: '/v1/credits/bundles', description: 'Free list of prepaid credit bundles' },
  // Les deux routes du chemin agent du device grant. Elles n'ont besoin ni de
  // clé ni de paiement, et c'est précisément leur rôle : un agent au plafond
  // lit ce document pour savoir comment en sortir.
  {
    path: '/v1/keys/device',
    description: 'Free device authorization request (RFC 8628) — a human approves in a browser',
  },
  {
    path: '/v1/keys/device/token',
    description: 'Free collection of the approved key, long-polling, handed over exactly once',
  },
];

/**
 * The tools only the npm package `ibanforge-mcp` exposes, on top of MCP_TOOLS.
 *
 * The creditor-file audit is paid by a one-off Stripe Checkout rather than a
 * key or x402, so it lives in the stdio package alone (see A_ONLY_TOOLS in
 * scripts/mcp-parity.test.ts, which checks this list against the package).
 * Named here so /llms.txt can say what `npx -y ibanforge-mcp` adds instead of
 * counting the HTTP tools as the package's (review of 24/09/2026).
 */
export const STDIO_ONLY_TOOLS: readonly string[] = ['audit_creditor_file', 'audit_status'];

/**
 * The tools a keyless caller of the hosted transport can call past its
 * allowance: they cost no unit, because each is a way out of the dead end the
 * allowance creates (a complaint, or a key). Not the same list as the tools
 * with no USDC price (`price: 'free'`): the three data tools among those are
 * kept out of the keyless allowance by a decision of their own, in
 * `KEYLESS_UNMETERED_TOOLS` below, and stay counted on a key the way REST
 * counts them (zero units, `src/mcp/key-meter.ts`). Moved here from
 * src/routes/mcp-http.ts (review of 24/09/2026) so that the OpenAPI can say
 * which is which without importing an MCP server.
 */
export const ALLOWANCE_EXEMPT_TOOLS: ReadonlySet<string> = new Set([
  'send_feedback',
  'request_api_key',
  'poll_api_key',
]);

/**
 * The three data tools with no price that no longer draw on the keyless
 * allowance of the hosted transport on `/mcp` and `/mcp/directory`: they cost
 * no unit, and keep answering once the week's units are spent, up to an abuse
 * guard per source and per hour (`MCP_UNMETERED_CALLS_PER_SOURCE_HOUR`,
 * src/routes/mcp-http.ts), past which a request carrying them is refused at
 * once, without touching the week's units. Not on
 * `/mcp/chatgpt`, which shares the counter: the decision bears on Claude, so
 * that address keeps counting them as before.
 *
 * Décision de Claude-Alain du 19.11.2026, page « Assistants, quatre pistes »,
 * choix 3, « Les trois outils gratuits répondent toujours » : « Ils ne puisent
 * plus dans l'accès commun, comme ailleurs sur ton service où ils sont déjà
 * gratuits sans quota. […] Les 25 unités des outils payants ne bougent pas. »
 * Ailleurs, c'est l'API REST : leurs trois routes sont dans les routes
 * gratuites du middleware de clé (`FREE_ROUTE_PREFIXES`, zéro unité sur une
 * clé) et ne passent par aucun essai sans clé ; seul le limiteur global par
 * adresse les borne, comme il borne `/mcp`.
 *
 * Read in ONE place for the count (`isUnmeteredCall`, src/routes/mcp-http.ts).
 *
 * To withdraw, everything that goes with this set:
 *  - this set, emptied (or removed with its readers);
 *  - the sentence of `MCP_INSTRUCTIONS` (src/mcp/instructions.ts) that names
 *    the three tools, written by hand, and its copy in `NPM_COPY_LAGS`
 *    (src/mcp/instructions.test.ts);
 *  - the incise of `README.md` (line 61, « The payment reference, postal
 *    address and QR-bill checks … »), written by hand, the paragraph under
 *    its tool table and the line of `validate_payment_reference` in the three
 *    `docs/mcp.mdx` of the site (src/mcp/free-tools-claims.test.ts);
 *  - the incises built from this set, which go empty on their own:
 *    `free_tier.mcp_weekly_limit_unit` of `GET /mcp`, the `unit` line of
 *    `/.well-known/rate-limits.yml` (src/routes/artifacts.ts), the sentence of
 *    `/llms.txt` (src/app.ts), the OpenAPI list of `POST /mcp`;
 *  - the texts of `/mcp/directory` (src/mcp/directory.ts): the sentence of its
 *    instructions and refusal (`unmeteredAllowanceSentence`), the note of the
 *    three descriptions (`DIRECTORY_UNMETERED_NOTE`), and the `/mcp` refusal
 *    sentence (`unmeteredRefusalSentence`, src/routes/mcp-http.ts);
 *  - the abuse guard and its refusal (`MCP_UNMETERED_CALLS_PER_SOURCE_HOUR`,
 *    `countUnmeteredCalls`, `mcpUnmeteredGuardRefusal`,
 *    `directoryUnmeteredGuardRefusal`, `UNMETERED_VARIANTS`);
 *  - the tests that expect the three names: src/routes/mcp-http.free-tools.test.ts,
 *    the « plafond » rows of src/mcp/tool-commitments.test.ts for copy D, the
 *    directory notes in src/routes/mcp-directory.test.ts and
 *    src/routes/mcp-descriptions.test.ts, and the OpenAPI list in
 *    src/mcp/inventory.test.ts.
 *
 * Kept apart from `ALLOWANCE_EXEMPT_TOOLS` on purpose: that set also takes a
 * tool out of the key meter, and with a key these three are already counted as
 * REST counts them (zero units, served on an exhausted key).
 */
export const KEYLESS_UNMETERED_TOOLS: ReadonlySet<string> = new Set([
  'validate_payment_reference',
  'check_postal_address',
  'check_swiss_qr_bill',
]);

/**
 * The tools of `KEYLESS_UNMETERED_TOOLS` among `served`, in inventory order,
 * written as a sentence lists them: « a », « a and b », « a, b and c ». Empty
 * when none is served. `plural` picks the verb.
 */
export function unmeteredToolsPhrase(served?: ReadonlySet<string>): {
  text: string;
  plural: boolean;
} {
  const names = MCP_TOOLS.map((t) => t.name).filter(
    (n) => KEYLESS_UNMETERED_TOOLS.has(n) && (!served || served.has(n)),
  );
  const text =
    names.length <= 1
      ? (names[0] ?? '')
      : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  return { text, plural: names.length > 1 };
}

/**
 * The tools an agent calls to obtain data: everything that does not write.
 *
 * Derived rather than listed, so the seven-versus-eight distinction cannot
 * drift the way the literal "7 tools" did on five surfaces at once.
 */
export function dataTools(): readonly InventoryTool[] {
  return MCP_TOOLS.filter((t) => t.readOnly);
}

/** `$0.005` or `free`, the spelling every description already uses. */
export function priceLabel(price: ToolPrice): string {
  return price === 'free' ? 'free' : `$${price}`;
}

/**
 * The price label of one tool, by name, for prose that quotes a single price.
 *
 * Throws rather than defaulting: a price quoted for a tool that no longer
 * exists is worse than no price at all, because it keeps selling a tool
 * nothing serves. A served document is better absent than confidently wrong.
 */
export function toolPriceLabel(name: string): string {
  const tool = MCP_TOOLS.find((t) => t.name === name);
  if (!tool) throw new Error(`No MCP tool named "${name}" in the inventory`);
  return priceLabel(tool.price);
}
