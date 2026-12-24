import fs from 'fs';
import path from 'path';
import matter from 'gray-matter';
import { SLUG_PATTERN } from './content-slug';

/**
 * Legal documents (terms, privacy, dpa, sla, imprint) live in content/legal/.
 * The English set is the contractual one, and the only one that binds.
 *
 * Since 2026-10-06 a locale may also carry courtesy translations in
 * content/legal/<locale>/<slug>.mdx (German first: EU customers read their
 * data-processing agreement in German). A translated page says it is not
 * binding and links to the English text; a document with no translation falls
 * back to English, with a note saying so. `lib/legal.test.ts` keeps each
 * translation on the same version and date as its English original, so a
 * translation can never silently describe an older text.
 */

const LEGAL_DIR = path.join(process.cwd(), 'content', 'legal');

export interface LegalMeta {
  slug: string;
  title: string;
  description: string;
  order: number;
  updated: string;
  /** True when the text served is a courtesy translation, not the English original. */
  translated: boolean;
}

export const LEGAL_SLUGS = ['terms', 'privacy', 'dpa', 'sla', 'imprint'] as const;

/**
 * The locales that may hold courtesy translations. A fixed list, checked
 * before any path is built: the locale comes from the URL, and only these
 * folder names may ever be joined to LEGAL_DIR.
 */
export const LEGAL_TRANSLATION_LOCALES = ['de'] as const;

function isTranslationLocale(locale: string): boolean {
  return (LEGAL_TRANSLATION_LOCALES as readonly string[]).includes(locale);
}

export function getLegalDoc(
  slug: string,
  locale: string = 'en',
): { meta: LegalMeta; content: string } | null {
  if (!(LEGAL_SLUGS as readonly string[]).includes(slug)) return null;
  /*
   * FRT-09 (2026-09-01), second lock. LEGAL_SLUGS already closes the door on
   * path traversal; the shape check is here so that adding a slug to that list
   * later cannot reopen it by accident. `null` rather than notFound(): the
   * caller contract is a nullable return, and getAllLegalDocs maps over it.
   */
  if (!SLUG_PATTERN.test(slug)) return null;
  /*
   * Two reads, each with a path the bundler can scope statically
   * (content/legal/*.mdx, content/legal/<locale>/*.mdx). A path chosen at run
   * time from either folder made Turbopack trace the whole project into the
   * function (build warning of 2026-10-06).
   */
  const translated =
    isTranslationLocale(locale) && fs.existsSync(path.join(LEGAL_DIR, locale, `${slug}.mdx`));
  let raw: string;
  if (translated) {
    raw = fs.readFileSync(path.join(LEGAL_DIR, locale, `${slug}.mdx`), 'utf-8');
  } else {
    const file = path.join(LEGAL_DIR, `${slug}.mdx`);
    if (!fs.existsSync(file)) return null;
    raw = fs.readFileSync(file, 'utf-8');
  }
  const { data, content } = matter(raw);
  return {
    meta: {
      slug,
      title: data.title || slug,
      description: data.description || '',
      order: data.order ?? 99,
      updated: data.updated || '',
      translated,
    },
    content,
  };
}

export function getAllLegalDocs(locale: string = 'en'): LegalMeta[] {
  return LEGAL_SLUGS.map((slug) => getLegalDoc(slug, locale)?.meta)
    .filter((m): m is LegalMeta => Boolean(m))
    .sort((a, b) => a.order - b.order);
}

/**
 * The history of a legal document, folded: the reader meets the current
 * version's note, then the document. Until 24/12/2026 the Terms opened with
 * twelve versions in one paragraph, nearly four phone screens before clause 1.
 *
 * Presentation only: not a word is added to, removed from or moved in the text,
 * and the note of the latest version stays open, because it is where a change is
 * given notice of. Two things follow: before the day a new version applies, the
 * note of the version still in force is among the folded ones; and publishing a
 * version while the notice of the one before is still running would fold that
 * notice, so wait for its day. Two shapes exist: one paragraph where each older version
 * starts with "Version 1.11 (" (the Terms), and one italic paragraph per
 * revision, "*Revision 1.15 (" or "*Änderung 1.15 (" (the other documents).
 */
export function foldHistory(content: string, summary: string): string {
  const end = content.search(/^## /m)
  if (end < 0) return content
  const intro = content.slice(0, end)
  const paragraphs = intro.split("\n\n")
  const fold = (older: string) => `<details>\n<summary>${summary}</summary>\n\n${older}\n\n</details>`

  const revisions = paragraphs.flatMap((p, i) => (/^\*(?:Revision|Änderung) \d+\.\d+ \(/.test(p.trim()) ? [i] : []))
  if (revisions.length > 1) {
    const [, second] = revisions
    const last = revisions[revisions.length - 1]
    // Only an unbroken run is folded: anything between two revisions is text of the document.
    if (last - second !== revisions.length - 2) return content
    paragraphs.splice(second, revisions.length - 1, fold(paragraphs.slice(second, last + 1).join("\n\n")))
    return paragraphs.join("\n\n") + content.slice(end)
  }

  const at = paragraphs.findIndex((p) => /\*\*[^*]*Version \d+\.\d+\.\*\*/.test(p))
  const cut = at < 0 ? -1 : paragraphs[at].search(/ Version \d+\.\d+ \(/)
  if (cut < 0) return content
  paragraphs[at] = `${paragraphs[at].slice(0, cut)}\n\n${fold(paragraphs[at].slice(cut + 1))}`
  return paragraphs.join("\n\n") + content.slice(end)
}
