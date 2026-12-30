/**
 * GET /admin/business-summary — the conversion half of the weekly report.
 *
 * Bearer STATS_TOKEN, same gate as /stats and /admin/revenue.
 *
 * The weekly market-watch runs in GitHub Actions and could only ever see
 * request counters, so it proposed more visibility every week while the thing
 * that was actually stuck was conversion. This endpoint gives it the other
 * half, computed here, inside the process that already holds the data.
 *
 * 🚨 Aggregates and masked labels only — key prefix and email domain, never an
 * address. The daily lifecycle radar was moved into this process precisely so
 * the customer ledger would stop transiting an external runner; whatever this
 * returns transits one, so it must stay at the radar's disclosure level. See
 * the header of src/lib/business-summary.ts before widening the payload.
 */
import { Hono } from 'hono';
import { timingSafeEqual } from 'node:crypto';
import { getStatsDB } from '../lib/db.js';
import { readStats } from '../lib/stats-offload.js';
import { isInternal } from '../lib/lifecycle-radar.js';
import {
  buildBusinessSummary,
  type BusinessKeyRow,
  type ClientCall,
  type PathCount,
  type TrafficTotals,
} from '../lib/business-summary.js';
import { readSubscriptionRows, subscriptionsSold } from '../lib/subscription-payments.js';
import { SALE_OUTCOMES_SQL } from '../lib/key-purchases.js';
import { FREE_TIER_MONTHLY_LIMIT } from '../lib/tiers.js';

export const adminBusiness = new Hono();

const DEFAULT_WINDOW_DAYS = 7;
const MAX_WINDOW_DAYS = 90;
const SERIES_MONTHS = 6;

function checkAuth(authHeader: string | undefined): boolean {
  const token = process.env.STATS_TOKEN;
  if (!token || !authHeader) return false;
  const expected = Buffer.from(`Bearer ${token}`);
  const got = Buffer.from(authHeader);
  return expected.length === got.length && timingSafeEqual(expected, got);
}

function monthKeys(now: Date, count: number): string[] {
  const out: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    out.push(
      new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1)).toISOString().slice(0, 7),
    );
  }
  return out;
}

/*
 * Les deux comptes par groupe sur request_log, exportés pour que l'essai lise le
 * plan de ces requêtes-là. Le `+` devant la colonne regroupée retire à SQLite
 * l'envie de prendre l'index de cette colonne, qui lui fait relire TOUT le journal
 * au lieu de la seule fenêtre demandée (même piège que getStatusByPath).
 */
export const PATH_COUNTS_SQL = `SELECT path, COUNT(*) AS count
   FROM request_log
  WHERE created_at >= datetime('now', ?)
  GROUP BY +path`;

export const CLIENT_CALLS_SQL = `SELECT key_prefix, COUNT(*) AS calls, COUNT(DISTINCT date(created_at)) AS active_days
   FROM request_log
  WHERE key_prefix IS NOT NULL AND created_at >= datetime('now', ?)
  GROUP BY +key_prefix`;

adminBusiness.get('/admin/business-summary', async (c) => {
  if (!checkAuth(c.req.header('Authorization'))) {
    return c.json(
      { error: 'unauthorized', message: 'Admin endpoints require Bearer STATS_TOKEN.' },
      403,
    );
  }

  const raw = parseInt(c.req.query('days') ?? '', 10);
  const windowDays =
    Number.isFinite(raw) && raw > 0 ? Math.min(raw, MAX_WINDOW_DAYS) : DEFAULT_WINDOW_DAYS;

  return c.json(await readStats('readBusinessSummary', windowDays));
});

/** Le résumé lui-même, calculé dans le fil de lecture (src/lib/stats-offload.ts). */
export function readBusinessSummary(windowDays: number) {
  const db = getStatsDB();
  const now = new Date();
  const month = now.toISOString().slice(0, 7);
  const months = monthKeys(now, SERIES_MONTHS);

  // Both ledgers, same reason as GET /v1/admin/keys: a credit key never writes
  // api_usage (the middleware decrements credits instead), so reading only the
  // quota table shows a paying customer who has spent thousands of units as one
  // who has never called.
  const rows = db
    .prepare(
      `SELECT k.key_hash, k.key_prefix, k.email, k.monthly_limit,
              k.credits_total, k.credits_remaining,
              k.amount_paid_minor, k.amount_paid_currency,
              -- Ce que la lignée a payé en packs, en cents USD, lu au registre
              -- (lot B1) : NULL dès qu'un de ses achats n'a pas de montant USD
              -- connu, pour que le rapport retombe alors sur la déduction et le
              -- dise, au lieu d'additionner un montant incomplet. Sans cela, une
              -- clé rechargée (cumul de 2 000) se lisait comme un pack de 2 000
              -- qui n'existe pas, ou comme son seul premier achat.
              (SELECT CASE WHEN COUNT(*) > 0
                            AND COUNT(*) = SUM(CASE WHEN kp.amount_minor IS NOT NULL
                                                     AND lower(kp.currency) = 'usd'
                                                    THEN 1 ELSE 0 END)
                           THEN SUM(kp.amount_minor) END
                 FROM key_purchases kp
                WHERE kp.lineage_hash = COALESCE(k.lineage_hash, k.key_hash)
                  AND kp.kind = 'pack' AND kp.outcome IN ${SALE_OUTCOMES_SQL}) AS lineage_pack_usd_minor,
              COALESCE(u.count, 0) AS used,
              -- One ledger per key kind, never the sum: since the credit path
              -- also writes api_usage (as an observation), adding the two
              -- counted every prepaid unit twice. Same CASE as /v1/admin/keys :
              -- le delta des crédits seulement pour une clé sans allocation
              -- propre ; une clé mixte (lot B1) se lit sur le registre mensuel.
              CASE WHEN k.credits_total IS NOT NULL
                    AND COALESCE(k.monthly_limit,
                                 CASE WHEN k.tier = 'paid' THEN 0 ELSE ${FREE_TIER_MONTHLY_LIMIT} END) <= 0
                   THEN MAX(COALESCE(k.credits_total, 0) - COALESCE(k.credits_remaining, 0), 0)
                   ELSE COALESCE(t.total, 0)
              END AS used_all_time
         FROM api_keys k
         LEFT JOIN api_usage u ON u.key_hash = k.key_hash AND u.month = ?
         LEFT JOIN (SELECT key_hash, SUM(count) AS total FROM api_usage GROUP BY key_hash) t
                ON t.key_hash = k.key_hash`,
    )
    .all(month) as Array<{
    key_hash: string;
    key_prefix: string;
    email: string;
    monthly_limit: number | null;
    credits_total: number | null;
    credits_remaining: number | null;
    amount_paid_minor: number | null;
    amount_paid_currency: string | null;
    lineage_pack_usd_minor: number | null;
    used: number;
    used_all_time: number;
  }>;

  const usage = db
    .prepare('SELECT key_hash, month, count FROM api_usage WHERE month >= ?')
    .all(months[0]) as Array<{ key_hash: string; month: string; count: number }>;
  const byHash = new Map<string, Map<string, number>>();
  for (const u of usage) {
    let m = byHash.get(u.key_hash);
    if (!m) byHash.set(u.key_hash, (m = new Map()));
    m.set(u.month, u.count);
  }

  const callRows = db
    .prepare(
      `SELECT key_prefix, substr(created_at, 1, 7) AS month, COUNT(*) AS calls
         FROM request_log
        WHERE key_prefix IS NOT NULL AND created_at >= ?
        GROUP BY 1, 2`,
    )
    .all(`${months[0]}-01`) as Array<{ key_prefix: string; month: string; calls: number }>;
  const byPrefix = new Map<string, Map<string, number>>();
  for (const r of callRows) {
    let m = byPrefix.get(r.key_prefix);
    if (!m) byPrefix.set(r.key_prefix, (m = new Map()));
    m.set(r.month, r.calls);
  }

  const keys: BusinessKeyRow[] = rows.map((r) => {
    const quota = byHash.get(r.key_hash);
    const calls = byPrefix.get(r.key_prefix);
    const source = !quota && calls ? calls : quota;
    return {
      key_prefix: r.key_prefix,
      email: r.email,
      monthly_limit: r.monthly_limit,
      credits_total: r.credits_total,
      credits_remaining: r.credits_remaining,
      // Le montant réel de la lignée quand le registre le connaît en entier.
      amount_paid_minor: r.lineage_pack_usd_minor ?? r.amount_paid_minor,
      amount_paid_currency: r.lineage_pack_usd_minor != null ? 'usd' : r.amount_paid_currency,
      used: r.used,
      used_all_time: r.used_all_time,
      series: months.map((mo) => source?.get(mo) ?? 0),
    };
  });

  const since = `-${windowDays} days`;
  const traffic = db
    .prepare(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN status = 402 THEN 1 ELSE 0 END) AS s402,
              SUM(CASE WHEN status >= 400 AND status < 500 THEN 1 ELSE 0 END) AS s4xx,
              SUM(CASE WHEN status >= 500 THEN 1 ELSE 0 END) AS s5xx
         FROM request_log
        WHERE created_at >= datetime('now', ?)`,
    )
    .get(since) as TrafficTotals;

  const paths = db.prepare(PATH_COUNTS_SQL).all(since) as PathCount[];

  // Authenticated callers only, and operator keys dropped: a weekly total is
  // meant to answer "how many customers", and our own playground would answer
  // it wrong.
  const internalPrefixes = new Set(
    rows.filter((r) => isInternal(r.email)).map((r) => r.key_prefix),
  );
  const clients = (db.prepare(CLIENT_CALLS_SQL).all(since) as ClientCall[]).filter(
    (r) => !internalPrefixes.has(r.key_prefix),
  );

  // Watchdog for the daily lifecycle radar (quota reached, pack left idle).
  // That alert already exists, but a scheduler that quietly stops firing looks
  // exactly like a week with nothing to report — so the weekly report carries
  // the radar's own last run and says when it has gone stale.
  let radarLastRun: string | null = null;
  try {
    const row = db
      .prepare("SELECT value FROM kv_state WHERE key = 'lifecycle_radar_state'")
      .get() as { value: string } | undefined;
    if (row) radarLastRun = (JSON.parse(row.value) as { last_run_at?: string }).last_run_at ?? null;
  } catch {
    // Table absent before the radar's first run, or a corrupt row: reported as
    // "never seen" rather than crashing the whole summary.
  }
  const hoursSinceRadar =
    radarLastRun != null
      ? Math.round(((Date.now() - Date.parse(radarLastRun)) / 3_600_000) * 10) / 10
      : null;

  return {
    radar: {
      last_run_at: radarLastRun,
      hours_since: hoursSinceRadar,
      // The radar runs daily; past 48 h something is wrong with the scheduler.
      stale: hoursSinceRadar == null || hoursSinceRadar > 48,
    },
    ...buildBusinessSummary({
      keys,
      traffic: {
        total: traffic.total ?? 0,
        s402: traffic.s402 ?? 0,
        s4xx: traffic.s4xx ?? 0,
        s5xx: traffic.s5xx ?? 0,
      },
      paths,
      clients,
      windowDays,
      // Même règle interne que les crédits ci-dessus : deux totaux, une population.
      subscriptions: subscriptionsSold(readSubscriptionRows(db), isInternal),
    }),
    docs:
      'Pass Bearer STATS_TOKEN. Aggregated conversion figures for the weekly report: ' +
      'credit packs sold vs consumed, subscriptions (first payment on the key, renewals ' +
      'from invoice.paid) and total_sold_usd, free-tier wall, steady unpaid users, client ' +
      'concentration, and traffic split (402 and catalog reads separated out). ' +
      'Accounts are identified by key prefix and email domain only — never an address. ' +
      'Window via ?days=N (1-90, default 7).',
  };
}
