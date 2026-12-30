import { getStatsDB } from './db.js';

/**
 * What visitors do on the landing page, counted, never identified.
 *
 * Audit of 2026-09-05 (n° 32): the page carried six calls to action and no
 * measurement, so the question "which door do people take" had no answer.
 * The browser sends one line per click on a tagged element and two for the
 * film (first pin, last station). A line holds an event name, a page path,
 * a locale, the referring host and a width class: nothing that names a
 * person, no cookie, no identifier, and rows older than ninety days are
 * pruned as new ones arrive. The privacy page promises self-deleting
 * telemetry; this table keeps the promise structurally.
 */
export interface WebEvent {
  name: string;
  page: string;
  locale: string;
  referrer: string | null;
  viewport: string | null;
}

/**
 * A name is a door family and a slug: `cta:try`, `nav:key`, `film:end`.
 * Restricted on 2026-09-06: the first day of measurement was mostly our own
 * deployment checks posting `probe:*` lines. The page owns the vocabulary
 * (`data-evt` attributes and the two film marks); the API refuses the rest.
 */
const NAME = /^(nav|cta|film):[a-z0-9][a-z0-9-]{0,31}$/;
// A page TEMPLATE of the site (`/blz/:code`, or `autre` for an unknown page; the beacon files its
// path through frontend/lib/page-template.ts since 20.11.2026), or a raw pathname as an older
// cached beacon still sends it.
const PAGE = /^(\/[A-Za-z0-9._~\-/%:]{0,119}|autre)$/;
const HOST = /^[a-z0-9][a-z0-9.-]{0,79}$/;
const LOCALES = new Set(['en', 'fr', 'de']);
const VIEWPORTS = new Set(['phone', 'tablet', 'desktop']);
export const RETENTION_DAYS = 90;

let ready = false;
function ensureTable() {
  if (ready) return;
  getStatsDB().exec(`
    CREATE TABLE IF NOT EXISTS web_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      name TEXT NOT NULL,
      page TEXT NOT NULL,
      locale TEXT NOT NULL,
      referrer TEXT,
      viewport TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_web_events_created ON web_events(created_at);
    CREATE INDEX IF NOT EXISTS idx_web_events_name ON web_events(name, created_at);
  `);
  ready = true;
}

/** The browser's payload, validated field by field; anything else is null or refused. */
export function parseWebEvent(raw: unknown): WebEvent | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const text = (k: string) => (typeof o[k] === 'string' ? (o[k] as string).trim() : '');
  const name = text('name');
  const page = text('page');
  const locale = text('locale');
  if (!NAME.test(name) || !PAGE.test(page) || !LOCALES.has(locale)) return null;
  const referrer = text('referrer').toLowerCase();
  const viewport = text('viewport');
  return {
    name,
    page,
    locale,
    referrer: HOST.test(referrer) ? referrer : null,
    viewport: VIEWPORTS.has(viewport) ? viewport : null,
  };
}

/**
 * The events the SERVER writes, which no browser may claim.
 *
 * `api:trial` = a developer called POST /v1/iban/validate with no key and was
 * served on the keyless trial; it is written once per address per day, so a
 * row is an address-day and not a call. `api:trial-exhausted` = a source (IPv6
 * per /64) used up the week's allowance; since the trial is counted by the
 * ISO week (24/09/2026) it is written once per source and per WEEK, on the call
 * that crosses the ceiling. Both by src/middleware/anonymous-trial.ts.
 *
 * 🚨 They are deliberately NOT in the `NAME` alternation above. That regex
 * guards the PUBLIC `POST /v1/web/events`, and it was narrowed on 2026-09-06
 * precisely because anything spellable there is spellable by anyone: adding
 * `api` to it would let a stranger post `api:trial` in a loop and invent the
 * conversion figure this whole feature exists to measure. The vocabulary is
 * split instead — the page owns `nav|cta|film`, the server owns `api:`, and
 * neither can write the other's.
 *
 * Both land in the same table, so `webEventsSummary().by_name` sees them with
 * no extra query. The page is a sentinel, not a URL: nobody navigated anywhere.
 */
export const SERVER_EVENTS = ['api:trial', 'api:trial-exhausted'] as const;
export type ServerEventName = (typeof SERVER_EVENTS)[number];

/** The `page` every server-written row carries; the dashboard filters it out of the by-page list. */
export const SERVER_EVENT_PAGE = '/api';

export function recordServerEvent(name: ServerEventName): void {
  recordWebEvent({
    name,
    page: SERVER_EVENT_PAGE,
    // Not a UI locale: an API call has no language. `en` is the one value the
    // column accepts that says "none of the three", and the card never reads
    // the locale of these rows.
    locale: 'en',
    referrer: null,
    viewport: null,
  });
}

/**
 * Les 90 jours promis (politique 1.17, §4 et §6), tenus chaque jour par src/index.ts. La
 * purge au fil des écritures ci-dessous ne suffit pas : son compteur repart de zéro à
 * chaque redémarrage.
 */
export function purgeWebEvents(): number {
  ensureTable();
  return getStatsDB()
    .prepare(`DELETE FROM web_events WHERE created_at < datetime('now', ?)`)
    .run(`-${RETENTION_DAYS} days`).changes;
}

let sinceLastPrune = 0;
export function recordWebEvent(event: WebEvent): void {
  ensureTable();
  const db = getStatsDB();
  db.prepare(
    `INSERT INTO web_events (name, page, locale, referrer, viewport) VALUES (?, ?, ?, ?, ?)`,
  ).run(event.name, event.page, event.locale, event.referrer, event.viewport);
  // every few hundred rows, let the old ones go
  if (++sinceLastPrune >= 200) {
    sinceLastPrune = 0;
    purgeWebEvents();
  }
}

/**
 * Les clics (`nav:`, `cta:`) d'un intervalle, par site référent, et la plus ancienne ligne
 * gardée. Des actions et pas des personnes : une ligne ne porte aucun identifiant, et une
 * visite sans clic n'en écrit aucune. Bornes au format de `datetime('now')`.
 */
export function clicksByReferrer(
  fromUtc: string,
  toUtc: string,
): Array<{ referrer: string; count: number }> {
  ensureTable();
  return getStatsDB()
    .prepare(
      `SELECT referrer, count(*) AS count FROM web_events
        WHERE created_at >= ? AND created_at < ? AND referrer IS NOT NULL
          AND (name LIKE 'nav:%' OR name LIKE 'cta:%')
        GROUP BY referrer`,
    )
    .all(fromUtc, toUtc) as Array<{ referrer: string; count: number }>;
}

export function oldestWebEventAt(): string | null {
  ensureTable();
  return (
    getStatsDB().prepare('SELECT min(created_at) AS t FROM web_events').get() as {
      t: string | null;
    }
  ).t;
}

export interface WebEventsSummary {
  days: number;
  since: string | null;
  total: number;
  by_name: Array<{ name: string; count: number }>;
  by_page: Array<{ page: string; locale: string; count: number }>;
  by_referrer: Array<{ referrer: string; count: number }>;
  by_day: Array<{ day: string; count: number }>;
}

/** Counts over the last `days`, for the operator's dashboard. */
export function webEventsSummary(days: number): WebEventsSummary {
  ensureTable();
  const db = getStatsDB();
  const w = `created_at >= datetime('now', ?)`;
  const arg = `-${days} days`;
  const total = (
    db.prepare(`SELECT count(*) AS n FROM web_events WHERE ${w}`).get(arg) as { n: number }
  ).n;
  const since = (
    db.prepare(`SELECT min(created_at) AS t FROM web_events WHERE ${w}`).get(arg) as {
      t: string | null;
    }
  ).t;
  return {
    days,
    since,
    total,
    by_name: db
      .prepare(
        `SELECT name, count(*) AS count FROM web_events WHERE ${w} GROUP BY name ORDER BY count DESC`,
      )
      .all(arg) as WebEventsSummary['by_name'],
    by_page: db
      .prepare(
        `SELECT page, locale, count(*) AS count FROM web_events WHERE ${w} GROUP BY page, locale ORDER BY count DESC LIMIT 40`,
      )
      .all(arg) as WebEventsSummary['by_page'],
    by_referrer: db
      .prepare(
        `SELECT referrer, count(*) AS count FROM web_events WHERE ${w} AND referrer IS NOT NULL GROUP BY referrer ORDER BY count DESC LIMIT 40`,
      )
      .all(arg) as WebEventsSummary['by_referrer'],
    by_day: db
      .prepare(
        `SELECT substr(created_at, 1, 10) AS day, count(*) AS count FROM web_events WHERE ${w} GROUP BY day ORDER BY day`,
      )
      .all(arg) as WebEventsSummary['by_day'],
  };
}
