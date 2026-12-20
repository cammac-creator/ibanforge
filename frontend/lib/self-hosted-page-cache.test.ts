import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

/*
 * The self-hosted image must never write its page cache to the container's
 * disk (next.config.ts, isrFlushToDisk). Next's file-system cache has no
 * eviction: on the VPS it kept every register page in three languages until
 * the container was recreated. Builds that are not the self-hosted image
 * (CI's `next build`, next dev) keep Next's defaults.
 */
async function loadConfig(output: string | undefined) {
  vi.resetModules();
  if (output === undefined) vi.stubEnv('NEXT_OUTPUT', '');
  else vi.stubEnv('NEXT_OUTPUT', output);
  const mod = await import('../next.config');
  return mod.default as { output?: string; experimental?: { isrFlushToDisk?: boolean }; images?: { unoptimized?: boolean } };
}

describe('page cache of the self-hosted image', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('keeps pages in memory only when built for the container', async () => {
    const config = await loadConfig('standalone');
    expect(config.output).toBe('standalone');
    expect(config.experimental?.isrFlushToDisk).toBe(false);
  });

  it('leaves the other builds on the defaults', async () => {
    const config = await loadConfig(undefined);
    expect(config.output).toBeUndefined();
    expect(config.experimental?.isrFlushToDisk).toBeUndefined();
  });

  /*
   * Without a disk copy, a pre-rendered page pushed out of memory is served
   * once from its build copy. The build of /status has no STATS_TOKEN and
   * shows dashes: that page must have no build copy at all.
   */
  it('renders /status on each visit, so no build copy of it can be served', () => {
    const source = readFileSync(resolve(__dirname, '../app/[locale]/status/page.tsx'), 'utf8');
    expect(source).toMatch(/^export const dynamic = "force-dynamic";$/m);
    expect(source).not.toMatch(/^export const revalidate\b/m);
  });

  /*
   * Rendered on each visit, a /health fetch kept in the data cache would time a
   * cache read and keep the last 200 on screen during an outage: the health
   * line goes through the probe (lib/status-health.test.ts tests its
   * behaviour), never through a cached fetch of /health.
   */
  it('reads the health of /status through the probe, not the data cache', () => {
    const source = readFileSync(resolve(__dirname, '../app/[locale]/status/page.tsx'), 'utf8');
    expect(source).toMatch(/createHealthProbe\(`\$\{API_URL\}\/health`\)/);
    expect(source).not.toMatch(/fetch\(`\$\{API_URL\}\/health`/);
  });

  /*
   * /_next/image is public and computes outside Node's heap (sharp/libvips):
   * no heap limit bounds it. Off in every build, so a page never points at it.
   */
  it('serves images as they are, without the public image optimizer', async () => {
    for (const output of ['standalone', undefined]) {
      const config = await loadConfig(output);
      expect(config.images?.unoptimized).toBe(true);
    }
  });

  it('bounds the heap and the malloc arenas of the server, not of the build', () => {
    const dockerfile = readFileSync(resolve(__dirname, '../Dockerfile'), 'utf8');
    const [build, runner] = dockerfile.split(/^FROM .* AS runner$/m);
    expect(build).not.toMatch(/MALLOC_ARENA_MAX|NODE_OPTIONS/);
    expect(runner).toMatch(/\bMALLOC_ARENA_MAX=2\b/);
    const heap = Number(/NODE_OPTIONS=--max-old-space-size=(\d+)$/m.exec(runner)?.[1]);
    // Above what the site needs (a lower ceiling kills the process), under
    // what Node would take alone in a 768 MB container.
    expect(heap).toBeGreaterThanOrEqual(300);
    expect(heap).toBeLessThan(384);
  });

  // That the check really answers "healthy" is proved by the site-image job
  // of ci.yml, on the built image.
  it('checks health with a valid exec form, without starting a second Node', () => {
    const dockerfile = readFileSync(resolve(__dirname, '../Dockerfile'), 'utf8');
    const exec = JSON.parse(/^HEALTHCHECK .*\\\n\s+CMD (\[.*\])$/m.exec(dockerfile)?.[1] ?? '[]') as string[];
    expect(exec.slice(0, 2)).toEqual(['bash', '-c']);
    expect(exec[2]).toContain("printf 'GET /robots.txt HTTP/1.0\\r\\nHost: localhost\\r\\n\\r\\n'");
    expect(exec.join(' ')).not.toMatch(/\bnode\b/);
  });
});
