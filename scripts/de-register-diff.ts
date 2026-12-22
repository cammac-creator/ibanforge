/**
 * Le registre allemand (Bankleitzahlendatei) a-t-il changé, et RIEN D'AUTRE ?
 *
 *   npx tsx scripts/de-register-diff.ts
 *
 * Compare data/bic.sqlite et data/de-pruefziffer.json à l'état commité (HEAD).
 * Code 0 : `changed=true|false` écrit dans $GITHUB_OUTPUT. Code 1 : REFUSÉ, ne
 * rien commiter. Jumeau de scripts/ch-clearing-diff.ts, pour
 * .github/workflows/refresh-de-register.yml. DE_DIFF_BEFORE_DB,
 * DE_DIFF_BEFORE_METHODS, DE_DIFF_AFTER_DB et DE_DIFF_AFTER_METHODS remplacent
 * les fichiers comparés (essais), comme CH_DIFF_BEFORE chez le jumeau suisse.
 *
 * Ce qui peut changer : la table de_blz, des lignes AJOUTÉES à bic_entries avec
 * la source `bundesbank` (le passage mensuel seul en retire ou en corrige), et
 * la table des méthodes de clé. `updated_at` et `fetched_on` avancent à chaque
 * lecture et ne comptent pas, sinon l'API serait redéployée chaque semaine pour
 * rien.
 *
 * Deux refus propres à l'Allemagne : la table des méthodes n'a pas été relue ce
 * jour (son chargeur sort en 0 quand le téléchargement échoue), ou elle ne
 * couvre pas exactement les BLZ du registre.
 */
import Database from 'better-sqlite3';
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export interface GermanFiles {
  db: string;
  methods: string;
}

export interface GermanDiff {
  changed: boolean;
  /** Ce qui interdit le commit. Doit être vide. */
  refused: string[];
  summary: string[];
}

interface MethodTable {
  fetched_on: string;
  methods: Record<string, string>;
  [key: string]: unknown;
}

const quote = (name: string): string => `"${name.replace(/"/g, '""')}"`;

const count = (db: Database.Database, sql: string): number =>
  (db.prepare(sql).get() as { n: number }).n;

/** Lignes de `from` absentes de `other`, sur `columns`. */
const missing = (
  db: Database.Database,
  from: string,
  other: string,
  table: string,
  columns = '*',
): number =>
  count(
    db,
    `SELECT COUNT(*) AS n FROM (SELECT ${columns} FROM ${from}.${quote(table)}
       EXCEPT SELECT ${columns} FROM ${other}.${quote(table)})`,
  );

const rows = (db: Database.Database, alias: string, table: string): number =>
  count(db, `SELECT COUNT(*) AS n FROM ${alias}.${quote(table)}`);

const schema = (db: Database.Database, alias: string): string =>
  JSON.stringify(
    db
      .prepare(
        `SELECT type, name, sql FROM ${alias}.sqlite_master
           WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name`,
      )
      .all(),
  );

/** La table des méthodes sans sa date de lecture. */
const content = ({ fetched_on: _, ...rest }: MethodTable): string => JSON.stringify(rest);

export function compareGermanOnly(
  before: GermanFiles,
  after: GermanFiles,
  today = new Date().toISOString().slice(0, 10),
): GermanDiff {
  const read = (path: string): MethodTable => JSON.parse(readFileSync(path, 'utf8')) as MethodTable;
  const was = read(before.methods);
  const now = read(after.methods);
  const db = new Database(after.db, { readonly: true });
  try {
    db.prepare('ATTACH DATABASE ? AS prev').run(before.db);
    if (schema(db, 'prev') !== schema(db, 'main')) {
      return { changed: false, refused: ['the schema differs'], summary: [] };
    }
    const refused: string[] = [];
    const tables = db
      .prepare(
        "SELECT name FROM main.sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
      )
      .all() as Array<{ name: string }>;
    for (const { name } of tables) {
      if (name === 'de_blz' || name === 'bic_entries') continue;
      if (
        rows(db, 'prev', name) !== rows(db, 'main', name) ||
        missing(db, 'prev', 'main', name) + missing(db, 'main', 'prev', name) > 0
      )
        refused.push(name);
    }

    if (missing(db, 'prev', 'main', 'bic_entries') > 0)
      refused.push('bic_entries: an existing row was changed or removed');
    const added = db
      .prepare(
        `SELECT bic11, source, country_code FROM main.bic_entries
           WHERE bic11 NOT IN (SELECT bic11 FROM prev.bic_entries) ORDER BY bic11`,
      )
      .all() as Array<{ bic11: string; source: string; country_code: string }>;
    if (added.some((r) => r.source !== 'bundesbank' || r.country_code !== 'DE'))
      refused.push('bic_entries: an added row is not a German Bundesbank row');

    const columns = (
      db.prepare("SELECT name FROM main.pragma_table_info('de_blz')").all() as Array<{
        name: string;
      }>
    )
      .map((c) => c.name)
      .filter((c) => c !== 'updated_at')
      .map(quote)
      .join(', ');
    const gone = missing(db, 'prev', 'main', 'de_blz', columns);
    const fresh = missing(db, 'main', 'prev', 'de_blz', columns);

    if (now.fetched_on !== today)
      refused.push(`de-pruefziffer.json was not re-read today (fetched_on ${now.fetched_on})`);
    const codes = (db.prepare('SELECT blz FROM main.de_blz').all() as Array<{ blz: string }>).map(
      (r) => r.blz,
    );
    if (
      codes.length !== Object.keys(now.methods).length ||
      codes.some((blz) => !(blz in now.methods))
    )
      refused.push('de-pruefziffer.json does not cover exactly the BLZ of de_blz');

    const methodsChanged = content(was) !== content(now);
    const summary = [
      `de_blz: ${rows(db, 'prev', 'de_blz')} -> ${rows(db, 'main', 'de_blz')} rows, ${fresh} new or modified, ${gone} old values gone`,
      `bic_entries: ${added.length} German BIC added`,
      `check-digit methods: ${methodsChanged ? 'changed' : 'unchanged'}`,
    ];
    return {
      changed: gone + fresh + added.length > 0 || methodsChanged,
      refused,
      summary,
    };
  } finally {
    db.close();
  }
}

function main(): number {
  const tmp = mkdtempSync(join(tmpdir(), 'de-register-diff-'));
  try {
    const committed = (path: string, name: string): string => {
      const out = join(tmp, name);
      writeFileSync(
        out,
        execFileSync('git', ['show', `HEAD:${path}`], { cwd: ROOT, maxBuffer: 512 * 1024 * 1024 }),
      );
      return out;
    };
    const env = process.env;
    const diff = compareGermanOnly(
      {
        db: env.DE_DIFF_BEFORE_DB ?? committed('data/bic.sqlite', 'bic.sqlite'),
        methods:
          env.DE_DIFF_BEFORE_METHODS ?? committed('data/de-pruefziffer.json', 'methods.json'),
      },
      {
        db: env.DE_DIFF_AFTER_DB ?? join(ROOT, 'data/bic.sqlite'),
        methods: env.DE_DIFF_AFTER_METHODS ?? join(ROOT, 'data/de-pruefziffer.json'),
      },
    );
    for (const line of diff.summary) console.log(`  ${line}`);
    if (diff.refused.length > 0) {
      console.error(`REFUSED: ${diff.refused.join('; ')}. Nothing may be committed.`);
      return 1;
    }
    console.log(
      diff.changed ? 'German register changed' : 'German register unchanged: nothing to commit',
    );
    if (process.env.GITHUB_OUTPUT)
      appendFileSync(process.env.GITHUB_OUTPUT, `changed=${diff.changed}\n`);
    return 0;
  } catch (e) {
    console.error(`REFUSED: ${e instanceof Error ? e.message : String(e)}`);
    return 1;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main();
}
