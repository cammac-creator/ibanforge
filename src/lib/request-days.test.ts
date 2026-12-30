/**
 * Les jours clos du journal rangés une fois : mêmes chiffres que la lecture directe,
 * jours retirés quand une purge leur ôte des lignes, un jour par tour de boucle.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  process.env.STATS_DB_PATH = `${process.env.TMPDIR ?? '/tmp'}/ibf-request-days-${process.pid}-${Date.now()}.sqlite`;
});

import { getStatsDB } from './db.js';
import { PAID_STATE_TABLES } from './paid-state.js';
import { historyLookback, prepareRequestDays, readRequestDays } from './request-days.js';
import { getStats, getStatsHistory, purgeTerminatedKeyTelemetry } from './stats.js';

const PFX = 'ifk_jours000';

function log(daysAgo: number, status: number, ms: number | null, key: string | null = null) {
  getStatsDB()
    .prepare(
      `INSERT INTO request_log (method, path, status, response_ms, created_at, key_prefix)
       VALUES ('GET', '/v1/demo', ?, ?, datetime('now', 'start of day', ?, '+1 second'), ?)`,
    )
    .run(status, ms, `-${daysAgo} days`, key);
}

const dayOf = (daysAgo: number): string =>
  (getStatsDB().prepare("SELECT date('now', ?) AS d").get(`-${daysAgo} days`) as { d: string }).d;

const stored = (): number =>
  (getStatsDB().prepare('SELECT COUNT(*) AS n FROM request_log_days').get() as { n: number }).n;

beforeEach(() => {
  const db = getStatsDB();
  db.exec('DELETE FROM request_log; DELETE FROM request_log_days; DELETE FROM api_keys');
  // Jour -1 : 120 requêtes servies (assez pour le p99), jour -2 : 30 (pas de p99),
  // jour -3 : 5 (aucun percentile), jour -4 : rien, puis des statuts de toute sorte.
  for (let i = 1; i <= 120; i++) log(1, 200, i);
  for (let i = 1; i <= 30; i++) log(2, 200, i * 2);
  for (let i = 1; i <= 5; i++) log(3, 200, i);
  log(1, 101, 1);
  log(1, 301, null);
  log(1, 404, 2);
  log(1, 503, 9);
  log(0, 200, 7);
  log(5, 200, 3, PFX);
});

describe('request_log_days', () => {
  it('rend pour chaque jour les nombres lus directement dans le journal', () => {
    const history = getStatsHistory(7);
    expect(history.map((d) => d.date)).toEqual([5, 3, 2, 1, 0].map(dayOf));
    const yesterday = history.find((d) => d.date === dayOf(1));
    expect(yesterday).toMatchObject({
      total_requests: 124,
      s2xx: 120,
      s3xx: 1,
      s4xx: 1,
      s5xx: 1,
    });
    // Servies et chronométrées, statut sous 400 : 1 à 120, plus le 101 à 1 ms.
    expect(yesterday).toMatchObject({ p50_ms: 59, p95_ms: 113, p99_ms: 118 });
    expect(history.find((d) => d.date === dayOf(2))).toMatchObject({ p50_ms: 30, p99_ms: null });
    expect(history.find((d) => d.date === dayOf(3))).toMatchObject({ p50_ms: null, p95_ms: null });
    // À froid puis depuis les jours rangés : la même réponse.
    expect(getStatsHistory(7)).toEqual(history);
  });

  it('les totaux par statut de /stats sont ceux de l’ancienne requête', () => {
    const original = getStatsDB()
      .prepare(
        "SELECT CASE WHEN status >= 200 AND status < 300 THEN '2xx' WHEN status >= 300 AND status < 400 THEN '3xx' WHEN status >= 400 AND status < 500 THEN '4xx' ELSE '5xx' END as status_group, COUNT(*) as count FROM request_log GROUP BY status_group ORDER BY status_group",
      )
      .all();
    expect(getStats().requests_by_status).toEqual(original);
    expect(getStats().requests_by_status).toEqual(original);
  });

  it('un jour clos se range une fois ; le jour en cours se lit en direct', () => {
    getStatsHistory(7);
    log(0, 200, 1);
    log(1, 200, 1);
    const history = getStatsHistory(7);
    expect(history.find((d) => d.date === dayOf(0))?.total_requests).toBe(2);
    expect(history.find((d) => d.date === dayOf(1))?.total_requests).toBe(124);
  });

  it('la purge des clés closes retire les jours qu’elle touche', () => {
    getStatsDB()
      .prepare(
        `INSERT INTO api_keys (key_hash, key_prefix, email, active, deactivated_at)
         VALUES ('h-jours', ?, 'acme@example.com', 0, datetime('now', '-40 days'))`,
      )
      .run(PFX);
    expect(getStatsHistory(7).map((d) => d.date)).toContain(dayOf(5));
    expect(purgeTerminatedKeyTelemetry(30)).toBe(1);
    expect(getStatsHistory(7).map((d) => d.date)).not.toContain(dayOf(5));
  });

  it('le remplissage rend la main entre deux jours', async () => {
    let turns = 0;
    let running = true;
    const tick = (): void => {
      turns++;
      if (running) setImmediate(tick);
    };
    setImmediate(tick);
    await prepareRequestDays(historyLookback(7));
    running = false;
    expect(stored()).toBe(historyLookback(7));
    expect(turns).toBeGreaterThanOrEqual(historyLookback(7) - 1);
    expect([...readRequestDays(historyLookback(7)).keys()]).toHaveLength(historyLookback(7) + 1);
  });

  it('la table ne porte que des jours et des nombres, hors sauvegarde', () => {
    const columns = getStatsDB().prepare('PRAGMA table_info(request_log_days)').all() as Array<{
      name: string;
    }>;
    expect(columns.map((c) => c.name)).toEqual([
      'day',
      'total',
      's1xx',
      's2xx',
      's3xx',
      's4xx',
      's5xx',
      'served',
      'p50',
      'p95',
      'p99',
    ]);
    expect(PAID_STATE_TABLES as readonly string[]).not.toContain('request_log_days');
  });
});
