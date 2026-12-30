/**
 * Les jours clos du journal des requêtes, comptés une fois (22.12.2026).
 *
 * SQLite est synchrone : relire des mois de `request_log` à chaque lecture de
 * statistiques fait attendre tous les autres appels. Un jour clos ne change plus,
 * sauf purge : ses nombres se rangent dans `request_log_days`, et seul le jour en
 * cours se lit en direct. Même modèle que `traffic_trend_days`.
 *
 * La table ne porte que des jours et des nombres (ni clé, ni adresse, ni agent, ni
 * chemin, ni heure). Elle se reconstruit seule si on la vide, et reste hors de la
 * sauvegarde. Toute suppression dans `request_log` doit retirer ici les jours
 * touchés (voir les purges de stats.ts et scripts/forget-customer.cjs).
 */
import type Database from 'better-sqlite3';
import { getStatsDB } from './db.js';

export interface RequestDay {
  day: string;
  total: number;
  /** Statuts sous 200. */
  s1xx: number;
  s2xx: number;
  s3xx: number;
  s4xx: number;
  s5xx: number;
  /** Requêtes servies (statut sous 400) et chronométrées : la base des percentiles. */
  served: number;
  /** Percentiles bruts ; les seuils d'échantillon s'appliquent à la lecture. */
  p50: number | null;
  p95: number | null;
  p99: number | null;
}

const COUNTS_SQL = `SELECT COUNT(*) AS total,
    COALESCE(SUM(status < 200), 0) AS s1xx,
    COALESCE(SUM(status >= 200 AND status < 300), 0) AS s2xx,
    COALESCE(SUM(status >= 300 AND status < 400), 0) AS s3xx,
    COALESCE(SUM(status >= 400 AND status < 500), 0) AS s4xx,
    COALESCE(SUM(status >= 500), 0) AS s5xx
  FROM request_log
 WHERE created_at >= @day AND created_at < date(@day, '+1 day')`;

/*
 * Only SERVED requests count. A 402 answered in two milliseconds because the
 * paywall refused it is not evidence that the service is fast, and letting
 * refusals into this figure would make the number improve every time a key farm
 * hammers the door.
 */
const LATENCY_SQL = `WITH ranked AS (
    SELECT response_ms,
           ROW_NUMBER() OVER (ORDER BY response_ms) AS rn,
           COUNT(*)     OVER () AS n
      FROM request_log
     WHERE response_ms IS NOT NULL
       AND status < 400
       AND created_at >= @day AND created_at < date(@day, '+1 day')
  )
  SELECT COALESCE(MAX(n), 0) AS served,
         MAX(CASE WHEN rn = MAX(1, CAST(n * 0.50 AS INTEGER)) THEN response_ms END) AS p50,
         MAX(CASE WHEN rn = MAX(1, CAST(n * 0.95 AS INTEGER)) THEN response_ms END) AS p95,
         MAX(CASE WHEN rn = MAX(1, CAST(n * 0.99 AS INTEGER)) THEN response_ms END) AS p99
    FROM ranked`;

function computeDay(db: Database.Database, day: string): RequestDay {
  return {
    day,
    ...(db.prepare(COUNTS_SQL).get({ day }) as Omit<
      RequestDay,
      'day' | 'served' | 'p50' | 'p95' | 'p99'
    >),
    ...(db.prepare(LATENCY_SQL).get({ day }) as Pick<RequestDay, 'served' | 'p50' | 'p95' | 'p99'>),
  };
}

function storeDay(db: Database.Database, day: string): RequestDay {
  const row = computeDay(db, day);
  db.prepare(
    `INSERT OR REPLACE INTO request_log_days
       (day, total, s1xx, s2xx, s3xx, s4xx, s5xx, served, p50, p95, p99)
     VALUES (@day, @total, @s1xx, @s2xx, @s3xx, @s4xx, @s5xx, @served, @p50, @p95, @p99)`,
  ).run(row);
  return row;
}

interface Window {
  from: string;
  today: string;
}

/**
 * La fenêtre à couvrir : `back` jours avant aujourd'hui (UTC), ou depuis la plus
 * ancienne ligne du journal sans `back`.
 */
function windowOf(db: Database.Database, back?: number): Window {
  if (back !== undefined) {
    return db
      .prepare("SELECT date('now', ?) AS \"from\", date('now') AS today")
      .get(`-${Math.max(0, Math.trunc(back))} days`) as Window;
  }
  return db
    .prepare(
      `SELECT COALESCE(date((SELECT MIN(created_at) FROM request_log)), date('now')) AS "from",
              date('now') AS today`,
    )
    .get() as Window;
}

function storedDays(db: Database.Database, { from, today }: Window): Map<string, RequestDay> {
  const rows = db
    .prepare('SELECT * FROM request_log_days WHERE day >= ? AND day < ?')
    .all(from, today) as RequestDay[];
  return new Map(rows.map((r) => [r.day, r]));
}

function firstMissing(
  stored: Map<string, RequestDay>,
  { from, today }: Window,
): string | undefined {
  for (let d = new Date(`${from}T00:00:00Z`); ; d.setUTCDate(d.getUTCDate() + 1)) {
    const day = d.toISOString().slice(0, 10);
    if (day >= today) return undefined;
    if (!stored.has(day)) return day;
  }
}

/**
 * Les jours de la fenêtre, aujourd'hui compris (lu en direct). Un jour clos qui
 * manque est calculé sur-le-champ : appeler d'abord `prepareRequestDays` pour que
 * ce ne soit jamais un long bloc.
 */
export function readRequestDays(back?: number): Map<string, RequestDay> {
  const db = getStatsDB();
  const window = windowOf(db, back);
  const days = storedDays(db, window);
  for (let day = firstMissing(days, window); day; day = firstMissing(days, window)) {
    days.set(day, storeDay(db, day));
  }
  days.set(window.today, computeDay(db, window.today));
  return days;
}

/**
 * Range les jours clos qui manquent, UN par tour de boucle : entre deux jours, les
 * appels en attente passent. Sans rien à faire, rend la main aussitôt.
 */
export async function prepareRequestDays(back?: number): Promise<void> {
  for (;;) {
    const db = getStatsDB();
    const window = windowOf(db, back);
    const day = firstMissing(storedDays(db, window), window);
    if (!day) return;
    storeDay(db, day);
    await new Promise((resolve) => setImmediate(resolve));
  }
}

/** Fenêtre de `/stats/history` : la période, plus huit semaines pour la bande attendue. */
export function historyLookback(days: number): number {
  return days + 55;
}

/** À appeler dans la transaction qui supprime des lignes du journal. */
export function forgetRequestDays(db: Database.Database, days: readonly string[]): void {
  const forget = db.prepare('DELETE FROM request_log_days WHERE day = ?');
  for (const day of days) forget.run(day);
}
