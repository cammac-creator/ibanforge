import { Hono, type Context } from 'hono';
import { isStatsAuthorized } from '../lib/admin-auth.js';
import {
  getStats,
  getStatsHistory,
  getStatsPulse,
  getHourlyStats,
  getErrorStats,
  getPatternStats,
  getStatusByPath,
  getBusinessFunnel,
  getSourceStats,
  getRejectionStats,
  getCohortFootprint,
  getTrafficTrend,
  getMcpToolStats,
  getMcpSourceFamilies,
} from '../lib/stats.js';
import { historyLookback, prepareRequestDays } from '../lib/request-days.js';
import { getEvents } from '../lib/events.js';
import { getAnswerSources, type AnswerSourcesReport } from '../lib/answer-sources.js';
import { getEntryCount } from '../lib/bic-lookup.js';
import { getPaymentAttempts } from '../lib/payment-attempts.js';

const stats = new Hono();

/**
 * The 500 of a /stats/* route, and its line in the journal (ARCH-09#1, audit of
 * 10/11/2026).
 *
 * These routes used to catch and answer `stats_unavailable` without a word:
 * when the statistics broke, Railway had no line to show and the dashboard went
 * blank with no cause anywhere. The answer is unchanged; the cause is logged,
 * with the route, never a request value (these routes take a window and a
 * bearer, nothing else).
 */
function statsUnavailable(c: Context, route: string, err: unknown): Response {
  console.error(`[stats] ${route} failed:`, err instanceof Error ? err.message : String(err));
  return c.json({ error: 'stats_unavailable' }, 500);
}

/**
 * Stats endpoints are protected by a bearer token (STATS_TOKEN env var).
 * The frontend dashboard passes this token when fetching stats.
 * If STATS_TOKEN is not set, stats are disabled (returns 403).
 *
 * Constant-time compare: a plain `===` short-circuits on the first differing
 * byte and leaks the token's length. This file was the only one of the four
 * STATS_TOKEN guards using `===` (admin-business/-scanners/-revenue already
 * used timingSafeEqual), and /stats is exempt from the rate limiter, so it
 * was the softest of the group. Mirror the others.
 *
 * The check itself lives in src/lib/admin-auth.ts since 10/11/2026 (audit
 * ARCH-02), so the rate limiter no longer imports this route file. Re-exported
 * here for the callers that still import it from this module.
 */
export { isStatsAuthorized };

function checkAuth(authHeader: string | undefined): boolean {
  return isStatsAuthorized(authHeader);
}

/**
 * 🚨 The window ceiling, and why it is a refusal rather than a clamp.
 *
 * Audit 2026-09-01, findings PERF-01 and PERF-06: these aggregates run on a
 * SYNCHRONOUS SQLite handle in a single-instance process, so their cost is paid
 * by every client at once. On a 1 000 000-row projection of the 12-month
 * retention, /stats/status-by-path over 90 days measured 2 895 ms of frozen
 * event loop. 90 days is what the dashboard actually offers (7 / 30 / 90);
 * anything past it was never a feature, only an unbounded scan waiting to be
 * typed into a URL bar.
 */
const MAX_PERIOD_DAYS = 90;

/**
 * 🚨 PERF-13: `?days=` used to be ignored in silence.
 *
 * Every route here read `period` only, so `/stats/history?days=90` answered a
 * confident 200 computed over the 7-day default. The auditor measured the
 * endpoint's own cost through that trap and got a number 6× too low before
 * noticing. A measurement tool that silently substitutes a different question
 * is worse than one that refuses to answer.
 *
 * So: `days` is now an accepted alias, and any OTHER query parameter is a 400.
 * A typo is a stated error, never a default served as if it were the answer.
 * `/stats/rejections` spells its window `days` for historical reasons; both
 * names work everywhere now, which is what makes that inconsistency harmless.
 *
 * Deliberately NOT covered: an unparseable value of a KNOWN parameter
 * (`?period=abc`) keeps falling back to the route's default. That behaviour is
 * older than this endpoint family and is asserted by tests dating from before
 * the audit; the trap being closed here is the parameter that is not read at
 * all, not the value that cannot be parsed.
 */
const WINDOW_PARAMS = new Set(['period', 'days']);

type WindowRead = { ok: true; days: number } | { ok: false; error: string; message: string };

function readWindow(
  query: Record<string, string>,
  fallback: number,
  max: number = MAX_PERIOD_DAYS,
): WindowRead {
  const unknown = Object.keys(query).filter((k) => !WINDOW_PARAMS.has(k));
  if (unknown.length > 0) {
    return {
      ok: false,
      error: 'unknown_parameter',
      message: `Unknown query parameter(s): ${unknown.join(', ')}. This endpoint accepts only 'period' (alias: 'days'), a window in days between 1 and ${max}.`,
    };
  }

  const raw = query.period ?? query.days;
  if (raw === undefined) return { ok: true, days: fallback };

  const parsed = parseInt(raw, 10);
  if (isNaN(parsed)) return { ok: true, days: fallback };
  if (parsed > max) {
    return {
      ok: false,
      error: 'period_too_long',
      message: `The window is capped at ${max} days (asked for ${parsed}). Longer windows scan the whole request log and block every other caller while they run.`,
    };
  }
  return { ok: true, days: Math.max(1, parsed) };
}

/**
 * For the two routes that have NO window: they aggregate all of history by
 * design, so `?period=30` on them is the PERF-13 trap in its purest form — a
 * caller believing they scoped a figure that was never scoped. Refuse instead.
 */
function rejectAnyQuery(query: Record<string, string>): { error: string; message: string } | null {
  const keys = Object.keys(query);
  if (keys.length === 0) return null;
  return {
    error: 'unknown_parameter',
    message: `Unknown query parameter(s): ${keys.join(', ')}. This endpoint takes no parameters and always reports all of history.`,
  };
}

/**
 * The window of `answer_sources` on `GET /stats`: the last 30 UTC days, today
 * included. That route takes no parameter, so the window is fixed and stated
 * in the payload (`period_days`, `since`).
 */
export const ANSWER_SOURCES_WINDOW_DAYS = 30;

/**
 * Where the banks named by validations came from, by country (Privacy Policy
 * 1.13, src/lib/answer-sources.ts). Null, with its cause in the log, when the
 * table cannot be read: the rest of the overview does not depend on it and
 * must not go blank with it.
 */
function answerSourcesOrNull(): AnswerSourcesReport | null {
  try {
    return getAnswerSources(ANSWER_SOURCES_WINDOW_DAYS);
  } catch (err) {
    console.error(
      '[stats] answer_sources failed:',
      err instanceof Error ? err.message : String(err),
    );
    return null;
  }
}

stats.get('/stats', async (c) => {
  if (!checkAuth(c.req.header('Authorization'))) {
    return c.json({ error: 'unauthorized', message: 'Stats require authentication.' }, 403);
  }

  try {
    const rejected = rejectAnyQuery(c.req.query());
    if (rejected) return c.json({ error: rejected.error, message: rejected.message }, 400);
    // Les jours clos manquants, un par tour de boucle, avant la lecture.
    await prepareRequestDays();
    const overview = getStats();
    const bicEntries = getEntryCount();
    return c.json({
      ...overview,
      bic_database_entries: bicEntries,
      answer_sources: answerSourcesOrNull(),
    });
  } catch (err) {
    return statsUnavailable(c, '/stats', err);
  }
});

/**
 * Le pouls : dernière écriture du collecteur, requêtes du jour, opérations
 * d'aujourd'hui et d'hier. Pour les écrans qui n'ont besoin que de cela : la vue
 * « growth » du tableau de bord lisait `/stats` et `/stats/history` entiers
 * (plus d'une seconde de calcul sur tout l'historique) pour ces quelques champs.
 */
stats.get('/stats/pulse', (c) => {
  if (!checkAuth(c.req.header('Authorization'))) {
    return c.json({ error: 'unauthorized', message: 'Stats require authentication.' }, 403);
  }

  try {
    const keys = Object.keys(c.req.query());
    if (keys.length > 0) {
      return c.json(
        {
          error: 'unknown_parameter',
          message: `Unknown query parameter(s): ${keys.join(', ')}. This endpoint takes no parameters.`,
        },
        400,
      );
    }
    return c.json(getStatsPulse());
  } catch (err) {
    return statsUnavailable(c, '/stats/pulse', err);
  }
});

/** La vue Revenus n’a pas besoin des agrégats de trafic ni des latences. */
stats.get('/stats/payment-attempts', (c) => {
  c.header('Cache-Control', 'private, no-store');
  if (!checkAuth(c.req.header('Authorization'))) {
    return c.json({ error: 'unauthorized', message: 'Stats require authentication.' }, 403);
  }
  if (Object.keys(c.req.query()).length > 0) {
    return c.json(
      { error: 'unknown_parameter', message: 'This endpoint takes no parameters.' },
      400,
    );
  }
  try {
    return c.json(getPaymentAttempts());
  } catch (err) {
    return statsUnavailable(c, '/stats/payment-attempts', err);
  }
});

stats.get('/stats/history', async (c) => {
  if (!checkAuth(c.req.header('Authorization'))) {
    return c.json({ error: 'unauthorized', message: 'Stats require authentication.' }, 403);
  }

  try {
    const window = readWindow(c.req.query(), 7);
    if (!window.ok) return c.json({ error: window.error, message: window.message }, 400);
    const days = window.days;
    await prepareRequestDays(historyLookback(days));
    const history = getStatsHistory(days);
    return c.json(history);
  } catch (err) {
    return statsUnavailable(c, '/stats/history', err);
  }
});

stats.get('/stats/hourly', (c) => {
  if (!checkAuth(c.req.header('Authorization'))) {
    return c.json({ error: 'unauthorized', message: 'Stats require authentication.' }, 403);
  }

  c.header('Cache-Control', 'private, no-store');
  try {
    const window = readWindow(c.req.query(), 7);
    if (!window.ok) return c.json({ error: window.error, message: window.message }, 400);
    const days = window.days;
    return c.json(getHourlyStats(days));
  } catch (err) {
    return statsUnavailable(c, '/stats/hourly', err);
  }
});

stats.get('/stats/errors', (c) => {
  if (!checkAuth(c.req.header('Authorization'))) {
    return c.json({ error: 'unauthorized', message: 'Stats require authentication.' }, 403);
  }

  try {
    const window = readWindow(c.req.query(), 30);
    if (!window.ok) return c.json({ error: window.error, message: window.message }, 400);
    const days = window.days;
    return c.json(getErrorStats(days));
  } catch (err) {
    return statsUnavailable(c, '/stats/errors', err);
  }
});

/**
 * Pourquoi un endpoint à part : un rejet de format n'est jamais une opération
 * (la requête n'atteint pas le service), il vit dans une voie séparée de la
 * table `operations` que toutes les autres agrégations excluent. C'est la
 * lecture qui décidera de la phase 2 — si le volume est surtout
 * `placeholder_literal`, le problème est dans la spec OpenAPI, pas dans la
 * tolérance des gardes.
 *
 * Le paramètre est `days` (et non `period` comme les routes voisines) : c'est
 * celui que lit la procédure de dépouillement de la phase 2. Depuis le
 * correctif PERF-13 (01/09/2026) les deux noms marchent partout, donc cette
 * divergence historique ne piège plus personne.
 *
 * ⚠️ Les catégories n'ont pas toutes le même dénominateur. Toutes sont
 * comptées par la garde de format, AVANT les middlewares clé d'API et x402
 * — sauf `invalid_bic_shape`, seule à être enregistrée par la route, donc
 * APRÈS eux : elle ne voit que les requêtes qui ont payé ou présenté une clé.
 * Son compte est tiré d'une population plus petite que les autres et n'est pas
 * directement comparable — un petit chiffre ne veut PAS dire « la forme de
 * l'identifiant n'est pas un problème ».
 */
stats.get('/stats/rejections', (c) => {
  if (!checkAuth(c.req.header('Authorization'))) {
    return c.json({ error: 'unauthorized', message: 'Stats require authentication.' }, 403);
  }

  try {
    const window = readWindow(c.req.query(), 30);
    if (!window.ok) return c.json({ error: window.error, message: window.message }, 400);
    const days = window.days;
    return c.json({ period_days: days, rows: getRejectionStats(days) });
  } catch (err) {
    return statsUnavailable(c, '/stats/rejections', err);
  }
});

stats.get('/stats/business-funnel', (c) => {
  if (!checkAuth(c.req.header('Authorization'))) {
    return c.json({ error: 'unauthorized', message: 'Stats require authentication.' }, 403);
  }

  try {
    const window = readWindow(c.req.query(), 30);
    if (!window.ok) return c.json({ error: window.error, message: window.message }, 400);
    const days = window.days;
    return c.json({ period_days: days, rows: getBusinessFunnel(days) });
  } catch (err) {
    return statsUnavailable(c, '/stats/business-funnel', err);
  }
});

/**
 * Study view of the regrouped signup cohorts: what the two known bursts did to
 * every indicator, read from the rows the business views exclude. Off the public
 * page on purpose — surfaced only in the dashboard's discreet case-study panel.
 */
stats.get('/stats/cohort-footprint', (c) => {
  if (!checkAuth(c.req.header('Authorization'))) {
    return c.json({ error: 'unauthorized', message: 'Stats require authentication.' }, 403);
  }
  try {
    const rejected = rejectAnyQuery(c.req.query());
    if (rejected) return c.json({ error: rejected.error, message: rejected.message }, 400);
    return c.json(getCohortFootprint());
  } catch (err) {
    return statsUnavailable(c, '/stats/cohort-footprint', err);
  }
});

stats.get('/stats/status-by-path', (c) => {
  if (!checkAuth(c.req.header('Authorization'))) {
    return c.json({ error: 'unauthorized', message: 'Stats require authentication.' }, 403);
  }

  try {
    const window = readWindow(c.req.query(), 30);
    if (!window.ok) return c.json({ error: window.error, message: window.message }, 400);
    const days = window.days;
    return c.json({ period_days: days, rows: getStatusByPath(days) });
  } catch (err) {
    return statsUnavailable(c, '/stats/status-by-path', err);
  }
});

stats.get('/stats/patterns', (c) => {
  if (!checkAuth(c.req.header('Authorization'))) {
    return c.json({ error: 'unauthorized', message: 'Stats require authentication.' }, 403);
  }

  try {
    const window = readWindow(c.req.query(), 30);
    if (!window.ok) return c.json({ error: window.error, message: window.message }, 400);
    const days = window.days;
    return c.json(getPatternStats(days));
  } catch (err) {
    return statsUnavailable(c, '/stats/patterns', err);
  }
});

// Chart annotations: deploys recorded at boot plus manual notes posted via
// /v1/admin/events. Same bearer as the other /stats/* routes — the dashboard
// fetches them alongside the history they annotate.
//
// ⚠️ NARROWED from 365 days to 90 on 01/09/2026, and NOT for the reason the
// other routes were: this one reads the small `events` table, not
// `request_log`, and it was measured at 11 ms — it has none of the cost that
// justifies the ceiling elsewhere. The cap is here so the whole /stats/* family
// answers `period` the same way; annotations past 90 days would in any case be
// drawn outside a history chart that stops at 90. One line to undo
// (`readWindow(c.req.query(), 90, 365)`) if that uniformity is not worth the
// capability.
stats.get('/stats/events', (c) => {
  if (!checkAuth(c.req.header('Authorization'))) {
    return c.json({ error: 'unauthorized', message: 'Stats require authentication.' }, 403);
  }
  try {
    const window = readWindow(c.req.query(), 90, 90);
    if (!window.ok) return c.json({ error: window.error, message: window.message }, 400);
    const days = window.days;
    return c.json({ period_days: days, events: getEvents(days) });
  } catch (err) {
    return statsUnavailable(c, '/stats/events', err);
  }
});

/**
 * Ce que les agents demandent, outil par outil.
 *
 * Lit `request_log.tool_name`, jamais le chemin : le chemin reste
 * `/mcp:tools-call` pour tous les outils, exprès, pour que les compteurs
 * existants continuent de le reconnaître.
 */
stats.get('/stats/mcp-tools', (c) => {
  if (!checkAuth(c.req.header('Authorization'))) {
    return c.json({ error: 'unauthorized', message: 'Stats require authentication.' }, 403);
  }
  try {
    const window = readWindow(c.req.query(), 30);
    if (!window.ok) return c.json({ error: window.error, message: window.message }, 400);
    return c.json(getMcpToolStats(window.days));
  } catch (err) {
    return statsUnavailable(c, '/stats/mcp-tools', err);
  }
});

/**
 * Les sources du transport MCP, par famille d'adresses : les plages de sortie
 * publiées par Anthropic, et les autres.
 *
 * Lecture seule, après coup : l'empreinte de chaque adresse publiée est
 * comparée à `request_log.ip_hash`, rien ne change sur le chemin des requêtes.
 * La réponse ne porte que des comptes et des parts, jamais une empreinte ni
 * une adresse (src/routes/stats.mcp-sources.test.ts).
 */
stats.get('/stats/mcp-sources', (c) => {
  if (!checkAuth(c.req.header('Authorization'))) {
    return c.json({ error: 'unauthorized', message: 'Stats require authentication.' }, 403);
  }
  try {
    const window = readWindow(c.req.query(), 30);
    if (!window.ok) return c.json({ error: window.error, message: window.message }, 400);
    return c.json(getMcpSourceFamilies(window.days));
  } catch (err) {
    return statsUnavailable(c, '/stats/mcp-sources', err);
  }
});

stats.get('/stats/sources', (c) => {
  if (!checkAuth(c.req.header('Authorization'))) {
    return c.json({ error: 'unauthorized', message: 'Stats require authentication.' }, 403);
  }
  try {
    const window = readWindow(c.req.query(), 30);
    if (!window.ok) return c.json({ error: window.error, message: window.message }, 400);
    const days = window.days;
    return c.json(getSourceStats(days));
  } catch (err) {
    return statsUnavailable(c, '/stats/sources', err);
  }
});

/**
 * Daily traffic split by caller nature, with the status series that qualify it.
 *
 * ⚠️ `days[].not_found`, `.paywall` and `.server_error` cut ACROSS the six
 * natures; only the natures add up to `total`. That is not a detail of the
 * payload but the point of the endpoint: `browser` read alone is misleading,
 * because a vulnerability scanner declares a Chrome user agent and is stored
 * as `web`. Its 404 series is what tells it apart from a human — so any view
 * fed by this route must render not_found beside the natures.
 */
stats.get('/stats/traffic-trend', (c) => {
  if (!checkAuth(c.req.header('Authorization'))) {
    return c.json({ error: 'unauthorized', message: 'Stats require authentication.' }, 403);
  }

  try {
    // 180 here, twice the ceiling of the other windows: the overview compares
    // each window with the one before it (30 days against the 30 before), and
    // a 90-day window needs 180 days of history to say « contre la période
    // précédente ». Still bounded; the per-day query is the same cost per day.
    const window = readWindow(c.req.query(), 30, 180);
    if (!window.ok) return c.json({ error: window.error, message: window.message }, 400);
    const days = window.days;
    return c.json({ period_days: days, days: getTrafficTrend(days) });
  } catch (err) {
    return statsUnavailable(c, '/stats/traffic-trend', err);
  }
});

export { stats };
