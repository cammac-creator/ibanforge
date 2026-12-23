import fs from 'fs';
import path from 'path';
import matter from 'gray-matter';
import { notFound } from 'next/navigation';
import { SLUG_PATTERN } from './content-slug';

function blogDir(locale: string): string {
  return path.join(process.cwd(), 'content', locale, 'blog');
}

export interface FaqItem {
  q: string;
  a: string;
}

export interface BlogPost {
  slug: string;
  title: string;
  description: string;
  date: string;
  updated?: string;
  readingTime: string;
  faq?: FaqItem[];
}

/** Two hundred words a minute, said in the language of the page around the article. */
export function readingTimeIn(locale: string, words: number): string {
  const minutes = Math.ceil(words / 200);
  if (locale === 'fr') return `${minutes} min de lecture`;
  if (locale === 'de') return `${minutes} Min. Lesezeit`;
  return `${minutes} min read`;
}

export function getAllPosts(locale: string = 'en'): BlogPost[] {
  const dir = blogDir(locale);
  if (!fs.existsSync(dir)) return locale !== 'en' ? getAllPosts('en') : [];
  // Listed only under a slug getPost would open: a file whose name falls
  // outside SLUG_PATTERN would be a link to a 404, and the slug is written
  // into every card's href. content-slug.test.ts fails before a real post
  // could be dropped here.
  const posts: BlogPost[] = [];
  for (const file of fs.readdirSync(dir)) {
    if (!file.endsWith('.mdx')) continue;
    const slug = file.slice(0, -'.mdx'.length);
    if (!SLUG_PATTERN.test(slug)) continue;
    const raw = fs.readFileSync(path.join(dir, file), 'utf-8');
    const { data, content } = matter(raw);
    const words = content.split(/\s+/).length;
    const readingTime = readingTimeIn(locale, words);
    posts.push({ slug, title: data.title, description: data.description || '', date: data.date, updated: data.updated, readingTime });
  }
  return posts.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
}

/**
 * `pageLocale` is the language of the page around the text. An article missing in German is
 * served in English there, and its reading time stays German like the date beside it.
 */
export function getPost(slug: string, locale: string = 'en', pageLocale: string = locale): { meta: BlogPost; content: string } {
  // FRT-09 (2026-09-01): same filesystem-path concatenation as getDoc; see the
  // note in lib/content-slug.ts for why the platform is not the guard.
  if (!SLUG_PATTERN.test(slug)) notFound();
  const dir = blogDir(locale);
  const file = path.join(dir, `${slug}.mdx`);

  if (!fs.existsSync(file) && locale !== 'en') {
    return getPost(slug, 'en', pageLocale);
  }

  const raw = fs.readFileSync(file, 'utf-8');
  const { data, content } = matter(raw);
  const words = content.split(/\s+/).length;
  return {
    meta: {
      slug,
      title: data.title,
      description: data.description || '',
      date: data.date,
      updated: data.updated,
      readingTime: readingTimeIn(pageLocale, words),
      faq: Array.isArray(data.faq) ? (data.faq as FaqItem[]) : undefined,
    },
    content,
  };
}
