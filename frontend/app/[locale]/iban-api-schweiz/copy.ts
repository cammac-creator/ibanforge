/**
 * The words of the page that answers "which API checks my suppliers' IBANs
 * before I pay, in an ERP in Switzerland?", one file per language, beside the
 * route (same layout as `iban-api-deutschland/copy.ts`).
 *
 * French and German first: they are the two languages of the reader. English
 * exists because every route of the site has all three. Placeholders in braces
 * are filled in `page-data.ts`, never typed here: `{countries}` is the number
 * of IBAN countries, `{iids}` the number of Swiss institution codes read from
 * the register export.
 *
 * Every sentence about SIX comes from a SIX page read on the day written in
 * `page-data.ts` (SIX_READ_ON) and listed in `six.sources`. A sentence that no
 * page backs does not belong here.
 */

export type SwissApiLocale = 'en' | 'fr' | 'de';

export interface SwissApiSource {
  label: string;
  url: string;
}

export interface SwissApiItem {
  title: string;
  body: string;
}

export interface SwissApiCopy {
  meta: { title: string; description: string; ogLocale: string };
  breadcrumbHome: string;
  hero: {
    eyebrow: string;
    h1: string;
    /** The direct answer, in three sentences, before the first <h2>. */
    answer: string;
    limit: string;
    interest: string;
    tryIt: string;
    table: string;
  };
  six: {
    heading: string;
    intro: string;
    items: SwissApiItem[];
    sourcesTitle: string;
    readOn: string;
    sources: SwissApiSource[];
    retirementLink: string;
  };
  ours: {
    heading: string;
    items: SwissApiItem[];
    links: { clearing: string; iid: string; qrBill: string; calendar: string; docs: string };
  };
  beyond: {
    heading: string;
    intro: string;
    items: SwissApiItem[];
    links: { audit: string; pricing: string; iban: string };
  };
  limits: {
    heading: string;
    intro: string;
    items: SwissApiItem[];
    vopLink: string;
    trustLink: string;
  };
  when: {
    heading: string;
    sixAlone: SwissApiItem;
    ours: SwissApiItem;
  };
  table: {
    heading: string;
    intro: string;
    cols: { question: string; six: string; ours: string };
    rows: { question: string; six: string; ours: string }[];
  };
  example: {
    heading: string;
    intro: string;
    answerTitle: string;
    answerNote: string;
    capturedOn: string;
    extract: string;
    curlTitle: string;
    curlNote: string;
    keyLink: string;
    getTitle: string;
    getNote: string;
  };
  faq: {
    heading: string;
    items: { q: string; a: string }[];
  };
  next: {
    heading: string;
    retirement: string;
    swissIban: string;
    qrIban: string;
    german: string;
    alternatives: string;
  };
}
