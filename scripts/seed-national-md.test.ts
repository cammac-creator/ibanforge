import { describe, expect, it } from 'vitest';
import {
  MAX_LINE_LENGTH,
  MD_FALLBACK_URL,
  MD_PAGE,
  MD_SOURCE,
  buildMoldovaRegister,
  moldovaPdfUrl,
  parseMoldovaText,
  readMoldovaLive,
} from './seed-national-md.js';

/**
 * 🔒 Des participants INVENTÉS, jamais une ligne de la liste de la Banque nationale de
 * Moldavie (case 2, règle du 28/10/2026). Seules les formes sont reproduites : le texte de
 * `pdftotext -layout`, un nom à guillemets, un identifiant alphanumérique, le pied de page.
 */
const TEXT = `
 Lista identificatorilor inventată

 N/O    Denumirea participantului                                            Id
 1      BC "ALPHA" S.A.                                                      ZA
 2      B.C. "Beta Bank" S.A.                                                Z1
 3      Trezoreria inventată                                                 ZT


Adresa: Strada inventată nr.1, Chişinău
`;

const PDF = Buffer.from('%PDF-1.4 inventé');

describe('moldovaPdfUrl', () => {
  it('finds the one PDF of identifiers, spaces encoded', () => {
    expect(
      moldovaPdfUrl(
        '<a href="https://bnm.md/files/Lista iban SAPI - ro_6.pdf">x</a><a href="/ro/autre">y</a>',
      ),
    ).toBe('https://bnm.md/files/Lista%20iban%20SAPI%20-%20ro_6.pdf');
    expect(moldovaPdfUrl('<a href="/files/liste-iban.pdf">x</a>')).toBe(
      'https://bnm.md/files/liste-iban.pdf',
    );
  });
  it('refuses none or several', () => {
    expect(() => moldovaPdfUrl('<a href="/files/autre.pdf">x</a>')).toThrow(/found 0/);
    expect(() =>
      moldovaPdfUrl('<a href="/files/a-iban.pdf">x</a><a href="/files/b-iban.pdf">y</a>'),
    ).toThrow(/found 2/);
  });
});

describe('parseMoldovaText', () => {
  it('reads the rows under the header and stops at the footer', () => {
    expect(parseMoldovaText(TEXT).map((r) => [r.n, r.name, r.code])).toEqual([
      [1, 'BC "ALPHA" S.A.', 'ZA'],
      [2, 'B.C. "Beta Bank" S.A.', 'Z1'],
      [3, 'Trezoreria inventată', 'ZT'],
    ]);
  });
  it('refuses a text that changed shape', () => {
    expect(() => parseMoldovaText('rien')).toThrow(/header not found/);
    expect(() => parseMoldovaText(TEXT.replace(/^ 2 {6}B\.C\./m, ' 3      B.C.'))).toThrow(
      /row 2 expected/,
    );
    expect(() => parseMoldovaText(TEXT.replace('Z1', 'ZA'))).toThrow(/listed twice/);
    expect(() => parseMoldovaText(`${TEXT}\n 4      Autre participant       ZZ`)).toThrow(
      /after the end of the table/,
    );
    expect(() => parseMoldovaText(`${TEXT}\n${'x'.repeat(MAX_LINE_LENGTH + 1)}`)).toThrow(
      /longer than/,
    );
    expect(() =>
      parseMoldovaText(' N/O    Denumirea participantului    Id\n texte sans forme'),
    ).toThrow(/not a participant/);
  });
});

describe('buildMoldovaRegister and readMoldovaLive', () => {
  it('serves the identifier of the IBAN and the name, never a BIC', () => {
    const entries = buildMoldovaRegister(parseMoldovaText(TEXT), '2026-11-30');
    expect(entries.map((e) => [e.code, e.bic, e.as_of])).toEqual([
      ['Z1', null, '2026-11-30'],
      ['ZA', null, '2026-11-30'],
      ['ZT', null, '2026-11-30'],
    ]);
    expect(entries[0].source).toBe(MD_SOURCE);
  });

  it('reads the page, then its PDF', async () => {
    const asked: string[] = [];
    const read = await readMoldovaLive(
      async (url) => {
        asked.push(url);
        return url === MD_PAGE ? Buffer.from('<a href="/files/liste-iban.pdf">x</a>') : PDF;
      },
      '2026-11-30',
      () => TEXT,
    );
    expect(asked).toEqual([MD_PAGE, 'https://bnm.md/files/liste-iban.pdf']);
    expect(read.entries).toHaveLength(3);
    expect(read.notes).toEqual([]);
  });

  it('refuses a link that does not serve a PDF', async () => {
    await expect(
      readMoldovaLive(
        async (url) =>
          url === MD_PAGE
            ? Buffer.from('<a href="/files/liste-iban.pdf">x</a>')
            : Buffer.from('<html>'),
        '2026-11-30',
        () => TEXT,
      ),
    ).rejects.toThrow(/did not serve a PDF/);
  });

  it('falls back to the known address only when the page does not answer', async () => {
    const asked: string[] = [];
    const read = await readMoldovaLive(
      async (url) => {
        asked.push(url);
        if (url === MD_PAGE) throw new Error(`MD: ${url} -> HTTP 503`);
        return PDF;
      },
      '2026-11-30',
      () => TEXT,
    );
    expect(asked).toEqual([MD_PAGE, MD_FALLBACK_URL]);
    expect(read.notes[0]).toMatch(/unreachable/);
    // Une page qui répond sans le lien n'est pas une page muette : aucun repli.
    await expect(readMoldovaLive(async () => Buffer.from('<html></html>'))).rejects.toThrow(
      /found 0/,
    );
  });
});
