import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { closeAll } from '../lib/db.js';
import { REST_TRIAL_WEEKLY_LIMIT, TRIAL_FREE_KEY_HINT } from '../lib/trial.js';
import { MCP_WEEKLY_LIMIT } from '../lib/mcp-limits.js';
import { MCP_INSTRUCTIONS } from '../mcp/instructions.js';
import { mcpAllowanceRefusal } from './mcp-http.js';
import { ANONYMOUS_MONTHLY_LIMIT, FREE_TIER_MONTHLY_LIMIT } from '../lib/tiers.js';

/**
 * The free doors, said so they cannot be confused.
 *
 * Two allowances share a number today and have nothing else in common: the
 * keyless trial (a WEEK since 24/09/2026, a day before; POST /v1/iban/validate
 * only) and the key that needs no e-mail (a MONTH, every endpoint). Side by side in one sentence ("past 25 a
 * day, take the key: 25 a month") they read as "the key is worse than no key",
 * and the second ChatGPT exchange of 24/09/2026 showed our own README doing it.
 * The rule: never the two in one sentence; name each door; announce the key by
 * what it reaches once claimed.
 *
 * The same day, DeepSeek opened one page of the API live, the MCP server card,
 * and found nothing on free access. The card now carries it, read from the
 * constants.
 *
 * TRIAL_FREE_KEY_HINT (src/lib/trial.ts), the hint served inside the `trial`
 * block, used to oppose the two figures on purpose; since 24/09/2026 it names
 * the key by its 200 once claimed and leaves the trial's figure to `weekly_limit`,
 * so it is held by the same rule. So are the articles and documentation pages
 * that quoted "ten a day" or "200 with the free key" until that day.
 */

const ROOT = join(import.meta.dirname, '..', '..');
const read = (rel: string): string => readFileSync(join(ROOT, rel), 'utf8');

const TRIAL = String(REST_TRIAL_WEEKLY_LIMIT);
const MONTH = String(ANONYMOUS_MONTHLY_LIMIT);
/**
 * The keyless MCP allowance, counted by the week since the evening of
 * 24/09/2026 (Claude-Alain's decision). Today it is the same number as the
 * REST trial and the key: three doors, one figure, and the strict rule below
 * (never two of them in one sentence) is what keeps them apart.
 */
const MCP = String(MCP_WEEKLY_LIMIT);
const FIGURES = [TRIAL, MCP, MONTH];

/**
 * The trial's unit, in the three languages. The WEEK since 24/09/2026; the day
 * stays in the list for as long as an older text can still say it, so that a
 * forgotten "25 a day" next to "25 a month" keeps being caught as a collision.
 */
const TRIAL_UNIT = /\bday|\bweek|jour|semaine|\bTag|Woche/i;

/** The figure as a bare number: not 0.25, not 250, not 25k, not 2,500. */
const bare = (n: string): RegExp =>
  new RegExp(String.raw`(?<![.,\d$€])${n}(?![.,]?\d)(?![kK])`, 'g');

function sentences(text: string): string[] {
  return text.split(/(?<=[.!?])\s+|\n+/).filter((s) => s.trim().length > 0);
}

/** Does this sentence put the trial allowance and the month allowance side by side? */
function collides(sentence: string): boolean {
  // A sentence that puts the monthly figure against the trial's by reference
  // ("not a day", "not a week", "the two figures above ... share a number")
  // collides just the same with a single bare number in it (review of
  // 24/09/2026).
  const refersToTrial =
    /not a day|not a week|figures above|share a number|pas un jour|pas par jour|pas une semaine|pas par semaine|nicht pro Tag|kein Tag|nicht pro Woche|keine Woche/i;
  if (
    (sentence.match(bare(MONTH)) ?? []).length >= 1 &&
    /month|mois|Monat/i.test(sentence) &&
    refersToTrial.test(sentence)
  )
    return true;
  // Two doors that share a figure: that figure never appears twice in one
  // sentence, whatever the units and whatever names are around it. Stricter
  // than "name each door", and that is the point: it cannot be argued with.
  for (const n of new Set(FIGURES)) {
    const doors = FIGURES.filter((f) => f === n).length;
    if (doors >= 2 && (sentence.match(bare(n)) ?? []).length >= 2) return true;
  }
  // Different figures: a period figure beside the key's monthly one still reads
  // as a comparison of the two doors.
  const m = (sentence.match(bare(MONTH)) ?? []).length;
  if (m === 0 || !/month|mois|Monat/i.test(sentence) || !TRIAL_UNIT.test(sentence)) return false;
  return [TRIAL, MCP]
    .filter((n) => n !== MONTH)
    .some((n) => (sentence.match(bare(n)) ?? []).length >= 1);
}

/** Every string value of a JSON document, depth first. */
function jsonStrings(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(jsonStrings);
  if (value && typeof value === 'object') return Object.values(value).flatMap(jsonStrings);
  return [];
}

function offenders(name: string, text: string): string[] {
  return sentences(text)
    .filter(collides)
    .map((s) => `${name}: ${s.trim().slice(0, 160)}`);
}

/** Every value of a messages file, one per line: the whole site, not one page. */
function messagesText(lang: 'en' | 'fr' | 'de'): string {
  const out: string[] = [];
  const walk = (v: unknown): void => {
    if (typeof v === 'string') out.push(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(JSON.parse(read(`frontend/messages/${lang}.json`)));
  return out.join('\n');
}

const STATIC = [
  'README.md',
  'frontend/public/llms.txt',
  'frontend/public/llms-full.txt',
  'frontend/components/json-ld.tsx',
  'glama.json',
  ...['en', 'fr', 'de'].flatMap((lang) => [
    ...[
      'api-keys',
      'onboarding',
      'errors',
      'iban-validate',
      'iban-batch',
      'pay-as-an-agent',
      'index',
      'mcp',
      'recipes',
    ].map((name) => `frontend/content/${lang}/docs/${name}.mdx`),
    ...['2026-09-07-bankleitzahl-pruefen-per-api', '2026-09-14-schweizer-iban-pruefen'].map(
      (slug) => `frontend/content/${lang}/blog/${slug}.mdx`,
    ),
    // The IBAN validation API page (29/09/2026) keeps its copy beside its route.
    `frontend/app/[locale]/iban-validation-api/copy-${lang}.ts`,
    // So do the "alternative" and "Welche Bank" pages (29/09/2026); the two
    // articles of the same day quote the keyless trial and the key.
    `frontend/app/[locale]/alternatives/copy-${lang}.ts`,
    `frontend/app/[locale]/iban-welche-bank/copy-${lang}.ts`,
    // The Swiss API page (09/12/2026) names the keyless trial and the free key in one sentence.
    `frontend/app/[locale]/iban-api-schweiz/copy-${lang}.ts`,
    `frontend/content/${lang}/blog/2026-09-29-german-iban-bic-python-javascript.mdx`,
    `frontend/content/${lang}/blog/2026-09-29-check-iban-list-google-sheets.mdx`,
  ]),
  // What coding assistants read (28/10/2026): the Context7 rules and the
  // public agent skill quote the keyless trial and the free key.
  'context7.json',
  'skills/validate-iban-before-payment/SKILL.md',
];

const app = buildApp();
afterAll(() => closeAll());

async function get(path: string): Promise<string> {
  const res = await app.request(`https://api.ibanforge.com${path}`);
  expect(res.status, path).toBe(200);
  return res.text();
}

describe('the weekly trial and the monthly key never share a sentence', () => {
  it.each(STATIC)('%s', (rel) => {
    const found = offenders(rel, read(rel));
    expect(found, found.join('\n')).toEqual([]);
  });

  it.each(['en', 'fr', 'de'] as const)('every text of the site (%s)', (lang) => {
    const found = offenders(`messages ${lang}`, messagesText(lang));
    expect(found, found.join('\n')).toEqual([]);
  });

  it('the hint served in the `trial` block of every keyless answer', () => {
    const found = offenders('TRIAL_FREE_KEY_HINT', TRIAL_FREE_KEY_HINT);
    expect(found, found.join('\n')).toEqual([]);
  });

  it('the llms.txt the API serves', async () => {
    const found = offenders('/llms.txt', await get('/llms.txt'));
    expect(found, found.join('\n')).toEqual([]);
  });

  it('the MCP server card', async () => {
    const card = JSON.parse(await get('/.well-known/mcp/server-card.json')) as {
      description: string;
      free_access?: string;
      tools: Array<{ description: string }>;
    };
    const text = [
      card.description,
      card.free_access ?? '',
      ...card.tools.map((t) => t.description),
    ];
    const found = offenders('server-card', text.join('\n'));
    expect(found, found.join('\n')).toEqual([]);
  });

  // The MCP texts, since the keyless MCP allowance took the same figure
  // (24/09/2026): the instructions sent at connection, the refusal past the
  // allowance, the GET /mcp discovery body, the agents catalogue and the
  // rate-limit artifacts. The note every priced tool of /mcp carried until
  // 19.11.2026 is gone: the instructions say it once (src/mcp/instructions.ts).
  it('the MCP instructions sent at initialize', () => {
    const found = offenders('MCP_INSTRUCTIONS', MCP_INSTRUCTIONS);
    expect(found, found.join('\n')).toEqual([]);
  });

  it('the JSON-RPC refusal past the keyless MCP allowance', () => {
    const found = offenders(
      'mcpAllowanceRefusal',
      mcpAllowanceRefusal(MCP_WEEKLY_LIMIT + 1).message,
    );
    expect(found, found.join('\n')).toEqual([]);
  });

  // JSON bodies are read string by string: a bare `"weekly_limit":25` beside
  // `"mcp_weekly_limit":25` is two fields, not a sentence anyone reads.
  it.each(['/v1', '/apis.json', '/.well-known/agents.json'])('%s', async (path) => {
    const found = offenders(path, jsonStrings(JSON.parse(await get(path))).join('\n'));
    expect(found, found.join('\n')).toEqual([]);
  });

  it('GET /mcp, whose discovery body rides on a 405', async () => {
    // 405 on purpose (SSE clients stop retrying); the JSON body is still what a
    // developer reads in a browser.
    const res = await app.request('https://api.ibanforge.com/mcp');
    expect(res.status).toBe(405);
    const found = offenders('/mcp', jsonStrings(await res.json()).join('\n'));
    expect(found, found.join('\n')).toEqual([]);
  });

  it.each(['/.well-known/rate-limits.yml', '/.well-known/auth.md'])('%s', async (path) => {
    const found = offenders(path, await get(path));
    expect(found, found.join('\n')).toEqual([]);
  });

  it('the OpenAPI overview and the validation route', async () => {
    const spec = JSON.parse(await get('/openapi.json')) as {
      info: { description: string };
      paths: Record<string, { post?: { description?: string } }>;
    };
    const text = [
      spec.info.description,
      spec.paths['/v1/iban/validate']?.post?.description ?? '',
    ].join('\n');
    const found = offenders('openapi', text);
    expect(found, found.join('\n')).toEqual([]);
  });

  it.each([
    'These 25 are a day, on this route only; the key’s 25 are a month.',
    'Past 25/day, add the free key (25 req/month with no e-mail, 200 once claimed).',
    'These 25 are a week, on this route only; the key’s 25 are a month.',
    'Sans clé : 25 validations par semaine, et la clé anonyme 25 requêtes par mois.',
    'Ohne Schlüssel 25 Prüfungen pro Woche, mit dem Schlüssel 25 Anfragen im Monat.',
  ])('catches the collision it exists for: %s', (sentence) => {
    expect(collides(sentence)).toBe(TRIAL === MONTH);
  });

  it.each([
    // The keyless MCP allowance and the REST trial, both 25 a week since the
    // evening of 24/09/2026: never in one sentence, however well named.
    'No key: 25 validations a week on POST /v1/iban/validate, and 25 tool calls a week on the MCP transport.',
    // The MCP allowance and the key's month.
    'free: 25 units a week per source on this transport, or an ifk_ key for 25 REST calls/month.',
  ])('catches the collision of the MCP allowance: %s', (sentence) => {
    expect(collides(sentence)).toBe(MCP === TRIAL || MCP === MONTH);
  });

  it('catches the collision made by reference to the weekly figure', () => {
    expect(collides('- 25 requests a MONTH, on every endpoint, not a week like the trial')).toBe(
      true,
    );
  });

  it('catches the collision made by reference to the daily figure', () => {
    expect(
      collides(
        '- 25 requests a MONTH, on every endpoint, not a day: the two figures above and this one happen to share a number',
      ),
    ).toBe(true);
  });

  it.each([
    'No key at all: up to 25 validations a day.',
    'No key at all: up to 25 validations a week.',
    'Sans clé du tout : jusqu’à 25 validations par semaine.',
    'Credit packs: 1k = $4, 5k = $20, 25k = $80.',
    'Standard: $63/month for 60,000 requests a year, 25 requests/second.',
  ])('lets a single figure through: %s', (sentence) => {
    expect(collides(sentence)).toBe(false);
  });
});

describe('the MCP server card says how to start for free', () => {
  it('names each door with the figure the code applies', async () => {
    const card = JSON.parse(await get('/.well-known/mcp/server-card.json')) as {
      free_access?: string;
    };
    const text = card.free_access ?? '';
    expect(text).toContain(`${REST_TRIAL_WEEKLY_LIMIT} IBAN validations a week`);
    expect(text).toContain(`${MCP_WEEKLY_LIMIT} full tool calls a week per source address`);
    expect(text).toContain(`${FREE_TIER_MONTHLY_LIMIT} requests a month once claimed`);
    expect(text).toContain(`starts at ${ANONYMOUS_MONTHLY_LIMIT} requests a month`);
    expect(text).toContain('POST /v1/keys/generate with an empty body');
  });
});

/**
 * The blog posts, kept honest about the free key and the free beta.
 *
 * Old announcements promised "200 free calls a month" with no condition, and a
 * free beta without a key; assistants copy those sentences as if they were
 * today's terms. Two rules hold every post, in the three languages:
 *  - a sentence that gives the key's monthly ceiling (the free one) says in the
 *    same sentence the condition: it is reached once the key is claimed with a
 *    code sent by e-mail, or once it is tied to an e-mail address you can read
 *    (given when the key is created);
 *  - no post and no documentation page promises "no rate limits": the API's
 *    general request rate limit applies to every client address;
 *  - a post that still speaks of a free beta or a free launch mode carries a
 *    dated note at its head that sends the reader to the pricing page.
 * The figures themselves are read from the constants, never from this file.
 */
const CEILING = String(FREE_TIER_MONTHLY_LIMIT);
const MONTH_WORD = /month|mois|Monat|\/mo\b/i;
const FREE_WORD = /free|gratuit|kostenlos|gratis|tier|palier/i;
// The two ways to the big ceiling: a claim by e-mailed code, or a key tied to an
// address you can read (given at creation). "No e-mail needed" is neither.
const CLAIM_CONDITION = new RegExp(
  [
    // en: a real condition, never the bare word ("no claim needed")
    String.raw`(once|when|after)\b[^.;]{0,40}\bclaimed|claimed (with|by)|(tied|linked|attached) to an e-?mail address`,
    // fr
    String.raw`(une fois|apr[èe]s)[^.;]{0,40}r[ée]clam[ée]e?s?\b|r[ée]clam[ée]e? par|rattach[ée]e? [àa] une adresse`,
    // de
    String.raw`sobald[^.;]{0,40}best(ä|ae)tigt|per E-Mail-Code best(ä|ae)tigt|an eine lesbare E-Mail-Adresse gebunden`,
  ].join('|'),
  'i',
);

/** Does this sentence give the free key's monthly ceiling with no claim condition? */
function promisesUnclaimedCeiling(sentence: string): boolean {
  if (
    !new RegExp(String.raw`(?<![.,\d$€/])${CEILING}(?![.,]?\d)(?!/${CEILING})(?![kK])`).test(
      sentence,
    )
  )
    return false;
  if (!MONTH_WORD.test(sentence) || !FREE_WORD.test(sentence)) return false;
  return !CLAIM_CONDITION.test(sentence);
}

const FREE_BETA =
  /(free|gratuit|kostenlos)[^.\n]{0,40}\b(beta|bêta)\b|\b(beta|bêta)\b[^.\n]{0,40}(free|gratuit|kostenlos)|free mode|mode gratuit|kostenlosen Modus/i;
const OLD_BETA_SENTENCES = [
  'Currently free during beta — no API key, no subscription.',
  'Actuellement gratuit pendant la beta — pas de cle API, pas d’abonnement.',
  'Derzeit kostenlos waehrend der Beta — kein API-Key, kein Abonnement.',
  '**Currently running in free mode** during the launch period.',
  'No API keys, no subscriptions, no rate limits. You pay per request, automatically.',
  'Pas de cles API, pas d’abonnement, pas de limites de requetes.',
  'Keine API-Keys, keine Abonnements, keine Rate-Limits.',
];

/** The dated note: a quotation block at the head that links the pricing page. */
function hasDatedNote(text: string): boolean {
  return text
    .split('\n')
    .slice(0, 24)
    .some((l) => l.startsWith('>') && /\/pricing/.test(l));
}

const blogFiles = (lang: 'en' | 'fr' | 'de'): string[] =>
  readdirSync(join(ROOT, 'frontend', 'content', lang, 'blog'))
    .filter((f) => f.endsWith('.mdx'))
    .map((f) => `frontend/content/${lang}/blog/${f}`);

describe('the blog never promises the free key’s ceiling without its condition', () => {
  it.each(['en', 'fr', 'de'] as const)('every post (%s)', (lang) => {
    const found = blogFiles(lang).flatMap((rel) =>
      sentences(read(rel))
        .filter(promisesUnclaimedCeiling)
        .map((s) => `${rel}: ${s.trim().slice(0, 160)}`),
    );
    expect(found, found.join('\n')).toEqual([]);
  });

  it.each([
    `Ours: a free key with ${CEILING} requests a month, prepaid packs that do not expire.`,
    `Chez nous : une clé gratuite à ${CEILING} requêtes par mois, des packs prépayés.`,
    `Bei uns: ein kostenloser Schlüssel mit ${CEILING} Anfragen im Monat, Prepaid-Pakete.`,
    `Free tier: ${CEILING} calls/month, no captcha, no signup form.`,
    `A free key with ${CEILING} requests a month, no e-mail needed.`,
    `A free key with ${CEILING} requests a month, no claim needed.`,
    `Une clé gratuite à ${CEILING} requêtes par mois, aucune réclamation nécessaire.`,
    `Ein kostenloser Schlüssel mit ${CEILING} Anfragen im Monat, keine Bestätigung nötig.`,
  ])('catches the promise it exists for: %s', (sentence) => {
    expect(promisesUnclaimedCeiling(sentence)).toBe(true);
  });

  it.each([
    `A free key reaches ${CEILING} requests a month once claimed with a code sent by e-mail.`,
    `Une clé gratuite atteint ${CEILING} requêtes par mois une fois réclamée par un code reçu par e-mail.`,
    `Ein kostenloser Schlüssel erreicht ${CEILING} Anfragen im Monat, sobald er per E-Mail-Code bestätigt ist.`,
    `A free key reaches ${CEILING} requests a month once it is tied to an e-mail address you can read.`,
    `Une clé gratuite atteint ${CEILING} requêtes par mois une fois rattachée à une adresse e-mail que vous pouvez lire.`,
    `Ein kostenloser Schlüssel erreicht ${CEILING} Anfragen im Monat, sobald er an eine lesbare E-Mail-Adresse gebunden ist.`,
    'Your free tier is exhausted for 2026-07 (200/200 requests used).',
    'Free for the next 200 requests, the next 2,000: there is no quota on this one.',
  ])('lets a conditioned or unrelated sentence through: %s', (sentence) => {
    expect(promisesUnclaimedCeiling(sentence)).toBe(false);
  });
});

const NO_RATE_LIMIT =
  /no rate limits?|pas de limites? de (d[ée]bit|requ[êe]tes)|sans limites? de d[ée]bit|keine (Rate-?Limits|Ratenlimits)/i;

const docsFiles = (lang: 'en' | 'fr' | 'de'): string[] =>
  readdirSync(join(ROOT, 'frontend', 'content', lang, 'docs'))
    .filter((f) => f.endsWith('.mdx'))
    .map((f) => `frontend/content/${lang}/docs/${f}`);

describe('no post and no documentation page promises "no rate limits"', () => {
  it.each(['en', 'fr', 'de'] as const)('every post and page (%s)', (lang) => {
    const found = [...blogFiles(lang), ...docsFiles(lang)].flatMap((rel) =>
      sentences(read(rel))
        .filter((s) => NO_RATE_LIMIT.test(s))
        .map((s) => `${rel}: ${s.trim().slice(0, 160)}`),
    );
    expect(found, found.join('\n')).toEqual([]);
  });

  it.each([
    'No signup, no credit card, no rate limits.',
    'No signup. No API keys. No rate limits.',
    "Pas d'inscription, pas de carte de credit, pas de limites de requetes.",
    'Pas de cle API. Pas de limites de debit.',
    'Keine Registrierung, keine Kreditkarte, keine Rate-Limits.',
    'Keine API-Schlüssel. Keine Ratenlimits.',
  ])('catches the promise it exists for: %s', (sentence) => {
    expect(NO_RATE_LIMIT.test(sentence)).toBe(true);
  });

  it("lets the API's own wording through", () => {
    expect(
      NO_RATE_LIMIT.test('The API’s general request rate limit applies per client address.'),
    ).toBe(false);
  });
});

describe('the blog never speaks of a free beta without its dated note', () => {
  it.each(['en', 'fr', 'de'] as const)('every post (%s)', (lang) => {
    const found = blogFiles(lang).flatMap((rel) => {
      const text = read(rel);
      const problems: string[] = [];
      if (FREE_BETA.test(text) && !hasDatedNote(text)) problems.push(`${rel}: no dated note`);
      for (const old of OLD_BETA_SENTENCES) {
        const needle = old.replace(/\*\*/g, '').slice(0, 28);
        if (text.replace(/\*\*/g, '').replace(/’/g, "'").includes(needle.replace(/’/g, "'")))
          problems.push(`${rel}: still says "${needle}"`);
      }
      return problems;
    });
    expect(found, found.join('\n')).toEqual([]);
  });

  it('knows a free beta when it reads one', () => {
    for (const s of OLD_BETA_SENTENCES.slice(0, 4)) expect(FREE_BETA.test(s), s).toBe(true);
  });
});

describe('the README Python example is the call the SDK accepts', () => {
  it('creates the key with no e-mail, and the SDK takes no argument', () => {
    const readme = read('README.md');
    expect(readme).toContain('IBANforge.generate_api_key()');
    expect(readme).not.toMatch(/generate_api_key\("[^"]*@/);
    // The published signature: the address is optional, so the empty call is valid.
    expect(read('sdks/python/ibanforge/client.py')).toMatch(
      /def generate_api_key\(\s*email: Optional\[str\] = None,/,
    );
  });
});
