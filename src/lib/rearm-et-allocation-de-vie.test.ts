/**
 * Deux règles du 01.12.2026 (PR 687), essayées seules :
 *  - le réarmement des alertes au changement de formule n'efface que la période
 *    en cours (jamais les verrous des crédits, jamais un mois passé) ;
 *  - l'alerte d'une allocation accordée une fois, sans crédits, ne promet ni
 *    « free requests for <mois> » ni une remise au 1er.
 * Fixtures inventées (dépôt public) : gamma.example.net.
 */
import { describe, expect, it } from 'vitest';
import {
  attachSubscriptionInTx,
  endSubscriptionOnKeyInTx,
  generateOemKey,
  PRO_MONTHLY_LIMIT,
  validateApiKey,
} from './api-keys.js';
import { getStatsDB } from './db.js';
import { buildQuotaWarningEmail } from './email.js';
import { currentPeriodFor, periodLabelOf } from './quota-period.js';

const RUN = Date.now();

describe('réarmement des alertes à la fin d’un abonnement', () => {
  it('efface la période en cours, garde les verrous des crédits et les mois passés', () => {
    const sub = `sub_rearm_${RUN}`;
    const made = generateOemKey(
      `rearm-${RUN}@gamma.example.net`,
      PRO_MONTHLY_LIMIT,
      `cs_rearm_${RUN}`,
      sub,
    );
    const { keyHash } = validateApiKey(made.api_key!);
    const db = getStatsDB();
    const civil = new Date().toISOString().slice(0, 7);
    const past = '2025-01';
    const notice = db.prepare(
      'INSERT OR IGNORE INTO quota_notices (key_hash, month) VALUES (?, ?)',
    );
    for (const m of [civil, past, 'credits-25000']) notice.run(keyHash, m);
    const thr = db.prepare(
      'INSERT OR IGNORE INTO quota_threshold_notices (key_hash, period, threshold) VALUES (?, ?, ?)',
    );
    for (const [p, t] of [
      [civil, 90],
      [`ops-${civil}`, 80],
      [past, 90],
      [`ops-${past}`, 80],
      ['ops-credits-25000', 90],
    ] as const)
      thr.run(keyHash, p, t);

    const ended = db.transaction(() =>
      endSubscriptionOnKeyInTx(db, keyHash, sub, { monthlyLimit: 0, noRecredit: 0 }),
    )();
    expect(ended).toBe(true);

    const months = (
      db
        .prepare('SELECT month FROM quota_notices WHERE key_hash = ? ORDER BY month')
        .all(keyHash) as Array<{ month: string }>
    ).map((r) => r.month);
    expect(months).toEqual([past, 'credits-25000'].sort());
    const periods = (
      db
        .prepare('SELECT period FROM quota_threshold_notices WHERE key_hash = ? ORDER BY period')
        .all(keyHash) as Array<{ period: string }>
    ).map((r) => r.period);
    expect(periods).toEqual([past, 'ops-2025-01', 'ops-credits-25000'].sort());
  });

  it('une fin rejouée ne réarme rien (la fin n’est posée qu’une fois)', () => {
    const sub = `sub_rearm2_${RUN}`;
    const made = generateOemKey(
      `rearm2-${RUN}@gamma.example.net`,
      PRO_MONTHLY_LIMIT,
      `cs_rearm2_${RUN}`,
      sub,
    );
    const { keyHash } = validateApiKey(made.api_key!);
    const db = getStatsDB();
    const end = () =>
      db.transaction(() =>
        endSubscriptionOnKeyInTx(db, keyHash, sub, { monthlyLimit: 0, noRecredit: 0 }),
      )();
    expect(end()).toBe(true);
    const civil = new Date().toISOString().slice(0, 7);
    db.prepare('INSERT OR IGNORE INTO quota_notices (key_hash, month) VALUES (?, ?)').run(
      keyHash,
      civil,
    );
    expect(end()).toBe(false);
    expect(
      db
        .prepare('SELECT COUNT(*) AS n FROM quota_notices WHERE key_hash = ? AND month = ?')
        .get(keyHash, civil),
    ).toEqual({ n: 1 });
  });
});

describe('réarmement d’une clé à période ancrée, et au rattachement', () => {
  it('la fin d’un abonnement ancré efface l’étiquette de SA période (lue avant la fin)', () => {
    const sub = `sub_rearm3_${RUN}`;
    const made = generateOemKey(
      `rearm3-${RUN}@gamma.example.net`,
      PRO_MONTHLY_LIMIT,
      `cs_rearm3_${RUN}`,
      sub,
    );
    const { keyHash } = validateApiKey(made.api_key!);
    const db = getStatsDB();
    const anchor = new Date(Date.now() - 3 * 86_400_000).toISOString();
    db.prepare(
      `INSERT INTO subscription_periods (key_hash, subscription_id, anchor_start, last_period_start)
       VALUES (?, ?, ?, ?)`,
    ).run(keyHash, sub, anchor, anchor);
    const period = currentPeriodFor(keyHash);
    expect(period.anchored).toBe(true);
    const label = periodLabelOf(period);
    const thr = db.prepare(
      'INSERT OR IGNORE INTO quota_threshold_notices (key_hash, period, threshold) VALUES (?, ?, ?)',
    );
    thr.run(keyHash, label, 80);
    thr.run(keyHash, `ops-${label}`, 80);
    db.transaction(() =>
      endSubscriptionOnKeyInTx(db, keyHash, sub, { monthlyLimit: 0, noRecredit: 0 }),
    )();
    expect(
      db
        .prepare(
          'SELECT COUNT(*) AS n FROM quota_threshold_notices WHERE key_hash = ? AND period IN (?, ?)',
        )
        .get(keyHash, label, `ops-${label}`),
    ).toEqual({ n: 0 });
  });

  it('un réabonnement sur la même clé réarme le mois en cours', () => {
    const sub = `sub_rearm4_${RUN}`;
    const made = generateOemKey(
      `rearm4-${RUN}@gamma.example.net`,
      PRO_MONTHLY_LIMIT,
      `cs_rearm4_${RUN}`,
      sub,
    );
    const { keyHash } = validateApiKey(made.api_key!);
    const db = getStatsDB();
    db.transaction(() =>
      endSubscriptionOnKeyInTx(db, keyHash, sub, { monthlyLimit: 200, noRecredit: 0 }),
    )();
    const civil = new Date().toISOString().slice(0, 7);
    db.prepare('INSERT OR IGNORE INTO quota_notices (key_hash, month) VALUES (?, ?)').run(
      keyHash,
      civil,
    );
    db.prepare(
      'INSERT OR IGNORE INTO quota_threshold_notices (key_hash, period, threshold) VALUES (?, ?, ?)',
    ).run(keyHash, civil, 90);
    expect(
      db.transaction(() => attachSubscriptionInTx(db, keyHash, `${sub}_bis`, PRO_MONTHLY_LIMIT))(),
    ).toBe(true);
    expect(
      db
        .prepare('SELECT COUNT(*) AS n FROM quota_notices WHERE key_hash = ? AND month = ?')
        .get(keyHash, civil),
    ).toEqual({ n: 0 });
    expect(
      db
        .prepare(
          'SELECT COUNT(*) AS n FROM quota_threshold_notices WHERE key_hash = ? AND period = ?',
        )
        .get(keyHash, civil),
    ).toEqual({ n: 0 });
  });
});

describe('alerte d’une allocation accordée une fois, sans crédits', () => {
  it('ni « free requests for <mois> », ni remise au 1er ; le sujet nomme l’allocation de la clé', () => {
    const m = buildQuotaWarningEmail({
      keyPrefix: 'ifk_gamma000',
      used: 160,
      limit: 200,
      month: '2026-12',
      topupRef: 'ifr_' + 'cd'.repeat(16),
      lifetime: true,
    });
    expect(m.subject).toBe('You are at 80% of your IBANforge key allowance (80% alert)');
    expect(m.text).toContain(
      'has used 160 of the 200 requests granted once to this key (they do not start over on the 1st).',
    );
    expect(m.text).toContain(
      'About 40 calls left before validation stops until you add prepaid credits.',
    );
    expect(m.text).not.toMatch(/free requests for|until the 1st/);
    expect(m.html).not.toMatch(/until the 1st|free tier/);
  });
});
