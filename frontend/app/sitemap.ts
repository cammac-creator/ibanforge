import { MetadataRoute } from "next";
import { chIidFile, deBlzFile, itBankFile, skBankFile } from "@/lib/registers";
import { allCountryCodes } from "@/lib/countries";
import { getAllDocs } from "@/lib/mdx";
import { getAllPosts } from "@/lib/blog";
import { routing } from "@/i18n/routing";
import { localePath } from "@/lib/locale-path";
import { urlFor } from "@/lib/seo";
import { calendarYears, clearingCalendarPath } from "@/lib/clearing-calendar";
import { VENDOR_SLUGS } from "./[locale]/alternatives/vendors";

const BASE_URL = "https://ibanforge.com";

/**
 * ⚠️ No `lastModified` on anything whose modification date we do not know.
 *
 * Audit 2026-09-01 (WEB-21): every static entry carried `lastModified: new
 * Date()`, so each build republished the whole catalogue as "modified today".
 * A `lastmod` that moves on every deployment carries no information and is
 * discarded, which costs us the signal on the pages where it IS true. Blog
 * posts keep theirs: their date comes from the frontmatter and is a fact. Docs
 * and static pages have no date to state, so they state none.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  const entries: MetadataRoute.Sitemap = [];

  // Register pages: the head-office batch first (the codes a reader is most
  // likely to look up, pre-rendered at build), then every other code of each
  // register at a lower priority. Until 2026-09-06 only the first batch was
  // listed, "until it showed its worth"; with one signup a fortnight from
  // search and nothing else to measure it against, the whole long tail is the
  // experiment now. Every code already had a page, rendered on demand.
  const listRegister = (codes: string[], batch1: string[], path: (code: string) => string, locales: string[]) => {
    const first = new Set(batch1);
    for (const code of codes) {
      for (const locale of locales) {
        entries.push({
          url: `${BASE_URL}${localePath(locale, path(code))}`,
          changeFrequency: "monthly",
          priority: first.has(code) ? 0.5 : 0.4,
        });
      }
    }
  };
  const de = deBlzFile();
  listRegister(Object.keys(de.entries), de.batch1, (c) => `/blz/${c}`, ["de"]);
  const ch = chIidFile();
  listRegister(Object.keys(ch.entries), ch.batch1, (c) => `/iid/${c}`, ["de", "fr"]);
  // Austria, Belgium and San Marino list no code page since the withdrawal step
  // (25/09/2026): their registers are served by the API from a private file, and
  // listing every code here would republish the register this repository may
  // not carry. Their pages still render on demand (lib/register-live.ts) and
  // their index pages (/at, /be, /sm, below) stay listed.
  // Slovakia in English only. Slovak is not one of this site's three locales,
  // and the edition of the directory we actually read and cite is the English
  // one the NBS publishes — so listing these under de or fr would offer a
  // crawler a translation of a page nobody asked for. All 38 codes are in the
  // first batch: the register is small enough to have no tail.
  const sk = skBankFile();
  listRegister(Object.keys(sk.entries), sk.batch1, (c) => `/sk/${c}`, ["en"]);
  // L'Italie en anglais seulement, comme Saint-Marin : l'italien n'est pas une
  // langue du site. Seuls les codes en vigueur sont listés ; les pages des codes
  // radiés existent pour qui tape un ancien code, elles ne se proposent pas.
  const it = itBankFile();
  listRegister(it.batch1, it.batch1, (c) => `/it/${c}`, ["en"]);

  // One page per IBAN country, in the three languages (2026-09-06).
  for (const cc of allCountryCodes()) {
    for (const locale of routing.locales) {
      entries.push({ url: `${BASE_URL}${localePath(locale, `/iban/${cc.toLowerCase()}`)}`, changeFrequency: "monthly", priority: 0.6 });
    }
  }

  for (const locale of routing.locales) {
    // English at the root since 2026-09-05 (audit n° 28): `${BASE_URL}/` and `${BASE_URL}/docs`.
    const prefix = `${BASE_URL}${locale === routing.defaultLocale ? "" : `/${locale}`}`;

    // Static pages
    entries.push(
      // The home through `urlFor`, the helper that writes the canonical. Until
      // 2026-09-25 this entry was `${prefix}/`, i.e. `/de/` and `/fr/`, which
      // answer 308 towards `/de` and `/fr`: Search Console does not index a
      // sitemap URL that redirects, and it still called both homes "unknown to
      // Google" that morning. The root keeps its slash (`https://ibanforge.com/`).
      { url: urlFor(locale, "/"), changeFrequency: "weekly", priority: 1 },
      { url: `${prefix}/agents`, changeFrequency: "monthly", priority: 0.95 },
      { url: `${prefix}/vendors`, changeFrequency: "monthly", priority: 0.85 },
      { url: `${prefix}/audit`, changeFrequency: "monthly", priority: 0.85 },
      { url: `${prefix}/sources`, changeFrequency: "monthly", priority: 0.75 },
      { url: `${prefix}/compare`, changeFrequency: "monthly", priority: 0.8 },
      // The page for developers searching for an IBAN validation API
      // (29/09/2026), one per language, each titled with its language's query.
      { url: `${prefix}/iban-validation-api`, changeFrequency: "monthly", priority: 0.9 },
      // "Welche Bank gehört zu dieser IBAN?" (29/09/2026): the reader who holds
      // an IBAN and wants its bank, in the three languages.
      { url: `${prefix}/iban-welche-bank`, changeFrequency: "monthly", priority: 0.8 },
      // "The bank merged: does the new IBAN fit?" (23/12/2026), in the three languages;
      // weekly, because the register robots change it.
      { url: `${prefix}/merged-banks`, changeFrequency: "weekly", priority: 0.8 },
      // "Which API checks a German IBAN and names the bank and the BIC?"
      // (05/11/2026), in the three languages.
      { url: `${prefix}/iban-api-deutschland`, changeFrequency: "monthly", priority: 0.8 },
      // "Which API checks my suppliers' IBANs in an ERP in Switzerland?"
      // (09/12/2026): what SIX does and what IBANforge adds, in the three languages.
      { url: `${prefix}/iban-api-schweiz`, changeFrequency: "monthly", priority: 0.8 },
      // The closing days of SIC, euroSIC and T2, one page per year with a data
      // file (18/11/2026), in the three languages.
      ...calendarYears().map((year) => ({
        url: `${prefix}${clearingCalendarPath(year)}`,
        changeFrequency: "monthly" as const,
        priority: 0.7,
      })),
      // One page per provider people search with "alternative" (29/09/2026),
      // and their index.
      { url: `${prefix}/alternatives`, changeFrequency: "monthly", priority: 0.7 },
      ...VENDOR_SLUGS.map((slug) => ({
        url: `${prefix}/alternatives/${slug}`,
        changeFrequency: "monthly" as const,
        priority: 0.7,
      })),
      // The index of the free tools (09/11/2026): `/tools` answered 404 until then.
      { url: `${prefix}/tools`, changeFrequency: "monthly", priority: 0.7 },
      { url: `${prefix}/tools/test-iban`, changeFrequency: "monthly", priority: 0.8 },
      { url: `${prefix}/tools/qr-bill`, changeFrequency: "monthly", priority: 0.8 },
      { url: `${prefix}/sheets`, changeFrequency: "monthly", priority: 0.8 },
      { url: `${prefix}/iban`, changeFrequency: "monthly", priority: 0.7 },
      { url: `${prefix}/blz`, changeFrequency: "monthly", priority: 0.7 },
      { url: `${prefix}/iid`, changeFrequency: "monthly", priority: 0.7 },
      { url: `${prefix}/at`, changeFrequency: "monthly", priority: 0.7 },
      { url: `${prefix}/be`, changeFrequency: "monthly", priority: 0.7 },
      { url: `${prefix}/sk`, changeFrequency: "monthly", priority: 0.7 },
      { url: `${prefix}/sm`, changeFrequency: "monthly", priority: 0.7 },
      { url: `${prefix}/it`, changeFrequency: "monthly", priority: 0.7 },
      { url: `${prefix}/playground`, changeFrequency: "monthly", priority: 0.9 },
      { url: `${prefix}/docs`, changeFrequency: "weekly", priority: 0.8 },
      { url: `${prefix}/pricing`, changeFrequency: "monthly", priority: 0.7 },
      { url: `${prefix}/openapi`, changeFrequency: "monthly", priority: 0.7 },
      { url: `${prefix}/blog`, changeFrequency: "weekly", priority: 0.6 },
      // The trust pages, listed here from `/changelog` down. Written, true,
      // linked from the footer and carrying no noindex — they were missing from
      // this hand-kept list until 2026-08, so a crawler starting from the
      // sitemap rather than from the links never saw them. Low priority on
      // purpose: they answer "can I buy from these people", read once by
      // someone already deciding, not pages we compete on.
      { url: `${prefix}/changelog`, changeFrequency: "weekly", priority: 0.5 },
      { url: `${prefix}/status`, changeFrequency: "daily", priority: 0.5 },
      { url: `${prefix}/trust`, changeFrequency: "monthly", priority: 0.5 },
      { url: `${prefix}/legal`, changeFrequency: "yearly", priority: 0.3 },
      { url: `${prefix}/legal/terms`, changeFrequency: "yearly", priority: 0.4 },
      { url: `${prefix}/legal/privacy`, changeFrequency: "yearly", priority: 0.4 },
      { url: `${prefix}/legal/dpa`, changeFrequency: "yearly", priority: 0.4 },
      { url: `${prefix}/legal/imprint`, changeFrequency: "yearly", priority: 0.4 },
      { url: `${prefix}/legal/sla`, changeFrequency: "yearly", priority: 0.4 },
      // 🚫 `/account` is deliberately NOT here. It answers 200 and is linked
      // from the footer, but its own generateMetadata sets
      // `robots: { index: false }` — a credential form has no business
      // competing with the docs in a result page. Submitting a noindex URL in
      // a sitemap is reported as an error by Search Console, so listing it
      // would trade one defect for another (WEB-11, audit 2026-09-01).
    );

    // Doc pages
    for (const doc of getAllDocs(locale)) {
      if (doc.slug !== "index") {
        entries.push({
          url: `${prefix}/docs/${doc.slug}`,
          changeFrequency: "weekly",
          priority: 0.7,
        });
      }
    }

    // Blog posts — the only entries with a modification date we can state.
    for (const post of getAllPosts(locale)) {
      entries.push({
        url: `${prefix}/blog/${post.slug}`,
        lastModified: new Date(post.updated ?? post.date),
        changeFrequency: "monthly",
        priority: 0.5,
      });
    }
  }

  return entries;
}
