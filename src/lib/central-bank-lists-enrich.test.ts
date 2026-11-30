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

  // Règle du 30/11/2026 : une liste de banque centrale ne fait JAMAIS baisser le score ni perdre
  // un criblage par rapport à la réponse d'avant elle. Les « avant » sont mesurés ici, listes
  // déchargées, dans le même état des clés.
  describe('compliance and enrichment: a list never lowers a score nor loses a screening', () => {
    const KEY_BIC = { KZ: 'XMPZKZ22XXX', MD: 'XMPZMD22XXX' } as const;
    const insertKeys = () => {
      const db = new Database(fixture.bicPath);
      const key = db.prepare(
        "INSERT OR REPLACE INTO curated_bank_codes (country, code, bic, source, as_of) VALUES (?, ?, ?, 'Remplissage', '2026-01-01')",
      );
      key.run('KZ', '802', KEY_BIC.KZ); // listé « Beta Bank inventée », sans BIC
      key.run('KZ', '899', KEY_BIC.KZ);
      key.run('MD', 'ZA', KEY_BIC.MD); // listé « Delta Banque inventée », sans BIC
      key.run('MD', 'Q9', KEY_BIC.MD);
      key.run('GE', 'QZ', 'XMPZGE22XXX');
      const dir = db.prepare(
        `INSERT OR REPLACE INTO bic_entries (bic8, bic11, institution, country_code, country_name, city, branch_code, source)
         VALUES (?, ?, ?, ?, ?, '', 'XXX', 'gleif')`,
      );
      // La clé kazakhe nomme la MÊME banque que la liste ; la clé moldave en nomme une autre.
      dir.run('XMPZKZ22', KEY_BIC.KZ, 'BETA BANK INVENTEE JSC', 'KZ', 'Kazakhstan');
      dir.run('XMPZMD22', KEY_BIC.MD, 'OMEGA FINANCE S.A.', 'MD', 'Moldova');
      db.close();
      resetStatements();
      resetNationalRegisterStatements();
    };
    const dropKeys = () => {
      const db = new Database(fixture.bicPath);
      db.prepare('DELETE FROM curated_bank_codes').run();
      db.prepare("DELETE FROM bic_entries WHERE bic8 IN ('XMPZKZ22', 'XMPZMD22')").run();
      db.close();
      resetStatements();
      resetNationalRegisterStatements();
    };
    const summary = (iban: string) => {
      const c = buildComplianceResponse(iban).compliance;
      return { score: c.risk_score ?? 0, level: c.risk_level, flags: c.flags };
    };
    const probes = () => ({
      kzSameName: kz('802'),
      mdOtherName: md('ZA'),
      uaActive: ua('990001'),
      uaRetired: ua('990002'),
    });
    const measure = () =>
      Object.fromEntries(Object.entries(probes()).map(([k, v]) => [k, summary(v)])) as Record<
        keyof ReturnType<typeof probes>,
        ReturnType<typeof summary>
      >;

    it('without any map key: the floor stays (KZ, MD), UA keeps its score', () => {
      dropKeys();
      unloadLists();
      const before = measure();
      loadLists();
      const after = measure();
      for (const k of Object.keys(before) as Array<keyof typeof before>)
        expect(after[k].score, k).toBeGreaterThanOrEqual(before[k].score);
      expect(after.kzSameName.flags).toContain('bank_code_data_unavailable');
      expect(after.mdOtherName.flags).toContain('bank_code_data_unavailable');
      expect(after.kzSameName.score).toBe(50);
      expect(after.mdOtherName.score).toBe(50);
      // Ukraine : exactement la réponse d'avant, 20 medium, drapeau `bank_code_unverified`.
      for (const k of ['uaActive', 'uaRetired'] as const) {
        expect(after[k], k).toEqual(before[k]);
        expect(after[k].score, k).toBe(20);
        expect(after[k].level, k).toBe('medium');
        expect(after[k].flags, k).toContain('bank_code_unverified');
      }
    });

    it('with the map keys: a key that agrees with the list keeps its BIC and its screening', () => {
      dropKeys();
      unloadLists();
      insertKeys();
      const before = measure();
      loadLists();
      const after = measure();
      // Même nom : la clé reste, la réponse de conformité est celle d'avant, criblée.
      const kzAnswer = check(kz('802'));
      expect(kzAnswer.bic?.code).toBe(KEY_BIC.KZ);
      expect(kzAnswer.bank_code_check?.institution?.name).toBe('Beta Bank inventée');
      // Seul le drapeau sans poids `bank_code_inferred` tombe : la liste, plus sûre que la clé, confirme.
      expect(after.kzSameName.score).toBe(before.kzSameName.score);
      expect(after.kzSameName.level).toBe(before.kzSameName.level);
      expect(after.kzSameName.flags).toEqual(
        before.kzSameName.flags.filter((f) => f !== 'bank_code_inferred'),
      );
      expect(after.kzSameName.flags).not.toContain('no_bank_resolved');
      // Autre nom : `bic: null` comme aujourd'hui, plancher, score jamais plus bas.
      const mdAnswer = check(md('ZA'));
      expect(mdAnswer.bic).toBeNull();
      expect(mdAnswer.bank_code_check?.institution?.name).toBe('Delta Banque inventée');
      expect(after.mdOtherName.flags).toContain('bank_code_data_unavailable');
      expect(after.mdOtherName.score).toBeGreaterThanOrEqual(before.mdOtherName.score);
      expect(after.mdOtherName.score).toBeGreaterThanOrEqual(50);
      // Ukraine : pas de baisse.
      expect(after.uaActive).toEqual(before.uaActive);
      expect(after.uaRetired).toEqual(before.uaRetired);
      dropKeys();
    });

    it('an Italian retired code does not move: the Ukrainian path is the Ukraine only', () => {
      const db = new Database(fixture.bicPath);
      db.prepare(
        `INSERT OR REPLACE INTO national_bank_codes_retired (country, code, name, retired_on, successor_code, successor_name, source, as_of)
         VALUES ('IT', '99999', 'Banca inventata', '2020-01-01', NULL, NULL, 'Remplissage', '2026-01-01')`,
      ).run();
      db.close();
      resetNationalRegisterStatements();
      const it = ibanFor('IT', `X${'99999'}${'00000'}${'0'.repeat(12)}`);
      const answer = check(it);
      expect(answer.bank_code_check?.retired).toBe(true);
      const c = summary(it);
      // Un code radié italien : détenteur déduit, drapeau sans poids, jamais `unverified`.
      expect(c.flags).toContain('bank_code_inferred');
      expect(c.flags).not.toContain('bank_code_unverified');
    });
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
