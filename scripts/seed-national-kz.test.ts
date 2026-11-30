import { describe, expect, it } from 'vitest';
import {
  KZ_PAGE,
  KZ_SOURCE,
  MAX_PAGE_BYTES,
  buildKazakhstanRegister,
  decodeEntities,
  kazakhBic,
  parseKazakhstanPage,
  readKazakhstanLive,
} from './seed-national-kz.js';

/**
 * 🔒 Des participants INVENTÉS (Банк Альфа, Beta Bank…), jamais une ligne de la liste de la
 * Banque nationale du Kazakhstan : la source est de la case 2 (règle du 28/10/2026), elle
 * n'entre pas dans ce dépôt public. Seules les formes sont reproduites : un tableau à deux
 * lignes d'en-tête, une cellule enveloppée dans un <span>, des entités HTML, un BIC étranger.
 */
const row = (n: number, bic: string, code: string, name: string) =>
  `<tr><td>${n}</td><td>${bic}</td><td><span>${code}</span></td><td>${name}</td></tr>`;

const HEAD =
  '<tr><th>№ п/п</th><th>Бик</th><th>Код банка</th><th>Наименование на русском языке</th></tr>' +
  '<tr><th>1</th><th>2</th><th>3</th><th>4</th></tr>';

const page = (rows: string[]) =>
  `<html><body><p></p><table>${HEAD}${rows.join('')}</table><p></p></body></html>`;

const ROWS = [
  row(1, 'ZZALKZKA', '801', 'АО &quot;Банк Альфа&quot;'),
  row(2, 'ZZBEKZ2X', '802', 'Beta   Bank &amp; Co'),
  row(3, 'ZZGARUMM', '803', 'г.Москва Межгосударственный Гамма'),
  row(4, '', '004', 'Бюджет inventé'),
];

describe('decodeEntities', () => {
  it('decodes the entities the page uses and refuses an unknown one', () => {
    expect(decodeEntities('АО &quot;X&quot; &amp; &#171;Y&#187; &laquo;Z&raquo;')).toBe(
      'АО "X" & «Y» «Z»',
    );
    expect(() => decodeEntities('a &bogus; b')).toThrow(/unknown HTML entity/);
  });
});

describe('kazakhBic', () => {
  it('keeps a Kazakh BIC, drops a foreign one and says why', () => {
    expect(kazakhBic(' zzalkzka ')).toEqual({ bic: 'ZZALKZKA', dropped: null });
    expect(kazakhBic('ZZGARUMM')).toEqual({ bic: null, dropped: 'foreign_bic' });
    expect(kazakhBic('12')).toEqual({ bic: null, dropped: 'not_a_bic' });
    expect(kazakhBic('')).toEqual({ bic: null, dropped: null });
  });
});

describe('parseKazakhstanPage', () => {
  it('reads the table under its two header rows, cell markup and entities removed', () => {
    const rows = parseKazakhstanPage(page(ROWS));
    expect(rows.map((r) => [r.n, r.bic, r.code, r.name])).toEqual([
      [1, 'ZZALKZKA', '801', 'АО "Банк Альфа"'],
      [2, 'ZZBEKZ2X', '802', 'Beta Bank & Co'],
      [3, 'ZZGARUMM', '803', 'г.Москва Межгосударственный Гамма'],
      [4, '', '004', 'Бюджет inventé'],
    ]);
  });

  it('refuses a table that changed shape', () => {
    expect(() => parseKazakhstanPage('<html></html>')).toThrow(/expected one table/);
    expect(() => parseKazakhstanPage(page([ROWS[0], row(3, 'ZZBEKZ2X', '802', 'X')]))).toThrow(
      /row 2 expected/,
    );
    expect(() => parseKazakhstanPage(page([ROWS[0], row(2, 'ZZBEKZ2X', '801', 'X')]))).toThrow(
      /listed twice/,
    );
    expect(() => parseKazakhstanPage(page([row(1, 'ZZALKZKA', '8010', 'X')]))).toThrow(
      /not 3 digits/,
    );
    expect(() => parseKazakhstanPage(page([row(1, 'ZZALKZKA', '801', '')]))).toThrow(/no name/);
    expect(() =>
      parseKazakhstanPage(page([ROWS[0], row(2, 'ZZALKZKA', '802', 'Doublon de BIC')])),
    ).toThrow(/BIC ZZALKZKA listed twice/);
    expect(() =>
      parseKazakhstanPage(page(['<tr><td>1</td><td>ZZALKZKA</td><td>801</td></tr>'])),
    ).toThrow(/3 cells instead of 4|cells/);
    expect(() => parseKazakhstanPage(page([]))).toThrow(/no participant row/);
  });
});

describe('buildKazakhstanRegister', () => {
  it('serves the code of the IBAN, the name as published, the Kazakh BIC only', () => {
    const { entries, notes } = buildKazakhstanRegister(
      parseKazakhstanPage(page(ROWS)),
      '2026-11-30',
    );
    expect(entries.map((e) => [e.code, e.name, e.bic, e.as_of])).toEqual([
      ['004', 'Бюджет inventé', null, '2026-11-30'],
      ['801', 'АО "Банк Альфа"', 'ZZALKZKA', '2026-11-30'],
      ['802', 'Beta Bank & Co', 'ZZBEKZ2X', '2026-11-30'],
      ['803', 'г.Москва Межгосударственный Гамма', null, '2026-11-30'],
    ]);
    expect(entries.every((e) => e.source === KZ_SOURCE)).toBe(true);
    expect(notes).toEqual(['803: published BIC dropped (foreign_bic)']);
  });
});

describe('readKazakhstanLive', () => {
  it('reads the page once, under its cap', async () => {
    const calls: Array<[string, number]> = [];
    const read = await readKazakhstanLive(async (url, max) => {
      calls.push([url, max]);
      return Buffer.from(page(ROWS));
    }, '2026-11-30');
    expect(calls).toEqual([[KZ_PAGE, MAX_PAGE_BYTES]]);
    expect(read.entries).toHaveLength(4);
  });

  it('lets a refusal of the server through, so the member is marked failed', async () => {
    await expect(
      readKazakhstanLive(async () => {
        throw new Error('KZ: x -> HTTP 503');
      }),
    ).rejects.toThrow(/HTTP 503/);
  });
});
