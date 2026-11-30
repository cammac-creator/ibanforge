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
  const { restrictedTable } = await import('./restricted-family.js');
  const { createRequire } = await import('node:module');
  const require = createRequire(import.meta.url);
  const Db = require('better-sqlite3');
  const installed = m.installRestrictedFixture();
  const db = new Db(installed.bicPath);
  for (const sql of restrictedTable('bic', 'curated_bank_codes').ddl) db.prepare(sql).run();
  db.close();
  return { fixture: installed, ibanFor: m.ibanFor };
});
afterAll(() => fixture.restore());

const { validateIBAN } = await import('./iban.js');
const { enrichResult, registerCoverage, servedRegisterCoverage } = await import('./enrich.js');
const { buildComplianceResponse } = await import('./compliance-response.js');
const { auditTable } = await import('./audit-file.js');
const { resetStatements } = await import('./bic-lookup.js');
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
  insert.run('GE', 'YB', 'Gamma Bank inventée', 'ZZGAGE22', GE_SOURCE, '2025-06-19');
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
      ge: ge('YB'),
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
    expect(normaliseCode('GE', 'YB')).toBe('YB');
    expect(normaliseCode('GE', 'yb')).toBeNull();
    expect(normaliseCode('GE', 'YBX')).toBeNull();
    expect(normaliseCode('MD', 'Z1')).toBe('Z1');
    expect(normaliseCode('KZ', '5')).toBe('005');
    expect(normaliseCode('UA', '990001')).toBe('990001');
    const r = check(ge('YB'));
    expect(r.bank_code_check).toMatchObject({
      value: 'YB',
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
      ge: ge('YC'),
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

  // Kazakhstan, Géorgie, Moldavie : comme la Turquie (src/lib/tr-enrich.test.ts), un code que la
  // liste nomme SANS BIC garde le plancher `bank_code_data_unavailable` tant qu'aucune clé du
  // pays n'est servie (la liste répond seule) ; il le perd quand les clés sont servies. Un code
  // listé AVEC un BIC est criblé comme les autres : le plancher ne le concerne pas.
  it('on the compliance check, a code named with no BIC keeps the floor while no map key is served', () => {
    unloadLists();
    loadLists();
    const seen = () => ({
      kzNoBic: buildComplianceResponse(kz('802')).compliance,
      mdNoBic: buildComplianceResponse(md('ZA')).compliance,
      geWithBic: buildComplianceResponse(ge('YB')).compliance,
    });
    const alone = seen();
    for (const name of ['kzNoBic', 'mdNoBic'] as const) {
      expect(alone[name].flags, name).toContain('bank_code_data_unavailable');
      expect(alone[name].flags, name).not.toContain('bank_code_unverified');
      expect(alone[name].risk_score, name).toBeGreaterThanOrEqual(50);
    }
    expect(alone.geWithBic.flags).not.toContain('bank_code_data_unavailable');
    // Les clés compilées de chaque pays sont servies (un code que la liste ne nomme pas) :
    // la liste n'est plus seule, le plancher tombe pour les codes qu'elle nomme sans BIC.
    const db = new Database(fixture.bicPath);
    const key = db.prepare(
      "INSERT INTO curated_bank_codes (country, code, bic, source, as_of) VALUES (?, ?, ?, 'Remplissage', '2026-01-01')",
    );
    key.run('KZ', '899', 'XMPZKZ22XXX');
    key.run('MD', 'Q9', 'XMPZMD22XXX');
    key.run('GE', 'QZ', 'XMPZGE22XXX');
    db.close();
    resetStatements();
    resetNationalRegisterStatements();
    const withKeys = seen();
    for (const name of ['kzNoBic', 'mdNoBic'] as const) {
      expect(withKeys[name].flags, name).not.toContain('bank_code_data_unavailable');
      expect(withKeys[name].risk_score ?? 0, name).toBeLessThan(alone[name].risk_score ?? 0);
    }
    const cleanup = new Database(fixture.bicPath);
    cleanup.prepare('DELETE FROM curated_bank_codes').run();
    cleanup.close();
    resetStatements();
    resetNationalRegisterStatements();
  });

  // L'audit de fichier : la ligne d'un code que la liste nomme porte le crédit daté de la ligne ;
  // un code absent de la liste garde le nom du pays, et sans la surcouche aucune liste n'est nommée.
  it('the file audit names a list only when it is loaded, with the dated credit for a listed code', () => {
    const rows = [[kz('801')], [kz('803')], [ua('990002')]];
    unloadLists();
    for (const row of auditTable(['IBAN'], rows).rows) {
      expect(row.register_basis, row.iban_input).toBe('none');
      expect(row.register, row.iban_input).toBeNull();
    }
    loadLists();
    const [listed, unlisted, retired] = auditTable(['IBAN'], rows).rows;
    expect(listed.register_basis).toBe('partial');
    expect(listed.register).toBe(check(kz('801')).bank_code_check?.register);
    expect(listed.register).toMatch(/read by IBANforge on 2026-11-30/);
    expect(unlisted.register).toBe(registerCoverage('KZ').register);
    expect(retired.register).toMatch(/in liquidation/);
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
      ge: ge('YB'),
      md: md('ZA'),
      ua: ua('990001'),
    }))
      expect(check(iban).bank_code_check, name).toEqual(before.get(name));
  });
});
