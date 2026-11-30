import { describe, expect, it } from 'vitest';
import {
  MAX_ROWS,
  UA_SOURCE,
  UA_URL,
  buildUkraineRegister,
  readUkraineLive,
  ukrainianDate,
} from './seed-national-ua.js';

/**
 * 🔒 Des banques INVENTÉES, jamais une ligne du jeu de la Banque nationale d'Ukraine (case 2,
 * règle du 28/10/2026). Seules les formes sont reproduites : le MFO en nombre, les têtes
 * (`TYP` 0) mêlées aux agences et aux directions régionales, les deux statuts d'une tête, la
 * date de statut en jour.mois.année.
 */
const head = (mfo: number, name: string, status: string, date: string | null) => ({
  GLMFO: mfo,
  MFO: mfo,
  TYP: 0,
  SHORTNAME: name,
  NAME_E: `${name} (en)`,
  N_STAN: status,
  D_STAN: date,
});

const ROWS = [
  head(990002, 'АТ "Зета"', 'Ліквідація', '25.02.2022'),
  head(990001, '  АТ  "Епсилон"  ', 'Нормальний', null),
  // Une direction régionale et une agence du même groupe : jamais servies.
  { GLMFO: 990001, MFO: 990100, TYP: 1, SHORTNAME: 'Дирекція', N_STAN: 'Нормальний' },
  {
    GLMFO: 990001,
    MFO: 990101,
    TYP: 2,
    SHORTNAME: 'Відділення',
    N_STAN: 'Тимчасово призупинено діяльність',
  },
  { GLMFO: 990002, MFO: 990102, TYP: 2, SHORTNAME: 'Відділення', N_STAN: 'Нормальний' },
];

describe('ukrainianDate', () => {
  it('reads day.month.year and refuses what is not a calendar date', () => {
    expect(ukrainianDate('25.02.2022')).toBe('2022-02-25');
    expect(ukrainianDate('31.02.2022')).toBeNull();
    expect(ukrainianDate('2022-02-25')).toBeNull();
    expect(ukrainianDate(null)).toBeNull();
  });
});

describe('buildUkraineRegister', () => {
  it('names the head offices in operation and sets those in liquidation apart', () => {
    const { entries, retired, notes } = buildUkraineRegister(ROWS, '2026-11-30');
    expect(entries.map((e) => [e.code, e.name, e.bic, e.as_of])).toEqual([
      ['990001', 'АТ "Епсилон"', null, '2026-11-30'],
    ]);
    expect(retired.map((r) => [r.code, r.name, r.retired_on, r.successor_code])).toEqual([
      ['990002', 'АТ "Зета"', '2022-02-25', null],
    ]);
    expect(entries[0].source).toBe(UA_SOURCE);
    expect(retired[0].source).toBe(UA_SOURCE);
    expect(retired[0].as_of).toBe('2026-11-30');
    expect(notes).toEqual(['2 head offices: 1 in operation, 1 in liquidation']);
  });

  it('falls back to the English name when the short name is empty', () => {
    const { entries } = buildUkraineRegister(
      [
        {
          ...head(990001, '', 'Нормальний', null),
          SHORTNAME: '',
          NAME_E: 'Epsilon Bank (inventée)',
        },
      ],
      '2026-11-30',
    );
    expect(entries[0].name).toBe('Epsilon Bank (inventée)');
  });

  it('refuses a data set that changed shape, never serving what it cannot read', () => {
    expect(() => buildUkraineRegister({}, 'x')).toThrow(/not an array/);
    expect(() => buildUkraineRegister([{ TYP: 2 }], 'x')).toThrow(/no head office/);
    expect(() => buildUkraineRegister([head(12345, 'A', 'Нормальний', null)], 'x')).toThrow(
      /not 6 digits/,
    );
    expect(() =>
      buildUkraineRegister([ROWS[1], head(990001, 'B', 'Нормальний', null)], 'x'),
    ).toThrow(/listed twice/);
    expect(() =>
      buildUkraineRegister([head(990003, 'A', 'Тимчасово призупинено діяльність', null)], 'x'),
    ).toThrow(/neither active nor in liquidation/);
    expect(() => buildUkraineRegister([head(990003, 'A', 'Ліквідація', null)], 'x')).toThrow(
      /without a valid date/,
    );
    expect(() =>
      buildUkraineRegister(
        [head(990003, '', 'Нормальний', null)].map((r) => ({ ...r, NAME_E: '' })),
        'x',
      ),
    ).toThrow(/no name/);
    expect(() => buildUkraineRegister(new Array(MAX_ROWS + 1).fill(ROWS[0]), 'x')).toThrow(
      /more than/,
    );
  });
});

describe('readUkraineLive', () => {
  it('reads the data set once, under its cap', async () => {
    const asked: string[] = [];
    const read = await readUkraineLive(async (url) => {
      asked.push(url);
      return Buffer.from(JSON.stringify(ROWS));
    }, '2026-11-30');
    expect(asked).toEqual([UA_URL]);
    expect(read.entries).toHaveLength(1);
    expect(read.retired).toHaveLength(1);
  });
  it('refuses a body that is not JSON, and lets a refusal of the server through', async () => {
    await expect(readUkraineLive(async () => Buffer.from('<html>'))).rejects.toThrow(
      /not valid JSON/,
    );
    await expect(
      readUkraineLive(async () => {
        throw new Error('UA: x -> HTTP 503');
      }),
    ).rejects.toThrow(/HTTP 503/);
  });
});
