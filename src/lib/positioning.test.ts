import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { registerCoverage } from './enrich.js';
import { GR_IMPORTANT_NOTE } from './gr-register.js';
import { IBAN_LENGTHS } from './countries.js';
import {
  HOSTING_LINE,
  HOSTING_LINE_FR,
  NOT_WHAT_IT_IS,
  codesOf,
  frozenBicShare,
  namesOf,
  positioningLong,
  positioningOneLine,
  registerCountries,
  SEPA_VOP_LINE,
  otherCountriesLine,
  uncoveredCountries,
  shareInWords,
} from './positioning.js';
import { BATCH_PRICE_PER_IBAN, buildRouteTable } from '../middleware/x402.js';
import { BUNDLES } from '../routes/api-keys.js';
import { PRO_PRICE_USD } from './payment-links.js';
import { PRO_MONTHLY_LIMIT } from './api-keys.js';
import { FREE_TIER_MONTHLY_LIMIT } from './tiers.js';
import { NATIONAL_CHECK_COUNTRIES } from './national-check/index.js';

/**
 * The first lines machines read, held to the code that decides the verdict.
 *
 * On 24/09/2026 the first lines assistants quoted back were ours, typed by
 * hand on a dozen surfaces: Switzerland first, "sanctions" with no word saying
 * whose, "VoP" with no word saying what, a BIC directory said to be fresh when
 * two thirds of it is a copy frozen in 2018. The API surfaces now read their
 * sentences from src/lib/positioning.ts. The static ones cannot import it, so
 * this file compares them to it: a register that joins or leaves
 * NATIONAL_REGISTERS, or a share that stops being "about two thirds", turns
 * these tests red instead of leaving a static file to say the old thing.
 */

const ROOT = join(import.meta.dirname, '..', '..');
const read = (rel: string): string => readFileSync(join(ROOT, rel), 'utf8');

/**
 * The partial registers served from a private file of their own
 * (src/lib/lu-register.ts, gr-register.ts, ee-register.ts, me-register.ts,
 * rs-register.ts): registerCoverage() does not know them, so the static copies
 * are held to these names.
 */
const PRIVATE_FILE_REGISTERS = ['Luxembourg', 'Greece', 'Estonia', 'Montenegro', 'Serbia'];

/** The publisher of every partial register or list, as the sources line names it. */
const PARTIAL_REGISTER_PUBLISHERS = [
  'Finance Finland',
  "Banca d'Italia",
  'Central Bank of the Republic of San Marino',
  'ABBL',
  'Hellenic Bank Association',
  'Finantsinspektsioon',
  'Central Bank of Montenegro',
  'National Bank of Serbia',
  'Bank of Israel',
  'Bank of Mongolia',
  'Bank of Russia',
  'e-nettet A/S',
  'National Bank of Kazakhstan',
  'National Bank of Georgia',
  'National Bank of Moldova',
  'National Bank of Ukraine',
];

describe('l’essentiel des fichiers destinés aux assistants', () => {
  const files = ['frontend/public/llms.txt', 'frontend/public/llms-full.txt'];
  const essentials = (text: string) =>
    text.slice(text.indexOf('## The essentials'), text.indexOf('\n> '));

  it('place le même résumé anglais puis français avant le paragraphe de couverture', () => {
    const blocks = files.map((file) => {
      const text = read(file);
      expect(text.split('\n')[2]).toBe('## The essentials');
      const block = essentials(text);
      expect(block).toContain("## L'essentiel");
      expect(block.split('\n').filter(Boolean)).toHaveLength(30);
      return block;
    });
    expect(blocks[0]).toBe(blocks[1]);
  });

  it.each(files)('%s reprend les prix publiés, dans les deux langues', (file) => {
    const block = essentials(read(file));
    const [en, fr] = block.split("## L'essentiel");
    const grouped = (n: number, separator: string) =>
      String(n).replace(/\B(?=(\d{3})+(?!\d))/g, separator);
    const packsEn = Object.values(BUNDLES)
      .map((b, i) => `$${b.price_usdc} for ${grouped(b.credits, ',')}${i === 0 ? ' credits' : ''}`)
      .join(', ');
    const packsFr = Object.values(BUNDLES)
      .map(
        (b, i) => `${b.price_usdc} $ pour ${grouped(b.credits, ' ')}${i === 0 ? ' crédits' : ''}`,
      )
      .join(', ');
    expect(en).toContain(packsEn);
    expect(fr).toContain(packsFr);
    expect(en).toContain(
      `Pro: $${PRO_PRICE_USD}/month for ${grouped(PRO_MONTHLY_LIMIT, ',')} requests`,
    );
    expect(fr).toContain(
      `Pro : ${PRO_PRICE_USD} $/mois pour ${grouped(PRO_MONTHLY_LIMIT, ' ')} requêtes`,
    );
    // Une clé créée sans e-mail reste au palier anonyme : les 200 du mois ne
    // viennent qu'après la réclamation par un code envoyé à une adresse. Lu seul
    // par un assistant, « 200 » et « sans e-mail » côte à côte deviendraient
    // « 200 par mois sans e-mail ».
    expect(en).toContain(
      `it reaches ${FREE_TIER_MONTHLY_LIMIT} requests a month at no charge once claimed with a 6-digit code mailed to an address (POST /v1/keys/claim)`,
    );
    expect(fr).toContain(
      `elle atteint ${FREE_TIER_MONTHLY_LIMIT} requêtes par mois sans frais une fois réclamée par un code à 6 chiffres envoyé à une adresse e-mail (POST /v1/keys/claim)`,
    );
    const routes = buildRouteTable(
      '0x0000000000000000000000000000000000000001',
      'POST',
      '/v1/iban/validate',
    );
    for (const [route, labelEn, labelFr] of [
      ['POST /v1/iban/validate', 'IBAN validation', 'validation IBAN'],
      ['GET /v1/bic/:code', 'BIC or Swiss clearing lookup', 'recherche BIC ou clearing suisse'],
      [
        'GET /v1/ch/clearing/:iid',
        'BIC or Swiss clearing lookup',
        'recherche BIC ou clearing suisse',
      ],
      ['POST /v1/iban/compliance', 'compliance', 'conformité'],
    ]) {
      const {
        accepts: { price },
      } = routes[route] as { accepts: { price: string } };
      expect(en).toContain(`${labelEn} ${price}`);
      expect(fr).toContain(`${labelFr} ${price.slice(1).replace('.', ',')} $`);
    }
    expect(en).toContain(`batch $${BATCH_PRICE_PER_IBAN} per IBAN`);
    expect(fr).toContain(`lot ${String(BATCH_PRICE_PER_IBAN).replace('.', ',')} $ par IBAN`);
  });

  it.each(files)("%s dit où tourne l'API et où tourne le site, dans les deux langues", (file) => {
    const [en, fr] = essentials(read(file)).split("## L'essentiel");
    expect(en.split('\n')).toContain(HOSTING_LINE);
    expect(fr.split('\n')).toContain(HOSTING_LINE_FR);
    // The same two facts as the privacy policy, section 2, which they may not outrun.
    const privacy = read('frontend/content/legal/privacy.mdx');
    expect(privacy).toContain(
      'Railway infrastructure in the **Amsterdam, Netherlands region (EU)**',
    );
    expect(privacy).toContain("a virtual server in Infomaniak's public cloud in **Switzerland**");
  });

  it.each(files)(
    '%s donne les accès, les limites et la source vivante sans figer sa couverture',
    (file) => {
      const block = essentials(read(file));
      const pkg = JSON.parse(read('mcp/package.json')) as { name: string; mcpName: string };
      for (const part of block.split("## L'essentiel")) {
        for (const fact of [
          'https://api.ibanforge.com/llms.txt',
          'https://api.ibanforge.com/mcp',
          `npx -y ${pkg.name}`,
          pkg.mcpName,
          'IBANforge, ibanforge.com',
          'support@ibanforge.com',
          'VoP, BAV, CoP',
        ])
          expect(part).toContain(fact);
      }
      expect(block).toContain(`frozen in ${frozenBicShare().month}`);
      expect(block).toContain('no proof an account exists or is open');
      expect(block).toContain('aucune preuve que le compte existe ou est ouvert');
      expect(block).toContain('no sanctions screening of the payee (bank and country only)');
      expect(block).toContain(
        'aucun filtrage du bénéficiaire contre les sanctions (banque et pays seulement)',
      );
      expect(block).toContain('name the source of each data item');
      expect(block).toContain('nommer la source de chaque donnée');
      // Le détail statique nomme aussi des pays servis par les fichiers privés :
      // il ne décrit ni le code seul ni la production, le fichier vivant fait foi.
      expect(block).toContain(
        'can differ from the current production coverage; the live file is the reference',
      );
      expect(block).toContain(
        'peut différer de la couverture actuelle de production ; le fichier vivant fait foi',
      );
      expect(block).not.toMatch(/all but \d|\d+ (?:countries|pays)/i);
    },
  );
});

/** The static files that carry the long paragraph verbatim. */
const LONG_SURFACES = ['frontend/public/llms.txt', 'frontend/public/llms-full.txt', 'README.md'];

/** The static files that carry the one line verbatim. */
const ONE_LINE_SURFACES = [
  'frontend/components/json-ld.tsx',
  'frontend/public/.well-known/mcp.json',
  'glama.json',
];

/** The static files that describe the BIC directory. */
const BIC_TRUTH_SURFACES = [
  'frontend/public/llms.txt',
  'frontend/public/llms-full.txt',
  'README.md',
  'glama.json',
  'frontend/components/json-ld.tsx',
];

/** The home page, one subtree per language (redesigned on 27/09/2026). */
function homeText(lang: 'en' | 'fr' | 'de'): string {
  const messages = JSON.parse(read(`frontend/messages/${lang}.json`)) as { home: unknown };
  return JSON.stringify(messages.home);
}

/** The comparison page, one subtree per language, never the home page keys. */
function compareText(lang: 'en' | 'fr' | 'de'): string {
  const messages = JSON.parse(read(`frontend/messages/${lang}.json`)) as { compare: unknown };
  return JSON.stringify(messages.compare);
}

describe('the register lists are read from the code', () => {
  afterEach(() => {
    delete process.env.LU_REGISTER_PATH;
  });

  it('names exactly the countries whose register settles a negative', () => {
    const expected = Object.keys(IBAN_LENGTHS)
      .filter((cc) => registerCoverage(cc).basis === 'authoritative')
      .sort();
    expect([...registerCountries().authoritative].sort()).toEqual(expected);
    // A register that answers `authoritative: true` is the whole claim: none
    // may be missing, and no partial one may slip into this list.
    expect(expected.length).toBeGreaterThan(0);
    for (const cc of registerCountries().partial) {
      expect(registerCoverage(cc).basis, cc).not.toBe('authoritative');
    }
  });

  it('never names Switzerland first', () => {
    // The editorial half of this file: naming Switzerland first on every
    // surface is what made assistants file IBANforge as a Swiss tool.
    const { authoritative } = registerCountries();
    expect(authoritative[0]).not.toBe('CH');
    expect(authoritative.indexOf('CH')).toBeGreaterThan(authoritative.indexOf('DE'));
  });

  it('adds Luxembourg only where its register is configured', () => {
    delete process.env.LU_REGISTER_PATH;
    expect(registerCountries().partial).not.toContain('LU');
    process.env.LU_REGISTER_PATH = '/nonexistent/lu-register.json';
    expect(registerCountries().partial).toContain('LU');
    expect(registerCountries().authoritative).not.toContain('LU');
  });

  it('puts the register countries in the long paragraph and the codes in the one line', () => {
    const { authoritative } = registerCountries();
    expect(positioningLong()).toContain(namesOf(authoritative));
    expect(positioningOneLine()).toContain(codesOf(authoritative));
  });

  it('says what the product is not, name check and payee screening first', () => {
    expect(NOT_WHAT_IT_IS).toMatch(/Not a name check/);
    expect(NOT_WHAT_IT_IS).toMatch(/not a sanctions screening of the payee/);
    expect(NOT_WHAT_IT_IS).toMatch(/not a licensed copy of the SWIFT BIC directory/);
  });
});

describe('the frozen share of the BIC directory', () => {
  it('is read from the per-source counts, with its month', () => {
    const f = frozenBicShare();
    expect(f.total).toBeGreaterThan(f.rows);
    expect(f.rows).toBeGreaterThan(0);
    expect(f.month).toMatch(/^[A-Z][a-z]+ \d{4}$/);
  });

  it.each([
    [0.674, 'about two thirds'],
    [0.5, 'about half'],
    [0.33, 'about a third'],
    [0.8, 'about 80%'],
  ])('words %s as "%s"', (share, words) => {
    expect(shareInWords(share)).toBe(words);
  });
});

describe('the static surfaces say what the code says', () => {
  it.each(LONG_SURFACES)('%s carries the positioning paragraph verbatim', (rel) => {
    const text = read(rel);
    expect(text, `${rel}: resync the paragraph from positioningLong()`).toContain(
      positioningLong(),
    );
    expect(text, `${rel}: resync the "what it is not" line`).toContain(NOT_WHAT_IT_IS);
  });

  it.each(ONE_LINE_SURFACES)('%s carries the one line verbatim', (rel) => {
    expect(read(rel), `${rel}: resync from positioningOneLine()`).toContain(positioningOneLine());
  });

  // The README npm displays cannot be corrected once a version is out. Version
  // 1.9.0 was published saying the national keys were not checked and without
  // the Czech register, after both had changed: nothing held the file. It has
  // its own wording, so only the two facts are held here.
  it('mcp/README.md says which national keys are checked and names every register that settles a code', () => {
    const text = read('mcp/README.md');
    expect(text, 'mcp/README.md: resync the "what it is not" line').toContain(NOT_WHAT_IT_IS);
    expect(text, 'mcp/README.md: resync the list of national registers').toContain(
      `(${registerCountries().authoritative.join(', ')} at this release;`,
    );
  });

  it.each(BIC_TRUTH_SURFACES)(
    '%s dates the frozen copy and says how much of it there is',
    (rel) => {
      const f = frozenBicShare();
      const text = read(rel);
      expect(text).toContain(`frozen in ${f.month}`);
      expect(text).toContain(f.words);
    },
  );

  it('the home page names the same register codes and national keys, in three languages', () => {
    const codes = codesOf(registerCountries().authoritative);
    const keys = NATIONAL_CHECK_COUNTRIES.join(', ');
    for (const lang of ['en', 'fr', 'de'] as const) {
      expect(homeText(lang), `${lang}: register codes`).toContain(codes);
      expect(homeText(lang), `${lang}: national keys`).toContain(keys);
    }
  });

  // The sources line said "re-read at least every month" over a directory two
  // thirds of which is a copy frozen in 2018 (review of 27/09/2026). Its French
  // and German words are held here too: a share that stops being "about two
  // thirds" has no translation below and turns this test red.
  it('the home page dates the frozen copy of the SWIFT directory, in three languages', () => {
    const f = frozenBicShare();
    const [month = '', year = ''] = (f.month ?? '').split(' ');
    const MONTHS_FR: Record<string, string> = {
      January: 'janvier',
      February: 'février',
      March: 'mars',
      April: 'avril',
      May: 'mai',
      June: 'juin',
      July: 'juillet',
      August: 'août',
      September: 'septembre',
      October: 'octobre',
      November: 'novembre',
      December: 'décembre',
    };
    const MONTHS_DE: Record<string, string> = {
      January: 'Januar',
      February: 'Februar',
      March: 'März',
      April: 'April',
      May: 'Mai',
      June: 'Juni',
      July: 'Juli',
      August: 'August',
      September: 'September',
      October: 'Oktober',
      November: 'November',
      December: 'Dezember',
    };
    const WORDS_FR: Record<string, string> = {
      'about two thirds': 'environ deux tiers',
      'about half': 'environ la moitié',
      'about a third': 'environ un tiers',
    };
    const WORDS_DE: Record<string, string> = {
      'about two thirds': 'etwa zwei Drittel',
      'about half': 'etwa die Hälfte',
      'about a third': 'etwa ein Drittel',
    };
    // A month or a share with no translation here must fail by name, not
    // through a sentence that reads "undefined".
    expect(MONTHS_FR[month], `no French month for ${f.month}`).toBeDefined();
    expect(MONTHS_DE[month], `no German month for ${f.month}`).toBeDefined();
    expect(WORDS_FR[f.words], `no French words for "${f.words}"`).toBeDefined();
    expect(WORDS_DE[f.words], `no German words for "${f.words}"`).toBeDefined();
    const said: Record<'en' | 'fr' | 'de', string[]> = {
      en: [`frozen in ${f.month}`, f.words],
      fr: [`figée en ${MONTHS_FR[month]} ${year}`, WORDS_FR[f.words]!],
      de: [`Stand ${MONTHS_DE[month]} ${year}`, WORDS_DE[f.words]!],
    };
    for (const lang of ['en', 'fr', 'de'] as const) {
      for (const piece of said[lang]) {
        expect(homeText(lang), `${lang}: ${piece}`).toContain(piece);
      }
    }
  });

  it('the comparison page names the same register codes, in three languages', () => {
    const codes = codesOf(registerCountries().authoritative);
    for (const lang of ['en', 'fr', 'de'] as const) {
      expect(compareText(lang), lang).toContain(codes);
    }
    const f = frozenBicShare();
    expect(compareText('en')).toContain(`frozen in ${f.month}`);
    expect(compareText('en')).toContain(f.words);
  });

  // Aimed at the LINE, not the file: "Finland" and "San Marino" also appear in
  // the sources list, so a whole-file check stayed green when the partial
  // register line lost them (review of 24/09/2026). And the other way round: a
  // country whose register settles a negative must not sit in that line.
  it.each([
    ['frontend/public/llms.txt', '- A partial register:'],
    ['frontend/public/llms-full.txt', '- A partial register:'],
    ['README.md', '- **Bank-code verdict**:'],
  ])('%s names every partial register in its own line, and no authoritative one', (rel, start) => {
    const line = read(rel)
      .split('\n')
      .find((l) => l.startsWith(start));
    expect(line, `${rel}: no line starting with ${start}`).toBeDefined();
    const partialNames = Object.keys(IBAN_LENGTHS)
      .filter((cc) => registerCoverage(cc).basis === 'partial')
      .map((cc) => namesOf([cc]));
    // For the README the line carries both lists: only the part after the
    // partial clause is held to the partial names.
    const partialPart = rel === 'README.md' ? line!.slice(line!.indexOf('partial lists')) : line!;
    // The registers served from a private file of their own (LU, GR, EE, ME, RS)
    // are unknown to registerCoverage(), so they are named here by hand. Greece,
    // Estonia, Montenegro and Serbia were missing from these lines until
    // 19/11/2026 while production served them.
    for (const name of [...partialNames, ...PRIVATE_FILE_REGISTERS])
      expect(partialPart, `${rel}: ${name}`).toContain(name);
    for (const cc of registerCountries().authoritative) {
      expect(partialPart, `${rel}: ${cc} is authoritative`).not.toContain(namesOf([cc]));
    }
  });

  // The Hellenic Bank Association allows its HEBIC index to be used on the
  // condition that its Important Note travels with it, in full and never
  // translated (docs/data-sources.md). A text that names the index carries it.
  it.each([
    'README.md',
    'frontend/public/llms.txt',
    'frontend/public/llms-full.txt',
    'frontend/content/en/docs/data-sources.mdx',
    'frontend/content/fr/docs/data-sources.mdx',
    'frontend/content/de/docs/data-sources.mdx',
  ])('%s carries the Important Note of the HBA wherever it names the HEBIC index', (rel) => {
    const text = read(rel);
    expect(text, `${rel}: names the index`).toContain('HEBIC');
    expect(text, `${rel}: the note in full`).toContain(GR_IMPORTANT_NOTE);
  });

  // The sources line named the publishers of the first partial registers and
  // none of the later ones (review of 19/11/2026): every list the partial line
  // names has its publisher in the sources line.
  it.each(['frontend/public/llms.txt', 'frontend/public/llms-full.txt'])(
    '%s names the publisher of every partial register in its sources line',
    (rel) => {
      const line = read(rel)
        .split('\n')
        .find((l) => l.startsWith('GLEIF · SIX BankMaster'));
      expect(line, `${rel}: no sources line`).toBeDefined();
      for (const publisher of PARTIAL_REGISTER_PUBLISHERS)
        expect(line, `${rel}: ${publisher}`).toContain(publisher);
    },
  );

  it.each(['frontend/public/llms.txt', 'frontend/public/llms-full.txt'])(
    '%s carries the SEPA and VoP line the API serves',
    (rel) => {
      expect(read(rel)).toContain(SEPA_VOP_LINE);
    },
  );

  // 29/09/2026: the countries the composite map no longer covers were named in
  // the last line. 28/10/2026: the private overlay serves their keys again
  // (`supplement` members, restricted-family.ts), none is left uncovered, and a
  // static copy that kept the old clause would deny a bank the API now names.
  it.each(['frontend/public/llms.txt', 'frontend/public/llms-full.txt'])(
    '%s carries the line for every other country the API serves, no country left uncovered',
    (rel) => {
      expect(read(rel)).toContain(otherCountriesLine());
      expect(uncoveredCountries()).toEqual([]);
      expect(otherCountriesLine()).not.toContain('Türkiye');
      expect(read(rel)).not.toContain('we hold no bank-code data');
    },
  );
});

/**
 * The 402 of GET /v1/bic is what facilitators index. It called the whole
 * directory "refreshed monthly" while two thirds of it is a copy frozen in
 * 2018 (review of 24/09/2026): the served description must name the frozen
 * copy and its month, from the data.
 */
describe('the BIC paywall description dates the frozen copy', () => {
  it('names the month and the share, read from the data', () => {
    const f = frozenBicShare();
    const d =
      (
        buildRouteTable('0x0000000000000000000000000000000000000001', 'GET', '/v1/bic/DEUTDEFF')[
          'GET /v1/bic/:code'
        ] as { description?: string }
      ).description ?? '';
    expect(d).toContain(`frozen in ${f.month}`);
    expect(d).toContain(f.words);
    expect(d).not.toMatch(/BICs? \([^)]*refreshed monthly/);
  });
});

/**
 * The sentences assistants copied word for word, gone from the surfaces this
 * work owns. Scoped on purpose: the published packages (mcp/, sdks/,
 * server.json) change only with a release, and the home page keys wait for a
 * visual review; both are listed as follow-ups rather than exempted here.
 */
const RETIRED: Array<[RegExp, string]> = [
  [/12\dk\+ institutions/i, 'rows, not institutions'],
  [/GLEIF-sourced/i, 'GLEIF is one source among several'],
  [/Data sourced from GLEIF/i, 'GLEIF is one source among several'],
  [/EBA RT1 \/ SCT Inst/i, 'the VoP readiness comes from the EPC VoP register'],
  [/PSR 2024\/886/i, 'Regulation (EU) 2024/886 is the Instant Payments Regulation'],
  [/Pre-payout screening for (AI )?agents/i, 'the positioning sentence of positioning.ts'],
  [
    /deepest (public )?Swiss clearing data/i,
    'every IID of the SIX BankMaster with its rails and QR-IID',
  ],
  [/\$5 payment for 1,000/i, 'the pack price is read from BUNDLES'],
  // Added after the review of 24/09/2026.
  [
    /BICs? \([^)]*refreshed monthly|BIC entries [^.;]*\(refreshed monthly/i,
    'bicDirectorySentence or frozenBicShare',
  ],
  [
    // Aimed at a claim about the bank; "Listing means the bank answers VoP
    // requests" (OpenAPI, the meaning of the EPC listing) stays true.
    /whether (?![^.;]{0,80}ready to answer)[^.;]{0,60}answers? (VoP|Verification of Payee)( \(VoP\))? requests/i,
    'whether the EPC VoP register lists the bank as ready',
  ],
  [
    /For each SEPA bank it resolves/i,
    'the SEPA schemes come from the EPC registers only when they list the bank',
  ],
  [/each answer naming its source/i, 'validation answers name the source of every BIC'],
  [
    /cheaper than paying per call/i,
    'compare route by route: a BIC lookup and an x402 batch cost less per call',
  ],
  [/from \$4 per 1,000/i, 'the floor per 1,000 is the cheapest pack ratio'],
];

const OWNED = [
  'src/app.ts',
  'src/routes/mcp-http.ts',
  // Les textes des adresses des répertoires (24.10.2026), mesurés à zéro avant d'entrer ici.
  'src/mcp/directory.ts',
  'src/mcp/directory-responses.ts',
  'src/mcp/chatgpt.ts',
  'src/mcp/server.ts',
  'src/routes/mcp-card.ts',
  'src/routes/discovery.ts',
  'src/routes/bic-lookup.ts',
  'src/routes/openapi.ts',
  'src/middleware/x402.ts',
  'src/middleware/enrich-402.ts',
  'src/routes/landing.ts',
  'frontend/public/llms.txt',
  'frontend/public/llms-full.txt',
  'frontend/public/.well-known/mcp.json',
  'frontend/components/json-ld.tsx',
  'README.md',
  'glama.json',
  // Ce que lisent les assistants de code (28.10.2026), mesuré à zéro avant d'entrer ici.
  'context7.json',
  'skills/validate-iban-before-payment/SKILL.md',
];

/** Lines that explain an old wording in a code comment are history, not copy. */
const COMMENT = /^\s*(\/\/|\*|\/\*)/;

describe('the retired sentences stay retired', () => {
  it.each(OWNED)('%s', (rel) => {
    const offenders: string[] = [];
    read(rel)
      .split('\n')
      .forEach((line, i) => {
        if (/\.(ts|tsx)$/.test(rel) && COMMENT.test(line)) return;
        for (const [pattern, instead] of RETIRED) {
          if (pattern.test(line))
            offenders.push(`${rel}:${i + 1} (${instead}): ${line.trim().slice(0, 120)}`);
        }
      });
    expect(offenders, offenders.join('\n')).toEqual([]);
  });

  // The home page keys waited for a visual review; it came with the redesign of 27/09/2026.
  it.each(['en', 'fr', 'de'] as const)('the home page (%s)', (lang) => {
    const text = homeText(lang);
    for (const [pattern, instead] of RETIRED) {
      expect(text, instead).not.toMatch(pattern);
    }
    expect(text).not.toMatch(/deepest|plus profondes|tiefsten/i);
    expect(text).not.toMatch(/Made in Switzerland|Conçu en Suisse/);
    // Promises the page could not keep (review of 27/09/2026): not every answer
    // carries a date, the free audit preview shows the first flagged lines, not
    // every finding, and "wer das Konto führt" names the bank, not the holder.
    expect(text).not.toMatch(/each answer dates|que chaque réponse date|die jede Antwort datiert/);
    expect(text).not.toMatch(/its source and its date|sa source et sa date|mit Quelle und Datum/);
    expect(text).not.toMatch(
      /preview every finding|gratuitement chaque constat|jeden Befund kostenlos/,
    );
    expect(text).not.toMatch(/wer das Konto führt/);
    // The file audit keeps its report for hours: only the validation stores no
    // IBAN (second review of 27/09/2026). And the frozen SWIFT copy is not
    // "re-read every month".
    expect(text).not.toMatch(/IBANs are never stored|jamais stockés|nie gespeichert/);
    expect(text).not.toMatch(
      /Re-read at least every month, last refresh|Relues au moins chaque mois, dernière|Mindestens monatlich neu gelesen, zuletzt/,
    );
  });

  it.each(['en', 'fr', 'de'] as const)('the comparison page (%s)', (lang) => {
    const text = compareText(lang);
    expect(text).not.toMatch(/deepest|plus profondes|tiefsten/i);
    expect(text).not.toMatch(/12\dk\+ BICs, 3[89]k\+/);
    // AbstractAPI's "$99 ... 3 requests/second" lives only in hidden HTML; no
    // visitor sees it (re-read on 24/09/2026 in a real browser).
    // Bounded on both sides: "39,99 $" is a price of another vendor, not this one.
    expect(text).not.toMatch(/\$99(?![.,]?\d)|(?<![\d.,'])99 \$/);
  });
});

/**
 * A silent page proves nothing. The comparison said "No" for competitors on
 * Swiss clearing, compliance and AI agents while at least four vendors announce
 * an MCP server; re-read on 24/09/2026, every such cell is either a fact read
 * on the vendor's page or "not checked by us".
 */
describe('the comparison claims no absence it has not read', () => {
  // A bare verdict, possibly with a parenthesis ("No", "Non", "Nein (…)"),
  // never a sentence that merely begins with the word: "Non vérifié par
  // nous" is the honest form this guard asks for.
  const NO = /^(No|Non|Nein)(\s*\(.*\))?$/;

  it('the pattern catches a bare verdict and lets the honest form through', () => {
    for (const v of ['No', 'Non', 'Nein', 'No (a library, not a service)'])
      expect(NO.test(v), v).toBe(true);
    for (const v of [
      'Non vérifié par nous',
      'Not checked by us',
      'Nicht in der dokumentierten Antwort',
    ])
      expect(NO.test(v), v).toBe(false);
  });
  const COMPETITORS = ['ibancom', 'ibanapi', 'abstract'] as const;

  it.each(['en', 'fr', 'de'] as const)('%s', (lang) => {
    const rows = (
      JSON.parse(read(`frontend/messages/${lang}.json`)) as {
        compare: { table: { rows: Record<string, Record<string, string>> } };
      }
    ).compare.table.rows;
    const offenders: string[] = [];
    for (const row of ['swiss', 'compliance', 'agents', 'bankCode']) {
      for (const col of COMPETITORS) {
        if (NO.test(rows[row][col])) offenders.push(`${row}.${col}: ${rows[row][col]}`);
      }
    }
    expect(offenders, offenders.join('\n')).toEqual([]);
  });
});
