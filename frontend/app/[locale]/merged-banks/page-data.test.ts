import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import sitemap from '@/app/sitemap';
import { compareAfterMerger, readCode, type BankCodeReading } from '@/lib/bank-merger';
import { chIidFile, deBlzFile, itBankFile } from '@/lib/registers';
import { urlFor } from '@/lib/seo';
import { mergedCopy, type MergedLocale } from './copy';
import {
  FRAUD_SOURCE,
  MERGED_BANKS_PATH,
  apiSample,
  examplePairs,
  germanyRows,
  italyRows,
  italySince,
  jsonLdScript,
  mergedJsonLd,
  mergedMetadata,
  mergerRegisters,
  successorNames,
  swissBankNumber,
  switzerlandRows,
} from './page-data';

const LOCALES: MergedLocale[] = ['en', 'fr', 'de'];
const read = (name: string) => readFileSync(resolve(__dirname, name), 'utf8');
const strings = (v: unknown): string[] =>
  typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(strings) : [];

describe('metadata', () => {
  it.each(LOCALES)('%s: its own title, description, canonical and share card', (locale) => {
    const meta = mergedMetadata(locale);
    expect(String(meta.title).length).toBeLessThanOrEqual(62);
    expect(String(meta.title)).not.toContain('IBANforge');
    expect(String(meta.description).length).toBeLessThanOrEqual(170);
    expect(meta.alternates?.canonical).toBe(urlFor(locale, MERGED_BANKS_PATH));
    expect(Object.keys(meta.alternates?.languages ?? {})).toEqual(['en', 'fr', 'de', 'x-default']);
    expect((meta.openGraph as { title: string }).title).toBe(`${String(meta.title)} | IBANforge`);
    expect(sitemap().map((e) => e.url)).toContain(urlFor(locale, MERGED_BANKS_PATH));
    const script = jsonLdScript(mergedJsonLd(locale));
    expect(script).not.toContain('<');
    expect(JSON.parse(script)['@graph'].map((n: { '@type': string }) => n['@type'])).toEqual(['WebPage', 'BreadcrumbList']);
  });
});

describe('the lists follow the registers', () => {
  it('finds takeovers in the three countries, each with a named successor', () => {
    for (const rows of [italyRows(), germanyRows(), switzerlandRows()]) {
      expect(rows.length).toBeGreaterThan(0);
      for (const r of rows) {
        expect(r.successor, r.code).toMatch(/^\d{5}(\d{3})?$/);
        expect(r.successorName, r.code).not.toBe('');
        expect(r.successor).not.toBe(r.code);
      }
    }
  });

  it('sorts Italy by day, the latest first, and says how far the history goes', () => {
    const days = italyRows().map((r) => r.date as string);
    expect([...days].sort().reverse()).toEqual(days);
    expect(Number(italySince())).toBeLessThan(2000);
  });

  it('never lists a German successor that has left the file', () => {
    const { entries } = deBlzFile();
    for (const r of germanyRows()) expect(entries[r.successor], r.code).toBeDefined();
  });

  it('quotes the API as the export carries it', () => {
    const sample = apiSample()!;
    const { bank_code_check: check } = JSON.parse(sample.json);
    expect(check).toEqual({
      value: sample.code,
      retired: true,
      retired_on: (itBankFile().entries[sample.code].register as { retired_on: string }).retired_on,
      superseded_by: italyRows(1)[0].successor,
    });
  });
});

describe('the comparison, on the real registers', () => {
  const registers = mergerRegisters();

  it('gives each example a match, with complete and valid IBANs', () => {
    const pairs = examplePairs();
    expect(pairs.map((p) => p.country).sort()).toEqual(['CH', 'DE', 'IT']);
    for (const p of pairs) {
      const before = readCode(p.before, registers) as BankCodeReading;
      const after = readCode(p.after, registers) as BankCodeReading;
      expect([before.checksum, after.checksum], p.country).toEqual(['pass', 'pass']);
      expect(compareAfterMerger(before, after, registers), p.country).toBe('match');
    }
  });

  it('names the bank behind every successor the tool can show', () => {
    const names = successorNames();
    for (const [code, successor] of Object.entries(registers.chRedirected)) expect(names[`CH${successor}`], code).toBeTruthy();
  });

  it('keeps two Raiffeisen banks apart, although SIX gives them one headquarters', () => {
    const verdict = (a: string, b: string) => compareAfterMerger(readCode(a, registers) as BankCodeReading, readCode(b, registers) as BankCodeReading, registers);
    expect(verdict('CH1280215', 'CH1280187')).toBe('match');
    expect(verdict('CH1280215', 'CH1280005')).toBe('other-code');
    // One bank, several numbers: a UBS branch and a UBS QR-IID both count as UBS.
    expect(swissBankNumber('30005')).toBe('00230');
    for (const after of ['CH1200202', 'CH1230005']) expect(verdict('CH1204835', after), after).toBe('match');
    // Every group carries one name.
    const { entries } = chIidFile();
    for (let i = 0; i < registers.chCodes.length; i += 10) {
      const [iid, bank] = [registers.chCodes.slice(i, i + 5), registers.chCodes.slice(i + 5, i + 10)];
      expect(entries[bank].register.name, iid).toBe(entries[iid].register.name);
    }
  });

  it('stays light enough for the browser, and carries codes only', () => {
    const { itRetired, itInForce, deCodes, chCodes } = registers;
    for (const joined of [itRetired, itInForce, deCodes, chCodes]) expect(joined).toMatch(/^\d+$/);
    expect(itRetired.length % 18).toBe(0);
    expect(chCodes.length % 10).toBe(0);
    expect(JSON.stringify(registers).length + JSON.stringify(successorNames()).length).toBeLessThan(150_000);
  });
});

describe('what the page promises', () => {
  it('sends nothing: no request, no beacon, no form, no prefetch, no Intl', () => {
    const source = read('checker.tsx').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    expect(source).not.toMatch(/fetch\(|sendBeacon|XMLHttpRequest|data-evt|<form|name=|toLocale|Intl\./);
    // No green tick: a match is not a permission to pay.
    expect(source).not.toMatch(/CircleCheck|emerald|green/);
    // A country the page does not read is still another country.
    expect(source).toMatch(/next\.error === "country"/);
    expect(source.match(/<Link/g)!.length).toBe(source.match(/prefetch=\{false\}/g)!.length);
  });

  it.each(LOCALES)('%s: a match never proves the holder, a retired code is never a dead IBAN', (locale) => {
    const copy = mergedCopy(locale);
    const proof = { en: /does not prove who holds the account/, fr: /ne prouve pas à qui est le compte/, de: /Wem das Konto gehört, beweist das nicht/ }[locale];
    expect(copy.tool.verdict.match.body).toMatch(proof);
    expect(copy.limits.items[0]).toMatch({ en: /still works/, fr: /marche encore/, de: /noch funktioniert/ }[locale]);
    expect(FRAUD_SOURCE[locale]).toMatch(/^https:\/\/www\.bacs\.admin\.ch\//);
    // A new code nobody holds is a refusal, in plain words, as the API says it.
    expect(copy.tool.verdict['new-not-listed'].body).toMatch({ en: /Do not pay/, fr: /Ne payez pas/, de: /Zahlen Sie nicht/ }[locale]);
    // Every verdict but a typing error ends on the same instruction: a number already known.
    const known = { en: /on a number you already had\.$/, fr: /sur un numéro que vous aviez déjà\.$/, de: /unter einer Nummer, die Sie schon hatten\.$/ }[locale];
    for (const [name, { body }] of Object.entries(copy.tool.verdict)) if (name !== 'checksum') expect(body, name).toMatch(known);
    // No figure of the registers is typed: a list that grows would make it false.
    const typed = strings(copy).filter((s) => /\b\d{2,4}\b/.test(s.replace(/04835|\b100\b/g, '')));
    expect(typed).toEqual([]);
  });

  it('keeps the same shape and the same placeholders in the three languages', () => {
    const shape = (l: MergedLocale) => {
      const walk = (v: unknown): unknown =>
        typeof v === 'string' ? (v.match(/\{\w+\}/g) ?? []).sort() : Array.isArray(v) ? v.map(walk) : Object.fromEntries(Object.entries(v as object).map(([k, x]) => [k, walk(x)]));
      return walk(mergedCopy(l));
    };
    expect(shape('fr')).toEqual(shape('en'));
    expect(shape('de')).toEqual(shape('en'));
  });
});
