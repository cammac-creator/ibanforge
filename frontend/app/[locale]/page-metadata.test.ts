import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const read = (rel: string) => readFileSync(resolve(__dirname, rel), "utf8");

/**
 * WEB-01/WEB-02 (audit 2026-09-01), continued from `lib/seo.test.ts`.
 *
 * That audit found the canonical living in the locale layout (so every page
 * that did not redeclare it inherited the locale HOME's URL) and, on the two
 * pages that did redeclare it, a hand-written `alternates: { canonical }`
 * that erased the `languages`/hreflang block instead of carrying it. This is
 * the same guard, extended to the pages that were still on neither pattern
 * as of 2026-09-01: every page below must build its `alternates` with the
 * shared helper, and never by hand.
 *
 * Read as source, not imported: these are async server components that call
 * `getTranslations`, which needs a request context this suite does not set up.
 */
const PAGES_WITH_OWN_ALTERNATES = [
  "page.tsx",
  "agents/page.tsx",
  "compare/page.tsx",
  "vendors/page.tsx",
  "sources/page.tsx",
  "status/page.tsx",
  "trust/page.tsx",
  "tools/page.tsx",
  "tools/test-iban/page.tsx",
  "legal/page.tsx",
  "legal/[slug]/page.tsx",
  "account/page.tsx",
  "pricing/page.tsx",
  "docs/page.tsx",
  "blog/page.tsx",
  "iban/page.tsx",
  "iban/[cc]/page.tsx",
  // The register pages. They already built their alternates with the helper;
  // they were simply never added to this list, so nothing was stopping the next
  // one from being written by hand. Slovakia arriving is when that was noticed.
  "at/page.tsx",
  "at/[code]/page.tsx",
  "be/page.tsx",
  "be/[code]/page.tsx",
  "sk/page.tsx",
  "sk/[code]/page.tsx",
  "sm/page.tsx",
  "sm/[code]/page.tsx",
  "it/page.tsx",
  "it/[code]/page.tsx",
] as const;

describe.each(PAGES_WITH_OWN_ALTERNATES)("%s", (file) => {
  const source = read(file);

  it("builds its alternates with the shared helper, never by hand", () => {
    expect(source).toContain("alternatesFor(");
    // A hand-written `alternates: { canonical: url }` is exactly what dropped
    // the hreflang block from 116 pages on the two pages that had it (WEB-02).
    expect(source).not.toMatch(/alternates:\s*\{\s*canonical/);
  });
});

/** The exact path each page passes to `alternatesFor`, so a typo in the path
 *  string (which `tsc` cannot catch, since any string is a valid argument)
 *  fails a test instead of silently mis-declaring a page's own canonical. */
const EXPECTED_PATH: Record<(typeof PAGES_WITH_OWN_ALTERNATES)[number], string> = {
  "page.tsx": '"/"',
  "agents/page.tsx": '"/agents"',
  "compare/page.tsx": '"/compare"',
  "vendors/page.tsx": '"/vendors"',
  "sources/page.tsx": '"/sources"',
  "status/page.tsx": '"/status"',
  "trust/page.tsx": '"/trust"',
  "tools/page.tsx": '"/tools"',
  "tools/test-iban/page.tsx": '"/tools/test-iban"',
  "legal/page.tsx": '"/legal"',
  "legal/[slug]/page.tsx": "`/legal/${slug}`",
  "account/page.tsx": '"/account"',
  "pricing/page.tsx": '"/pricing"',
  "docs/page.tsx": '"/docs"',
  "blog/page.tsx": '"/blog"',
  "iban/page.tsx": '"/iban"',
  "iban/[cc]/page.tsx": "`/iban/${cc}`",
  "at/page.tsx": '"/at"',
  "at/[code]/page.tsx": "`/at/${entry.code}`",
  "be/page.tsx": '"/be"',
  // Belgium canonicalised onto the first code of the block the NBB allocated to
  // the institution. Depuis le retrait (25/09/2026), la page lit un seul code à
  // l'API et ne connaît plus les blocs : elle nomme son propre code.
  "be/[code]/page.tsx": "`/be/${entry.code}`",
  "sk/page.tsx": '"/sk"',
  "sk/[code]/page.tsx": "`/sk/${r.code}`",
  "sm/page.tsx": '"/sm"',
  "sm/[code]/page.tsx": "`/sm/${entry.code}`",
  "it/page.tsx": '"/it"',
  "it/[code]/page.tsx": "`/it/${r.code}`",
};

describe("alternatesFor path argument", () => {
  it.each(PAGES_WITH_OWN_ALTERNATES)("%s names its own path", (file) => {
    const source = read(file);
    expect(source).toContain(`alternatesFor(locale, ${EXPECTED_PATH[file]})`);
  });
});

/**
 * WEB-20 (audit 2026-09-01): the locale layout's title template already
 * appends "| IBANforge" (`"%s | IBANforge"`), so a page that also appended
 * the brand rendered it twice, e.g. "Status | IBANforge | IBANforge". Checked
 * on code lines only (comments below spell out the removed pattern for
 * anyone reading the fix, which would otherwise self-trigger this guard).
 */
const DEDUPED_TITLE_PAGES = [
  "status/page.tsx",
  "trust/page.tsx",
  "legal/page.tsx",
  "legal/[slug]/page.tsx",
  "account/page.tsx",
] as const;

function codeOnly(source: string): string {
  return source
    .split("\n")
    .filter((line) => !line.trim().startsWith("//"))
    .join("\n");
}

describe.each(DEDUPED_TITLE_PAGES)("%s", (file) => {
  it("does not re-append the brand the layout's title template already adds", () => {
    expect(codeOnly(read(file))).not.toMatch(/\|\s*IBANforge["`]/);
  });
});

/**
 * Found on 23/12/2026: a page that set a `title` and no `openGraph` inherited the
 * layout's, so a link to the prices or the comparison announced the home page.
 * Every page that builds its own metadata carries its own card, by the helper or
 * by hand, in the page or in the data file beside it. The home is the one the
 * layout's card describes.
 */
function pagesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "dashboard" ? [] : pagesUnder(path);
    return /^(page|layout)\.tsx$/.test(entry.name) ? [path] : [];
  });
}

describe("the share card of every page", () => {
  const own = pagesUnder(__dirname)
    .map((path) => relative(__dirname, path))
    .filter((file) => !["page.tsx", "layout.tsx"].includes(file))
    .filter((file) => /generateMetadata/.test(read(file)))
    // A page kept out of every index (a private step, a key handover) announces nothing.
    .filter((file) => !/index:\s*false/.test(read(file)));

  it("finds the pages (this guard would otherwise pass on nothing)", () => {
    expect(own.length).toBeGreaterThan(35);
    expect(own).toContain("compare/page.tsx");
  });

  it.each(own)("%s names its own subject, not the home's", (file) => {
    const beside = resolve(__dirname, dirname(file));
    const data = readdirSync(beside)
      .concat(readdirSync(resolve(beside, "..")).map((name) => join("..", name)))
      .filter((name) => /page-data\.ts$/.test(name))
      .map((name) => readFileSync(join(beside, name), "utf8"));
    const sources = [read(file), ...data].join("\n");
    expect(sources).toMatch(/withShareCard\(|openGraph:/);
  });
});
