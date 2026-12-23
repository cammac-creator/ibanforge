import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { closeAll } from '../lib/db.js';
import {
  NOT_WHAT_IT_IS,
  TRY_DEMO_COUNTRY_URL,
  TRY_DEMO_URL,
  TRY_FORMAT_URL,
  TRY_TITLE,
  TRY_VALIDATE_URL,
  tryWithoutSigningUpJson,
  tryWithoutSigningUpLines,
  tryWithoutSigningUpSentence,
} from '../lib/positioning.js';

/**
 * Trying the API without signing up, said where a reader looks first.
 *
 * The assistants that read our pages recommend the services they can open with
 * a GET, and their tools send nothing else. Three doors already existed and
 * none was written out, with its full address, near the top of the surfaces
 * they open: the free format check, the public demo, and the keyless POST. This
 * file holds that each entry surface carries the two GET addresses in full, and
 * that no surface oversells the format door: it is free and keyless, but under
 * the general rate limit, and it never names the bank.
 */

const ROOT = join(import.meta.dirname, '..', '..');
const read = (rel: string): string => readFileSync(join(ROOT, rel), 'utf8');
const app = buildApp();
afterAll(() => closeAll());

const GET_ADDRESSES = [TRY_FORMAT_URL, TRY_DEMO_COUNTRY_URL];

/** What a text may never say of the format door or of the keyless doors. */
const OVERSELL =
  /\bunlimited\b|no quota|no limit|without limit|sans quota|sans limite|illimit|unbegrenzt|ohne Limit|kein Kontingent/i;

const PAGES = ['en', 'fr', 'de'].flatMap((lang) => [
  `frontend/content/${lang}/docs/iban-validate.mdx`,
  `frontend/app/[locale]/iban-validation-api/copy-${lang}.ts`,
]);

describe('the three keyless doors, written out in full', () => {
  it('the block names each address and says the format door does not name the bank', () => {
    const text = tryWithoutSigningUpLines().join('\n');
    for (const url of [TRY_FORMAT_URL, TRY_DEMO_URL, TRY_DEMO_COUNTRY_URL, TRY_VALIDATE_URL])
      expect(text).toContain(url);
    expect(text).toContain('does not name the bank');
    expect(text).not.toMatch(OVERSELL);
    expect(tryWithoutSigningUpSentence()).not.toMatch(OVERSELL);
  });

  it('/llms.txt of the API carries it right after the summary, before the limits', async () => {
    const res = await app.request('https://api.ibanforge.com/llms.txt');
    const text = await res.text();
    const at = text.indexOf(`## ${TRY_TITLE}`);
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThan(text.indexOf(NOT_WHAT_IT_IS));
    expect(at).toBeLessThan(text.indexOf('## What IBANforge checks, country by country'));
    for (const line of tryWithoutSigningUpLines()) expect(text).toContain(line);
  });

  it('GET /v1 lists the three doors before the `trial` block', async () => {
    const res = await app.request('https://api.ibanforge.com/v1');
    const raw = await res.text();
    const body = JSON.parse(raw) as {
      try_without_signing_up: { doors: Array<{ method: string; url: string; limit: string }> };
    };
    expect(body.try_without_signing_up.doors.map((d) => `${d.method} ${d.url}`)).toEqual([
      // The address that names the bank first: a reader that keeps a copy keeps this one.
      `GET ${TRY_DEMO_COUNTRY_URL}`,
      `GET ${TRY_FORMAT_URL}`,
      `POST ${TRY_VALIDATE_URL}`,
    ]);
    expect(raw.indexOf('"try_without_signing_up"')).toBeLessThan(raw.indexOf('"trial"'));
    expect(raw).toContain(TRY_DEMO_URL);
    expect(raw).not.toMatch(OVERSELL);
  });

  it('the OpenAPI contract says it in its overview, on the validation route and on the format route', async () => {
    const res = await app.request('https://api.ibanforge.com/openapi.json');
    const spec = (await res.json()) as {
      info: { description: string };
      paths: Record<string, { get?: { description: string }; post?: { description: string } }>;
    };
    expect(spec.info.description).toContain(tryWithoutSigningUpSentence());
    // Close to the top: within the first 2,000 characters.
    expect(spec.info.description.indexOf(TRY_TITLE)).toBeLessThan(2000);
    const validate = spec.paths['/v1/iban/validate']?.post?.description ?? '';
    expect(validate).toContain('with no key and no account');
    expect(validate).toContain(TRY_FORMAT_URL);
    expect(validate).toContain(TRY_DEMO_URL);
    const format = spec.paths['/v1/iban/format']?.get?.description ?? '';
    expect(format).toContain(TRY_FORMAT_URL);
    expect(format).toContain('does NOT name the bank');
    // "No quota" read as "no limit" in a model's summary: the general rate limit applies.
    expect(format).toContain('only the general rate limit of the API applies');
    expect(format).not.toMatch(OVERSELL);
  });
});

describe('the static surfaces', () => {
  it.each(['frontend/public/llms.txt', 'frontend/public/llms-full.txt'])(
    '%s opens its essentials, in English and in French, with the three doors',
    (rel) => {
      const text = read(rel);
      const [en, fr] = text
        .slice(text.indexOf('## The essentials'), text.indexOf('\n> '))
        .split("## L'essentiel");
      for (const part of [en, fr]) {
        for (const url of [TRY_FORMAT_URL, TRY_DEMO_URL, TRY_DEMO_COUNTRY_URL, TRY_VALIDATE_URL])
          expect(part).toContain(url);
        expect(part).not.toMatch(OVERSELL);
      }
      // The first lines: before the coverage, the limits and the prices.
      expect(en.indexOf('Try it without signing up')).toBeLessThan(en.indexOf('Coverage:'));
      expect(fr.indexOf('Essayer sans inscription')).toBeLessThan(fr.indexOf('Couverture :'));
      expect(en).toContain('it does not name the bank');
      expect(fr).toContain('il ne nomme pas la banque');
    },
  );

  it.each(PAGES)('%s carries both GET addresses in full, and oversells nothing', (rel) => {
    const text = read(rel);
    for (const url of GET_ADDRESSES) expect(text).toContain(url);
    expect(text).not.toMatch(OVERSELL);
  });

  it.each(['README.md', 'mcp/README.md', 'sdks/python/README.md', 'sdks/typescript/README.md'])(
    '%s says what works without a key, near the top',
    (rel) => {
      const text = read(rel);
      expect(text.toLowerCase().indexOf('without')).toBeGreaterThan(-1);
      const intro = text.slice(0, 3500);
      expect(intro.toLowerCase()).toMatch(/without a key|without signing up/);
      expect(intro).toContain('does not name the bank');
      expect(text).not.toMatch(OVERSELL);
    },
  );

  it.each(['mcp/README.md', 'sdks/python/README.md', 'sdks/typescript/README.md'])(
    '%s says what the payment reference check is: not an IBAN',
    (rel) => {
      const text = read(rel).slice(0, 3500);
      expect(text).toMatch(
        /validate_?[pR]ayment_?[rR]eference|validate_reference|validateReference/,
      );
      expect(text).toContain('not an IBAN');
    },
  );
});

describe('the per-country demo does not always name a bank', () => {
  const NUANCE = /not_allocated/;

  it('the block says that some example IBANs answer not_allocated, with no list of countries', () => {
    const text = tryWithoutSigningUpLines().join('\n');
    expect(text).toMatch(NUANCE);
    expect(text).not.toMatch(/Austria|Belgium|Autriche|Belgique|Österreich|Belgien/);
    expect(JSON.stringify(tryWithoutSigningUpJson())).toMatch(NUANCE);
  });

  it.each(PAGES.filter((rel) => rel.endsWith('.mdx') || rel.endsWith('.ts')))(
    '%s carries the same nuance beside the country replacement',
    (rel) => {
      expect(read(rel)).toMatch(NUANCE);
    },
  );

  it('the keyless MCP tool falls back to the format check once the trial is spent', () => {
    const text = read('mcp/README.md').slice(0, 3500);
    expect(text).toContain('format check only');
    expect(text).toContain('_scope: format_only');
  });
});

/**
 * The list of demo examples (GET /v1/demo) does not name a bank everywhere:
 * some official example IBANs carry a bank code the national register
 * allocates to nobody. No surface may promise the bank and its BIC in the same
 * clause as that address, unless the clause also says not_allocated. No list
 * of countries either: it drifts (Austria, Belgium and Italy answered
 * differently on the day it was measured).
 */
describe('no unconditional promise of a bank for /v1/demo', () => {
  const PROMISE =
    /bank and BIC included|banque et BIC compris|banque, son BIC|Bank, BIC|Bank und BIC|names the bank and its BIC/i;
  const LIST_ADDRESS = /v1\/demo(?![/\w])/;
  const COUNTRIES = /Austria and Belgium|l'Autriche et la Belgique|Österreich und Belgien/;

  const clauses = (text: string): string[] => text.split(/[;\n]|\.\s/);

  function offenders(name: string, text: string): string[] {
    return clauses(text)
      .filter((c) => LIST_ADDRESS.test(c) && PROMISE.test(c) && !/not_allocated/.test(c))
      .map((c) => `${name}: ${c.trim().slice(0, 140)}`);
  }

  const SURFACES = [
    'README.md',
    'mcp/README.md',
    'frontend/public/llms.txt',
    'frontend/public/llms-full.txt',
    ...PAGES,
  ];

  it.each(SURFACES)('%s', (rel) => {
    const text = read(rel);
    expect(offenders(rel, text)).toEqual([]);
    expect(text).not.toMatch(COUNTRIES);
  });

  it('the served texts of the API', async () => {
    const texts: Record<string, string> = {};
    for (const path of ['/llms.txt', '/v1', '/openapi.json']) {
      texts[path] = await (await app.request(`https://api.ibanforge.com${path}`)).text();
    }
    for (const [path, text] of Object.entries(texts)) {
      expect(offenders(path, text.replaceAll('\\n', '\n'))).toEqual([]);
      expect(text).not.toMatch(COUNTRIES);
    }
  });

  it('the guard itself catches the promise it exists for', () => {
    expect(
      offenders(
        'x',
        'GET https://api.ibanforge.com/v1/demo returns answers, bank and BIC included',
      ),
    ).toHaveLength(1);
    expect(
      offenders('x', 'https://api.ibanforge.com/v1/demo: bank and BIC included, or not_allocated'),
    ).toEqual([]);
  });
});
