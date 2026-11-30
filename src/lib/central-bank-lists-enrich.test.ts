import Database from 'better-sqlite3';
import { afterAll, describe, expect, it, vi } from 'vitest';

/**
 * Kazakhstan, Géorgie, Moldavie et Ukraine (30/11/2026) : les listes de leurs banques
 * centrales, registres PARTIELS servis par la surcouche privée (membres `register_kz`,
 * `register_ge`, `register_md`, `register_ua` et `register_ua_retired`,
 * src/lib/restricted-family.ts), sur le modèle d'Israël (src/lib/il-mn-enrich.test.ts) et du
 * Danemark (src/lib/dk-enrich.test.ts) :
 *
 * - sans la surcouche, la réponse reste EXACTEMENT celle d'avant, jamais « registre non
 *   consulté » ;
 * - un code listé nomme sa banque (`verified`, `authoritative: false`, crédit daté) ; un code
 *   absent garde la réponse d'avant, jamais `not_allocated` ;
 * - un code de banque en LETTRES (Géorgie, Moldavie) se lit comme les autres ;
 * - une banque ukrainienne que la liste dit en liquidation est un code RADIÉ (`retired`), et
 *   la réponse le dit en toutes lettres.
 *
 * 🔒 Les lignes sont INVENTÉES (noms inventés, BIC en `ZZ`, codes de remplissage) : les listes
 * sont de la case 2 de la règle du 28/10/2026 et n'entrent pas dans ce dépôt public.
 */
const { fixture, ibanFor } = await vi.hoisted(async () => {
  const m = await import('../test-support/restricted-fixtures.js');
  const installed = m.installRestrictedFixture();
  return { fixture: installed, ibanFor: m.ibanFor };
});
afterAll(() => fixture.restore());

const { validateIBAN } = await import('./iban.js');
const { enrichResult, registerCoverage, servedRegisterCoverage } = await import('./enrich.js');
const { nationalRegisterIsExhaustive, normaliseCode, resetNationalRegisterStatements } =
  await import('./national-registers.js');
const { centralBankListRegisterName } = await import('./central-bank-list-credit.js');

function check(iban: string) {
  const r = validateIBAN(iban);
  expect(r.valid, `${iban} must be a valid IBAN for this test to mean anything`).toBe(true);
  enrichResult(r);
  return r;
}

const KZ_SOURCE = 'Banque inventée du Kazakhstan, répertoire inventé';
const GE_SOURCE = 'Banque inventée de Géorgie, codes inventés';
const MD_SOURCE = 'Banque inventée de Moldavie, identifiants inventés';
const UA_SOURCE = 'Banque inventée d’Ukraine, jeu inventé';

const kz = (code: string) => ibanFor('KZ', `${code}0000000000000`);
const ge = (code: string) => ibanFor('GE', `${code}0000000000000000`);
const md = (code: string) => ibanFor('MD', `${code}000000000000000000`);
const ua = (code: string) => ibanFor('UA', `${code}0000000000000000000`);

function loadLists(): void {
  const db = new Database(fixture.bicPath);
  db.exec(`CREATE TABLE IF NOT EXISTS national_bank_codes_retired (
    country TEXT NOT NULL, code TEXT NOT NULL, name TEXT NOT NULL, retired_on TEXT NOT NULL,
    successor_code TEXT, successor_name TEXT, source TEXT, as_of TEXT,
    PRIMARY KEY (country, code)
  )`);
  const insert = db.prepare(
    `INSERT INTO national_bank_codes (country, code, name, bic, street, post_code, town, lei, source, as_of)
     VALUES (?, ?, ?, ?, NULL, NULL, NULL, NULL, ?, ?)`,
  );
  insert.run('KZ', '801', 'Alpha Bank inventée', 'ZZALKZKA', KZ_SOURCE, '2026-11-30');
  insert.run('KZ', '802', 'Beta Bank inventée', null, KZ_SOURCE, '2026-11-30');
  insert.run('GE', 'ZB', 'Gamma Bank inventée', 'ZZGAGE22', GE_SOURCE, '2025-06-19');
  insert.run('MD', 'ZA', 'Delta Banque inventée', null, MD_SOURCE, '2026-11-30');
  insert.run('UA', '990001', 'Epsilon Bank inventée', null, UA_SOURCE, '2026-11-30');
  // Un code que la carte publique porte (clé UA:305299) : la liste le nomme, la clé reste.
  insert.run('UA', '305299', 'Eta Bank inventée', null, UA_SOURCE, '2026-11-30');
  db.prepare(
    `INSERT INTO national_bank_codes_retired (country, code, name, retired_on, successor_code, successor_name, source, as_of)
     VALUES ('UA', '990002', 'Zeta Bank inventée', '2022-02-25', NULL, NULL, ?, '2026-11-30')`,
  ).run(UA_SOURCE);
  db.close();
  resetNationalRegisterStatements();
}

function unloadLists(): void {
  const db = new Database(fixture.bicPath);
  db.prepare("DELETE FROM national_bank_codes WHERE country IN ('KZ', 'GE', 'MD', 'UA')").run();
  db.exec('DROP TABLE IF EXISTS national_bank_codes_retired');
  db.close();
  resetNationalRegisterStatements();
}

const before = new Map<string, ReturnType<typeof check>['bank_code_check']>();

describe('KZ, GE, MD, UA: the central bank lists, partial and private', () => {
  it('without the overlay, answers as before: never "not consulted", no list named', () => {
    unloadLists();
    for (const [name, iban] of Object.entries({
      kz: kz('801'),
      ge: ge('ZB'),
      md: md('ZA'),
      ua: ua('990001'),
    })) {
      const r = check(iban);
      before.set(name, r.bank_code_check);
      expect(r.bank_code_check?.reason, name).not.toBe('national_register_unavailable');
      expect(JSON.stringify(r), name).not.toMatch(/inventée/);
      expect(servedRegisterCoverage(iban.slice(0, 2)), name).toEqual({
        basis: 'none',
        register: null,
      });
    }
  });

  it('a listed code names its bank, with the dated credit and the partial reserve', () => {
    loadLists();
    const r = check(kz('801'));
    expect(r.bank_code_check).toMatchObject({
      value: '801',
      status: 'verified',
      match: 'register',
      authoritative: false,
      as_of: '2026-11',
      institution: { name: 'Alpha Bank inventée', country: 'KZ' },
    });
    expect(r.bank_code_check?.register).toBe(
      centralBankListRegisterName('KZ', KZ_SOURCE, '2026-11-30'),
    );
    expect(r.bank_code_check?.register).toMatch(/read by IBANforge on 2026-11-30/);
    expect(r.bank_code_check?.register).toMatch(/Partial register/);
    expect(r.bank_code_holder).toBe('confirmed');
    expect(r.bic).toMatchObject({
      code: 'ZZALKZKA',
      basis: 'national_register',
      source: `Source: ${KZ_SOURCE} (read by IBANforge on 2026-11-30)`,
    });
  });

  it('a Georgian code made of LETTERS is read, dated by its edition', () => {
    expect(normaliseCode('GE', 'ZB')).toBe('ZB');
    expect(normaliseCode('GE', 'zb')).toBeNull();
    expect(normaliseCode('GE', 'ZBX')).toBeNull();
    expect(normaliseCode('MD', 'Z1')).toBe('Z1');
    expect(normaliseCode('KZ', '5')).toBe('005');
    expect(normaliseCode('UA', '990001')).toBe('990001');
    const r = check(ge('ZB'));
    expect(r.bank_code_check).toMatchObject({
      value: 'ZB',
      status: 'verified',
      authoritative: false,
      as_of: '2025-06',
      institution: { name: 'Gamma Bank inventée', country: 'GE' },
    });
    expect(r.bank_code_check?.register).toMatch(/edition 2025-06-19/);
    expect(r.bic?.code).toBe('ZZGAGE22');
  });

  it('a listed code with no BIC answers `bic: null` for KZ and MD, the list over any map key', () => {
    const kzNoBic = check(kz('802'));
    expect(kzNoBic.bank_code_check).toMatchObject({
      status: 'verified',
      institution: { name: 'Beta Bank inventée' },
    });
    expect(kzNoBic.bic).toBeNull();
    const m = check(md('ZA'));
    expect(m.bank_code_check).toMatchObject({
      status: 'verified',
      authoritative: false,
      institution: { name: 'Delta Banque inventée', country: 'MD' },
    });
    expect(m.bic).toBeNull();
  });

  it('a code the lists do not hold keeps the answer it had, never `not_allocated`', () => {
    for (const [name, iban] of Object.entries({
      kz: kz('803'),
      ge: ge('ZC'),
      md: md('ZB'),
      ua: ua('990003'),
    })) {
      const r = check(iban);
      expect(r.bank_code_check?.status, name).not.toBe('not_allocated');
      expect(r.bank_code_check?.authoritative, name).toBe(false);
      expect(r.bank_code_check?.institution, name).toBeUndefined();
    }
  });

  it('a Ukrainian head office in operation is named, with no BIC when the map holds no key', () => {
    const r = check(ua('990001'));
    expect(r.bank_code_check).toMatchObject({
      value: '990001',
      status: 'verified',
      authoritative: false,
      institution: { name: 'Epsilon Bank inventée', country: 'UA' },
    });
    expect(r.bank_code_check?.retired).toBeUndefined();
    expect(r.bic).toBeNull();
  });

  it('a listed Ukrainian code that the public map keys keeps its BIC (the key was checked by name)', () => {
    const r = check(ua('305299'));
    expect(r.bank_code_check).toMatchObject({
      status: 'verified',
      institution: { name: 'Eta Bank inventée', country: 'UA' },
    });
    expect(r.bic?.code).toBe('PBANUA2XXXX');
  });

  it('a Ukrainian bank the list gives in liquidation is a RETIRED code, and says so', () => {
    const r = check(ua('990002'));
    expect(r.bank_code_check).toMatchObject({
      value: '990002',
      status: 'verified',
      match: 'register',
      authoritative: false,
      retired: true,
      retired_on: '2022-02-25',
      institution: { name: 'Zeta Bank inventée', country: 'UA' },
      as_of: '2026-11',
    });
    expect(r.bank_code_check?.register).toMatch(/in liquidation/);
    expect(r.bank_code_check?.register).toMatch(/since 2022-02-25/);
    expect(r.bank_code_check?.register).toMatch(/Partial register/);
    expect(r.bank_code_check?.superseded_by).toBeUndefined();
    // Un code radié n'est pas tenu aujourd'hui : le détenteur est déduit, jamais confirmé.
    expect(r.bank_code_holder).toBe('inferred');
  });

  it('the four lists are partial, never authoritative, and a miss is never a refusal', () => {
    for (const cc of ['KZ', 'GE', 'MD', 'UA']) {
      expect(registerCoverage(cc).basis, cc).toBe('partial');
      expect(servedRegisterCoverage(cc).basis, cc).toBe('partial');
      expect(nationalRegisterIsExhaustive(cc), cc).toBe(false);
    }
    unloadLists();
    expect(servedRegisterCoverage('KZ').basis).toBe('none');
  });

  it('unloaded again, the answers are the ones recorded before the lists', () => {
    unloadLists();
    for (const [name, iban] of Object.entries({
      kz: kz('801'),
      ge: ge('ZB'),
      md: md('ZA'),
      ua: ua('990001'),
    }))
      expect(check(iban).bank_code_check, name).toEqual(before.get(name));
  });
});
