import type { Metadata } from 'next';
import { latestCalendarYear } from '@/lib/clearing-calendar';
import { formatDayWords } from '@/lib/date-words';
import { fillTemplate, ibanChecksumPasses } from '@/lib/iban-bank-finder';
import { SUPPORTED_COUNTRIES } from '@/lib/landing-stats';
import { chIidFile } from '@/lib/registers';
import { alternatesFor, ogImageFor, SITE_URL, urlFor } from '@/lib/seo';
import type { SwissApiCopy, SwissApiLocale } from './copy';
import { COPY_DE } from './copy-de';
import { COPY_EN } from './copy-en';
import { COPY_FR } from './copy-fr';
import captured from './swiss-example.json';

/**
 * Everything the Swiss API page shows that is not prose: its path, metadata and
 * structured data, the SIX reading day, the counts, and the real answer it
 * prints. Server only: it reads the register export from disk.
 *
 * The answer is a capture of the API (`swiss-example.json`, the public demo
 * IBAN of Switzerland, trimmed to the fields the text names, never retouched).
 * It stays honest two ways. `scripts/swiss-api-page.test.ts` compares its stable
 * fields with what the API code computes. And the page drops the example when
 * the register export no longer holds the redirection it shows, rather than
 * state something false. No value of the EPC registers appears in it: they are
 * served, never redistributed (src/lib/restricted-family.ts).
 */

export const SWISS_API_PATH = '/iban-api-schweiz';

/** The public demo IBAN of Switzerland: a former Credit Suisse code merged into UBS. */
export const SWISS_EXAMPLE_IBAN = 'CH5604835012345678009';
const OLD_IID = '04835';
const NEW_IID = '00230';

/** The address that answers on that example, opened as a plain GET. */
export const DEMO_URL = 'https://api.ibanforge.com/v1/demo/CH';

/** The day the SIX pages cited on this page were read. */
export const SIX_READ_ON = '2026-12-09';

/** The article on the end of the SIX IBAN tool (same slug in the three languages). */
export const SIX_RETIREMENT_PATH = '/blog/2026-11-04-six-iban-tool-retirement';
export const SWISS_IBAN_ARTICLE_PATH = '/blog/2026-09-14-schweizer-iban-pruefen';
export const VOP_SWITZERLAND_PATH = '/blog/2026-09-02-verification-of-payee-switzerland';

/** The @id of the product node the locale layout emits (components/json-ld.tsx). */
const SOFTWARE_NODE_ID = 'https://ibanforge.com/#software';

const COPIES: Record<SwissApiLocale, SwissApiCopy> = { en: COPY_EN, fr: COPY_FR, de: COPY_DE };

export function isSwissApiLocale(locale: string): locale is SwissApiLocale {
  return locale === 'en' || locale === 'fr' || locale === 'de';
}

function known(locale: string): SwissApiLocale {
  return isSwissApiLocale(locale) ? locale : 'en';
}

function fillDeep<T>(value: T, vars: Record<string, string>): T {
  if (typeof value === 'string') return fillTemplate(value, vars) as T;
  if (Array.isArray(value)) return value.map((v) => fillDeep(v, vars)) as T;
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, fillDeep(v, vars)]),
    ) as T;
  }
  return value;
}

/** The latest year of the clearing calendar: read from the data files, never typed. */
export function calendarYear(): string {
  return latestCalendarYear();
}

/** The copy of a locale, with the facts read from the export. `{date}` stays for the page. */
export function swissApiCopy(locale: string): SwissApiCopy {
  const number = new Intl.NumberFormat(known(locale) === 'de' ? 'de-DE' : known(locale));
  const raw = COPIES[known(locale)];
  const filled = fillDeep(raw, {
    countries: String(SUPPORTED_COUNTRIES),
    iids: number.format(chIidFile().count),
    year: calendarYear(),
    // The reading day is filled here for the sentences that carry it inside a longer text.
    date: formatDayWords(SIX_READ_ON, locale),
    captured: formatDayWords(captured.captured_on, locale),
  });
  return filled;
}

/**
 * The one condition under which the example is true: the API answer the export
 * holds for the old code names the new code as the institution and keeps the old
 * one in `redirected_from`. `scripts/swiss-api-page.test.ts` reads the same two
 * facts in the live answer (`bic.redirected_from`, `clearing.iid`), and the export
 * is the output of that answer (`npm run pages:export`).
 */
export function exampleHolds(entry: { api: Record<string, unknown> } | null | undefined): boolean {
  return !!entry && entry.api.redirected_from === OLD_IID && entry.api.iid === NEW_IID;
}

/**
 * The captured answer, or null if the register export no longer redirects the
 * old code to the new one (the weekly SIX reading changed it): the page then
 * drops the example rather than show an answer the API no longer gives.
 */
export function swissExample(): { answer: Record<string, unknown>; capturedOn: string } | null {
  if (!exampleHolds(chIidFile().entries[OLD_IID])) return null;
  if (!ibanChecksumPasses(SWISS_EXAMPLE_IBAN)) return null;
  return { answer: captured.answer as Record<string, unknown>, capturedOn: captured.captured_on };
}

export function curlExample(): string {
  return [
    'curl -s -X POST https://api.ibanforge.com/v1/iban/validate \\',
    '  -H "Content-Type: application/json" \\',
    `  -d '{"iban":"${SWISS_EXAMPLE_IBAN}"}'`,
  ].join('\n');
}

// ─── Metadata and structured data ─────────────────────────────────────────────

export function swissApiMetadata(locale: string): Metadata {
  const { meta } = COPIES[known(locale)];
  const url = urlFor(locale, SWISS_API_PATH);
  const og = ogImageFor(locale);
  const shareTitle = `${meta.title} | IBANforge`;
  return {
    // The title names the product in the share card only: the layout's template adds it to the tab.
    title: meta.title,
    description: meta.description,
    alternates: alternatesFor(locale, SWISS_API_PATH),
    openGraph: {
      type: 'website',
      locale: meta.ogLocale,
      url,
      siteName: 'IBANforge',
      title: shareTitle,
      description: meta.description,
      images: [og],
    },
    twitter: { card: 'summary_large_image', title: shareTitle, description: meta.description, images: [og.url] },
  };
}

export function swissApiJsonLd(locale: string): Record<string, unknown> {
  const copy = COPIES[known(locale)];
  const url = urlFor(locale, SWISS_API_PATH);
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebPage',
        '@id': `${url}#webpage`,
        url,
        name: copy.meta.title,
        headline: copy.hero.h1,
        description: copy.meta.description,
        inLanguage: known(locale),
        isPartOf: { '@type': 'WebSite', name: 'IBANforge', url: SITE_URL },
        about: { '@id': SOFTWARE_NODE_ID },
        breadcrumb: { '@id': `${url}#breadcrumb` },
      },
      {
        '@type': 'BreadcrumbList',
        '@id': `${url}#breadcrumb`,
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: copy.breadcrumbHome, item: urlFor(locale) },
          { '@type': 'ListItem', position: 2, name: copy.hero.h1, item: url },
        ],
      },
    ],
  };
}

/** The JSON-LD as it goes into the <script> tag, `<` escaped. */
export function jsonLdScript(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}
