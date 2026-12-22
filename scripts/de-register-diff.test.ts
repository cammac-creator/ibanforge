/**
 * Le garde de la relecture hebdomadaire du registre allemand : il laisse passer
 * les données de la Bundesbank et rien d'autre.
 */
import Database from 'better-sqlite3';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { compareGermanOnly, type GermanFiles } from './de-register-diff.js';

const TODAY = '2026-12-23';
let dir: string;
let before: GermanFiles;
let after: GermanFiles;

const table = (path: string, fetched_on: string, methods: Record<string, string>): void =>
  writeFileSync(path, JSON.stringify({ source: 'essai', fetched_on, methods }));

function edit(sql: string): void {
  const db = new Database(after.db);
  db.exec(sql);
  db.close();
}

const compare = () => compareGermanOnly(before, after, TODAY);

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'de-diff-'));
  before = { db: join(dir, 'before.sqlite'), methods: join(dir, 'before.json') };
  after = { db: join(dir, 'after.sqlite'), methods: join(dir, 'after.json') };
  const db = new Database(before.db);
  db.exec(`
    CREATE TABLE de_blz (blz TEXT PRIMARY KEY, name TEXT, bic TEXT, updated_at TEXT);
    CREATE TABLE bic_entries (bic11 TEXT UNIQUE, institution TEXT, source TEXT, country_code TEXT);
    CREATE TABLE ch_clearing (iid TEXT, name TEXT);
    INSERT INTO de_blz VALUES ('10000000', 'Bank Alpha', 'ALPHDE11XXX', '2026-12-01');
    INSERT INTO bic_entries VALUES ('ALPHDE11XXX', 'Bank Alpha', 'bundesbank', 'DE');
  `);
  db.close();
  copyFileSync(before.db, after.db);
  table(before.methods, '2026-12-01', { '10000000': '09' });
  table(after.methods, TODAY, { '10000000': '09' });
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('compareGermanOnly', () => {
  it('runs the real command: changed=… written for the workflow, a refusal exits non-zero', () => {
    const output = join(dir, 'github-output');
    writeFileSync(output, '');
    // La commande juge la date du jour : la table « relue » la porte.
    table(after.methods, new Date().toISOString().slice(0, 10), { '10000000': 'C1' });
    const run = () =>
      spawnSync('npx', ['tsx', 'scripts/de-register-diff.ts'], {
        cwd: resolve(import.meta.dirname, '..'),
        env: {
          ...process.env,
          DE_DIFF_BEFORE_DB: before.db,
          DE_DIFF_BEFORE_METHODS: before.methods,
          DE_DIFF_AFTER_DB: after.db,
          DE_DIFF_AFTER_METHODS: after.methods,
          GITHUB_OUTPUT: output,
        },
        encoding: 'utf-8',
        timeout: 110_000,
      });
    const ok = run();
    expect(ok.status, ok.error?.message ?? ok.stderr).toBe(0);
    expect(readFileSync(output, 'utf8')).toBe('changed=true\n');

    edit("INSERT INTO ch_clearing VALUES ('1', 'x')");
    const refused = run();
    expect(refused.status, refused.error?.message ?? refused.stdout).toBe(1);
    expect(refused.stderr).toContain('REFUSED: ch_clearing');
    expect(readFileSync(output, 'utf8')).toBe('changed=true\n');
  }, 240_000);

  it('ne voit aucun changement quand seules les dates de lecture avancent', () => {
    edit("UPDATE de_blz SET updated_at = '2026-12-23'");
    expect(compare()).toMatchObject({ changed: false, refused: [] });
  });

  it('voit un code neuf, son BIC et sa méthode', () => {
    edit(`INSERT INTO de_blz VALUES ('10110601', 'Bank Beta', 'BETADE11XXX', '2026-12-23');
      INSERT INTO bic_entries VALUES ('BETADE11XXX', 'Bank Beta', 'bundesbank', 'DE')`);
    table(after.methods, TODAY, { '10000000': '09', '10110601': '09' });
    expect(compare()).toMatchObject({ changed: true, refused: [] });
  });

  it('voit une méthode de clé seule', () => {
    table(after.methods, TODAY, { '10000000': 'C1' });
    expect(compare()).toMatchObject({ changed: true, refused: [] });
  });

  it.each([
    ["INSERT INTO ch_clearing VALUES ('1', 'x')", 'ch_clearing'],
    ["UPDATE bic_entries SET institution = 'Autre'", 'existing row'],
    ['DELETE FROM bic_entries', 'existing row'],
    ["INSERT INTO bic_entries VALUES ('GAMMCH22XXX', 'x', 'six_group', 'CH')", 'added row'],
    ['CREATE TABLE autre (x)', 'schema'],
  ])('refuse : %s', (sql, reason) => {
    edit(sql);
    expect(compare().refused.join(' ')).toContain(reason);
  });

  it('refuse une table des méthodes non relue, ou qui ne suit pas le registre', () => {
    table(after.methods, '2026-12-01', { '10000000': '09' });
    expect(compare().refused.join(' ')).toContain('not re-read today');
    table(after.methods, TODAY, { '20000000': '09' });
    expect(compare().refused.join(' ')).toContain('exactly the BLZ');
  });
});
