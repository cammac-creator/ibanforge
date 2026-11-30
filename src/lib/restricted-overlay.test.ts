import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import type DatabaseType from 'better-sqlite3';
import {
  RESTRICTED_FAMILY,
  RESTRICTED_TABLES,
  curatedMapCountries,
  membersOf,
  restoredMapCountries,
  restrictedBicSources,
  restrictedRegisterCountries,
  seedFamilyFromEnv,
  withdrawnMembers,
} from './restricted-family.js';
import {
  type MemberReport,
  buildMergedDatabase,
  extractOverlay,
  inspectOverlay,
  memberRefused,
  mergedPrefix,
  nextMergedPath,
  removeStaleMerged,
  sha256File,
  stripFamily,
} from './restricted-overlay.js';
import {
  FIXTURE,
  installRestrictedFixture,
  type RestrictedFixture,
} from '../test-support/restricted-fixtures.js';
import {
  completeRestrictedFamily,
  type InventedFamily,
} from '../test-support/restricted-overlay-fixtures.js';
import { compareManifests, manifestEntryFor } from './restricted-overlay-manifest.js';

/**
 * Les contrôles et la fusion de la surcouche privée, cas par cas, sur une
 * famille entièrement inventée. La preuve d'ensemble (base publique + surcouche =
 * base complète) est dans restricted-overlay-equivalence.test.ts.
 */

const require = createRequire(import.meta.url);

function openDb(path: string, readonly = false): DatabaseType.Database {
  const Database = require('better-sqlite3') as typeof DatabaseType;
  return new Database(path, { readonly });
}

describe('la famille « sous conditions », une seule constante', () => {
  it('nomme chaque membre une fois, dans une table déclarée', () => {
    const ids = RESTRICTED_FAMILY.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const m of RESTRICTED_FAMILY)
      expect(
        RESTRICTED_TABLES[m.kind].map((t) => t.name),
        m.id,
      ).toContain(m.table);
    expect(membersOf('bic').map((m) => m.id)).toEqual([
      'eba_step2',
      'nbp',
      'oenb',
      'register_at',
      'register_be',
      'register_sm',
      'pra',
      'map_pl',
      'map_fi',
      'map_lu',
      'register_fi',
      'map_tr',
      'map_ae',
      'map_ba',
      'map_ge',
      'map_kz',
      'map_md',
      'map_ee',
      'map_rs',
      'map_it',
      'map_es',
      'map_ro',
      'register_il',
      'register_mn',
      'register_ru',
      'register_ru_licences',
      'register_dk',
      'register_fo',
      'register_gl',
      'register_tr',
      'register_kz',
      'register_ge',
      'register_md',
      'register_ua',
      'register_ua_retired',
    ]);
    expect(membersOf('compliance').map((m) => m.id)).toEqual([
      'un',
      'epc_sepa',
      'epc_vop',
      'seco',
      'finma_register',
    ]);
    // Les membres venus après la première surcouche, et eux seuls, peuvent manquer
    // à un fichier ; la liste finlandaise est la seule liste statique.
    expect(RESTRICTED_FAMILY.filter((m) => m.mayBeAbsent).map((m) => m.id)).toEqual([
      'map_pl',
      'map_fi',
      'map_lu',
      'register_fi',
      'map_tr',
      'map_ae',
      'map_ba',
      'map_ge',
      'map_kz',
      'map_md',
      'map_ee',
      'map_rs',
      'map_it',
      'map_es',
      'map_ro',
      'register_il',
      'register_mn',
      'register_ru',
      'register_ru_licences',
      'register_dk',
      'register_fo',
      'register_gl',
      'register_tr',
      'register_kz',
      'register_ge',
      'register_md',
      'register_ua',
      'register_ua_retired',
      'seco',
      'finma_register',
    ]);
    expect(RESTRICTED_FAMILY.filter((m) => m.staticList).map((m) => m.id)).toEqual(['register_fi']);
    expect([...curatedMapCountries()].sort()).toEqual(['FI', 'LU', 'PL']);
    // Règle du 28/10/2026 : les clés retirées le 29/09/2026, en complément seulement.
    expect([...restoredMapCountries()].sort()).toEqual([
      'AE',
      'BA',
      'EE',
      'ES',
      'GE',
      'IT',
      'KZ',
      'MD',
      'RO',
      'RS',
      'TR',
    ]);
    // Chaque membre nomme son origine : le mot qu'un retrait donne à RESTRICTED_WITHDRAWN.
    for (const m of RESTRICTED_FAMILY) expect(m.origin, m.id).toMatch(/^[a-z0-9.-]+\.[a-z]+$/);
  });

  it('laisse la Slovaquie et la Tchéquie publiques', () => {
    expect([...restrictedRegisterCountries()].sort()).toEqual([
      'AT',
      'BE',
      'DK',
      'FO',
      'GE',
      'GL',
      'IL',
      'KZ',
      'MD',
      'MN',
      'RU',
      'SM',
      'TR',
      'UA',
    ]);
    expect([...restrictedBicSources()].sort()).toEqual(['eba_step2', 'nbp', 'oenb']);
  });

  it('SEED_FAMILY : rien = le public seul, « restricted » = la famille, le reste est refusé', () => {
    const saved = process.env.SEED_FAMILY;
    try {
      // Depuis l'étape du retrait (25/09/2026) : sans variable, jamais la famille.
      delete process.env.SEED_FAMILY;
      expect(seedFamilyFromEnv()).toBe('public');
      process.env.SEED_FAMILY = 'restricted';
      expect(seedFamilyFromEnv()).toBe('restricted');
      process.env.SEED_FAMILY = 'restreint';
      expect(() => seedFamilyFromEnv()).toThrow(/SEED_FAMILY inconnu/);
    } finally {
      if (saved === undefined) delete process.env.SEED_FAMILY;
      else process.env.SEED_FAMILY = saved;
    }
  });
});

describe('surcouche : extraction, contrôle, fusion', () => {
  let fixture: RestrictedFixture;
  let family: InventedFamily;
  let dir: string;
  let overlay: { bic: string; compliance: string };
  let publicBase: { bic: string; compliance: string };
  let n = 0;
  /** Une copie neuve d'un fichier, dans le dossier de travail. */
  const copy = (source: string, name = `copie-${n++}.sqlite`): string => {
    const target = join(dir, name);
    copyFileSync(source, target);
    return target;
  };

  beforeAll(() => {
    fixture = installRestrictedFixture();
    family = completeRestrictedFamily(fixture.bicPath, fixture.compliancePath);
    dir = join(fixture.dir, 'travail');
    mkdirSync(dir);
    overlay = {
      bic: extractOverlay({
        kind: 'bic',
        sourcePath: fixture.bicPath,
        outPath: join(dir, 'restricted-bic.sqlite'),
        generator: 'test',
      }).path,
      compliance: extractOverlay({
        kind: 'compliance',
        sourcePath: fixture.compliancePath,
        outPath: join(dir, 'restricted-compliance.sqlite'),
        generator: 'test',
      }).path,
    };
    publicBase = { bic: copy(fixture.bicPath), compliance: copy(fixture.compliancePath) };
    stripFamily(publicBase.bic, 'bic');
    stripFamily(publicBase.compliance, 'compliance');
  }, 120_000);

  afterAll(() => fixture.restore());

  it("l'extraction porte exactement la famille, avec ses métadonnées", () => {
    for (const kind of ['bic', 'compliance'] as const) {
      const report = inspectOverlay(overlay[kind], kind);
      expect(report.ok, kind).toBe(true);
      expect(
        report.members.every((m) => m.state === 'applied'),
        kind,
      ).toBe(true);
      expect(report.meta).toMatchObject({ schema: '2', kind, generator: 'test' });
      expect(report.meta?.source_sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(report.sha256).toBe(sha256File(overlay[kind]));
    }
    // Les dates de la base lue, nommées pour ce qu'elles sont (R11).
    expect(inspectOverlay(overlay.compliance, 'compliance').meta?.source_last_refresh).toBeTruthy();
    expect(inspectOverlay(overlay.bic, 'bic').meta?.source_bic_entries_updated_at).toBeTruthy();
    expect(inspectOverlay(overlay.bic, 'bic').meta?.source_refresh).toBeUndefined();
    const db = openDb(overlay.bic, true);
    const tables = (
      db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
        .all() as Array<{
        name: string;
      }>
    ).map((r) => r.name);
    const members = db
      .prepare('SELECT member, rows, loaded_at, as_of, label FROM overlay_members ORDER BY member')
      .all() as Array<{
      member: string;
      rows: number;
      loaded_at: string | null;
      as_of: string | null;
      label: string;
    }>;
    db.close();
    // Un registre national n'a pas de date de chargement : jamais celle d'une
    // autre table (R11). SM porte sa date de lecture en `as_of`.
    for (const id of ['register_at', 'register_be', 'register_sm'])
      expect(members.find((m) => m.member === id)?.loaded_at, id).toBeNull();
    expect(members.find((m) => m.member === 'register_sm')?.as_of).toBeTruthy();
    expect(members.find((m) => m.member === 'eba_step2')?.loaded_at).toBeTruthy();
    // Aucune table publique : ni l'annuaire suisse, ni les registres DE, BG, BCE.
    expect(tables).toEqual([
      'bic_entries',
      'curated_bank_codes',
      'fi_monetary_codes',
      'national_bank_codes',
      'national_bank_codes_retired',
      'overlay_members',
      'overlay_meta',
      'pra_banks',
      'ru_bik_licences',
      'sqlite_sequence',
    ]);
    expect(members.map((m) => m.member).sort()).toEqual(
      membersOf('bic')
        .map((m) => m.id)
        .sort(),
    );
    expect(members.find((m) => m.member === 'pra')?.as_of).toBe(FIXTURE.PRA.month);
    expect(members.every((m) => m.label.length > 0)).toBe(true);
  });

  it("refuse d'extraire un membre sous son plancher", () => {
    expect(() =>
      extractOverlay({
        kind: 'bic',
        sourcePath: publicBase.bic,
        outPath: join(dir, 'vide.sqlite'),
        generator: 'test',
      }),
    ).toThrow(/plancher/);
    expect(existsSync(join(dir, 'vide.sqlite'))).toBe(false);
  });

  it('refuse une baisse de plus de 10 % sans autorisation explicite', () => {
    // La surcouche précédente portait 150 inscriptions VoP de plus : la nouvelle,
    // au-dessus de son plancher, en a perdu plus de 10 %.
    const out = join(dir, 'baisse.sqlite');
    const bigger = copy(fixture.compliancePath);
    const db = openDb(bigger);
    const insert = db.prepare("INSERT INTO vop_participants (bic8, status) VALUES (?, 'active')");
    for (let i = 0; i < 150; i++) insert.run(`XMPW${String(i).padStart(4, '0')}`);
    db.close();
    extractOverlay({ kind: 'compliance', sourcePath: bigger, outPath: out, generator: 'test' });
    expect(() =>
      extractOverlay({
        kind: 'compliance',
        sourcePath: fixture.compliancePath,
        outPath: out,
        generator: 'test',
      }),
    ).toThrow(/epc_vop.*baisse de plus de 10 %/);
    expect(
      extractOverlay({
        kind: 'compliance',
        sourcePath: fixture.compliancePath,
        outPath: out,
        generator: 'test',
        allowShrink: true,
      }).members.find((m) => m.id === 'epc_vop')?.rows,
    ).toBeLessThan(1150);
  });

  it('ne garde pas les petits membres par un pourcentage : leurs planchers suffisent', () => {
    // Une inscription ONU sur deux qui disparaît (50 %) est un mois ordinaire.
    const out = join(dir, 'petit.sqlite');
    extractOverlay({
      kind: 'compliance',
      sourcePath: fixture.compliancePath,
      outPath: out,
      generator: 'test',
    });
    const smaller = copy(fixture.compliancePath);
    const db = openDb(smaller);
    db.prepare("DELETE FROM sanctioned_entities WHERE bic8 = ? AND source_list = 'UN'").run(
      FIXTURE.UN.onlyUn,
    );
    db.close();
    expect(
      extractOverlay({
        kind: 'compliance',
        sourcePath: smaller,
        outPath: out,
        generator: 'test',
      }).members.find((m) => m.id === 'un')?.rows,
    ).toBe(1);
  });

  it('refuse le fichier entier quand il porte une ligne hors de la famille', () => {
    const tampered = copy(overlay.bic);
    const db = openDb(tampered);
    db.prepare(
      "INSERT INTO bic_entries (bic8, bic11, country_code, source) VALUES ('XMPGDEFF', 'XMPGDEFFXXX', 'DE', 'gleif')",
    ).run();
    db.close();
    const report = inspectOverlay(tampered, 'bic');
    expect(report.ok).toBe(false);
    expect(report.error).toBe('overlay_rows_outside_family:bic_entries');
  });

  it('retire bank.gov.ua : les banques ukrainiennes en liquidation partent, les codes radiés italiens restent', () => {
    const pub = openDb(publicBase.bic, true);
    const italian = (db: ReturnType<typeof openDb>) =>
      (
        db
          .prepare("SELECT COUNT(*) AS n FROM national_bank_codes_retired WHERE country = 'IT'")
          .get() as { n: number }
      ).n;
    const before = italian(pub);
    pub.close();
    // Sans ligne italienne dans la base publique, la comparaison plus bas ne prouverait rien.
    expect(before).toBeGreaterThan(0);
    const merged = (withdrawn: string | undefined, name: string) =>
      buildMergedDatabase({
        kind: 'bic',
        publicPath: publicBase.bic,
        overlayPath: overlay.bic,
        outputPath: join(dir, name),
        withdrawn: withdrawnMembers(withdrawn).ids,
      });
    const retiredOf = (db: ReturnType<typeof openDb>, cc: string) =>
      (
        db
          .prepare('SELECT COUNT(*) AS n FROM national_bank_codes_retired WHERE country = ?')
          .get(cc) as { n: number }
      ).n;
    const served = merged(undefined, 'sans-retrait-ua.sqlite');
    const a = openDb(served.path!, true);
    expect(retiredOf(a, 'UA')).toBeGreaterThan(0);
    a.close();
    const out = merged('bank.gov.ua', 'retrait-ua.sqlite');
    const state = (id: string) => out.members.find((m) => m.id === id)?.state;
    expect(state('register_ua')).toBe('withdrawn');
    expect(state('register_ua_retired')).toBe('withdrawn');
    expect(state('register_kz')).toBe('applied');
    const db = openDb(out.path!, true);
    expect(retiredOf(db, 'UA')).toBe(0);
    expect(italian(db)).toBe(before);
    expect(
      (
        db.prepare("SELECT COUNT(*) AS n FROM national_bank_codes WHERE country = 'UA'").get() as {
          n: number;
        }
      ).n,
    ).toBe(0);
    db.close();
  });

  it('retire à la demande (RESTRICTED_WITHDRAWN) : lignes ôtées de la copie servie, ni refus ni perte', () => {
    // Règle du 28/10/2026 : une origine se retire en un redémarrage, sans toucher
    // au fichier privé. Le membre retiré n'est pas servi ; ses voisins de table,
    // même décidés d'un bloc (`bic_entries`), le sont.
    const bic = buildMergedDatabase({
      kind: 'bic',
      publicPath: publicBase.bic,
      overlayPath: overlay.bic,
      outputPath: join(dir, 'retrait-bic.sqlite'),
      withdrawn: withdrawnMembers('tbb.org.tr, nbp').ids,
    });
    expect(bic.state).toBe('applied');
    const state = (id: string) => bic.members.find((m) => m.id === id)?.state;
    expect(state('map_tr')).toBe('withdrawn');
    expect(state('nbp')).toBe('withdrawn');
    expect(state('eba_step2')).toBe('applied');
    expect(state('map_ge')).toBe('applied');
    expect(bic.members.filter(memberRefused)).toEqual([]);
    const db = openDb(bic.path!, true);
    const count = (sql: string) => (db.prepare(sql).get() as { n: number }).n;
    expect(count("SELECT COUNT(*) AS n FROM curated_bank_codes WHERE country = 'TR'")).toBe(0);
    expect(
      count("SELECT COUNT(*) AS n FROM curated_bank_codes WHERE country = 'GE'"),
    ).toBeGreaterThan(0);
    expect(count("SELECT COUNT(*) AS n FROM bic_entries WHERE source = 'nbp'")).toBe(0);
    expect(
      count("SELECT COUNT(*) AS n FROM bic_entries WHERE source = 'eba_step2'"),
    ).toBeGreaterThan(0);
    db.close();
    // Tout retirer d'une base sert la base publique : pas un refus du fichier.
    const compliance = buildMergedDatabase({
      kind: 'compliance',
      publicPath: publicBase.compliance,
      overlayPath: overlay.compliance,
      outputPath: join(dir, 'retrait-conformite.sqlite'),
      withdrawn: withdrawnMembers('un.org,europeanpaymentscouncil.eu,seco.admin.ch,finma.ch').ids,
    });
    expect(compliance.state).toBe('applied');
    expect(compliance.members.map((m) => m.state)).toEqual([
      'withdrawn',
      'withdrawn',
      'withdrawn',
      'withdrawn',
      'withdrawn',
    ]);
  });

  it('RESTRICTED_WITHDRAWN : une origine ou un membre, et la faute de frappe se voit', () => {
    expect([...withdrawnMembers('ibancalculator.com').ids].sort()).toEqual([
      'map_ae',
      'map_ba',
      'map_ee',
      'map_ge',
      'map_it',
      'map_kz',
      'map_md',
      'map_rs',
    ]);
    expect(withdrawnMembers(' MAP_TR , ibancalculatr.com ,')).toEqual({
      ids: new Set(['map_tr']),
      unmatched: ['ibancalculatr.com'],
    });
    expect(withdrawnMembers(undefined)).toEqual({ ids: new Set(), unmatched: [] });
  });

  it('refuse un membre au contenu altéré, et sert les autres', () => {
    const tampered = copy(overlay.compliance);
    const db = openDb(tampered);
    db.prepare("UPDATE vop_participants SET status = 'pending' WHERE bic8 = 'XMPLATW1'").run();
    db.close();
    const report = inspectOverlay(tampered, 'compliance');
    expect(report.ok).toBe(true);
    expect(report.members.map((m) => [m.id, m.state, m.reason])).toEqual([
      ['un', 'applied', undefined],
      ['epc_sepa', 'applied', undefined],
      ['epc_vop', 'refused', 'content_hash_mismatch'],
      ['seco', 'applied', undefined],
      ['finma_register', 'applied', undefined],
    ]);
    const merged = buildMergedDatabase({
      kind: 'compliance',
      publicPath: publicBase.compliance,
      overlayPath: tampered,
      outputPath: join(dir, 'partielle.sqlite'),
    });
    expect(merged.state).toBe('partial');
    const out = openDb(merged.path!, true);
    expect(
      (out.prepare('SELECT COUNT(*) AS n FROM vop_participants').get() as { n: number }).n,
    ).toBe(0);
    out.close();
  });

  it('refuse une autre base, un fichier illisible, une table inconnue', () => {
    expect(inspectOverlay(overlay.compliance, 'bic').error).toBe('overlay_wrong_kind');
    const garbage = join(dir, 'illisible.sqlite');
    writeFileSync(garbage, Buffer.alloc(8192, 7));
    expect(inspectOverlay(garbage, 'bic').ok).toBe(false);
    expect(inspectOverlay(join(dir, 'absente.sqlite'), 'bic').error).toBe('overlay_file_missing');
    const extra = copy(overlay.compliance);
    const db = openDb(extra);
    db.exec('CREATE TABLE ch_clearing (iid TEXT)');
    db.close();
    expect(inspectOverlay(extra, 'compliance').error).toBe('overlay_unknown_tables:ch_clearing');
  });

  it('un BIC11 déjà public garde la ligne publique, comme le seeder', () => {
    const pub = copy(publicBase.bic);
    const db = openDb(pub);
    db.prepare(
      "INSERT INTO bic_entries (bic8, bic11, institution, country_code, source) VALUES (?, ?, 'PUBLIQUE', 'FR', 'gleif')",
    ).run(family.eba[1].slice(0, 8), family.eba[1]);
    db.close();
    const merged = buildMergedDatabase({
      kind: 'bic',
      publicPath: pub,
      overlayPath: overlay.bic,
      outputPath: join(dir, 'conflit.sqlite'),
    });
    expect(merged.state).toBe('applied');
    const eba = merged.members.find((m) => m.id === 'eba_step2')!;
    expect(eba.inserted).toBe(eba.rows - 1);
    const out = openDb(merged.path!, true);
    expect(
      out.prepare('SELECT source, institution FROM bic_entries WHERE bic11 = ?').get(family.eba[1]),
    ).toEqual({ source: 'gleif', institution: 'PUBLIQUE' });
    out.close();
  });

  it('refuse un membre dont la table publique a un autre schéma', () => {
    const pub = copy(publicBase.compliance);
    const db = openDb(pub);
    db.exec('ALTER TABLE vop_participants ADD COLUMN extra TEXT');
    db.close();
    const merged = buildMergedDatabase({
      kind: 'compliance',
      publicPath: pub,
      overlayPath: overlay.compliance,
      outputPath: join(dir, 'schema.sqlite'),
    });
    expect(merged.state).toBe('partial');
    expect(merged.members.find((m) => m.id === 'epc_vop')?.reason).toBe(
      'schema_differs_from_public',
    );
  });

  describe('règle de fusion : la donnée la plus fraîche sert, membre par membre (R10)', () => {
    const merge = (
      kind: 'bic' | 'compliance',
      publicPath: string,
      overlayPath: string,
      name: string,
    ) => buildMergedDatabase({ kind, publicPath, overlayPath, outputPath: join(dir, name) });
    const decisions = (members: MemberReport[]) =>
      Object.fromEntries(members.map((m) => [m.id, `${m.state}:${m.decision ?? m.reason}`]));
    /** Une copie de la base complète, modifiée par `edit`. */
    const edited = (source: string, prefix: string, edit: (db: DatabaseType.Database) => void) => {
      const path = copy(source, `${prefix}-${n++}.sqlite`);
      const db = openDb(path);
      edit(db);
      db.close();
      return path;
    };

    it('(c) contenu identique au public : la surcouche sert', () => {
      const same = merge('bic', fixture.bicPath, overlay.bic, 'jumelle.sqlite');
      expect(same.state).toBe('applied');
      expect(same.members.every((m) => m.decision === 'identical')).toBe(true);
      expect(same.members.every((m) => m.identical_to_public === true)).toBe(true);
    });

    it("(d) public plus récent ou non daté : le public est gardé, et c'est lui qui est servi", () => {
      const newer = edited(fixture.bicPath, 'public-bic', (db) => {
        // AT : aucune date, contenu différent -> le public reste (personne ne date AT).
        db.prepare(
          "UPDATE national_bank_codes SET name = 'NOM PUBLIC PLUS RÉCENT' WHERE country = 'AT' AND code = ?",
        ).run(FIXTURE.AT.bank.code);
        // SM : nouvelle date de lecture.
        db.prepare(
          "UPDATE national_bank_codes SET as_of = '2099-01-01' WHERE country = 'SM'",
        ).run();
        // PRA : mois suivant.
        db.prepare("UPDATE pra_banks SET list_month = '2099-01'").run();
        // bic_entries : le passage mensuel a rechargé une ligne EBA STEP2.
        db.prepare(
          "UPDATE bic_entries SET institution = 'EBA PUBLIC', updated_at = '2099-01-01 00:00:00' WHERE bic11 = ?",
        ).run(family.eba[0]);
      });
      const result = merge('bic', newer, overlay.bic, 'public-plus-recent.sqlite');
      expect(decisions(result.members)).toEqual({
        eba_step2: 'kept_public:public_newer_or_undated',
        nbp: 'kept_public:public_newer_or_undated',
        oenb: 'kept_public:public_newer_or_undated',
        register_at: 'kept_public:public_newer_or_undated',
        register_be: 'applied:identical',
        register_sm: 'kept_public:public_newer_or_undated',
        pra: 'kept_public:public_newer_or_undated',
        map_pl: 'applied:identical',
        map_fi: 'applied:identical',
        map_lu: 'applied:identical',
        register_fi: 'applied:identical',
        map_tr: 'applied:identical',
        map_ae: 'applied:identical',
        map_ba: 'applied:identical',
        map_ge: 'applied:identical',
        map_kz: 'applied:identical',
        map_md: 'applied:identical',
        map_ee: 'applied:identical',
        map_rs: 'applied:identical',
        map_it: 'applied:identical',
        map_es: 'applied:identical',
        map_ro: 'applied:identical',
        register_il: 'applied:identical',
        register_mn: 'applied:identical',
        register_ru: 'applied:identical',
        register_ru_licences: 'applied:identical',
        register_dk: 'applied:identical',
        register_fo: 'applied:identical',
        register_gl: 'applied:identical',
        register_tr: 'applied:identical',
        register_kz: 'applied:identical',
        register_ge: 'applied:identical',
        register_md: 'applied:identical',
        register_ua: 'applied:identical',
        register_ua_retired: 'applied:identical',
      });
      expect(result.state).toBe('kept_public');
      const out = openDb(result.path!, true);
      expect(
        out
          .prepare("SELECT name FROM national_bank_codes WHERE country = 'AT' AND code = ?")
          .get(FIXTURE.AT.bank.code),
      ).toEqual({ name: 'NOM PUBLIC PLUS RÉCENT' });
      expect(
        out.prepare('SELECT institution FROM bic_entries WHERE bic11 = ?').get(family.eba[0]),
      ).toEqual({ institution: 'EBA PUBLIC' });
      expect(out.prepare('SELECT DISTINCT list_month AS m FROM pra_banks').all()).toEqual([
        { m: '2099-01' },
      ]);
      out.close();
    });

    it('(b) surcouche strictement plus récente et différente : la surcouche sert', () => {
      const fresher = edited(fixture.bicPath, 'plus-frais', (db) => {
        db.prepare("UPDATE pra_banks SET list_month = '2099-02'").run();
        db.prepare(
          "UPDATE bic_entries SET institution = 'EBA PRIVE', updated_at = '2099-02-01 00:00:00' WHERE bic11 = ?",
        ).run(family.eba[0]);
      });
      const fresherOverlay = extractOverlay({
        kind: 'bic',
        sourcePath: fresher,
        outPath: join(dir, `restricted-plus-frais-${n++}.sqlite`),
        generator: 'test',
      }).path;
      const result = merge('bic', fixture.bicPath, fresherOverlay, 'surcouche-plus-recente.sqlite');
      expect(decisions(result.members)).toMatchObject({
        eba_step2: 'applied:overlay_newer',
        nbp: 'applied:overlay_newer',
        oenb: 'applied:overlay_newer',
        pra: 'applied:overlay_newer',
        register_at: 'applied:identical',
      });
      const out = openDb(result.path!, true);
      expect(
        out.prepare('SELECT institution FROM bic_entries WHERE bic11 = ?').get(family.eba[0]),
      ).toEqual({ institution: 'EBA PRIVE' });
      out.close();
    });

    it("conformité : last_refresh servi jamais plus frais qu'un membre servi en (a) ou (b)", () => {
      const olderRefresh = '2020-01-01T00:00:00.000Z';
      const older = edited(fixture.compliancePath, 'conf-ancienne', (db) => {
        db.prepare("UPDATE metadata SET value = ? WHERE key = 'last_refresh'").run(olderRefresh);
      });
      const olderOverlay = extractOverlay({
        kind: 'compliance',
        sourcePath: older,
        outPath: join(dir, `restricted-conf-ancienne-${n++}.sqlite`),
        generator: 'test',
      }).path;
      // Base publique de demain (sans la famille) : la surcouche ancienne sert (a),
      // et la date servie descend à la sienne.
      const result = merge(
        'compliance',
        publicBase.compliance,
        olderOverlay,
        'compliance-a.sqlite',
      );
      expect(result.state).toBe('applied');
      expect(result.lowered_last_refresh).toBe(olderRefresh);
      const out = openDb(result.path!, true);
      expect(out.prepare("SELECT value FROM metadata WHERE key = 'last_refresh'").get()).toEqual({
        value: olderRefresh,
      });
      out.close();
      // Base publique encore complète, identique : (c), la date publique reste.
      const twin = merge('compliance', fixture.compliancePath, olderOverlay, 'compliance-c.sqlite');
      expect(twin.members.every((m) => m.decision === 'identical')).toBe(true);
      expect(twin.lowered_last_refresh).toBeUndefined();
    });

    it('bic_entries : un membre refusé laisse les trois au public, jamais la moitié', () => {
      const tampered = copy(overlay.bic);
      const db = openDb(tampered);
      db.prepare("UPDATE bic_entries SET institution = 'ALTÉRÉ' WHERE bic11 = ?").run(
        family.nbp[0],
      );
      db.close();
      const result = merge('bic', fixture.bicPath, tampered, 'groupe.sqlite');
      expect(result.state).toBe('partial');
      expect(decisions(result.members)).toMatchObject({
        nbp: 'refused:content_hash_mismatch',
        eba_step2: 'refused:group_member_refused:nbp',
        oenb: 'refused:group_member_refused:nbp',
      });
    });

    it('rien de la surcouche à servir : la base publique est servie telle quelle, sans copie', () => {
      const newer = edited(fixture.compliancePath, 'conf-recente', (db) => {
        db.prepare(
          "UPDATE metadata SET value = '2099-01-01T00:00:00.000Z' WHERE key = 'last_refresh'",
        ).run();
        db.prepare("UPDATE vop_participants SET status = 'pending' WHERE bic8 = 'XMPLATW1'").run();
        db.prepare("DELETE FROM sepa_participants WHERE bic8 = 'XMPLBEB1'").run();
        db.prepare("DELETE FROM sanctioned_entities WHERE bic8 = ? AND source_list = 'UN'").run(
          FIXTURE.UN.onlyUn,
        );
        db.prepare(
          "DELETE FROM sanctioned_entities WHERE source_list = 'SECO' AND bic8 = 'XMPC0000'",
        ).run();
        db.prepare("UPDATE finma_register SET as_of = '2099-01-01'").run();
      });
      const result = merge('compliance', newer, overlay.compliance, 'rien.sqlite');
      expect(result.state).toBe('kept_public');
      expect(result.path).toBeUndefined();
      expect(readdirSync(dir).filter((f) => f.startsWith('rien.sqlite'))).toEqual([]);
    });
  });

  it('ne fait jamais exécuter le SQL de la surcouche (R4)', () => {
    // Un fichier forgé : une seconde instruction cachée derrière la définition de
    // vop_participants, que SQLite ignore au chargement du schéma.
    const forged = copy(overlay.compliance);
    const db = openDb(forged);
    const sql = (
      db.prepare("SELECT sql FROM sqlite_master WHERE name = 'vop_participants'").get() as {
        sql: string;
      }
    ).sql;
    // better-sqlite3 refuse d'écrire le schéma hors du mode non sûr : c'est le
    // geste d'un faussaire, pas d'une corruption ordinaire.
    db.unsafeMode(true);
    db.pragma('writable_schema = ON');
    db.prepare("UPDATE sqlite_master SET sql = ? WHERE name = 'vop_participants'").run(
      `${sql}; DELETE FROM main.sanctioned_entities WHERE source_list = 'OFAC'`,
    );
    db.pragma('writable_schema = OFF');
    db.close();
    const noTables = copy(publicBase.compliance);
    stripFamily(noTables, 'compliance', { dropTables: true });
    const ofacBefore = (() => {
      const d = openDb(noTables, true);
      const n = (
        d
          .prepare("SELECT COUNT(*) AS n FROM sanctioned_entities WHERE source_list = 'OFAC'")
          .get() as {
          n: number;
        }
      ).n;
      d.close();
      return n;
    })();
    expect(ofacBefore).toBeGreaterThan(0);
    // Le fichier forgé est refusé entier : son SQL n'est pas mot pour mot celui
    // de la constante. La base publique reste intacte (aucune copie construite).
    expect(inspectOverlay(forged, 'compliance').error).toBe('overlay_unexpected_ddl');
    const result = buildMergedDatabase({
      kind: 'compliance',
      publicPath: noTables,
      overlayPath: forged,
      outputPath: join(dir, 'forge.sqlite'),
    });
    expect(result.state).toBe('refused');
    expect(result.error).toBe('overlay_unexpected_ddl');
    expect(readdirSync(dir).filter((f) => f.startsWith('forge.sqlite'))).toEqual([]);
    const pub = openDb(noTables, true);
    expect(
      (
        pub
          .prepare("SELECT COUNT(*) AS n FROM sanctioned_entities WHERE source_list = 'OFAC'")
          .get() as { n: number }
      ).n,
    ).toBe(ofacBefore);
    pub.close();

    // Un index au SQL détourné est refusé de la même façon.
    const forgedIndex = copy(overlay.bic);
    const fi = openDb(forgedIndex);
    fi.unsafeMode(true);
    fi.pragma('writable_schema = ON');
    fi.prepare(
      "UPDATE sqlite_master SET sql = sql || '; DELETE FROM main.ch_clearing' WHERE name = 'idx_bic8'",
    ).run();
    fi.pragma('writable_schema = OFF');
    fi.close();
    expect(inspectOverlay(forgedIndex, 'bic').error).toBe('overlay_unexpected_ddl');
    // Et la vraie surcouche extraite passe, mot pour mot, sur ses six tables.
    expect(inspectOverlay(overlay.bic, 'bic').ok).toBe(true);
    expect(inspectOverlay(overlay.compliance, 'compliance').ok).toBe(true);

    // Une vue ou un déclencheur dans le fichier le fait refuser.
    const withView = copy(overlay.compliance);
    const v = openDb(withView);
    v.exec('CREATE VIEW v AS SELECT 1');
    v.close();
    expect(inspectOverlay(withView, 'compliance').error).toBe('overlay_unexpected_objects');
  });

  it('les définitions de la constante sont celles des bases livrées', () => {
    for (const [kind, source] of [
      ['bic', fixture.bicPath],
      ['compliance', fixture.compliancePath],
    ] as const) {
      const scratch = join(dir, `ddl-${kind}.sqlite`);
      const d = openDb(scratch);
      for (const spec of RESTRICTED_TABLES[kind]) for (const sql of spec.ddl) d.prepare(sql).run();
      d.close();
      const shape = (path: string, table: string) => {
        const x = openDb(path, true);
        const columns = x.prepare(`PRAGMA table_info("${table}")`).all();
        // Chaque index (clés et contraintes comprises) : son unicité et ses colonnes.
        const indexes = (
          x.prepare(`PRAGMA index_list("${table}")`).all() as Array<{
            name: string;
            unique: number;
            origin: string;
          }>
        )
          .map((i) => ({
            unique: i.unique,
            origin: i.origin,
            columns: (
              x.prepare(`PRAGMA index_info("${i.name}")`).all() as Array<{ name: string }>
            ).map((c) => c.name),
            named: i.origin === 'c' ? i.name : null,
          }))
          .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
        x.close();
        return { columns, indexes };
      };
      for (const spec of RESTRICTED_TABLES[kind]) {
        // Les tables des membres venus après la première surcouche ne sont dans
        // aucune base livrée : la fusion les crée depuis la constante.
        const late = membersOf(kind)
          .filter((m) => m.table === spec.name)
          .every((m) => m.mayBeAbsent);
        const shipped = openDb(source, true);
        const present = !!shipped
          .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?")
          .get(spec.name);
        shipped.close();
        if (late && !present) continue;
        expect(shape(scratch, spec.name), `${kind}.${spec.name}`).toEqual(shape(source, spec.name));
      }
    }
  });

  it('ne modifie jamais la base publique ni la surcouche, et ne laisse rien derrière un refus', () => {
    const before = [sha256File(publicBase.compliance), sha256File(overlay.compliance)];
    buildMergedDatabase({
      kind: 'compliance',
      publicPath: publicBase.compliance,
      overlayPath: overlay.compliance,
      outputPath: join(dir, 'lecture-seule.sqlite'),
    });
    expect([sha256File(publicBase.compliance), sha256File(overlay.compliance)]).toEqual(before);

    const garbage = join(dir, 'refus.sqlite');
    writeFileSync(garbage, Buffer.from('rien'));
    const refused = buildMergedDatabase({
      kind: 'compliance',
      publicPath: publicBase.compliance,
      overlayPath: garbage,
      outputPath: join(dir, 'jamais.sqlite'),
    });
    expect(refused.state).toBe('refused');
    expect(readdirSync(dir).filter((f) => f.startsWith('jamais.sqlite'))).toEqual([]);
  });

  it('une surcouche en WAL refusée ne laisse aucun compagnon derrière elle (R6)', () => {
    const wal = copy(overlay.compliance);
    const db = openDb(wal);
    db.pragma('journal_mode = WAL');
    db.prepare("UPDATE overlay_meta SET value = '99' WHERE key = 'schema'").run();
    db.close();
    const result = buildMergedDatabase({
      kind: 'compliance',
      publicPath: publicBase.compliance,
      overlayPath: wal,
      outputPath: join(dir, 'wal-refus.sqlite'),
    });
    expect(result.error).toBe('overlay_schema_version');
    expect(readdirSync(dir).filter((f) => f.startsWith('wal-refus.sqlite'))).toEqual([]);
  });

  it.skipIf(process.getuid?.() === 0)(
    'un échec de copie dit sa cause, jamais « fichier absent » (R7)',
    () => {
      const locked = join(dir, 'verrouille');
      mkdirSync(locked);
      chmodSync(locked, 0o555);
      try {
        const result = buildMergedDatabase({
          kind: 'compliance',
          publicPath: publicBase.compliance,
          overlayPath: overlay.compliance,
          outputPath: join(locked, 'x.sqlite'),
        });
        expect(result.state).toBe('refused');
        expect(result.error).toBe('overlay_copy_failed:EACCES');
      } finally {
        chmodSync(locked, 0o755);
      }
    },
  );

  it('efface les fichiers fusionnés périmés, jamais celui qui est servi', () => {
    const base = join(dir, 'restricted-bic.sqlite');
    const kept = nextMergedPath(base);
    const stale = nextMergedPath(base);
    for (const f of [kept, stale, `${stale}.tmp-x`, `${kept}-journal`]) writeFileSync(f, '');
    const removed = removeStaleMerged(base, new Set([kept]));
    expect(removed.sort()).toEqual([stale, `${stale}.tmp-x`].sort());
    const left = readdirSync(dir).filter((f) => f.startsWith(mergedPrefix(base)));
    expect(left.sort()).toEqual(
      [kept, `${kept}-journal`].map((f) => f.slice(dir.length + 1)).sort(),
    );
  });

  describe('membres venus après la première surcouche (mayBeAbsent)', () => {
    const LATE = [
      'map_fi',
      'map_lu',
      'map_pl',
      'register_fi',
      ...[
        'map_tr',
        'map_ae',
        'map_ba',
        'map_ge',
        'map_kz',
        'map_md',
        'map_ee',
        'map_rs',
        'map_it',
        'map_es',
        'map_ro',
      ],
    ].sort();
    /** Une base « d'avant » : la famille complète, sans les tables des membres tardifs. */
    const withoutLateTables = (): string => {
      const older = copy(fixture.bicPath);
      const d = openDb(older);
      d.exec('DROP TABLE curated_bank_codes');
      d.exec('DROP TABLE fi_monetary_codes');
      d.close();
      return older;
    };

    it('une surcouche écrite avant eux les laisse absents : aucun refus, fusion entière', () => {
      const out = join(dir, 'restricted-bic-avant.sqlite');
      const extracted = extractOverlay({
        kind: 'bic',
        sourcePath: withoutLateTables(),
        outPath: out,
        generator: 'test',
      });
      expect([...extracted.absent].sort()).toEqual(LATE);
      const report = inspectOverlay(out, 'bic');
      expect(report.ok).toBe(true);
      expect(report.members.filter(memberRefused)).toEqual([]);
      expect(
        report.members
          .filter((m) => m.state === 'absent')
          .map((m) => m.id)
          .sort(),
      ).toEqual(LATE);
      // La base publique réelle ne porte pas ces tables : la fusion n'en crée aucune.
      const pub = copy(publicBase.bic);
      const d = openDb(pub);
      d.exec('DROP TABLE curated_bank_codes');
      d.exec('DROP TABLE fi_monetary_codes');
      d.close();
      const merged = buildMergedDatabase({
        kind: 'bic',
        publicPath: pub,
        overlayPath: out,
        outputPath: join(dir, 'fusion-avant.sqlite'),
      });
      expect(merged.state).toBe('applied');
      const served = openDb(merged.path!, true);
      const tables = (
        served.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{
          name: string;
        }>
      ).map((r) => r.name);
      served.close();
      expect(tables).not.toContain('curated_bank_codes');
      expect(tables).not.toContain('fi_monetary_codes');
      // Le manifeste ne liste pas un membre absent ; une release qui perdrait un
      // membre porté par la précédente est refusée.
      const entry = manifestEntryFor({ kind: 'bic', path: out, publicCommit: null });
      for (const id of LATE) expect(entry.members[id], id).toBeUndefined();
      const full = manifestEntryFor({ kind: 'bic', path: overlay.bic, publicCommit: null });
      for (const id of LATE) expect(full.members[id], id).toBeGreaterThan(0);
      const at = '2026-09-25T00:00:00.000Z';
      const manifest = (file: typeof entry) => ({
        format: 1 as const,
        generated_at: at,
        public_commit: null,
        files: { bic: file },
      });
      expect([...compareManifests(manifest(full), manifest(entry))].sort()).toEqual(
        LATE.map((id) => `lost_member:bic:${id}`).sort(),
      );
      expect(compareManifests(manifest(entry), manifest(full))).toEqual([]);
    });

    it('le tirage accepte une release écrite avant eux, et refuse un manifeste qui les annoncerait', async () => {
      const { pulledFileProblem } = await import('./restricted-overlay-pull.js');
      const out = join(dir, 'restricted-bic-avant-tirage.sqlite');
      extractOverlay({
        kind: 'bic',
        sourcePath: withoutLateTables(),
        outPath: out,
        generator: 'test',
      });
      const inspection = inspectOverlay(out, 'bic');
      const entry = manifestEntryFor({ kind: 'bic', path: out, publicCommit: null });
      expect(pulledFileProblem('bic', inspection, entry)).toBeNull();
      const lying = { ...entry, members: { ...entry.members, map_pl: 10 } };
      expect(pulledFileProblem('bic', inspection, lying)).toBe('manifest_mismatch:bic:map_pl');
      // Mais jamais quand la base sert déjà ces membres : le fichier les perdrait,
      // et serait servi au redémarrage suivant (relecture de la PR 267, défaut 1).
      expect(pulledFileProblem('bic', inspection, entry, new Set(['eba_step2', 'map_pl']))).toBe(
        'members_lost:bic:map_pl',
      );
      expect(pulledFileProblem('bic', inspection, entry, new Set(LATE))).toBe(
        'members_lost:bic:map_pl,map_fi,map_lu,register_fi,map_tr,map_ae,map_ba,map_ge,map_kz,map_md,map_ee,map_rs,map_it,map_es,map_ro',
      );
    });

    it('un membre toujours dû ne peut jamais être déclaré absent', () => {
      expect(() =>
        extractOverlay({
          kind: 'bic',
          sourcePath: fixture.bicPath,
          outPath: join(dir, 'restricted-bic-pra-absente.sqlite'),
          generator: 'test',
          absentMembers: ['pra'],
        }),
      ).toThrow(/toujours dû/);
    });

    it('des lignes d’un membre tardif sans son compte font refuser ce membre', () => {
      const forged = copy(overlay.bic);
      const d = openDb(forged);
      d.prepare("DELETE FROM overlay_members WHERE member = 'map_pl'").run();
      d.close();
      const report = inspectOverlay(forged, 'bic');
      const pl = report.members.find((m) => m.id === 'map_pl')!;
      expect(pl.state).toBe('refused');
      expect(pl.reason).toBe('not_recorded');
    });
  });
});
