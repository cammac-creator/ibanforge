import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  CLIENT_V2_EXTRA_KEYS,
  correspondentV2Of,
  logCountsSql,
  outlookOf,
  projectedPct,
  QUOTA_KEYS,
  signalOf,
  trendOf,
  type ClientQuota,
} from './correspondent-v2.js';
import { CARD_KEYS } from './correspondent.js';
import { closeAll, getStatsDB } from './db.js';
import { zurichCalendarStarts } from './quota-period.js';

/**
 * La fiche du correspondant, version 2 (11.12.2026). Données INVENTÉES (le
 * dépôt est public) : beta.example.net. Jamais @example.com pour un client :
 * c'est une adresse interne, que l'activation écarte.
 *
 * L'instant de lecture est FIXE (`NOW`) et chaque ligne du journal est datée en
 * dur : aucune assertion ne dépend de l'heure à laquelle la suite tourne.
 */
const PFX = 'ifk_cv2';
const PRO = 'pro@beta.example.net';
const PACK = 'pack@beta.example.net';
const ENDED = 'ended@beta.example.net';
const FRESH = 'fresh@beta.example.net';
const UNKNOWN = 'nobody@beta.example.net';
const BLOCKED = 'blocked@beta.example.net';
/** A a tourné sa clé, puis la clé active a été réétiquetée vers B, qui a payé : A ne paie pas. */
const RELABEL_A = 'relabel-a@beta.example.net';
const RELABEL_B = 'relabel-b@beta.example.net';
/** Un pack que nous avons offert : rien de payé. */
const GIFT = 'gift@beta.example.net';
/** Une clé gratuite de mars, rechargée en novembre : paie depuis novembre. */
const TOPPED = 'topped@beta.example.net';
/** Un abonnement ancré sur sa facturation (lot 2 du compte). */
const ANCHORED = 'anchored@beta.example.net';
/** Une clé d'abonnement connue par sa seule session Stripe. */
const SESSION_ONLY = 'session-only@beta.example.net';
/** Une allocation mesurée sur la vie de la clé, presque épuisée. */
const NEAR = 'near@beta.example.net';

/** Vendredi 11.12.2026, 13 h 00 à Zurich. */
const NOW = new Date('2026-12-11T12:00:00Z');

const iso = (ms: number) => new Date(ms).toISOString();

describe('zurichCalendarStarts', () => {
  it('a Friday in winter: Monday, the Monday before, the 1st, all at 00:00 Zurich', () => {
    const z = zurichCalendarStarts(NOW);
    expect(iso(z.weekStart)).toBe('2026-12-06T23:00:00.000Z');
    expect(iso(z.lastWeekStart)).toBe('2026-11-29T23:00:00.000Z');
    expect(iso(z.monthStart)).toBe('2026-11-30T23:00:00.000Z');
  });

  it('Monday 00:30 in Zurich is still Sunday in UTC: the new week has begun', () => {
    const z = zurichCalendarStarts(new Date('2026-12-06T23:30:00Z'));
    expect(iso(z.weekStart)).toBe('2026-12-06T23:00:00.000Z');
  });

  it('the Monday after the spring change: this week in summer time, the last in winter time', () => {
    const z = zurichCalendarStarts(new Date('2027-03-29T00:30:00Z'));
    expect(iso(z.weekStart)).toBe('2027-03-28T22:00:00.000Z');
    expect(iso(z.lastWeekStart)).toBe('2027-03-21T23:00:00.000Z');
    expect(iso(z.monthStart)).toBe('2027-02-28T23:00:00.000Z');
  });

  it('the Monday after the autumn change: this week in winter time, the last in summer time', () => {
    const z = zurichCalendarStarts(new Date('2026-10-26T06:00:00Z'));
    expect(iso(z.weekStart)).toBe('2026-10-25T23:00:00.000Z');
    expect(iso(z.lastWeekStart)).toBe('2026-10-18T22:00:00.000Z');
    expect(iso(z.monthStart)).toBe('2026-09-30T22:00:00.000Z');
  });
});

describe('trendOf', () => {
  it('reads the last 7 days against the 7 before', () => {
    expect(trendOf(0, 0, false)).toBeNull();
    expect(trendOf(0, 0, true)).toBe('arret');
    expect(trendOf(0, 3, true)).toBe('baisse');
    expect(trendOf(4, 0, true)).toBe('hausse');
    expect(trendOf(30, 20, true)).toBe('hausse');
    expect(trendOf(5, 2, true)).toBe('stable'); // une fois et demie, mais 3 d'écart seulement
    expect(trendOf(10, 20, true)).toBe('baisse');
    expect(trendOf(12, 20, true)).toBe('stable');
  });
});

describe('projectedPct and outlookOf', () => {
  const start = Date.parse('2026-12-01T00:00:00Z');
  const end = Date.parse('2027-01-01T00:00:00Z');
  const day = 86_400_000;

  it('projects the period average to the end of the period', () => {
    // 100 en 10 jours sur 31 : 310 projetés pour 1 000.
    expect(projectedPct(100, 1000, start, end, start + 10 * day)).toBe(31);
  });

  it('projects nothing before two whole days, without use, at the ceiling, out of the period', () => {
    expect(projectedPct(100, 1000, start, end, start + 1.9 * day)).toBeNull();
    expect(projectedPct(0, 1000, start, end, start + 10 * day)).toBeNull();
    expect(projectedPct(1000, 1000, start, end, start + 10 * day)).toBeNull();
    expect(projectedPct(100, 1000, start, end, end + day)).toBeNull();
  });

  it('caps at 999 %', () => {
    expect(projectedPct(199, 200, start, end, start + 2 * day)).toBe(999);
  });

  it('the outlook, in order', () => {
    expect(outlookOf(200, 200, null)).toBe('atteint');
    expect(outlookOf(100, 200, 120)).toBe('depassera');
    expect(outlookOf(160, 200, null)).toBe('proche');
    expect(outlookOf(20, 200, 85)).toBe('proche');
    expect(outlookOf(20, 200, 40)).toBe('loin');
  });
});

describe('signalOf', () => {
  const quota = (outlook: ClientQuota['outlook']): ClientQuota => ({
    basis: 'monthly',
    used: 0,
    limit: 200,
    used_pct: 0,
    resets_on: '2027-01-01',
    projected_pct: null,
    outlook,
  });
  const base = {
    lastCallRefused: false,
    quota: null,
    credits_remaining: 0,
    credits_total: 0,
    trend: 'stable' as const,
    subscription_ended_on: null,
    now: NOW,
  };

  it('blocked first: the last call refused, or the ceiling reached with no credit left', () => {
    expect(signalOf({ ...base, lastCallRefused: true })).toBe('bloque');
    expect(signalOf({ ...base, quota: quota('atteint') })).toBe('bloque');
  });

  it('then near the ceiling: credits take over, or less than 10 % of the credits left', () => {
    expect(
      signalOf({ ...base, quota: quota('atteint'), credits_remaining: 5, credits_total: 1000 }),
    ).toBe('plafond_proche');
    expect(signalOf({ ...base, quota: quota('depassera') })).toBe('plafond_proche');
    expect(signalOf({ ...base, credits_remaining: 99, credits_total: 1000 })).toBe(
      'plafond_proche',
    );
    expect(signalOf({ ...base, credits_remaining: 100, credits_total: 1000 })).toBe('va_bien');
  });

  it('then leaving: falling, stopped, or a subscription ended less than 60 days ago', () => {
    expect(signalOf({ ...base, trend: 'baisse' })).toBe('part');
    expect(signalOf({ ...base, trend: 'arret' })).toBe('part');
    expect(signalOf({ ...base, subscription_ended_on: '2026-11-20' })).toBe('part');
    expect(signalOf({ ...base, subscription_ended_on: '2026-09-01' })).toBe('va_bien');
  });

  it('then quiet (never called), else fine', () => {
    expect(signalOf({ ...base, trend: null })).toBe('calme');
    expect(signalOf({ ...base, trend: 'hausse' })).toBe('va_bien');
  });
});

describe('correspondentV2Of, on invented data at a fixed instant', () => {
  beforeAll(() => {
    const db = getStatsDB();
    const insKey = db.prepare(
      `INSERT INTO api_keys (key_hash, key_prefix, email, created_at, active, monthly_limit, credits_total,
                             credits_remaining, source, tier, stripe_session_id, stripe_subscription_id,
                             subscription_ended_at, no_recredit, lineage_hash, issued_by_us)
       VALUES (@hash, @hash, @email, @created, @active, @limit, @total, @left, NULL, @tier, @session, @sub,
               @ended, @noRecredit, @lineage, @gift)`,
    );
    const key = (o: Record<string, unknown>) =>
      insKey.run({
        active: 1,
        limit: null,
        total: null,
        left: null,
        tier: 'email',
        session: null,
        sub: null,
        ended: null,
        noRecredit: 0,
        lineage: null,
        gift: 0,
        ...o,
      });
    // Un abonné Pro : sa clé vivante, et la copie tournée, inactive, de la même lignée.
    key({
      hash: `${PFX}_pro`,
      email: PRO,
      created: '2026-11-02 10:00:00',
      limit: 10000,
      tier: 'paid',
      session: 'cs_test_beta',
      sub: 'sub_test_beta',
      lineage: `${PFX}_lin`,
    });
    key({
      hash: `${PFX}_old`,
      email: PRO,
      created: '2026-09-01 10:00:00',
      active: 0,
      lineage: `${PFX}_lin`,
    });
    db.prepare(
      `INSERT INTO key_purchases (payment_ref, rail, kind, outcome, lineage_hash, key_hash, key_prefix,
                                  stripe_subscription_id, created_at)
       VALUES (?, 'card', 'subscription', 'minted', ?, ?, ?, 'sub_test_beta', '2026-10-31 10:00:00')`,
    ).run(`stripe:${PFX}_cs`, `${PFX}_lin`, `${PFX}_pro`, `${PFX}_pro`);
    // Un pack presque épuisé.
    key({
      hash: `${PFX}_pack`,
      email: PACK,
      created: '2026-11-15 09:00:00',
      limit: 0,
      total: 5000,
      left: 300,
      tier: 'paid',
    });
    // Un abonnement terminé le 20.11, rendu à une allocation gratuite mesurée sur sa vie.
    key({
      hash: `${PFX}_end`,
      email: ENDED,
      created: '2026-09-01 08:00:00',
      limit: 200,
      session: 'cs_test_ended',
      sub: 'sub_test_ended',
      ended: '2026-11-20 08:00:00',
      noRecredit: 1,
    });
    // Un inscrit qui n'a jamais appelé.
    key({ hash: `${PFX}_new`, email: FRESH, created: '2026-12-10 08:00:00', limit: 200 });

    // Un refus en dernier : bloqué.
    key({ hash: `${PFX}_blk`, email: BLOCKED, created: '2026-11-01 08:00:00', limit: 200 });
    // La lignée partagée après réétiquetage, et l'achat fait sur la clé de B.
    key({
      hash: `${PFX}_ra`,
      email: RELABEL_A,
      created: '2026-10-01 08:00:00',
      active: 0,
      limit: 200,
      lineage: `${PFX}_shared`,
    });
    key({
      hash: `${PFX}_rb`,
      email: RELABEL_B,
      created: '2026-10-05 08:00:00',
      limit: 200,
      total: 1000,
      left: 900,
      lineage: `${PFX}_shared`,
    });
    const insPurchase = db.prepare(
      `INSERT INTO key_purchases (payment_ref, rail, kind, outcome, lineage_hash, key_hash, key_prefix,
                                  created_at, issued_by_us)
       VALUES (?, 'card', 'pack', 'credited', ?, ?, ?, ?, ?)`,
    );
    insPurchase.run(
      `stripe:${PFX}_rb`,
      `${PFX}_shared`,
      `${PFX}_rb`,
      `${PFX}_rb`,
      '2026-10-06 08:00:00',
      0,
    );
    // Un pack offert : sa clé et sa ligne portent issued_by_us.
    key({
      hash: `${PFX}_gift`,
      email: GIFT,
      created: '2026-11-03 08:00:00',
      limit: 0,
      total: 1000,
      left: 1000,
      tier: 'paid',
      gift: 1,
    });
    insPurchase.run(
      `gift:${PFX}_gift`,
      `${PFX}_gift`,
      `${PFX}_gift`,
      `${PFX}_gift`,
      '2026-11-03 08:00:00',
      1,
    );

    key({
      hash: `${PFX}_top`,
      email: TOPPED,
      created: '2026-03-01 08:00:00',
      limit: 200,
      total: 1000,
      left: 800,
    });
    insPurchase.run(
      `stripe:${PFX}_top`,
      `${PFX}_top`,
      `${PFX}_top`,
      `${PFX}_top`,
      '2026-11-20 08:00:00',
      0,
    );
    key({
      hash: `${PFX}_anc`,
      email: ANCHORED,
      created: '2026-06-01 08:00:00',
      limit: 10000,
      tier: 'paid',
      session: 'cs_test_anchored',
      sub: 'sub_test_anchored',
    });
    db.prepare(
      `INSERT INTO subscription_periods (key_hash, subscription_id, anchor_start, last_period_start)
       VALUES (?, 'sub_test_anchored', '2026-11-10T09:00:00.000Z', '2026-11-10T09:00:00.000Z')`,
    ).run(`${PFX}_anc`);
    key({
      hash: `${PFX}_ses`,
      email: SESSION_ONLY,
      created: '2026-11-25 08:00:00',
      limit: 10000,
      tier: 'paid',
      session: 'cs_test_session',
    });
    key({
      hash: `${PFX}_near`,
      email: NEAR,
      created: '2026-08-01 08:00:00',
      limit: 200,
      noRecredit: 1,
    });

    const insUsage = db.prepare('INSERT INTO api_usage (key_hash, month, count) VALUES (?, ?, ?)');
    insUsage.run(`${PFX}_end`, '2026-10', 30);
    insUsage.run(`${PFX}_end`, '2026-11', 20);
    insUsage.run(`${PFX}_near`, '2026-11', 190);

    const log = db.prepare(
      `INSERT INTO request_log (method, path, status, response_ms, created_at, key_prefix)
       VALUES ('POST', '/v1/iban/validate', ?, 10, ?, ?)`,
    );
    const pro = `${PFX}_pro`;
    log.run(200, '2026-12-11 10:00:00', pro); // cette semaine, ce mois, 7 jours
    log.run(500, '2026-12-11 10:05:00', pro); // idem, en erreur
    log.run(429, '2026-12-10 09:00:00', pro); // idem, un refus
    log.run(200, '2026-12-06 23:30:00', pro); // lundi 00:30 à Zurich : cette semaine
    log.run(200, '2026-12-06 22:30:00', pro); // dimanche 23:30 à Zurich : la semaine passée, 7 jours
    log.run(200, '2026-12-01 08:00:00', pro); // la semaine passée, ce mois, les 7 jours d'avant
    log.run(400, '2026-11-30 22:30:00', pro); // le 30.11 à 23:30 à Zurich : pas ce mois
    log.run(200, '2026-11-20 10:00:00', `${PFX}_old`); // la clé tournée : hors de toute fenêtre
    log.run(200, '2026-12-11 13:00:00', pro); // après l'instant de lecture : hors des fenêtres
    log.run(200, '2026-12-10 07:00:00', `${PFX}_pack`);
    log.run(200, '2026-11-10 07:00:00', `${PFX}_end`);
    log.run(200, '2026-12-09 07:00:00', `${PFX}_blk`);
    log.run(429, '2026-12-10 07:00:00', `${PFX}_blk`);
  });

  afterAll(() => {
    const db = getStatsDB();
    db.prepare(`DELETE FROM request_log WHERE key_prefix LIKE '${PFX}%'`).run();
    db.prepare(`DELETE FROM api_usage WHERE key_hash LIKE '${PFX}%'`).run();
    db.prepare(`DELETE FROM subscription_periods WHERE key_hash LIKE '${PFX}%'`).run();
    db.prepare(`DELETE FROM key_purchases WHERE key_hash LIKE '${PFX}%'`).run();
    db.prepare(`DELETE FROM api_keys WHERE key_prefix LIKE '${PFX}%'`).run();
    closeAll();
  });

  it('keeps the closed shape: the top keys of version 1, the client block grown in order', () => {
    const card = correspondentV2Of(PRO, NOW);
    expect(Object.keys(card)).toEqual([...CARD_KEYS]);
    expect(card.version).toBe(2);
    expect(Object.keys(card.client!).slice(12)).toEqual([...CLIENT_V2_EXTRA_KEYS]);
    expect(Object.keys(card.client!.quota!)).toEqual([...QUOTA_KEYS]);
  });

  it('a Pro subscriber: weeks of Zurich, rolling windows, errors, refusals, renewal', () => {
    const c = correspondentV2Of(PRO, NOW).client!;
    expect(c).toMatchObject({
      plan: 'pro',
      active_keys: 1,
      calls_this_week: 4,
      calls_last_week: 3,
      calls_this_month: 6,
      calls_7d: 5,
      calls_prev_7d: 2,
      last_call_at: '2026-12-11T13:00:00Z',
      error_share_7d: 20,
      refusals_7d: 1,
      quota: {
        basis: 'monthly',
        limit: 10000,
        resets_on: '2027-01-01',
      },
      // Le premier achat de la lignée, avant la création de la clé.
      paying_since: '2026-10-31',
      // Le 31 de chaque mois, depuis le 31.10 : la prochaine fin de période est le 31.12.
      next_renewal_on: '2026-12-31',
      next_renewal_basis: 'estimated_from_start',
      subscription_ended_on: null,
      trend: 'stable',
      // Un 429 la veille, puis des appels servis : une rafale, pas un blocage.
      signal: 'va_bien',
    });
  });

  it('blocked when the last call of the 7 days was refused', () => {
    const c = correspondentV2Of(BLOCKED, NOW).client!;
    expect(c).toMatchObject({ refusals_7d: 1, trend: 'hausse', signal: 'bloque' });
  });

  it("a shared lineage after a relabel: never the other address's purchase", () => {
    expect(correspondentV2Of(RELABEL_A, NOW).client!.paying_since).toBeNull();
    expect(correspondentV2Of(RELABEL_B, NOW).client!.paying_since).toBe('2026-10-06');
  });

  it('a free key topped up later pays since the purchase, not since the sign-up', () => {
    expect(correspondentV2Of(TOPPED, NOW).client!.paying_since).toBe('2026-11-20');
  });

  it('an anchored subscription: the renewal is the end of its billing period', () => {
    const c = correspondentV2Of(ANCHORED, NOW).client!;
    expect(c).toMatchObject({
      plan: 'pro',
      next_renewal_on: '2027-01-10',
      next_renewal_basis: 'subscription_anchor',
      quota: { basis: 'monthly', resets_on: '2027-01-10' },
    });
  });

  it('a subscription key known by its Checkout session only reads as Pro, renewal estimated', () => {
    const c = correspondentV2Of(SESSION_ONLY, NOW).client!;
    expect(c).toMatchObject({
      subscriber: true,
      plan: 'pro',
      paying_since: '2026-11-25',
      next_renewal_on: '2026-12-25',
      next_renewal_basis: 'estimated_from_start',
    });
  });

  it('a lifetime allowance nearly spent: near the ceiling, end to end', () => {
    const c = correspondentV2Of(NEAR, NOW).client!;
    expect(c.quota).toEqual({
      basis: 'lifetime',
      used: 190,
      limit: 200,
      used_pct: 95,
      resets_on: null,
      projected_pct: null,
      outlook: 'proche',
    });
    expect(c.signal).toBe('plafond_proche');
  });

  it('a pack we gave: a pack, but nothing paid', () => {
    const c = correspondentV2Of(GIFT, NOW).client!;
    expect(c.plan).toBe('pack');
    expect(c.paying_since).toBeNull();
  });

  it('says no address, no key prefix and no Stripe identifier', () => {
    for (const address of [
      PRO,
      PACK,
      ENDED,
      FRESH,
      BLOCKED,
      RELABEL_A,
      RELABEL_B,
      GIFT,
      TOPPED,
      ANCHORED,
      SESSION_ONLY,
      NEAR,
    ]) {
      const text = JSON.stringify(correspondentV2Of(address, NOW)).toLowerCase();
      expect(text).not.toContain('@');
      expect(text).not.toContain('ifk_');
      expect(text).not.toContain('sub_');
      expect(text).not.toContain('cs_');
      expect(text).not.toContain('beta.example');
    }
  });

  it('reads the log through the key prefix index, never the whole log by date', () => {
    const params = {
      week: '2026-12-06 23:00:00',
      lastWeek: '2026-11-29 23:00:00',
      month: '2026-11-30 23:00:00',
      d7: '2026-12-04 12:00:00',
      d14: '2026-11-27 12:00:00',
      lowest: '2026-11-27 12:00:00',
      now: '2026-12-11 12:00:00',
    };
    const plan = getStatsDB()
      .prepare(`EXPLAIN QUERY PLAN ${logCountsSql(2)}`)
      .all(params, 'ifk_a', 'ifk_b') as Array<{ detail: string }>;
    const details = plan.map((r) => r.detail).join(' | ');
    expect(details).toContain('idx_request_log_key_prefix');
    expect(details).not.toContain('idx_request_log_date');
  });

  it('a nearly empty pack: no allowance, near the ceiling, rising', () => {
    const c = correspondentV2Of(PACK, NOW).client!;
    expect(c).toMatchObject({
      plan: 'pack',
      quota: null,
      paying_since: '2026-11-15',
      next_renewal_on: null,
      next_renewal_basis: null,
      trend: 'hausse',
      signal: 'plafond_proche',
    });
  });

  it('an ended subscription: back to free, measured over its life, leaving', () => {
    const c = correspondentV2Of(ENDED, NOW).client!;
    expect(c).toMatchObject({
      plan: 'free',
      quota: {
        basis: 'lifetime',
        used: 50,
        limit: 200,
        used_pct: 25,
        resets_on: null,
        projected_pct: null,
        outlook: 'loin',
      },
      paying_since: '2026-09-01',
      next_renewal_on: null,
      subscription_ended_on: '2026-11-20',
      trend: 'arret',
      signal: 'part',
    });
  });

  it('a sign-up that never called: quiet, nothing paid', () => {
    const c = correspondentV2Of(FRESH, NOW).client!;
    expect(c).toMatchObject({
      plan: 'free',
      calls_this_week: 0,
      last_call_at: null,
      error_share_7d: null,
      paying_since: null,
      trend: null,
      signal: 'calme',
    });
  });

  it('an unknown address: version 2, every block null', () => {
    expect(correspondentV2Of(UNKNOWN, NOW)).toEqual({
      version: 2,
      kind: 'unknown',
      internal: false,
      company: null,
      country: null,
      client: null,
      prospect: null,
      institution: null,
    });
  });
});
