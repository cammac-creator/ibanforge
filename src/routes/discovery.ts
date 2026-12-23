import { createRequire } from 'node:module';
import { Hono } from 'hono';
import type { Handler } from 'hono';
import { datasetFacts } from '../lib/dataset-facts.js';
import {
  BANK_LEVEL_SANCTIONS,
  bicDirectorySentence,
  codesOf,
  positioningOneLine,
  registerCountries,
  serverDescription,
} from '../lib/positioning.js';
import { PAYMENT_LINKS, PRICING_PAGE } from '../lib/payment-links.js';
import { dataTools, FREE_ENDPOINTS, MCP_TOOLS, priceLabel } from '../mcp/inventory.js';
import { MCP_WEEKLY_LIMIT } from '../lib/mcp-limits.js';
import { COMBINED_ADDRESS_CLAUSE } from '../lib/qr-bill-notice.js';
import { ANONYMOUS_MONTHLY_LIMIT, FREE_TIER_MONTHLY_LIMIT } from '../lib/tiers.js';
import { CONSENT_BOUNDARY } from '../lib/consent.js';

/** Dataset sizes, read once and rounded down so a claim cannot outlive its data. */
const F = datasetFacts();

/** The countries whose national register settles a negative, read from the code (DE, AT, ...). */
const REGISTER_CODES = codesOf(registerCountries().authoritative);

const require = createRequire(import.meta.url);
const SERVER_VERSION = (require('../../package.json') as { version: string }).version;

const discovery = new Hono();

// USDC contract on Base L2
const USDC_BASE = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const NETWORK = 'base';
const NETWORK_CHAIN_ID = 'eip155:8453';

interface PricedEndpoint {
  method: string;
  /** The route template, which is what documents the shape of the URL. */
  path: string;
  /**
   * A concrete URL for the x402 `resource` field, required wherever `path`
   * carries a parameter.
   *
   * The catalogue used to advertise the template itself, so an agent following
   * the listing called /v1/bic/:code literally, the route read ":code" as a BIC
   * and answered 400 — the agent never reached the 402 and could neither learn
   * the price nor pay. Two of five priced resources were unbuyable that way
   * from May to 30/07/2026, and x402-observer, a public trust monitor, scored
   * us on it the whole time.
   *
   * Safe to change: the paywall middleware builds the resource it demands from
   * the URL actually requested, never from this document. Verified against
   * production — GET /v1/bic/DEUTDEFF answers 402 quoting itself as the
   * resource — so a client paying for a different BIC is unaffected.
   */
  examplePath?: string;
  price_usdc: number;
  description: string;
  price_note?: string;
}

const PAID_ENDPOINTS: PricedEndpoint[] = [
  {
    method: 'POST',
    path: '/v1/iban/validate',
    price_usdc: 0.005,
    description: `Validate single IBAN with the bank-code verdict (national register in ${REGISTER_CODES}), BIC lookup with its source, SEPA data, issuer classification`,
  },
  {
    method: 'POST',
    path: '/v1/iban/batch',
    price_usdc: 0.002,
    price_note: 'per IBAN, billed dynamically (1 IBAN = $0.002, 100 = $0.20)',
    description: 'Validate up to 100 IBANs in one call',
  },
  {
    method: 'GET',
    path: '/v1/bic/:code',
    examplePath: '/v1/bic/DEUTDEFF',
    price_usdc: 0.003,
    description: 'Lookup BIC/SWIFT code with LEI enrichment',
  },
  {
    method: 'POST',
    path: '/v1/iban/compliance',
    price_usdc: 0.02,
    description: `Pre-payment triage of the bank behind an IBAN: validation + ${BANK_LEVEL_SANCTIONS} + FATF status + SEPA Instant reachability + VoP readiness of the bank + risk score (0-100)`,
  },
  {
    method: 'GET',
    path: '/v1/ch/clearing/:iid',
    examplePath: '/v1/ch/clearing/100',
    price_usdc: 0.003,
    description: `Swiss BC-Nummer / IID clearing lookup with SIC, euroSIC, Instant Payments and QR-IID data (${F.claim.chClearing} SIX entries, re-read weekly)`,
  },
];

/**
 * The payment options for one endpoint, in the x402 v2 shape the paywall
 * actually serves: `amount` rather than v1's `maxAmountRequired`, and the
 * network in CAIP-2 rather than the bare name `base`.
 *
 * This document used to answer v1 while the live 402 answered v2, which is
 * worse than either — an agent that reads the discovery document and then
 * calls the endpoint got two different contracts for the same resource.
 *
 * `resource` stays a CONCRETE URL, and stays outside `accepts`: in v2 an
 * accepts entry carries payment terms only, and `extra` is EIP-712 signing
 * material rather than a place for metadata.
 */
function buildAccepts(endpoint: PricedEndpoint, walletAddress: string) {
  // Amount in atomic units. USDC has 6 decimals.
  const atomicAmount = Math.round(endpoint.price_usdc * 1_000_000).toString();
  return [
    {
      scheme: 'exact',
      network: NETWORK_CHAIN_ID,
      amount: atomicAmount,
      asset: USDC_BASE,
      payTo: walletAddress,
      maxTimeoutSeconds: 60,
      extra: { name: 'USD Coin', version: '2' },
    },
  ];
}

// ──────────────────────────────────────────────────────────────────────────────
// /.well-known/x402 — primary x402 discovery endpoint (machine-readable)
// ──────────────────────────────────────────────────────────────────────────────

// The `.json` suffix is what agent-tools.cloud, agent-discover-indexer and
// three others reach for: a steady stream of hits across ninety days. Same handler
// rather than a redirect, because an x402 client that follows a 301 on its
// discovery document is not guaranteed to keep reading.
const x402Document: Handler = (c) => {
  const walletAddress = process.env.WALLET_ADDRESS ?? '0x0000000000000000000000000000000000000000';

  return c.json({
    x402Version: 2,
    name: 'IBANforge',
    description: `${serverDescription()} ${F.claim.issuers} non-bank issuer classifications (EMI, payment institutions, digital banks). Card payment (prepaid packs, Pro) or x402 pay-per-call in USDC.`,
    homepage: 'https://ibanforge.com',
    documentation: 'https://ibanforge.com/docs',
    pricing: 'https://ibanforge.com/pricing',
    openapi: 'https://api.ibanforge.com/openapi.json',
    // CAIP-2 is how x402 v2 names a network; the bare name is kept alongside
    // because plenty of readers still look for "base" and both are true.
    network: NETWORK_CHAIN_ID,
    network_name: NETWORK,
    chain_id: NETWORK_CHAIN_ID,
    asset: {
      address: USDC_BASE,
      symbol: 'USDC',
      decimals: 6,
      name: 'USD Coin',
    },
    pay_to: walletAddress,
    // Mirror the middleware's ACTUAL facilitator selection (src/middleware/
    // x402.ts): with CDP keys set, settlement runs through Coinbase CDP — yet
    // this advertisement said "x402.org" for months, because it read a
    // FACILITATOR_URL variable production never had. A discovery document
    // that contradicts the runtime is the kind of lie indexers act on.
    facilitator:
      process.env.CDP_API_KEY_ID && process.env.CDP_API_KEY_SECRET
        ? 'https://api.cdp.coinbase.com/platform/v2/x402'
        : process.env.FACILITATOR_URL || 'https://x402.org/facilitator',
    contact: 'support@ibanforge.com',
    endpoints: PAID_ENDPOINTS.map((ep) => ({
      ...ep,
      atomic_amount: Math.round(ep.price_usdc * 1_000_000).toString(),
      // A URL an agent can call as-is. It moved out of `accepts` when this
      // document went to v2 (a v2 accepts entry is payment terms only), but it
      // has to stay somewhere: it is what makes the parameterised endpoints
      // reachable instead of a listing of ":code".
      resource: `https://api.ibanforge.com${ep.examplePath ?? ep.path}`,
      accepts: buildAccepts(ep, walletAddress),
    })),
    // The free API endpoints come FIRST and come from the inventory. Until the
    // audit of 2026-09-01 (DX-13, MCP-18) this list held only /v1/demo and the
    // metadata routes below it, so an agent asking "what can I try before
    // paying?" answered itself with "a demo" and left — while four real
    // endpoints, two of them shipped a week earlier precisely to be tried for
    // free, sat unlisted. The metadata documents stay: an agent that wants to
    // read the contract before spending should find it in the same place.
    free_endpoints: [
      ...FREE_ENDPOINTS,
      { path: '/health', description: 'Health check' },
      { path: '/openapi.json', description: 'OpenAPI 3.1 specification' },
      { path: '/.well-known/x402', description: 'This document' },
      { path: '/.well-known/agents.json', description: 'Agent discovery (A2A spec)' },
    ],
    mcp: {
      http_url: 'https://api.ibanforge.com/mcp',
      stdio: { command: 'npx', args: ['ibanforge-mcp'] },
      // Read from the inventory rather than typed out: this list had been
      // stuck at five names since before the 2026-08-26 release.
      tools: dataTools().map((t) => t.name),
    },
    auth: {
      api_key: {
        scheme: 'bearer',
        token_prefix: 'ifk_',
        // 🚨 La voie la plus courte d'abord : un corps VIDE suffit. C'est ce
        // champ qu'un agent lit avant de décider s'il doit inscrire quelqu'un.
        signup: 'POST /v1/keys/generate with no body at all — no e-mail required',
        // The address in this example must PASS the free-tier signup guard.
        // "you@example.com" did not: example.com is on the disposable-domain
        // blocklist, so every agent that copied this line literally got a 400.
        signup_with_email:
          // L'interdit vient de l'atome, jamais d'une reformulation locale : une
          // réécriture qui le laisserait tomber ici n'était vue par aucun garde.
          `POST /v1/keys/generate with body {"email":"you@company.com"} — optional. ${CONSENT_BOUNDARY}`,
        claim:
          'POST /v1/keys/claim, key in the Authorization header — a mailed 6-digit code gives the full allowance every month, an x402 payment on the key gives it once',
        anonymous_tier_quota: ANONYMOUS_MONTHLY_LIMIT,
        free_tier_quota: FREE_TIER_MONTHLY_LIMIT,
        free_tier_period: 'month',
      },
      x402: {
        scheme: 'exact',
        protocol: 'x402',
        version: 2,
        // v1 clients are not turned away: the paywall reads an X-PAYMENT
        // signature as readily as a v2 PAYMENT-SIGNATURE one. Only the
        // announcement moved.
        accepts_legacy_v1_payments: true,
        payment_header: 'PAYMENT-SIGNATURE',
        docs: 'https://x402.org',
      },
    },
  });
};

discovery.get('/.well-known/x402', x402Document);
discovery.get('/.well-known/x402.json', x402Document);

// ──────────────────────────────────────────────────────────────────────────────
// /.well-known/oauth-protected-resource — RFC 9728 (MCP OAuth discovery)
// MCP spec 2025-03-26+ clients query this. Returning 404 makes them give up.
// We don't require OAuth (we use API keys + x402), so we return minimal metadata
// that points clients to the actual auth methods.
// ──────────────────────────────────────────────────────────────────────────────

const oauthResourceMetadata = {
  resource: 'https://api.ibanforge.com',
  resource_documentation: 'https://ibanforge.com/docs',
  bearer_methods_supported: ['header'],
  // No OAuth required. Use API key (Bearer ifk_*) or x402 payment.
  authentication_methods: [
    {
      type: 'api_key',
      description:
        `Free tier: ${ANONYMOUS_MONTHLY_LIMIT} requests/month with no e-mail (POST /v1/keys/generate with an empty body), ` +
        `${FREE_TIER_MONTHLY_LIMIT} a month once the key is claimed at POST /v1/keys/claim.`,
      docs: 'https://ibanforge.com/docs',
    },
    {
      type: 'x402',
      description: 'Pay-per-call USDC micropayments on Base L2.',
      docs: 'https://api.ibanforge.com/.well-known/x402',
    },
  ],
};

discovery.get('/.well-known/oauth-protected-resource', (c) => c.json(oauthResourceMetadata));

/**
 * The same document for the hosted MCP transport, said the way /mcp works.
 *
 * Until the review of 24/09/2026 this copied the API's metadata and announced an
 * API key and x402 for /mcp, which then read neither. Since 07.10.2026
 * (Claude-Alain's decision, point 7) /mcp reads an OPTIONAL key in the
 * `Authorization: Bearer` or `X-API-Key` header and counts the calls against
 * it exactly as the REST API does; without one it answers the keyless weekly
 * allowance per source. x402 is still not read here. It answers 200 rather than
 * 404, for the reason given below (clients that cannot tell "no auth here" from
 * "server broken"), and it names no authorization server: there is no OAuth,
 * and the key is never required.
 *
 * 🚨 `bearer_methods_supported` stays EMPTY on purpose. RFC 9728 speaks of
 * OAuth access tokens there, and an `ifk_` key is not one; and Claude reads
 * this document at the "Review detected authentication settings" step of
 * adding a connector, so a change no real client was tried against could stop
 * the keyless connector from being added at all. The optional key is said in
 * `authentication_methods` and `note`, which no client acts on blindly.
 */
const MCP_RESOURCE_METADATA = {
  resource: 'https://api.ibanforge.com/mcp',
  resource_documentation: 'https://ibanforge.com/docs/mcp',
  bearer_methods_supported: [] as string[],
  authentication_methods: [
    {
      type: 'api_key',
      required: false,
      header: 'Authorization: Bearer ifk_… (or X-API-Key: ifk_…)',
      description:
        'Optional. With a key, tool calls count against it exactly as on the REST API (same allowance, ' +
        'same units, same refusals). A key in the URL is not read.',
      docs: 'https://ibanforge.com/docs/mcp',
    },
  ] as unknown[],
  note:
    'The hosted MCP transport needs no credential: without one it answers a keyless weekly allowance per ' +
    'source address. An optional API key in the Authorization or X-API-Key header is read and counted as on ' +
    'the REST API (https://api.ibanforge.com/v1). No OAuth and no x402 on this transport.',
};

discovery.get('/.well-known/oauth-protected-resource/mcp', (c) => c.json(MCP_RESOURCE_METADATA));

// RFC 9728 inserts the well-known segment before the resource path, which the
// route above already serves. Plenty of MCP clients append it instead, and on
// one single day that spelling was requested over and over by dozens of distinct IPs and
// answered 404. A 404 there is worse than unhelpful: the client cannot tell
// "this server needs no OAuth" from "this server is broken".
discovery.get('/mcp/.well-known/oauth-protected-resource', (c) => c.json(MCP_RESOURCE_METADATA));

// We deliberately do NOT serve /.well-known/oauth-authorization-server. There
// is no authorization server; a 404 is the correct RFC 8414 signal and lets a
// client fall through to the API-key or x402 path advertised above.

// ──────────────────────────────────────────────────────────────────────────────
// /.well-known/agents.json — A2A agent discovery (emerging standard).
// Served at the canonical path and at the agent.json / agents.json /
// agent-directory.json aliases that directory crawlers request
// (a steady monthly stream previously landed in 404). The singular agent.json alias
// intentionally serves the same A2A manifest — better than a 404.
// ──────────────────────────────────────────────────────────────────────────────

const AGENT_MANIFEST = {
  schema_version: 'v1',
  name: 'IBANforge',
  description: positioningOneLine(),
  url: 'https://ibanforge.com',
  contact: 'https://github.com/cammac-creator/ibanforge',
  // One capability per data tool, read from the inventory, then the
  // cross-cutting signals that no single tool owns. The tool-shaped half used
  // to be typed out and had been missing the two 2026-08-26 tools ever since
  // (audit 2026-09-01, MCP-18): a crawler reading this file learned nothing
  // about the only two capabilities it could have exercised for free.
  //
  // The cross-cutting names say what is checked, not what it resembles
  // (24/09/2026): `vop_check` and `sanctions_screening` read as a name check
  // and a screening of the payee, and assistants repeated them as such.
  // `swift_lookup` duplicated `bic_lookup` and suggested a SWIFT feed we do
  // not hold.
  capabilities: [
    ...dataTools()
      .map((t) => t.capability)
      .filter((slug): slug is string => slug !== null),
    'bank_code_register_check',
    'bank_level_sanctions_screening',
    'vop_readiness',
    'emi_classification',
    'viban_detection',
    'country_risk_scoring',
  ],
  payment: {
    protocol: 'x402',
    network: NETWORK,
    asset: USDC_BASE,
    discovery: 'https://api.ibanforge.com/.well-known/x402',
  },
  interfaces: [
    {
      type: 'rest',
      url: 'https://api.ibanforge.com',
      spec: 'https://api.ibanforge.com/openapi.json',
    },
    { type: 'mcp', transport: 'http', url: 'https://api.ibanforge.com/mcp' },
    { type: 'mcp', transport: 'stdio', package: 'ibanforge-mcp' },
  ],
};

for (const path of [
  '/.well-known/agents.json',
  '/.well-known/agent.json',
  '/agents.json',
  '/agent-directory.json',
  '/.well-known/agent-directory.json',
]) {
  discovery.get(path, (c) => c.json(AGENT_MANIFEST));
}

// ──────────────────────────────────────────────────────────────────────────────
// /.well-known/agent-card.json — the IANA path of the A2A protocol (Linux
// Foundation). Until 2026-08 this path served AGENT_MANIFEST, whose shape is
// the late ai-plugin.json dialect: every A2A client failed at parse time on
// the five REQUIRED fields (protocolVersion, version, skills,
// defaultInputModes, defaultOutputModes). a steady monthly stream from dozens of distinct IPs
// were fetching a document none of them could read.
//
// Honesty note: IBANforge is a tool-style API, not a conversational A2A
// agent — there is no message/send endpoint. The card is spec-shaped so
// crawlers and registries can index the skills, and it says so in plain
// text; preferredTransport is HTTP+JSON (not JSONRPC) and the description
// routes real integrations to MCP/REST.
// ──────────────────────────────────────────────────────────────────────────────

interface A2ASkillDetail {
  description: string;
  tags: string[];
  examples?: string[];
}

/**
 * The search-facing half of each A2A skill, keyed by tool name.
 *
 * A directory indexes on tags and on the wording, so these stay written by
 * hand; the LIST of skills comes from the inventory. A tool with no entry here
 * still ships a skill, described by its inventory sentence and with no tags,
 * which is a thin entry rather than a missing one.
 */
const A2A_SKILL_DETAIL: Record<string, A2ASkillDetail> = {
  validate_iban: {
    description: `Structure (mod-97 + country BBAN) in ${F.claim.countries} countries, the issuing bank and BIC with their source, a bank-code verdict from the national register in ${REGISTER_CODES} (a miss there means not allocated), type of issuer (bank, digital bank, e-money or payment institution: a virtual-IBAN signal), the SEPA schemes that reach the bank (from the EPC scheme registers when they list it, from its country otherwise) and whether the EPC VoP register lists it as ready.`,
    tags: ['iban', 'validation', 'bank-code', 'national-register', 'sepa', 'vop', 'bank'],
    examples: ['Validate DE89370400440532013000 and tell me the issuing bank.'],
  },
  batch_validate_iban: {
    description:
      'Up to 100 IBANs per call, one credit per IBAN, same enrichment as single validation.',
    tags: ['iban', 'batch', 'payout'],
  },
  lookup_bic: {
    description: `Resolve a BIC: bank name, city, country, LEI, address where published. ${bicDirectorySentence({ withCount: true })}`,
    tags: ['bic', 'swift', 'lei'],
  },
  lookup_ch_clearing: {
    description:
      'BC-Nummer / IID against the SIX BankMaster (1,100+ entries): institution, seat address, SIC/euroSIC/instant participation, QR-IID semantics.',
    tags: ['swiss', 'clearing', 'qr-iid', 'six'],
  },
  check_compliance: {
    description: `Bank-level triage: ${BANK_LEVEL_SANCTIONS}; FATF lists; SEPA Instant reachability; whether the EPC VoP register lists the bank as ready; a 0-100 risk score.`,
    tags: ['sanctions', 'fatf', 'risk', 'compliance'],
  },
  validate_payment_reference: {
    description:
      'RF/ISO 11649, Swiss QRR, Belgian OGM/VCS and Finnish viitenumero checksums, each against the dated document that publishes the rule, plus the QRR/QR-IBAN pairing verdict when an IBAN is supplied. Free, no key.',
    tags: ['payment-reference', 'iso-11649', 'qr-bill', 'ogm', 'free'],
    examples: [
      'Is RF18539007547034 a valid creditor reference, and may it travel with this Swiss IBAN?',
    ],
  },
  check_postal_address: {
    description:
      "Conformity of a structured ISO 20022 postal address against one rail's published rules (sps, hvps_plus, fedwire), one finding per rule with its source document and date. Free, no key.",
    tags: ['iso-20022', 'postal-address', 'sps', 'hvps-plus', 'fedwire', 'free'],
    examples: ['Does this ISO 20022 address pass the Swiss SPS rules before I build the pain.001?'],
  },
  check_swiss_qr_bill: {
    description:
      'Rule-by-rule check of a Swiss QR-bill payload (SPC text): header, QR-IBAN and reference pairing, checksums, amount, currency, and structured (S) versus combined (K) addresses (' +
      COMBINED_ADDRESS_CLAUSE +
      '), with a proposed structured form for combined addresses. Free.',
    tags: ['swiss', 'qr-bill', 'qr-iban', 'iso-20022', 'postal-address', 'free'],
    examples: [
      'Does this QR-bill still carry a combined (type K) creditor address that the bank may refuse at payment?',
    ],
  },
};

const A2A_AGENT_CARD = {
  // A2A 1.0: the normative proto consolidates url/transport/version into
  // supportedInterfaces, and protocol versions are Major.Minor by spec
  // ("0.3", "1.0" — patch versions SHOULD NOT be used). The flat
  // protocolVersion/url/preferredTransport siblings are the 0.3-era
  // spelling, kept on purpose: the crawlers that read this card today
  // still look there, and unknown members are harmless to 1.0 validators.
  protocolVersion: '1.0',
  supportedInterfaces: [
    { url: 'https://api.ibanforge.com', protocolBinding: 'HTTP+JSON', protocolVersion: '1.0' },
  ],
  name: 'IBANforge',
  // The first half is the shared one line (src/lib/positioning.ts); the second
  // is the honesty note this card cannot drop.
  description:
    `${positioningOneLine()} It does not check the payee's name. ` +
    'Also Swiss clearing (SIX BankMaster) and the UK modulus check. IBANforge is a tool-style API ' +
    '(REST + MCP), not a conversational A2A agent: integrate via the MCP server at ' +
    'https://api.ibanforge.com/mcp (or `npx -y ibanforge-mcp`), or the REST API described by ' +
    'the OpenAPI document. This card exists so A2A-aware crawlers can index the skills.',
  url: 'https://api.ibanforge.com',
  preferredTransport: 'HTTP+JSON',
  provider: {
    organization: 'IBANforge',
    url: 'https://ibanforge.com',
  },
  version: SERVER_VERSION,
  documentationUrl: 'https://ibanforge.com/docs',
  capabilities: {
    streaming: false,
    pushNotifications: false,
    // 1.0 spelling (the extended-card flag relocated into capabilities) next
    // to the 0.3-era stateTransitionHistory, kept for older readers.
    extendedAgentCard: false,
    stateTransitionHistory: false,
  },
  securitySchemes: {
    apiKey: {
      type: 'apiKey',
      in: 'header',
      name: 'Authorization',
      description:
        `Bearer ifk_… — a free key with no e-mail: POST /v1/keys/generate with no body at all (${ANONYMOUS_MONTHLY_LIMIT} req/month), ` +
        `POST /v1/keys/claim lifts it to ${FREE_TIER_MONTHLY_LIMIT} a month. x402/USDC accepted on paid routes without any key.`,
    },
  },
  defaultInputModes: ['application/json'],
  defaultOutputModes: ['application/json'],
  // Skills come from the inventory's data tools, so the card cannot advertise
  // fewer capabilities than the server serves. It advertised five out of seven
  // from 2026-08-26 to 2026-09-01 because the list was written out by hand
  // here, and this card is one of the two documents agent directories read
  // first (audit 2026-09-01, DX-01 and MCP-16). Tags, examples and the longer
  // wording stay hand-written below: they are what makes a skill findable by
  // search, and no inventory sentence can guess them.
  skills: dataTools().map((tool) => {
    const extra = A2A_SKILL_DETAIL[tool.name];
    return {
      id: tool.name,
      name: tool.title,
      description: extra?.description ?? tool.description,
      tags: extra?.tags ?? [],
      ...(extra?.examples ? { examples: extra.examples } : {}),
    };
  }),
};

discovery.get('/.well-known/agent-card.json', (c) => c.json(A2A_AGENT_CARD));

// ──────────────────────────────────────────────────────────────────────────────
// /.well-known/api-catalog (RFC 9727) + /apis.json (apisjson.org).
//
// API Evangelist re-scored the product on 2026-08-03: agent_readiness 0.0,
// band "human-only", mcp_server:false, spec_presence:false — every one of
// those refutable with a single request. Their scanner (and the wider family
// of API crawlers) looks for exactly these two discovery files, both of which
// answered 404 here. Serving them is the code-shaped half of the fix; the
// figures come from the live dataset like every other served surface.
// ──────────────────────────────────────────────────────────────────────────────

const API_CATALOG = {
  linkset: [
    {
      anchor: 'https://api.ibanforge.com',
      'service-desc': [
        { href: 'https://api.ibanforge.com/openapi.json', type: 'application/json' },
      ],
      'service-doc': [{ href: 'https://ibanforge.com/docs', type: 'text/html' }],
      'service-meta': [
        { href: 'https://api.ibanforge.com/llms.txt', type: 'text/plain' },
        { href: 'https://api.ibanforge.com/.well-known/x402', type: 'application/json' },
        {
          href: 'https://api.ibanforge.com/.well-known/mcp/server-card.json',
          type: 'application/json',
        },
      ],
      status: [{ href: 'https://ibanforge.com/status', type: 'text/html' }],
    },
  ],
};

discovery.get('/.well-known/api-catalog', (c) =>
  c.json(API_CATALOG, 200, { 'Content-Type': 'application/linkset+json' }),
);

const APIS_JSON = {
  name: 'IBANforge',
  description:
    `${positioningOneLine()} ${bicDirectorySentence({ withCount: true })} ` +
    `Also Swiss clearing (${F.claim.chClearing} SIX BankMaster entries) and the UK modulus check.`,
  url: 'https://api.ibanforge.com/apis.json',
  tags: [
    'iban',
    'iban-validation',
    'bic',
    'sepa',
    'verification-of-payee',
    'sanctions-screening',
    'compliance',
    'swiss-qr-bill',
    'switzerland',
    'banking',
    'fintech',
    'mcp',
    'x402',
  ],
  created: '2026-04-01',
  modified: new Date().toISOString().slice(0, 10),
  specificationVersion: '0.21',
  apis: [
    {
      aid: 'ibanforge:ibanforge-api',
      name: 'IBANforge API',
      description:
        `REST + MCP + x402. Free tier: ${ANONYMOUS_MONTHLY_LIMIT} requests/month on a key that needs no e-mail at all, ` +
        `${FREE_TIER_MONTHLY_LIMIT} a month once claimed. ` +
        // Its own sentence since 24/09/2026: the MCP allowance became weekly
        // and took the key's monthly figure, and the two must not share one.
        `Separately, the HTTP MCP transport answers ${MCP_WEEKLY_LIMIT} free tool calls a week per source address with no key at all.`,
      humanURL: 'https://ibanforge.com',
      baseURL: 'https://api.ibanforge.com',
      tags: [
        'iban-validation',
        'bic-lookup',
        'swiss-clearing',
        'verification-of-payee',
        'uk-modulus',
      ],
      properties: [
        { type: 'OpenAPI', url: 'https://api.ibanforge.com/openapi.json' },
        { type: 'MCP-Server', url: 'https://api.ibanforge.com/mcp' },
        { type: 'x402', url: 'https://api.ibanforge.com/.well-known/x402' },
        { type: 'llms-txt', url: 'https://api.ibanforge.com/llms.txt' },
        { type: 'AgentCard', url: 'https://api.ibanforge.com/.well-known/agent-card.json' },
        { type: 'StatusPage', url: 'https://ibanforge.com/status' },
        { type: 'TermsOfService', url: 'https://ibanforge.com/en/legal/terms' },
      ],
      contact: [{ FN: 'IBANforge support', email: 'support@ibanforge.com' }],
    },
  ],
  // The operating contract, one file per question an integrator or an agent
  // asks before committing: what may I do unattended, what does it cost, what
  // are the limits, how do failures look, what happens when something is
  // retired. All of it was already true and already written for humans; an
  // agent choosing between APIs cannot read a pricing page.
  common: [
    { type: 'Website', url: 'https://ibanforge.com' },
    { type: 'Documentation', url: 'https://ibanforge.com/docs' },
    { type: 'Authentication', url: 'https://api.ibanforge.com/auth.md' },
    { type: 'AgenticAccess', url: 'https://api.ibanforge.com/agentic-access.yml' },
    { type: 'AgentCard', url: 'https://api.ibanforge.com/.well-known/agent-card.json' },
    { type: 'MCPServer', url: 'https://api.ibanforge.com/mcp' },
    { type: 'Skills', url: 'https://api.ibanforge.com/skills/index.yml' },
    { type: 'RateLimits', url: 'https://api.ibanforge.com/rate-limits.yml' },
    { type: 'ErrorSemantics', url: 'https://api.ibanforge.com/error-semantics.yml' },
    { type: 'Plans', url: 'https://api.ibanforge.com/plans.yml' },
    { type: 'FinOps', url: 'https://api.ibanforge.com/finops.yml' },
    { type: 'Pricing', url: 'https://ibanforge.com/pricing' },
    { type: 'DeprecationPolicy', url: 'https://api.ibanforge.com/deprecation-policy.md' },
    { type: 'Rules', url: 'https://api.ibanforge.com/rules.yml' },
    { type: 'Conformance', url: 'https://api.ibanforge.com/conformance.yml' },
    { type: 'Roadmap', url: 'https://api.ibanforge.com/roadmap.md' },
    { type: 'Changelog', url: 'https://ibanforge.com/changelog' },
    { type: 'StatusPage', url: 'https://ibanforge.com/status' },
    { type: 'SecurityTxt', url: 'https://api.ibanforge.com/.well-known/security.txt' },
    { type: 'VulnerabilityDisclosure', url: 'https://api.ibanforge.com/.well-known/security.txt' },
    { type: 'APICatalog', url: 'https://api.ibanforge.com/.well-known/api-catalog' },
    { type: 'LlmsText', url: 'https://api.ibanforge.com/llms.txt' },
    { type: 'TermsOfService', url: 'https://ibanforge.com/en/legal/terms' },
    { type: 'PrivacyPolicy', url: 'https://ibanforge.com/en/legal/privacy' },
    { type: 'DataProcessingAgreement', url: 'https://ibanforge.com/en/legal/dpa' },
    { type: 'SourceCode', url: 'https://github.com/cammac-creator/ibanforge' },
    { type: 'Blog', url: 'https://ibanforge.com/en/blog' },
    // Content Signals in the site's robots.txt (search, ai-input and ai-train
    // all allowed, Claude-Alain's choice of 23.11.2026; frontend/lib/robots.ts).
    { type: 'ContentSignal', url: 'https://ibanforge.com/robots.txt' },
  ],
  maintainers: [{ FN: 'IBANforge', email: 'support@ibanforge.com' }],
};

for (const path of ['/apis.json', '/.well-known/apis.json']) {
  discovery.get(path, (c) => c.json(APIS_JSON));
}

// /agents.txt — plain-text discovery index (llms.txt-style), requested by
// directory crawlers (a modest monthly stream previously landed in 404).
const AGENTS_TXT = `# IBANforge — agent & API discovery

${positioningOneLine()}

## Discovery endpoints
- A2A agent card:       https://api.ibanforge.com/.well-known/agent-card.json
- Agent manifest:       https://api.ibanforge.com/.well-known/agents.json
- API catalog (RFC 9727): https://api.ibanforge.com/.well-known/api-catalog
- apis.json:            https://api.ibanforge.com/apis.json
- MCP server card:      https://api.ibanforge.com/.well-known/mcp/server-card.json
- OpenAPI 3.1:          https://api.ibanforge.com/openapi.json
- x402 payment:         https://api.ibanforge.com/.well-known/x402
- MCP server (HTTP):    https://api.ibanforge.com/mcp

## Full agent guide
https://api.ibanforge.com/llms.txt
`;

discovery.get('/agents.txt', (c) =>
  c.text(AGENTS_TXT, 200, { 'Content-Type': 'text/plain; charset=utf-8' }),
);

// ──────────────────────────────────────────────────────────────────────────────
// /.well-known/glama.json — the manifest glama.ai fetches to (re)ingest a
// server. It was requested repeatedly by dozens of distinct IPs in a single day and
// answered 404, while glama's own API still served `tools: []` and a frozen
// "39K+ entries / 75+ countries" description that has since been observed
// resurfacing inside AI-written summaries of the product.
//
// The repository ships a glama.json at its root, but that file is static and
// its counts are hardcoded — which the project CLAUDE.md forbids for anything
// actually served. The served copy therefore derives every figure from the
// live dataset instead.
// ──────────────────────────────────────────────────────────────────────────────

/**
 * Where the glama line of a tool says more than the inventory sentence: the live
 * counts, the bank-level scope of the sanctions check, and the batch rate said
 * to be the x402 rate (a bare "$0.002" reads as the price on every rail).
 * Every key must name a tool of MCP_TOOLS (discovery.test.ts).
 */
export const GLAMA_TOOL_LINES: Readonly<Record<string, string>> = {
  validate_iban: 'Validate a single IBAN with BIC, SEPA, issuer and risk data ($0.005)',
  batch_validate_iban:
    'Validate up to 100 IBANs in one call ($0.002 USDC each via x402; one credit per IBAN on a key)',
  lookup_bic: `Look up a BIC/SWIFT code against ${F.claim.bic} entries ($0.003)`,
  check_compliance: `Bank-level triage: ${BANK_LEVEL_SANCTIONS} + FATF + SEPA reachability + VoP readiness + risk score ($0.02)`,
  lookup_ch_clearing: `Look up a Swiss BC-Nummer / IID with SIC, euroSIC, CHF instant, QR-IID and institution type — ${F.claim.chClearing} entries from the SIX BankMaster ($0.003)`,
};

/**
 * The tools of the hosted server, in the inventory's order: the same list as the
 * MCP server card's `available_tools`. Until 19/11/2026 this manifest wrote five
 * of them by hand while the server exposed eleven. It is a list of the tools a
 * client will find, not a catalogue of capabilities for sale: the three tools
 * that write (feedback and the key grant) are in it, as in `available_tools`.
 */
function glamaTools(): Array<{ name: string; description: string }> {
  return MCP_TOOLS.map((tool) => ({
    name: tool.name,
    description:
      GLAMA_TOOL_LINES[tool.name] ??
      `${tool.description.replace(/\.$/, '')} (${priceLabel(tool.price)})`,
  }));
}

const GLAMA_MANIFEST = {
  $schema: 'https://glama.ai/mcp/schemas/server.json',
  maintainers: ['cammac-creator'],
  name: 'IBANforge',
  description:
    `${serverDescription()} Also Swiss clearing with payment-rail participation ` +
    `(${F.claim.chClearing} SIX BankMaster entries) and a 0-100 risk score. ` +
    `MCP-native over HTTP and stdio; prepaid packs by card, or x402 micropayments on Base L2; ` +
    `and a free API key that needs no e-mail.`,
  homepage: 'https://ibanforge.com',
  repository: 'https://github.com/cammac-creator/ibanforge',
  documentation: 'https://ibanforge.com/docs/mcp',
  categories: ['finance', 'compliance', 'data-validation', 'banking'],
  keywords: [
    'iban',
    'bic',
    'swift',
    'sepa',
    'vop',
    'swiss-clearing',
    'bc-nummer',
    'qr-iid',
    'fintech',
    'compliance',
    'risk-scoring',
    'x402',
    'micropayments',
    'mcp',
  ],
  tools: glamaTools(),
};

discovery.get('/.well-known/glama.json', (c) => c.json(GLAMA_MANIFEST));

// /.well-known/security.txt — RFC 9116. Probed by a steady trickle of distinct IPs; several
// directory scorers treat its absence as a maturity signal.
// One reporting channel everywhere (site, API, SECURITY.md, Legal Notice): the support
// mailbox, which is read, with "SECURITY" in the subject. RFC 9116 makes Expires mandatory.
const SECURITY_TXT = `Contact: mailto:support@ibanforge.com
Expires: 2027-04-01T00:00:00.000Z
Preferred-Languages: en, fr, de
Canonical: https://api.ibanforge.com/.well-known/security.txt
Policy: https://github.com/cammac-creator/ibanforge/blob/main/SECURITY.md
`;

discovery.get('/.well-known/security.txt', (c) =>
  c.text(SECURITY_TXT, 200, { 'Content-Type': 'text/plain; charset=utf-8' }),
);

// ──────────────────────────────────────────────────────────────────────────────
// Dead Stripe placeholders. The landing page shipped literal
// href="STRIPE_PAYMENT_LINK_*" anchors between 2026-05-12 and 2026-06-19,
// rewritten only by client-side JS — which crawlers never run. The HTML is
// fixed, but the URLs live on in caches: on 2026-07-28 the three paths were
// still drawing dozens of distinct IPs each. A 301 both rescues that traffic and
// tells the indexes holding the bad URL where the real one is.
// ──────────────────────────────────────────────────────────────────────────────

for (const [suffix, bundle] of [
  ['1K', '1k'],
  ['5K', '5k'],
  ['25K', '25k'],
] as const) {
  discovery.get(`/STRIPE_PAYMENT_LINK_${suffix}`, (c) => c.redirect(PAYMENT_LINKS[bundle], 301));
}

// www-only pages probed on the api host. Claude Code fetched /pricing and
// /en/docs here and got 404 while ibanforge.com serves both; /docs already
// redirected, these did not. Measured on Claude-User traffic, 2026-07-28.
discovery.get('/pricing', (c) => c.redirect(PRICING_PAGE, 302));
for (const lang of ['en', 'de', 'fr']) {
  discovery.get(`/${lang}/docs`, (c) => c.redirect(`https://ibanforge.com/${lang}/docs`, 302));
}

// ──────────────────────────────────────────────────────────────────────────────
// Second sweep of the same log, 2026-07-29. The first pass filtered out
// anything resembling a scanner probe and threw the baby out with it.
// ──────────────────────────────────────────────────────────────────────────────

// Sibling of the oauth probe fixed above: clients that append the well-known
// segment to /mcp ask for both. A heavy stream from dozens of distinct IPs.
discovery.get('/mcp/.well-known/mcp', (c) =>
  c.json({
    name: 'IBANforge',
    url: 'https://api.ibanforge.com/mcp',
    transport: 'streamable-http',
    server_card: 'https://api.ibanforge.com/.well-known/mcp/server-card.json',
  }),
);

// OpenAPI under the two names tooling reaches for besides /openapi.json.
// A handful of distinct IPs each.
discovery.get('/swagger.json', (c) => c.redirect('/openapi.json', 301));
discovery.get('/api/openapi.json', (c) => c.redirect('/openapi.json', 301));

// /sse is the pre-streamable MCP transport; /mcp. is a client-side bug that
// leaves the trailing dot on. A steady trickle of distinct IPs. 308 keeps the method, so
// a JSON-RPC POST survives the hop instead of degrading to GET.
discovery.get('/sse', (c) => c.redirect('/mcp', 308));
discovery.all('/mcp.', (c) => c.redirect('/mcp', 308));

// Not agent discovery, but the two largest plain 404s on the service: 366 and
// Dozens of distinct IPs. Both exist on the www host.
discovery.get('/favicon.ico', (c) => c.redirect('https://ibanforge.com/favicon.ico', 301));
discovery.get('/sitemap.xml', (c) => c.redirect('https://ibanforge.com/sitemap.xml', 301));

// ──────────────────────────────────────────────────────────────────────────────
// Third sweep, 2026-07-30, read off the Clients Bot tab: what the first two
// passes left. Counts are hits over the ninety days to 30/07.
// ──────────────────────────────────────────────────────────────────────────────

// The largest single 404 left on the service, and it was never a missing page:
// APIHub-HealthCheck POSTs the API root relentlessly. 404 tells a health
// checker the API is not there; 405 with Allow tells it the API is there and
// the verb was wrong, which is what actually happened. GET and HEAD fall
// through to the landing page, which is mounted after this router.
discovery.on(['POST', 'PUT', 'PATCH', 'DELETE'], '/', (c) =>
  c.json(
    {
      error: 'method_not_allowed',
      message: 'The API root answers GET and HEAD. See /openapi.json for the endpoints.',
    },
    405,
    { Allow: 'GET, HEAD' },
  ),
);

// RFC 9116 puts security.txt under /.well-known; a copy at the root would be a
// second thing to keep in step with the first. A steady stream, one scanner.
discovery.get('/security.txt', (c) => c.redirect('/.well-known/security.txt', 301));

// Clients that assume every API lives under /api. 308 keeps the method, so a
// JSON-RPC POST survives. A modest stream across a handful of agents.
discovery.all('/api/mcp', (c) => c.redirect('/mcp', 308));

// NOT served, deliberately: /.well-known/oauth-authorization-server and its
// /mcp sibling, a heavy stream from aisec-registry. RFC 8414 metadata describes an
// OAuth authorization server, and we do not run one — authentication here is an
// API key or an x402 payment, which is what the protected-resource document
// already says. Publishing a document there would misrepresent us to a security
// registry. 404 is the honest answer and it stays.

export { discovery };
