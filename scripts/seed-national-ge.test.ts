import { describe, expect, it } from 'vitest';
import {
  GE_FALLBACK_URL,
  GE_PAGE,
  GE_SOURCE,
  buildGeorgiaRegister,
  editionFromFileName,
  georgianBic,
  parseGeorgiaDataset,
  parseGeorgiaPage,
  readGeorgiaLive,
} from './seed-national-ge.js';

/**
 * 🔒 Des participants INVENTÉS, jamais une ligne de la liste de la Banque nationale de
 * Géorgie (case 2, règle du 28/10/2026). Seules les formes sont reproduites : le tableau dans
 * le JSON de la page, le nom du fichier daté, un nom à guillemets typographiques et à espace
 * de fin, un BIC étranger.
 */
const DATASET = [
  ['Name', 'RTGS Code', 'IBAN Code'],
  ['National Bank inventée', 'ZZNBGE22', 'YA'],
  ['JSC “Alpha Bank ”', 'ZZALGE22', 'YB'],
  ['JSC "Beta Bank"', 'ZZBEDE22', 'YC'],
  ['Trésor inventé', '', 'YD'],
];

const nextData = (content: Record<string, unknown>, dataset: unknown = DATASET) =>
  `<html><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
    props: { pageProps: { content, dataset } },
  })}</script></html>`;

/** La forme réelle : `dataset` et `content.file` dans le même objet. */
const PAGE = nextData({ title: 'x', file: 'dossier/liste-eng-190625.xlsx' });

describe('editionFromFileName', () => {
  it('reads the day, month and year in the name, and refuses an impossible date', () => {
    expect(editionFromFileName('a/b/liste-eng-190625.xlsx')).toBe('2025-06-19');
    expect(editionFromFileName('a/liste-eng-310225.xlsx')).toBeNull();
    expect(editionFromFileName('a/liste.xlsx')).toBeNull();
  });
});

describe('parseGeorgiaPage', () => {
  it('finds the one dataset of the page and its file', () => {
    const p = parseGeorgiaPage(PAGE);
    expect(p.file).toBe('dossier/liste-eng-190625.xlsx');
    expect(p.dataset).toHaveLength(5);
  });
  it('refuses a page that changed shape', () => {
    expect(() => parseGeorgiaPage('<html></html>')).toThrow(/__NEXT_DATA__/);
    expect(() =>
      parseGeorgiaPage('<script id="__NEXT_DATA__" type="application/json">{"a":1}</script>'),
    ).toThrow(/expected one dataset/);
    expect(() =>
      parseGeorgiaPage('<script id="__NEXT_DATA__" type="application/json">{oops</script>'),
    ).toThrow(/not valid JSON/);
  });
});

describe('parseGeorgiaDataset', () => {
  it('reads the rows, spaces collapsed', () => {
    expect(parseGeorgiaDataset(DATASET).map((r) => [r.code, r.name, r.rtgs])).toEqual([
      ['YA', 'National Bank inventée', 'ZZNBGE22'],
      ['YB', 'JSC “Alpha Bank ”', 'ZZALGE22'],
      ['YC', 'JSC "Beta Bank"', 'ZZBEDE22'],
      ['YD', 'Trésor inventé', ''],
    ]);
  });
  it('refuses a header, a code, a row or a name that is not what it expects', () => {
    expect(() =>
      parseGeorgiaDataset([
        ['Nom', 'BIC', 'Code'],
        ['a', 'b', 'YA'],
      ]),
    ).toThrow(/header/);
    expect(() => parseGeorgiaDataset([DATASET[0], ['A', 'ZZ', 'z1']])).toThrow(/two-letter/);
    expect(() => parseGeorgiaDataset([DATASET[0], DATASET[1], DATASET[1]])).toThrow(/listed twice/);
    expect(() => parseGeorgiaDataset([DATASET[0], ['', 'ZZ', 'YA']])).toThrow(/no name/);
    expect(() => parseGeorgiaDataset([DATASET[0], ['A', 'ZZ']])).toThrow(/three cells/);
    expect(() => parseGeorgiaDataset([DATASET[0]])).toThrow(/no participant/);
  });
});

describe('georgianBic', () => {
  it('keeps a Georgian BIC only', () => {
    expect(georgianBic('zzalge22')).toEqual({ bic: 'ZZALGE22', dropped: null });
    expect(georgianBic('ZZBEDE22')).toEqual({ bic: null, dropped: 'foreign_bic' });
    expect(georgianBic('xx')).toEqual({ bic: null, dropped: 'not_a_bic' });
    expect(georgianBic('')).toEqual({ bic: null, dropped: null });
  });
});

describe('buildGeorgiaRegister and readGeorgiaLive', () => {
  it('serves the IBAN code, the Georgian BIC, dated by the edition', () => {
    const { entries, notes } = buildGeorgiaRegister(parseGeorgiaDataset(DATASET), '2025-06-19');
    expect(entries.map((e) => [e.code, e.bic, e.as_of])).toEqual([
      ['YA', 'ZZNBGE22', '2025-06-19'],
      ['YB', 'ZZALGE22', '2025-06-19'],
      ['YC', null, '2025-06-19'],
      ['YD', null, '2025-06-19'],
    ]);
    expect(entries[0].source).toBe(GE_SOURCE);
    expect(notes).toEqual(['YC: published BIC dropped (foreign_bic)']);
  });

  it('reads the page, dates it by the file name, refuses a future edition', async () => {
    const read = await readGeorgiaLive(async () => Buffer.from(PAGE), '2026-11-30');
    expect(read.via).toBe('page');
    expect(read.entries).toHaveLength(4);
    expect(read.entries[0].as_of).toBe('2025-06-19');
    await expect(readGeorgiaLive(async () => Buffer.from(PAGE), '2025-01-01')).rejects.toThrow(
      /after today/,
    );
    await expect(
      readGeorgiaLive(async () => Buffer.from(nextData({ file: 'sans-date.xlsx' }), 'utf8')),
    ).rejects.toThrow(/no edition date/);
  });

  it('falls back to the known address only when the page does not answer', async () => {
    const urls: string[] = [];
    await expect(
      readGeorgiaLive(async (url) => {
        urls.push(url);
        throw new Error(`GE: ${url} -> HTTP 503`);
      }),
    ).rejects.toThrow(/HTTP 503/);
    expect(urls).toEqual([GE_PAGE, GE_FALLBACK_URL]);
    // Une page qui répond sans le tableau n'est pas une page muette : aucun repli.
    const asked: string[] = [];
    await expect(
      readGeorgiaLive(async (url) => {
        asked.push(url);
        return Buffer.from('<html></html>');
      }),
    ).rejects.toThrow(/__NEXT_DATA__/);
    expect(asked).toEqual([GE_PAGE]);
  });
});
