import type { Metadata } from 'next';
import { shortBankName, type MergerRegisters } from '@/lib/bank-merger';
import { chIidFile, deBlzFile, iidIdentity, itBankFile, itCredit } from '@/lib/registers';
import { SITE_URL, alternatesFor, urlFor, withShareCard } from '@/lib/seo';
import { isMergedLocale, mergedCopy, type MergedLocale } from './copy';

/**
 * Everything the "old IBAN after a bank merger" page shows that is not prose (23/12/2026).
 *
 * Server only: it reads the three register exports from disk, the ones the weekly robots
 * already refresh (lib/registers.ts). No figure of the page is typed: the page follows the
 * registers, and a merger appears here with the edition that carries it. Nothing here comes
 * from the restricted family: the three files are the public ones.
 */

export const MERGED_BANKS_PATH = '/merged-banks';

/** The advice behind "call, on a number you already had", in the reader's language. */
export const FRAUD_SOURCE: Record<MergedLocale, string> = {
  en: 'https://www.bacs.admin.ch/en/business-email-compromise-en',
  fr: 'https://www.bacs.admin.ch/fr/business-email-compromise-fr',
  de: 'https://www.bacs.admin.ch/de/business-email-compromise-de',
};

export interface MergerRow {
  code: string;
  name: string | null;
  successor: string;
  successorName: string;
  /** `2026-12-06`, Italy only. */
  date: string | null;
}

const LATEST_ITALY = 12;

function italianRetired() {
  return Object.values(itBankFile().entries)
    .map((e) => e.register)
    .filter((r) => r.status === 'retired');
}

/** The latest Italian codes struck off with a legal successor. */
export function italyRows(limit = LATEST_ITALY): MergerRow[] {
  return italianRetired()
    .filter((r) => r.successor_code && r.successor_code !== r.code)
    .sort((a, b) => b.retired_on.localeCompare(a.retired_on) || a.code.localeCompare(b.code))
    .slice(0, limit)
    .map((r) => ({
      code: r.code,
      name: shortBankName(r.name),
      successor: r.successor_code as string,
      successorName: shortBankName(r.successor_name ?? ''),
      date: r.retired_on,
    }));
}

/** The first year of the Italian history, for the sentence that says how far it goes. */
export function italySince(): string {
  return italianRetired().reduce((a, r) => (r.retired_on < a ? r.retired_on : a), '9999').slice(0, 4);
}

/** Every Bankleitzahl the Bundesbank marks as leaving and gives a successor. Names as it writes them. */
export function germanyRows(): MergerRow[] {
  const { entries } = deBlzFile();
  return Object.values(entries)
    .map((e) => e.register)
    .filter((r) => r.retired && r.successor_blz && entries[r.successor_blz])
    .sort((a, b) => a.blz.localeCompare(b.blz))
    .map((r) => ({
      code: r.blz,
      name: r.name,
      successor: r.successor_blz as string,
      successorName: entries[r.successor_blz as string].register.name,
      date: null,
    }));
}

/** Every Swiss number SIX redirects, with the bank it points to. */
export function switzerlandRows(): MergerRow[] {
  return Object.values(chIidFile().entries)
    .filter((e) => e.register.redirect_iid)
    .map((e) => ({
      code: e.register.iid,
      name: null,
      successor: e.register.redirect_iid as string,
      successorName: iidIdentity(e).name,
      date: null,
    }))
    .sort((a, b) => a.code.localeCompare(b.code));
}

/**
 * The number that stands for the bank of a Swiss IID. A branch counts as its headquarters
 * only when both carry the same name: SIX gives one headquarters to more than two hundred
 * Raiffeisen numbers, and each of them is a bank of its own. A QR-IID (30000 to 31999)
 * names the bank's ordinary number, and counts as that bank.
 */
export function swissBankNumber(iid: string): string {
  const { entries } = chIidFile();
  const r = entries[iid]?.register;
  if (!r) return iid;
  const sameName = (other: string | null) => other !== null && other !== iid && entries[other]?.register.name === r.name;
  if (/^3[01]/.test(iid) && sameName(r.qr_iid)) return swissBankNumber(r.qr_iid as string);
  return sameName(r.headquarters_iid) ? (r.headquarters_iid as string) : iid;
}

/** The three registers, compacted for the browser: codes only, no account, no address. */
export function mergerRegisters(): MergerRegisters {
  const it = Object.values(itBankFile().entries).map((e) => e.register);
  const de = deBlzFile().entries;
  const ch = chIidFile().entries;
  const deRetired: Record<string, string | null> = {};
  for (const [code, e] of Object.entries(de)) if (e.register.retired) deRetired[code] = e.register.successor_blz;
  const chRedirected: Record<string, string> = {};
  for (const [code, e] of Object.entries(ch)) if (e.register.redirect_iid) chRedirected[code] = e.register.redirect_iid;
  return {
    itRetired: it
      .flatMap((r) => (r.status === 'retired' ? [`${r.code}${r.successor_code ?? '00000'}${r.retired_on.replace(/-/g, '')}`] : []))
      .join(''),
    itInForce: it.flatMap((r) => (r.status === 'in_force' ? [r.code] : [])).join(''),
    deCodes: Object.keys(de).sort().join(''),
    deRetired,
    chCodes: Object.entries(ch)
      .filter(([, e]) => !e.register.redirect_iid)
      .map(([code]) => `${code}${swissBankNumber(code)}`)
      .sort()
      .join(''),
    chRedirected,
  };
}

/** The name of every bank that took over a code, under `IT03205`, `DE…` or `CH…`. */
export function successorNames(): Record<string, string> {
  const names: Record<string, string> = {};
  for (const r of italyRows(Number.MAX_SAFE_INTEGER)) names[`IT${r.successor}`] = r.successorName;
  for (const r of germanyRows()) names[`DE${r.successor}`] = r.successorName;
  for (const r of switzerlandRows()) names[`CH${r.successor}`] = r.successorName;
  return names;
}

/** One pair per country, from the registers' own example IBANs: the old code, and its successor's. */
export function examplePairs(): Array<{ country: 'DE' | 'CH' | 'IT'; before: string; after: string }> {
  const it = itBankFile().entries;
  const de = deBlzFile().entries;
  const ch = chIidFile().entries;
  const pairs: Array<{ country: 'DE' | 'CH' | 'IT'; before: string; after: string }> = [];
  const add = (country: 'DE' | 'CH' | 'IT', rows: MergerRow[], entries: Record<string, { example_iban: string }>) => {
    const row = rows.find((r) => entries[r.code]?.example_iban && entries[r.successor]?.example_iban);
    if (row) pairs.push({ country, before: entries[row.code].example_iban, after: entries[row.successor].example_iban });
  };
  add('IT', italyRows(), it);
  add('DE', germanyRows(), de);
  // 04835 first: the number readers meet, a former Credit Suisse one; any other when it is gone.
  const swiss = switzerlandRows();
  add('CH', [...swiss.filter((r) => r.code === '04835'), ...swiss], ch);
  return pairs;
}

/** The API's own answer for the latest Italian takeover, cut down to the fields of this page. */
export function apiSample(): { code: string; json: string } | null {
  const row = italyRows(1)[0];
  if (!row) return null;
  const entry = itBankFile().entries[row.code];
  const answer = entry.api as { valid?: boolean; bank_code_check?: Record<string, unknown> };
  const check = answer.bank_code_check ?? {};
  const pick = (keys: string[]) => Object.fromEntries(keys.filter((k) => k in check).map((k) => [k, check[k]]));
  return {
    code: row.code,
    json: JSON.stringify(
      { iban: entry.example_iban, valid: answer.valid, bank_code_check: pick(['value', 'retired', 'retired_on', 'superseded_by']) },
      null,
      2,
    ),
  };
}

/** The credits the three publishers ask for, each with its edition. */
export function credits(): string[] {
  const latest = (values: string[]) => values.reduce((a, b) => (b > a ? b : a), '');
  const it = Object.values(itBankFile().entries)[0]?.register;
  return [
    ...(it ? [itCredit(it)] : []),
    `Quelle: Deutsche Bundesbank, Bankleitzahlendatei (${latest(Object.values(deBlzFile().entries).map((e) => e.register.as_of))})`,
    `SIX BankMaster (${latest(Object.values(chIidFile().entries).map((e) => e.register.valid_on))})`,
  ];
}

export function mergedMetadata(locale: string): Metadata {
  const { meta } = mergedCopy(locale);
  return withShareCard(locale, {
    title: meta.title,
    description: meta.description,
    alternates: alternatesFor(locale, MERGED_BANKS_PATH),
  });
}

export function mergedJsonLd(locale: string): Record<string, unknown> {
  const copy = mergedCopy(locale);
  const url = urlFor(locale, MERGED_BANKS_PATH);
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebPage',
        '@id': `${url}#webpage`,
        url,
        name: copy.meta.title,
        headline: copy.h1,
        description: copy.meta.description,
        inLanguage: isMergedLocale(locale) ? locale : 'en',
        isPartOf: { '@type': 'WebSite', name: 'IBANforge', url: SITE_URL },
        breadcrumb: { '@id': `${url}#breadcrumb` },
      },
      {
        '@type': 'BreadcrumbList',
        '@id': `${url}#breadcrumb`,
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: copy.breadcrumbHome, item: urlFor(locale) },
          { '@type': 'ListItem', position: 2, name: copy.h1, item: url },
        ],
      },
    ],
  };
}

/** The JSON-LD as it goes into the <script> tag, `<` escaped. */
export function jsonLdScript(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}
