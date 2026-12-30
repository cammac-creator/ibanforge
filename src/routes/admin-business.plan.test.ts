/**
 * Les comptes de /admin/business-summary doivent entrer par la date : par l'index de
 * la colonne regroupée, SQLite relit TOUT le journal, et le processus, qui est seul,
 * fait attendre les autres appels pendant ce temps.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  process.env.STATS_DB_PATH = `${process.env.TMPDIR ?? '/tmp'}/ibf-business-plan-${process.pid}-${Date.now()}.sqlite`;
});

import { getStatsDB } from '../lib/db.js';
import { CLIENT_CALLS_SQL, MONTHLY_CALLS_SQL, PATH_COUNTS_SQL } from './admin-business.js';

const plan = (sql: string, arg: string): string =>
  (getStatsDB().prepare(`EXPLAIN QUERY PLAN ${sql}`).all(arg) as Array<{ detail: string }>)
    .map((r) => r.detail)
    .join(' ; ');

/** La requête d'avant : sans le `+` qui écarte l'index de la colonne regroupée. */
const before = (sql: string): string => sql.replaceAll('+', '');

beforeAll(() => {
  const insert = getStatsDB().prepare(
    `INSERT INTO request_log (method, path, status, response_ms, created_at, key_prefix)
     VALUES ('GET', ?, 200, 5, datetime('now', ?), ?)`,
  );
  for (let i = 0; i < 600; i++) {
    insert.run(
      `/v1/chemin-${i % 7}`,
      `-${i % 200} days`,
      i % 3 === 0 ? null : `ifk_0000000${i % 5}`,
    );
  }
});

describe('les plans des comptes de business-summary', () => {
  it.each([
    ['par chemin', PATH_COUNTS_SQL],
    ['par clé', CLIENT_CALLS_SQL],
  ])('le compte %s lit la seule fenêtre de dates', (_name, sql) => {
    expect(plan(sql, '-7 days')).toContain(
      'SEARCH request_log USING INDEX idx_request_log_date (created_at>?)',
    );
  });

  it('le compte par mois se lit sur l’index (clé, date), sans toucher la table', () => {
    expect(plan(MONTHLY_CALLS_SQL, '2026-01-01')).toContain(
      'USING COVERING INDEX idx_request_log_key_date',
    );
  });

  it.each([
    ['par chemin', PATH_COUNTS_SQL],
    ['par clé', CLIENT_CALLS_SQL],
  ])('le compte %s rend les mêmes lignes qu’avant', (_name, sql) => {
    const db = getStatsDB();
    const rows = db.prepare(sql).all('-7 days');
    expect(rows.length).toBeGreaterThan(0);
    expect(rows).toEqual(db.prepare(before(sql)).all('-7 days'));
  });
});
