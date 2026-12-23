import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const CONTENT = resolve(__dirname, '../content');

/** The prose of a page: no code, no link target, no address, no tag. */
function prose(file: string): string {
  return readFileSync(file, 'utf8').replace(/```[\s\S]*?```|`[^`]*`|\]\([^)]*\)|https?:\/\/\S+|<[^>]+>/g, ' ');
}

const pages = (locale: string) =>
  ['blog', 'docs'].flatMap((dir) =>
    readdirSync(join(CONTENT, locale, dir))
      .filter((name) => name.endsWith('.mdx'))
      .map((name) => join(CONTENT, locale, dir, name)),
  );

/**
 * Nine pages were published without a single accent or umlaut until 23/12/2026
 * ("pret pour la production des aujourd'hui", "fuer Entwickler"). A reader sees a
 * machine text, and a search engine reads other words.
 */
const BARE = {
  fr: /(?<!\p{L})(requetes?|reponses?|donnees|etablissements?|numeros?|developpeurs?|verifie[rz]?|beneficiaires?|deja|apres|jusqu'a|supprimes|nettoye|insensible a|identique a|l'IBAN a valider|côté à côté)(?!\p{L})/giu,
  de: /(?<!\p{L})(fuer|ueber|koennen|muessen|gueltige?|laender|pruefung|verfuegbar|schluessel|zusaetzliche[nrs]?)(?!\p{L})/giu,
} as const;

describe('French and German pages are written with their accents', () => {
  for (const locale of ['fr', 'de'] as const) {
    it(`finds the ${locale} pages`, () => expect(pages(locale).length).toBeGreaterThan(50));

    it.each(pages(locale).map((file) => [file.slice(CONTENT.length + 1), file]))('%s', (_name, file) => {
      expect(prose(file).match(BARE[locale]) ?? []).toEqual([]);
    });
  }
});

describe('the x402 page shows a client that exists', () => {
  // `x402/client` exports no `paymentMiddleware` (that one is for servers): the example
  // published until 23/12/2026 could not run.
  it.each(['en', 'fr', 'de'])('%s', (locale) => {
    const page = readFileSync(join(CONTENT, locale, 'docs/x402.mdx'), 'utf8');
    expect(page).not.toMatch(/paymentMiddleware|x402\/client/);
    expect(page).toContain('import { wrapFetchWithPayment, x402Client } from "@x402/fetch";');
    expect(page).toContain('import { ExactEvmScheme, toClientEvmSigner } from "@x402/evm";');
    if (locale !== 'en') expect(page).not.toMatch(/The same requirements travel|Older v1 clients/);
  });
});

describe('an example that shows a bank uses an IBAN that has one', () => {
  // CH93 0076 2011 6238 5295 7 is the textbook Swiss IBAN: its checksum holds, its bank code is
  // allocated to nobody. An example reading `result["bic"]["bank_name"]` on it crashes.
  it.each(['en', 'fr', 'de'])('%s', (locale) => {
    for (const file of pages(locale)) {
      const blocks = readFileSync(file, 'utf8').match(/```[\s\S]*?```/g) ?? [];
      for (const block of blocks.filter((b) => /CH93 ?0076 ?2/.test(b))) {
        expect(block, file).not.toMatch(/UBSWCHZH|"bank_name": "|bic["'[\].?]+bank_name/);
      }
    }
  });
});

describe('no example treats a low score as permission to pay', () => {
  // docs/compliance: "A `low` result is not permission to release a payment", and a bank that
  // could not be screened still scores low: `institution_listed` is then null.
  it.each(['en', 'fr', 'de'])('%s', (locale) => {
    for (const file of pages(locale)) {
      const blocks = readFileSync(file, 'utf8').match(/```[\s\S]*?```/g) ?? [];
      for (const block of blocks.filter((b) => /risk_level["'\]]*\s*={2,3}\s*["']low/.test(b))) {
        expect(block, file).toContain('institution_listed');
        expect(block, file).not.toMatch(/proceed_with_payout|release_payment|pay\(/);
      }
    }
  });
});
