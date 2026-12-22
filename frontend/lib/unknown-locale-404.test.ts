import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { getPathMatch } from 'next/dist/shared/lib/router/utils/path-match';

/**
 * `/api/pricing` and its sisters answered 500: a path the middleware leaves
 * alone reached a page with its first segment as the locale. next.config.ts
 * sends them to the 404 page (`rewrites`, `afterFiles`, so that public files
 * and the real routes under /api are served first).
 */
async function refused(path: string): Promise<boolean> {
  const config = (await import('../next.config')).default;
  const rules = await config.rewrites!();
  if (Array.isArray(rules)) throw new Error('the rule must be in afterFiles');
  return (rules.afterFiles ?? []).some((r) => getPathMatch(r.source, { strict: true })(path) !== false);
}

describe('a first segment that is not a locale', () => {
  it.each([
    '/api/pricing',
    '/api/agents',
    '/api/changelog',
    '/api/compare',
    '/api/sources',
    '/api/account',
    '/api/audit',
    '/.well-known/pricing',
    '/foo.bar/pricing',
    '/sitemap.xml/pricing',
    '/apis/pricing',
    '/api-docs/pricing',
    '/_vercel/pricing',
    '/_nextfoo/pricing',
  ])('%s is sent to the 404 page', async (path) => {
    expect(await refused(path)).toBe(true);
  });

  it.each(['/pricing', '/en/pricing', '/fr/blz/37040044', '/sitemap.xml', '/llms.txt', '/brand/a.1.webp', '/_next/static/a.js', '/fr/og'])(
    '%s is left alone',
    async (path) => {
      expect(await refused(path)).toBe(false);
    },
  );
});

/** A dynamic route is matched after `afterFiles`: the rule above would 404 it. */
it('keeps app/api free of dynamic folders', () => {
  const entries = readdirSync(join(__dirname, '..', 'app', 'api'), { recursive: true }) as string[];
  expect(entries.length).toBeGreaterThan(0);
  expect(entries.filter((entry) => entry.includes('['))).toEqual([]);
});
