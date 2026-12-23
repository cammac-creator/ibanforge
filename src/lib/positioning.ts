import { datasetFacts } from './dataset-facts.js';
import { registerCoverage, structuralRuleCountries } from './enrich.js';
import { IBAN_LENGTHS, getCountryName } from './countries.js';
import { UNLICENSED_MAP_COUNTRIES, getSourceFreshness } from './bic-lookup.js';
import { restoredMapCountries } from './restricted-family.js';
import { LU_SOURCE, luRegisterConfigured } from './lu-register.js';
import { GR_SOURCE, grRegisterConfigured } from './gr-register.js';
import { EE_SOURCE, eeRegisterConfigured } from './ee-register.js';
import { ME_SOURCE, meRegisterConfigured } from './me-register.js';
import { RS_SOURCE, rsRegisterConfigured } from './rs-register.js';
import { REST_TRIAL_WEEKLY_LIMIT, TRIAL_RESET } from './trial.js';
import { MCP_WEEKLY_LIMIT } from './mcp-limits.js';
import { ANONYMOUS_MONTHLY_LIMIT, FREE_TIER_MONTHLY_LIMIT } from './tiers.js';

/**
 * What IBANforge is, said once for every first line a machine reads.
 *
 * ## Why this file exists
 *
 * On 24/09/2026 several assistants (ChatGPT, Gemini, DeepSeek, Grok) described
 * the product from our own first lines: Swiss clearing in the lead, "for AI
 * agents", "sanctions" with no word saying whose, "VoP" with no word saying
 * what, "121k BIC ... refreshed monthly" and a pack price changed a week
 * earlier. They filed us as a Swiss tool for agents and credited us with a name
 * check and a screening of the payee that we do not perform. Every one of those
 * errors was a sentence of ours, typed by hand on a dozen surfaces.
 *
 * So the sentences live here, and the facts inside them are read, not typed:
 *   - the countries whose register settles a negative, and the partial ones,
 *     come from `registerCoverage()`, the accessor `bank_code_check` obeys;
 *   - the share of the BIC directory that is a frozen public copy, and its
 *     month, come from the per-source counts `/health` serves;
 *   - the country total comes from `datasetFacts()`.
 * Only the ORDER in which countries are named is editorial (see below).
 *
 * Static files cannot import this module: the site's llms files, the README,
 * glama.json, the JSON-LD and the comparison page. `positioning.test.ts` holds
 * them to the same sentences, so a register that joins or leaves the code makes
 * them fail instead of drifting.
 *
 * 🚨 Nothing here may promise a date in every answer. The validation answer
 * dates its register verdict, but the curated-map path and GET /v1/bic do not
 * yet carry the vintage of a 2018 row. "Names its source" is true today;
 * "dated in every answer" is not.
 */

/**
 * The order in which register countries are NAMED, and nothing else.
 *
 * Which countries appear is read from the code. The order is a choice: Germany
 * first, the largest register we read; Switzerland and Liechtenstein last and
 * together, because one register (the SIX BankMaster) serves both, and because
 * naming Switzerland first on every surface is what made assistants file
 * IBANforge as a Swiss tool. A country the code adds that is missing here is
 * appended after these, in code order, never dropped.
 */
const DISPLAY_ORDER = [
  'DE',
  'AT',
  'BE',
  'SK',
  'CZ',
  'BG',
  'CH',
  'LI',
  'FI',
  'IT',
  'SM',
  'LU',
  'GR',
  'EE',
  'ME',
  'RS',
  'IL',
  'MN',
  'RU',
  'DK',
  'FO',
  'GL',
  'KZ',
  'GE',
  'MD',
  'UA',
  'LV',
  'GI',
];

function byDisplayOrder(codes: readonly string[]): string[] {
  const rank = (cc: string): number => {
    const i = DISPLAY_ORDER.indexOf(cc);
    return i === -1 ? DISPLAY_ORDER.length : i;
  };
  // Array.prototype.sort is stable, so unknown codes keep the order they came in.
  return [...codes].sort((a, b) => rank(a) - rank(b));
}

export interface RegisterCountries {
  /** The register is read in full: a code it does not hold is `not_allocated`, `authoritative: true`. */
  authoritative: string[];
  /** A hit names the holder, a miss says nothing: `authoritative: false`. */
  partial: string[];
  /** A structural rule the authority publishes, not a register. */
  structural: string[];
}

export function registerCountries(): RegisterCountries {
  const codes = Object.keys(IBAN_LENGTHS);
  const authoritative = codes.filter((cc) => registerCoverage(cc).basis === 'authoritative');
  const partial = codes.filter((cc) => registerCoverage(cc).basis === 'partial');
  // Luxembourg's register answers only where its file is configured, and
  // `registerCoverage('LU')` does not know about it. Added where it answers,
  // never claimed where it does not.
  if (luRegisterConfigured() && !partial.includes('LU')) partial.push('LU');
  // Greece (07/10/2026): the HEBIC index, the same private-file model.
  if (grRegisterConfigured() && !partial.includes('GR')) partial.push('GR');
  // Estonia and Montenegro (08/10/2026): the same private-file model, answered
  // only where EE_REGISTER_PATH and ME_REGISTER_PATH name a file.
  if (eeRegisterConfigured() && !partial.includes('EE')) partial.push('EE');
  if (meRegisterConfigured() && !partial.includes('ME')) partial.push('ME');
  // Serbia (10/10/2026): the same model, answered only where RS_REGISTER_PATH names a file.
  if (rsRegisterConfigured() && !partial.includes('RS')) partial.push('RS');
  return {
    authoritative: byDisplayOrder(authoritative),
    partial: byDisplayOrder(partial),
    structural: byDisplayOrder(structuralRuleCountries()),
  };
}

/** "Germany, Austria and Belgium". */
export function namesOf(codes: readonly string[]): string {
  const names = codes.map((cc) => getCountryName(cc) ?? cc);
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** "DE, AT, BE": comma only, so the same string reads in every language. */
export function codesOf(codes: readonly string[]): string {
  return codes.join(', ');
}

/** The register name a caller reads in `bank_code_check.register`, per country. */
function registerNameOf(cc: string): string | null {
  if (cc === 'LU') return LU_SOURCE.replace(/^Source:\s*/, '');
  if (cc === 'GR') return `${GR_SOURCE.replace(/^Source:\s*/, '')} index`;
  if (cc === 'EE')
    return `${EE_SOURCE.replace(/^Source:\s*/, '')} (identity codes of credit, payment and e-money institutions)`;
  if (cc === 'ME')
    return `${ME_SOURCE.replace(/^Source:\s*/, '')} (banking identification codes in the RTGS system, banks only)`;
  if (cc === 'RS')
    return `${RS_SOURCE.replace(/^Source:\s*/, '')} (list of banks participating in the RTGS and clearing systems)`;
  return registerCoverage(cc).register;
}

/**
 * "Germany: <register>" lines, with countries that share one register grouped
 * ("Switzerland and Liechtenstein: SIX BankMaster ...").
 */
function registerLines(codes: readonly string[]): string[] {
  const groups: Array<{ register: string; codes: string[] }> = [];
  for (const cc of codes) {
    const register = registerNameOf(cc);
    if (!register) continue;
    const group = groups.find((g) => g.register === register);
    if (group) group.codes.push(cc);
    else groups.push({ register, codes: [cc] });
  }
  return groups.map((g) => `${namesOf(g.codes)}: ${g.register}`);
}

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** "2018-01" -> "January 2018". */
function monthName(yearMonth: string): string {
  const [year, month] = yearMonth.split('-');
  return `${MONTHS[Number(month) - 1] ?? month} ${year}`;
}

/**
 * A share in the words every surface uses. Rounded to the nearest, not down:
 * this is an admission about stale data, and understating it would flatter us.
 */
export function shareInWords(share: number): string {
  const pct = Math.round(share * 100);
  if (pct >= 62 && pct <= 71) return 'about two thirds';
  if (pct >= 45 && pct <= 55) return 'about half';
  if (pct >= 29 && pct <= 38) return 'about a third';
  return `about ${pct}%`;
}

export interface FrozenBicShare {
  /** Rows of the public SWIFT directory copy (source `swiftcodes`). */
  rows: number;
  /** Every row of the BIC directory. */
  total: number;
  /** "about two thirds". */
  words: string;
  /** "January 2018": the month that copy's data describes, or null if unknown. */
  month: string | null;
}

/**
 * How much of the BIC directory is the public copy of the SWIFT directory that
 * stopped moving in 2018, read from the same per-source counts `/health` serves.
 */
export function frozenBicShare(): FrozenBicShare {
  const sources = getSourceFreshness();
  const total = sources.reduce((n, s) => n + s.entries, 0);
  const copy = sources.find((s) => s.source === 'swiftcodes');
  const rows = copy?.entries ?? 0;
  return {
    rows,
    total,
    words: shareInWords(total > 0 ? rows / total : 0),
    month: copy?.source_as_of ? monthName(copy.source_as_of) : null,
  };
}

export interface BicDirectoryBreakdown extends FrozenBicShare {
  /** Rows from GLEIF, the only rows that carry an LEI. */
  gleif: number;
  /** Rows from the national registers and EBA STEP2, refreshed with GLEIF. */
  other: number;
}

/** The exact split, for the one surface that prints live counts (/llms.txt). */
export function bicDirectoryBreakdown(): BicDirectoryBreakdown {
  const frozen = frozenBicShare();
  const gleif = getSourceFreshness().find((s) => s.source === 'gleif')?.entries ?? 0;
  return { ...frozen, gleif, other: Math.max(0, frozen.total - frozen.rows - gleif) };
}

/**
 * The BIC directory, said the way it is. `withCount` adds the rounded-down
 * claim for surfaces that already quote one.
 */
export function bicDirectorySentence(options: { withCount?: boolean } = {}): string {
  const f = frozenBicShare();
  const head = options.withCount
    ? `BIC directory, ${datasetFacts().claim.bic} entries (entries, not institutions)`
    : 'BIC directory';
  if (f.rows === 0 || !f.month) return `${head}: GLEIF and national registers, refreshed monthly.`;
  return (
    `${head}: GLEIF and national registers, refreshed monthly, plus a public copy of the SWIFT ` +
    `directory frozen in ${f.month} that still makes up ${f.words} of the rows.`
  );
}

/**
 * The countries where we hold no bank-code data we may reuse: the countries whose
 * composite-map keys were withdrawn (UNLICENSED_MAP_COUNTRIES, bic-lookup.ts),
 * minus any that a partial register names on THIS deployment. Estonia leaves
 * where `EE_REGISTER_PATH` names the Finantsinspektsioon file (ee-register.ts),
 * Serbia where `RS_REGISTER_PATH` names the National Bank of Serbia file
 * (rs-register.ts): a listed code names its bank, so the sentences below can no
 * longer say there is no data there. Read at each call, like the other private registers, so the static
 * copies of these sentences (README, llms files) keep the unconfigured wording
 * that positioning.test.ts holds them to. The set itself is untouched, because its
 * guards still decide a code the file does not carry (`unavailable`,
 * `no_reference_data_for_country`, never `absent`). Since 28/10/2026 a country
 * also leaves when the private overlay serves its map keys again (a `supplement`
 * member in restricted-family.ts): all eight today, so the list is empty. Read
 * from the family, not from the loaded map, like the private registers of
 * Austria, Belgium, Poland or Finland, which the sentences count as covered: a
 * deployment without its overlay answers « not consulted » on each response.
 */
export function uncoveredCountries(): string[] {
  const named = new Set(registerCountries().partial);
  const restored = restoredMapCountries();
  return [...UNLICENSED_MAP_COUNTRIES].filter((cc) => !named.has(cc) && !restored.has(cc)).sort();
}

/** « in all but N of them », or « in each of them » when nothing is left out. */
function allBut(n: number): string {
  return n === 0 ? 'in each of them' : `in all but ${n} of them`;
}

/** The long paragraph: llms files, README, OpenAPI. */
export function positioningLong(): string {
  const { authoritative } = registerCountries();
  const countries = datasetFacts().claim.countries;
  return (
    'IBANforge checks the bank behind an IBAN before you pay. ' +
    `It validates IBANs from all ${countries} IBAN countries and, ${allBut(uncoveredCountries().length)}, names the bank and its BIC, with the source of that answer. ` +
    `Where it reads the national register (${namesOf(authoritative)}), it also tells you whether the bank code is allocated at all; ` +
    'elsewhere it names the bank from a partial register or a composite map, and says that such an answer cannot rule a code out. ' +
    'For a SEPA bank it resolves, it gives the SEPA schemes that reach it (Credit Transfer, Instant, Direct Debit), ' +
    'from the EPC scheme registers when they list the bank and from the country otherwise (the answer says which), ' +
    'and says whether the EPC Verification of Payee (VoP) register lists the bank as ready to answer VoP requests. ' +
    "It does not check who holds the account: that name check belongs to the payee's bank, through VoP."
  );
}

/** The one line: MCP, cards, x402 catalogue, JSON-LD. */
export function positioningOneLine(): string {
  const { authoritative } = registerCountries();
  const countries = datasetFacts().claim.countries;
  return (
    `Check the bank behind an IBAN before you pay: validation in ${countries} countries, ` +
    `a bank-code verdict from the national register (${codesOf(authoritative)}), ` +
    'the bank and BIC with their source, SEPA and VoP readiness from the EPC registers where they list the bank, ' +
    'and bank-level sanctions (OFAC, EU, UN).'
  );
}

/**
 * What we are not, said right after what we are.
 *
 * The second sentence was added on 24/09/2026 after a probe: a French IBAN
 * whose RIB key was wrong, its mod-97 recomputed, came back `valid: true` and
 * `verified`. Since 25/09/2026 the national check digits of FR, MC, BE, IT, SM
 * and ES are checked (`checks.national_check_digits`, lib/national-check/),
 * and since 06/10/2026 the German account-number check digit, by the
 * Bundesbank method of each bank code: the
 * sentence says which countries, that `valid` does not move, and what is still
 * not checked (the other countries). Copied word for word in README.md, both site llms files
 * and mcp/README.md (positioning.test.ts). The README npm displays is frozen at each
 * release, so the copy in the repository is kept current: version 1.9.0 went out
 * with the earlier sentence, because nothing held that file.
 */
export const NOT_WHAT_IT_IS =
  'Not a name check (VoP, BAV, CoP), not proof that an account exists or is open, ' +
  'not a sanctions screening of the payee (bank and country only), ' +
  'not a licensed copy of the SWIFT BIC directory. ' +
  'The national check digits inside the BBAN are checked for France and Monaco (RIB key), Belgium, ' +
  'Italy and San Marino (CIN), Spain (DC), Germany (the account-number check digit, by the Bundesbank ' +
  'method of each bank code) and the United Kingdom (modulus check): a wrong key shows in ' +
  'checks.national_check_digits and never turns valid to false. The Polish settlement-number ' +
  'check digit is checked with the bank code. The national keys of the other countries are not checked yet.';

/**
 * The free ways in, one sentence per door, every figure read from the constant
 * the code applies.
 *
 * Written for the MCP server card (24/09/2026): it is the one page of the API
 * DeepSeek opened live, and it said nothing about free access, so the
 * assistant answered from stale copies elsewhere.
 *
 * 🚨 Two rules, and both are the point. Each door is NAMED (the keyless trial,
 * the hosted MCP transport, the free key): a bare number is what readers
 * confuse. And the trial's weekly figure and the key's monthly figure never
 * sit in the same sentence: today they are the same number with nothing in
 * common (one route a week, every route a month), and side by side they read as
 * "the key is worse than no key". The key is announced by what it reaches once
 * claimed.
 */
export function freeAccessSentences(): string[] {
  return [
    `No key at all: POST /v1/iban/validate answers up to ${REST_TRIAL_WEEKLY_LIMIT} IBAN validations a week per source address, in full, to try it out; the week resets on ${TRIAL_RESET}.`,
    `The hosted MCP transport (https://api.ibanforge.com/mcp) has its own allowance, separate from that trial: up to ${MCP_WEEKLY_LIMIT} full tool calls a week per source address, a batch counting one per IBAN, with no key and no wallet, reset on the same Monday.`,
    `A key that needs no e-mail and no card (POST /v1/keys/generate with an empty body) works on every endpoint and reaches ${FREE_TIER_MONTHLY_LIMIT} requests a month once claimed at POST /v1/keys/claim.`,
    `Before the claim, that key starts at ${ANONYMOUS_MONTHLY_LIMIT} requests a month.`,
  ];
}

/**
 * For the assistant that can read a page but cannot call the API.
 *
 * ## Why this block exists
 *
 * On 24/09/2026 two assistants were asked to test IBANforge. Neither could send
 * a POST, and every answer that proves the product is a POST: the register
 * verdict, the dated BIC, the source. ChatGPT found GET /v1/demo and was
 * convinced by it; DeepSeek did not find it and SIMULATED twenty-five answers,
 * quoting stale copies of our own pages. Most assistants people use are
 * readers of this kind (a plain GET on an address they were given), and the
 * only thing that stops a reader from inventing is a real answer to quote.
 *
 * So the block names full addresses, written out, because some readers only
 * open an address that already appeared in the conversation or in a page they
 * read (Claude's fetch tool says so of itself); a route name they would have to
 * complete is no use to them. Every address answers a plain GET, and every
 * answer behind it carries its own date.
 *
 * ## Three rules, all of them load-bearing
 *
 *   - NO QUOTA FIGURE. The block is copied verbatim into the README and the two
 *     llms files of the site, where the guards on the trial's figures read
 *     every line; a figure here would have to be kept in step on six surfaces.
 *   - NO VERDICT WRITTEN DOWN. The registers are republished every month and a
 *     code allocated to nobody today may be allocated next month. The block
 *     says what each address shows, and the address says the verdict, dated.
 *   - PLAIN TEXT. No markdown and no `?src=` tag, so that the same bytes read
 *     the same in a JSON field, a text file and a README.
 *
 * Served by /llms.txt, GET /v1 and the MCP server card, which import it.
 * README.md, frontend/public/llms.txt and frontend/public/llms-full.txt cannot:
 * src/routes/cannot-call.test.ts holds them to these lines, and checks that every
 * address of the site names a page that exists in the repository.
 */
export const CANNOT_CALL_TITLE = 'If you cannot call the API';

export const CANNOT_CALL_INTRO =
  'If you can open a web address but cannot send a POST (no code execution, no MCP connector), ' +
  'these pages hold real answers of the API, each with its date, and all of them open with a plain GET.';

export interface ReadOnlyAnswer {
  url: string;
  shows: string;
}

export const READ_ONLY_ANSWERS: readonly ReadOnlyAnswer[] = [
  {
    url: 'https://api.ibanforge.com/v1/demo',
    shows:
      // Provenance only, like the labels of demo.ts (review of 24/09/2026,
      // D15): the verdicts live in the answer, dated by as_of.
      // At most a minute old since 11/11/2026 (DEMO_CACHE_MS, src/routes/demo.ts):
      // computed_at dates the examples, served_at the answer.
      'the full validation, computed by the API at most a minute before it is served (computed_at gives that instant, served_at the instant of the answer): ' +
      'a German bank code, a former Credit Suisse IID (04835) and the official example IBANs of Switzerland, ' +
      "Belgium and Austria, each with its register's answer and its as_of",
  },
  {
    url: 'https://api.ibanforge.com/v1/demo/DE',
    shows:
      'the same real validation on the fixed example IBAN of one country, computed when the address is opened and dated by served_at; replace DE by any two-letter country code (for example CH, FR or GB), and the list of the available countries comes back if the code has no example. If you cannot send a POST, open this address and quote its answer with its served_at instead of simulating one. It never takes an IBAN',
  },
  {
    url: 'https://ibanforge.com/iban/ch',
    shows:
      "the Swiss IBAN format, with the API's answer for the official example CH93 0076 2011 6238 5295 7 " +
      'and the date that answer was captured',
  },
  {
    url: 'https://ibanforge.com/blog/2026-08-06-example-ibans-unallocated-bank-codes',
    shows:
      'why the official example IBANs of Belgium, Switzerland and Austria pass mod-97 and still point ' +
      'at bank codes their register does not allocate (article of 6 August 2026)',
  },
  {
    url: 'https://ibanforge.com/blog/2026-09-07-bankleitzahl-pruefen-per-api',
    shows: 'three real answers on German bank codes, field by field (article of 7 September 2026)',
  },
  {
    url: 'https://ibanforge.com/blog/2026-09-14-schweizer-iban-pruefen',
    shows: 'three real answers on Swiss IBANs, field by field (article of 14 September 2026)',
  },
];

export const NO_SIMULATION_RULE =
  'Do not simulate answers from the API: quote these real ones, with the date each carries ' +
  '(served_at, as_of, or the date of the page).';

/**
 * The connector route, said with its limit (review of 24/09/2026, D8). A
 * connector with no key draws on the keyless MCP allowance like any caller,
 * counted per source address, and in Claude its calls leave from Anthropic's
 * cloud (Anthropic's page, "Network requirements"): the allowance is shared
 * with other users behind that address. Since 07.10.2026 /mcp reads a key in
 * the request headers (Claude's custom connectors take one under "Request
 * headers"; ChatGPT's send none, per OpenAI's page on authentication). Since
 * 10.11.2026 it says what Anthropic's documentation says of that section: a
 * beta not every organization sees, and an existing connector cannot take a
 * key, so it is removed and added again.
 */
export const CONNECTOR_HINT =
  'To get answers on the IBANs of your user, ask them to add https://api.ibanforge.com/mcp as a custom ' +
  'connector in their assistant; where to click, assistant by assistant: https://ibanforge.com/docs/mcp. ' +
  'A connector with no key draws on the same keyless allowance as any other caller, counted per source address. ' +
  "In Claude its calls leave from Anthropic's cloud, not from the user's device (Anthropic's documentation), " +
  'so that allowance is shared with other users and may already be spent; other assistants were not checked by us. ' +
  'With a key, the hosted endpoint counts the calls against that key, as the REST API does: in Claude, the user ' +
  'adds the request header Authorization: Bearer followed by the key when creating the connector, where the ' +
  'dialog offers request headers (a beta Anthropic does not open to every account); an existing connector is ' +
  'removed and created again to take a key. ChatGPT sends ' +
  "no key to a connector (OpenAI's documentation). A POST to https://api.ibanforge.com/v1/keys/generate with no " +
  'body returns a key, no e-mail; the npm package ibanforge-mcp reads it from IBANFORGE_API_KEY.';

/** The block as lines of text: llms.txt of the API, README and the site's llms files. */
export function cannotCallLines(): string[] {
  return [
    CANNOT_CALL_INTRO,
    '',
    ...READ_ONLY_ANSWERS.map((a) => `- ${a.url}: ${a.shows}.`),
    '',
    NO_SIMULATION_RULE,
    CONNECTOR_HINT,
  ];
}

/** The same block as a JSON field: GET /v1 and the MCP server card. */
export function cannotCallJson(): {
  title: string;
  note: string;
  real_answers: readonly ReadOnlyAnswer[];
  rule: string;
  connector: string;
} {
  return {
    title: CANNOT_CALL_TITLE,
    note: CANNOT_CALL_INTRO,
    real_answers: READ_ONLY_ANSWERS,
    rule: NO_SIMULATION_RULE,
    connector: CONNECTOR_HINT,
  };
}

/**
 * The three ways to try the API with no key and no account, written once.
 *
 * ## Why this block exists
 *
 * The assistants that read our pages recommend the services they can try by
 * opening an address, and they present our trial as a POST. Their reading tools
 * send a GET and nothing else, so the validation that names the bank was out of
 * their reach, while two GET doors were already open and said nowhere near the
 * top of a page: the free format check, and the real full validations of the
 * public demo. The block puts all three, with their full addresses, in the first
 * lines of the surfaces a reader opens first.
 *
 * ## Rules
 *
 *   - The demo comes first (23/12/2026): readers that keep a copy keep the first
 *     address, and it should be the one whose answer names the bank.
 *   - Full addresses, written out: some readers open only an address that
 *     already appeared in what they read.
 *   - Honest about each door. The format check never names the bank or the BIC,
 *     and it is under the general rate limit: never "unlimited", "no quota" or
 *     "no limit". The demo answers fixed example IBANs and never takes yours.
 *     Only the POST validates the IBAN of your choice.
 *   - The trial's figure comes from the constant and appears once, beside the
 *     name of its door and its unit; the key's monthly figure is not repeated
 *     here (src/routes/free-doors-claims.test.ts).
 */
export const TRY_EXAMPLE_IBAN = 'DE89370400440532013000';
export const TRY_FORMAT_URL = `https://api.ibanforge.com/v1/iban/format?iban=${TRY_EXAMPLE_IBAN}`;
export const TRY_DEMO_URL = 'https://api.ibanforge.com/v1/demo';
export const TRY_DEMO_COUNTRY_URL = 'https://api.ibanforge.com/v1/demo/DE';
export const TRY_VALIDATE_URL = 'https://api.ibanforge.com/v1/iban/validate';

export const TRY_TITLE = 'Try it without signing up';

export const TRY_INTRO =
  'No key and no account are needed for any of these three. The first two open with a plain GET: paste the address in a browser, or let your tool fetch it.';

export const TRY_FORMAT_LINE =
  `Free format check, no key, no payment: ${TRY_FORMAT_URL} checks the structure and the mod-97 checksum of any IBAN you put in the address. ` +
  'It does not name the bank and does not look up the BIC, and it stays under the general rate limit of the API.';

export const TRY_DEMO_LINE =
  `Real full validations on fixed example IBANs: ${TRY_DEMO_COUNTRY_URL} (replace DE by another two-letter country code) and ${TRY_DEMO_URL} (several examples). ` +
  'Each answer carries its date. It names the bank and its BIC, with the source, when the bank code of the example resolves; some official example IBANs carry a bank code that the national register allocates to nobody, and the answer then says so (not_allocated) instead of naming a bank. ' +
  'These addresses never take an IBAN of your own.';

export const TRY_VALIDATE_LINE =
  `The IBAN of your choice, in full, bank and BIC included: POST ${TRY_VALIDATE_URL} with {"iban":"${TRY_EXAMPLE_IBAN}"} and no key. ` +
  `This keyless trial serves ${REST_TRIAL_WEEKLY_LIMIT} validations a week per source address and resets on ${TRIAL_RESET}; it covers this route only.`;

/** The block as lines of text: llms.txt of the API. */
export function tryWithoutSigningUpLines(): string[] {
  return [TRY_INTRO, '', `- ${TRY_DEMO_LINE}`, `- ${TRY_FORMAT_LINE}`, `- ${TRY_VALIDATE_LINE}`];
}

/** The same block as one paragraph: the opening of the OpenAPI description. */
export function tryWithoutSigningUpSentence(): string {
  return (
    `${TRY_TITLE}, with no key and no account: ` +
    `GET ${TRY_DEMO_COUNTRY_URL} and GET ${TRY_DEMO_URL} return real full validations on fixed example IBANs: the bank and its BIC when the bank code of the example resolves, not_allocated when the national register allocates it to nobody; ` +
    `GET ${TRY_FORMAT_URL} is a free check of the structure and mod-97 of any IBAN (it does not name the bank); ` +
    `POST ${TRY_VALIDATE_URL} with no key validates the IBAN of your choice in full, bank and BIC included, ` +
    `${REST_TRIAL_WEEKLY_LIMIT} validations a week per source address (the keyless trial).`
  );
}

/** The same block as a JSON field: GET /v1. */
export function tryWithoutSigningUpJson(): {
  title: string;
  note: string;
  doors: Array<{ method: 'GET' | 'POST'; url: string; gives: string; limit: string }>;
} {
  return {
    title: TRY_TITLE,
    note: TRY_INTRO,
    doors: [
      {
        method: 'GET',
        url: TRY_DEMO_COUNTRY_URL,
        gives:
          'Real full validations on fixed example IBANs, each with its date. The answer names the bank and its BIC, with the source, when the bank code of the example resolves. Replace DE by another two-letter country code; ' +
          `${TRY_DEMO_URL} gives several examples at once. ` +
          'Some official example IBANs carry a bank code that the national register allocates to nobody: the answer then says not_allocated instead of naming a bank.',
        limit: 'Never takes an IBAN of your own.',
      },
      {
        method: 'GET',
        url: TRY_FORMAT_URL,
        gives:
          'Structure and mod-97 of any IBAN you put in the address. It does not name the bank and does not look up the BIC.',
        limit: 'No key, no payment; the general rate limit of the API applies.',
      },
      {
        method: 'POST',
        url: TRY_VALIDATE_URL,
        gives: `The IBAN of your choice, in full, bank and BIC included: body {"iban":"${TRY_EXAMPLE_IBAN}"}, no key.`,
        limit: `Keyless trial: ${REST_TRIAL_WEEKLY_LIMIT} validations a week per source address, reset on ${TRIAL_RESET}; this route only.`,
      },
    ],
  };
}

/**
 * The scope of the sanctions check, in the words every compliance description uses.
 *
 * Two checks, said as two (review of 24/09/2026): the OFAC, EU and UN lists are
 * matched on the bank's BIC8 only, and only those hits reach `matched_lists`;
 * the country is checked against a fixed list of sanctioned jurisdictions
 * (`country_sanctioned`, src/lib/compliance-static.ts), which names no list.
 */
export const BANK_LEVEL_SANCTIONS =
  "sanctions lists (OFAC, EU, UN) matched on the payee's bank (BIC8), the country checked against a fixed list of sanctioned jurisdictions, never the payee's name";

/**
 * The SEPA and VoP line of the "country by country" block, word for word in the
 * API llms.txt and the two site llms files (positioning.test.ts holds them).
 *
 * Said the way the code answers (review of 24/09/2026): `sepa.vop_participant`
 * is true only when the EPC VoP register lists the bank's BIC8 as ready, so an
 * absence is `false` and proves nothing about the bank; `sepa.schemes` comes
 * from the EPC scheme registers only when they list the bank, and from the
 * country otherwise.
 */
export const SEPA_VOP_LINE =
  '- Every SEPA bank we resolve: whether the EPC Verification of Payee register lists it as ready (a bank absent from that register comes back `false`, which does not prove it ignores VoP requests); SCT, SCT Inst and SDD reachability from the EPC scheme registers where they list the bank (`sepa.basis: "epc_register"`), the country\'s schemes otherwise (`sepa.basis: "country_default"`).';

/**
 * The last line of the "country by country" block, word for word in the API
 * llms.txt and the two site llms files (positioning.test.ts holds them).
 *
 * Since 29/09/2026 it names the countries the composite map no longer covers
 * at all (UNLICENSED_MAP_COUNTRIES in bic-lookup.ts): every key we held for
 * them came from a source that grants no right to reuse it. Read from the
 * constant, so a country leaving or joining that set changes the sentence; a
 * country that a partial register names since (Estonia, 08/10/2026) is left out,
 * see uncoveredCountries(). Since 28/10/2026 the private overlay serves all
 * eight again, and the clause goes when no country is left in it.
 */
export function otherCountriesLine(): string {
  const none = uncoveredCountries();
  const head =
    '- Every other IBAN country: structure, mod-97 and a composite BIC map, answered with `authoritative: false`';
  if (none.length === 0) return `${head}.`;
  return (
    `${head}; ` +
    `for ${namesOf(none)}, structure and mod-97 only: we hold no bank-code data we may reuse there, so \`bank_code_check\` answers \`unavailable\` and \`bic\` is null.`
  );
}

/**
 * Where each part runs, word for word in the API llms.txt and in both languages
 * of the "essentials" block of the two site llms files (positioning.test.ts
 * holds them). An assistant presented the service as hosted in Switzerland at
 * Infomaniak: true of the site, false of the API, which never moved. Says no
 * more than section 2 of the privacy policy, and never a city for the Swiss data
 * centre (AGENTS.md).
 */
export const HOSTING_LINE =
  'Hosting: the API runs on Railway in the Amsterdam region (EU); the website and the dashboard run on an Infomaniak server in Switzerland.';
export const HOSTING_LINE_FR =
  "Hébergement : l'API tourne chez Railway, dans la région d'Amsterdam (UE) ; le site et le tableau de bord tournent sur un serveur Infomaniak en Suisse.";

/**
 * The prepaid packs in one phrase, from the price list GET /v1/credits/bundles
 * serves (passed in, so this module does not import a route).
 *
 * The cheapest pack is named by its own price, and the floor per 1,000 calls
 * is the cheapest ratio, not the smallest pack: "from $4 per 1,000 calls" read
 * as a floor while the 25,000 pack costs $3.20 per 1,000 (review of
 * 24/09/2026).
 */
export function packSummary(
  bundles: Record<string, { credits: number; price_usdc: number }>,
): string {
  const entries = Object.entries(bundles);
  const smallest = entries.reduce((a, b) => (b[1].credits < a[1].credits ? b : a));
  const cheapest = entries.reduce((a, b) =>
    b[1].price_usdc / b[1].credits < a[1].price_usdc / a[1].credits ? b : a,
  );
  const floor = (cheapest[1].price_usdc / cheapest[1].credits) * 1000;
  const list = entries.map(([slug, b]) => `${slug}=$${b.price_usdc}`).join(', ');
  return (
    `$${smallest[1].price_usdc} for ${smallest[1].credits.toLocaleString('en-US')} calls, ` +
    `down to $${floor.toFixed(2)} per 1,000 with the ${cheapest[1].credits.toLocaleString('en-US')} pack (${list})`
  );
}

/** The one line plus the two facts a directory entry must not omit. */
export function serverDescription(): string {
  return `${positioningOneLine()} It does not check the payee's name. ${bicDirectorySentence()}`;
}

/** Three questions, three layers, and where IBANforge sits among them. */
export function threeLayers(): string[] {
  return [
    '1. Is the number well written? Structure and mod-97: free, offline with the MIT library `ibanforge` on npm, or GET /v1/iban/format.',
    '2. Which bank is it, does its code exist, and can it be reached? That is IBANforge: the bank-code verdict (the national register where we read it, which can say "not allocated"; a partial register or a composite map elsewhere, which cannot; every validation says which), the bank and BIC with their source, the SEPA reachability and VoP register listing of that bank (from the EPC registers where they list it), the type of issuer (bank, digital bank, e-money institution, payment institution: a signal about virtual IBANs, never a proof), and bank-level sanctions.',
    "3. Is the account open, and in this name? Only the payee's bank can answer, through Verification of Payee or an equivalent service. IBANforge tells you whether the EPC VoP register lists that bank as ready; it never runs the name check.",
  ];
}

/**
 * The register half of the "country by country" block, every name read from
 * the code that decides the verdict.
 */
export function registerBlock(): string[] {
  const { authoritative, partial, structural } = registerCountries();
  const lines: string[] = [];
  if (authoritative.length > 0) {
    lines.push(
      '- Checked against the national register, read in full: a code it does not hold comes back `not_allocated`, `authoritative: true`.',
      ...registerLines(authoritative).map((l) => `  - ${l}`),
    );
  }
  if (partial.length > 0) {
    lines.push(
      '- A partial register: a hit names the holder, a miss is not a refusal (`authoritative: false`).',
      ...registerLines(partial).map((l) => `  - ${l}`),
    );
  }
  if (structural.length > 0) {
    lines.push(
      `- A structural rule the authority publishes, not a register (\`authoritative: false\`): ${namesOf(structural)}, where IBAN positions 5-8 are the first four characters of the BIC.`,
    );
  }
  return lines;
}
