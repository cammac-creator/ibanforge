import fs from 'fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getAllPosts, getPost, readingTimeIn } from './blog';
import { SLUG_PATTERN } from './content-slug';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('getAllPosts', () => {
  it('lists only posts whose slug getPost would open', () => {
    vi.spyOn(fs, 'existsSync').mockReturnValue(true);
    vi.spyOn(fs, 'readdirSync').mockReturnValue([
      'good-post.mdx',
      'Bad Name.mdx',
      'javascript:alert(1).mdx',
      'notes.txt',
    ] as unknown as ReturnType<typeof fs.readdirSync>);
    vi.spyOn(fs, 'readFileSync').mockReturnValue(
      '---\ntitle: T\ndate: 2026-10-01\n---\nBody text.',
    );
    expect(getAllPosts('en').map((p) => p.slug)).toEqual(['good-post']);
  });

  it('gives every shipped post a slug of the allowed shape', () => {
    const posts = ['en', 'fr', 'de'].flatMap((l) => getAllPosts(l));
    expect(posts.length).toBeGreaterThan(0);
    for (const p of posts) expect(SLUG_PATTERN.test(p.slug), p.slug).toBe(true);
  });

  it('conserve la publication et expose la révision dans la liste et la fiche', () => {
    vi.spyOn(fs, 'existsSync').mockReturnValue(true);
    vi.spyOn(fs, 'readdirSync').mockReturnValue(['article.mdx'] as unknown as ReturnType<typeof fs.readdirSync>);
    vi.spyOn(fs, 'readFileSync').mockReturnValue(
      '---\ntitle: T\ndate: "2026-04-02"\nupdated: "2026-11-04"\n---\nTexte révisé.',
    );
    expect(getAllPosts('fr')[0]).toMatchObject({ date: '2026-04-02', updated: '2026-11-04' });
    expect(getPost('article', 'fr').meta).toMatchObject({ date: '2026-04-02', updated: '2026-11-04' });
  });

  it('ne fabrique pas de date de révision pour les autres articles', () => {
    vi.spyOn(fs, 'readFileSync').mockReturnValue('---\ntitle: T\ndate: "2026-04-02"\n---\nTexte.');
    expect(getPost('article').meta.updated).toBeUndefined();
  });
});

describe('the reading time', () => {
  it('is said in the language of the page', () => {
    expect(readingTimeIn('en', 900)).toBe('5 min read');
    expect(readingTimeIn('fr', 900)).toBe('5 min de lecture');
    expect(readingTimeIn('de', 900)).toBe('5 Min. Lesezeit');
    expect(getPost('2026-04-01-introducing-ibanforge', 'fr').meta.readingTime).toMatch(/ min de lecture$/);
    // No German version: the English text, under a German reading time.
    expect(getPost('2026-05-22-verification-of-payee-guide', 'de').meta.readingTime).toMatch(/ Min\. Lesezeit$/);
    for (const post of getAllPosts('fr')) expect(post.readingTime, post.slug).toMatch(/^\d+ min de lecture$/);
    for (const post of getAllPosts('de')) expect(post.readingTime, post.slug).toMatch(/^\d+ Min\. Lesezeit$/);
  });
});
