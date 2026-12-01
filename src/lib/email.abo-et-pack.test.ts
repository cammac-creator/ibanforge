/**
 * Une clé abonnée qui achète AUSSI un pack (01.12.2026, premier cas réel : un
 * abonné Pro a pris un pack de 25 000). Trois mails le disaient mal :
 *  - l'alerte de l'abonnement lui proposait d'acheter des crédits « pour
 *    continuer au-delà du plafond », alors qu'il en a déjà ;
 *  - l'alerte des 10 % du pack annonçait un 402 « jusqu'à une recharge », sans
 *    dire que son abonnement repart à sa date ;
 *  - le mail de recharge ne disait pas que l'abonnement passe d'abord.
 *
 * Relais simulé : rien ne sort. Fixtures inventées (dépôt public) : beta.example.net.
 */
import { describe, it, expect, vi } from 'vitest';

const relay = vi.fn(
  async (_mail: { to: string; subject: string; text: string; html?: string }) => true,
);
vi.mock('./mail-transport.js', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return {
    ...actual,
    isRelayConfigured: () => true,
    sendViaRelay: (mail: { to: string; subject: string; text: string; html?: string }) =>
      relay(mail),
  };
});
vi.mock('./admin-alerts.js', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return { ...actual, adminEventAlertSent: async () => true };
});

const { buildQuotaWarningEmail, buildCreditsWarningEmail, buildRechargeEmail } =
  await import('./email.js');
const { maybeSendCreditsWarning, subscriptionAllowanceOf } = await import('./quota-notice.js');
const { generateApiKey, generateOemKey, generateCreditKey, validateApiKey, PRO_MONTHLY_LIMIT } =
  await import('./api-keys.js');
const { currentPeriodFor, formatResetOfPeriod } = await import('./quota-period.js');
const { getStatsDB } = await import('./db.js');

const REF = 'ifr_' + 'ab'.repeat(16);
const RUN = Date.now();
let seq = 0;

const proAlert = (used: number, creditsRemaining?: number) =>
  buildQuotaWarningEmail({
    keyPrefix: 'ifk_beta0000',
    used,
    limit: 10000,
    month: '2026-12',
    topupRef: REF,
    plan: 'pro',
    resetsAt: '2027-01-01T00:00:00.000Z',
    resetsLabel: '1 January 2027',
    ...(creditsRemaining !== undefined ? { creditsRemaining } : {}),
    ...(used >= 10000 ? { threshold: 100 as const } : {}),
  });

describe('l’alerte de l’abonnement, sur une clé qui a aussi des crédits', () => {
  it('à 80 % : les crédits prennent le relais, rien à faire, et pas d’appel à « continuer au-delà »', () => {
    const m = proAlert(8000, 25000);
    expect(m.text).toContain(
      'your 25,000 prepaid credits on this key take over, without interruption: nothing to do',
    );
    expect(m.text).toContain('Prepaid credits are only used beyond the plan, and never expire.');
    expect(m.text).toContain('To add more credits to this same key');
    expect(m.text).not.toContain('To keep calls running past the limit');
    expect(m.html).not.toContain('Keep calls running past the limit');
    expect(m.html).toContain('nothing to do');
  });

  it('à 100 % : « dès maintenant », pas « une fois l’abonnement épuisé »', () => {
    const m = proAlert(10000, 25000);
    expect(m.text).toContain('Your 25,000 prepaid credits on this key take over from now');
    expect(m.text).not.toContain('Once the plan is used up');
  });

  it('sans crédits, le texte d’avant reste à l’identique', () => {
    const m = proAlert(8000);
    expect(m.text).toContain('At the limit, calls with this key answer HTTP 402');
    expect(m.text).toContain('To keep calls running past the limit, add prepaid credits');
    expect(m.text).not.toContain('nothing to do');
  });
});

describe('l’alerte des 10 % du pack', () => {
  const pack = (
    renewingAllowance?: Parameters<typeof buildCreditsWarningEmail>[0]['renewingAllowance'],
  ) =>
    buildCreditsWarningEmail({
      keyPrefix: 'ifk_beta0000',
      remaining: 2500,
      total: 25000,
      proMonthlyLimit: PRO_MONTHLY_LIMIT,
      topupRef: REF,
      offerPro: !renewingAllowance || renewingAllowance.plan === 'free',
      ...(renewingAllowance ? { renewingAllowance } : {}),
    });

  it('d’un abonné : dit que l’abonnement repart à sa date, et qu’il passe d’abord', () => {
    const m = pack({ requests: 10000, resetsLabel: '1 January 2027', plan: 'pro' });
    expect(m.text).toContain(
      'Your credits are only used once the 10,000 requests of your Pro plan are spent.',
    );
    expect(m.text).toContain(
      'until you top up, or, while your Pro plan runs, until its 10,000 requests start over on 1 January 2027.',
    );
    expect(m.html).toContain(
      'while your Pro plan runs, until its 10,000 requests start over on <b style="color:#fafafa">1 January 2027</b>',
    );
  });

  it('d’une clé gratuite qui a un pack : son gratuit du mois revient aussi', () => {
    const m = pack({ requests: 200, resetsLabel: '1 January 2027', plan: 'free' });
    expect(m.text).toContain(
      'or until your 200 free monthly requests start over on 1 January 2027.',
    );
  });

  it('d’une clé née d’un achat (rien ne se renouvelle) : le texte d’avant', () => {
    const m = pack();
    expect(m.text).toContain(
      'When they run out, calls with this key answer HTTP 402 (payment required) until you top up.\n',
    );
    expect(m.text).not.toContain('start over');
  });

  it('branché : l’alerte réelle d’une clé Pro porte sa date de remise à zéro', async () => {
    relay.mockClear();
    const made = generateOemKey(
      `pro-${RUN}-${++seq}@beta.example.net`,
      PRO_MONTHLY_LIMIT,
      `cs_${RUN}_${seq}`,
      `sub_${RUN}_${seq}`,
    );
    const { keyHash } = validateApiKey(made.api_key!);
    getStatsDB()
      .prepare(
        `INSERT INTO key_purchases (payment_ref, rail, kind, outcome, lineage_hash, key_hash, key_prefix, credits)
         VALUES (?, 'card', 'pack', 'credited', ?, ?, ?, 25000)`,
      )
      .run(`cs_${RUN}_pack_${++seq}`, keyHash, keyHash, made.key_prefix);
    const out = await maybeSendCreditsWarning({
      keyHash,
      email: `pro-${RUN}-${seq}@beta.example.net`,
      keyPrefix: made.key_prefix,
      remaining: 2500,
      total: 25000,
      allowance: PRO_MONTHLY_LIMIT,
      noRecredit: false,
    });
    expect(out).toBe('sent');
    const mail = relay.mock.calls.at(-1)![0];
    // La date exacte, celle de la période réelle de la clé, et jamais une
    // promesse que l'abonnement continue (une résiliation peut être programmée).
    const date = formatResetOfPeriod(currentPeriodFor(keyHash));
    expect(mail.text).toContain(
      `or, while your Pro plan runs, until its ${PRO_MONTHLY_LIMIT.toLocaleString('en-US')} requests start over on ${date}.`,
    );
  });

  it('branché : une allocation accordée une fois ne promet aucune remise à zéro', async () => {
    relay.mockClear();
    const email = `once-${RUN}-${++seq}@beta.example.net`;
    const { keyHash } = validateApiKey(generateCreditKey(email, 1000).api_key);
    const out = await maybeSendCreditsWarning({
      keyHash,
      email,
      keyPrefix: 'ifk_beta0001',
      remaining: 100,
      total: 1000,
      allowance: 200,
      noRecredit: true,
    });
    expect(out).toBe('sent');
    expect(relay.mock.calls.at(-1)![0].text).not.toContain('start over');
  });
});

describe('le mail de recharge', () => {
  it('d’un abonné : l’abonnement passe d’abord, les crédits au-delà', () => {
    const m = buildRechargeEmail({
      keyPrefix: 'ifk_beta0000',
      creditsAdded: 25000,
      balance: 25000,
      bundle: '25k',
      planAllowance: { requests: 10000, plan: 'pro' },
    });
    expect(m.text).toContain(
      'While your Pro plan runs, its 10,000 monthly requests are used first; these credits only take over beyond them, and never expire.',
    );
    expect(m.html).toContain('are used first');
  });

  it('sans abonnement : rien de plus qu’avant', () => {
    const m = buildRechargeEmail({
      keyPrefix: 'ifk_beta0000',
      creditsAdded: 1000,
      balance: 1000,
      bundle: '1k',
    });
    expect(m.text).not.toContain('used first');
    expect(m.html).not.toContain('used first');
  });
});

describe('aucun des nouveaux textes ne porte de tiret long', () => {
  it('ni texte ni HTML', () => {
    const all = [
      proAlert(8000, 25000),
      proAlert(10000, 25000),
      buildCreditsWarningEmail({
        keyPrefix: 'ifk_beta0000',
        remaining: 2500,
        total: 25000,
        proMonthlyLimit: PRO_MONTHLY_LIMIT,
        topupRef: REF,
        offerPro: false,
        renewingAllowance: { requests: 10000, resetsLabel: '1 January 2027', plan: 'pro' },
      }),
      buildRechargeEmail({
        keyPrefix: 'ifk_beta0000',
        creditsAdded: 25000,
        balance: 25000,
        bundle: '25k',
        planAllowance: { requests: 10000, plan: 'pro' },
      }),
    ];
    for (const m of all)
      for (const part of [m.subject, m.text, m.html]) expect(part).not.toContain('—');
  });
});

/** Un pack payé sur la lignée de la clé. */
function buyPack(keyHash: string, prefix: string, credits: number): void {
  getStatsDB()
    .prepare(
      `INSERT INTO key_purchases (payment_ref, rail, kind, outcome, lineage_hash, key_hash, key_prefix, credits)
       VALUES (?, 'card', 'pack', 'credited', ?, ?, ?, ?)`,
    )
    .run(`cs_${RUN}_pack_${++seq}`, keyHash, keyHash, prefix, credits);
}

describe('l’alerte des 10 % du pack, de bout en bout (relecture de la PR 686)', () => {
  it('une période ancrée sur la facturation : la date est le jour de Zurich de la clé', async () => {
    relay.mockClear();
    const email = `anchored-${RUN}-${++seq}@beta.example.net`;
    const sub = `sub_${RUN}_${seq}`;
    const made = generateOemKey(email, PRO_MONTHLY_LIMIT, `cs_${RUN}_${seq}`, sub);
    const { keyHash } = validateApiKey(made.api_key!);
    getStatsDB()
      .prepare(
        `INSERT INTO subscription_periods (key_hash, subscription_id, anchor_start, last_period_start)
         VALUES (?, ?, '2026-11-09T23:00:00.000Z', '2026-11-09T23:00:00.000Z')`,
      )
      .run(keyHash, sub);
    const period = currentPeriodFor(keyHash);
    expect(period.anchored).toBe(true);
    buyPack(keyHash, made.key_prefix, 25000);
    expect(
      await maybeSendCreditsWarning({
        keyHash,
        email,
        keyPrefix: made.key_prefix,
        remaining: 2500,
        total: 25000,
        allowance: PRO_MONTHLY_LIMIT,
        noRecredit: false,
      }),
    ).toBe('sent');
    const text = relay.mock.calls.at(-1)![0].text;
    expect(text).toContain(`start over on ${formatResetOfPeriod(period)}.`);
    expect(text).toContain('00:00 Zurich time');
  });

  it('un abonnement Éditeur : « while your subscription runs »', async () => {
    relay.mockClear();
    const email = `oem-${RUN}-${++seq}@beta.example.net`;
    const made = generateOemKey(email, 50000, `cs_${RUN}_${seq}`, `sub_${RUN}_${seq}`);
    const { keyHash } = validateApiKey(made.api_key!);
    buyPack(keyHash, made.key_prefix, 5000);
    expect(
      await maybeSendCreditsWarning({
        keyHash,
        email,
        keyPrefix: made.key_prefix,
        remaining: 500,
        total: 5000,
        allowance: 50000,
        noRecredit: false,
      }),
    ).toBe('sent');
    const text = relay.mock.calls.at(-1)![0].text;
    expect(text).toContain(
      'Your credits are only used once the 50,000 requests of your subscription are spent.',
    );
    expect(text).toContain(
      'or, while your subscription runs, until its 50,000 requests start over on',
    );
    expect(subscriptionAllowanceOf(keyHash)).toEqual({ requests: 50000, plan: 'subscription' });
  });

  it('une clé gratuite avec un pack : son gratuit revient le 1er, sans « while »', async () => {
    relay.mockClear();
    const email = `free-${RUN}-${++seq}@beta.example.net`;
    const made = generateApiKey(email)!;
    const { keyHash } = validateApiKey(made.api_key);
    buyPack(keyHash, made.key_prefix, 1000);
    expect(
      await maybeSendCreditsWarning({
        keyHash,
        email,
        keyPrefix: made.key_prefix,
        remaining: 100,
        total: 1000,
        allowance: 200,
        noRecredit: false,
      }),
    ).toBe('sent');
    const text = relay.mock.calls.at(-1)![0].text;
    expect(text).toContain(
      `or until your 200 free monthly requests start over on ${formatResetOfPeriod(currentPeriodFor(keyHash))}.`,
    );
    expect(text).not.toContain('while your');
    expect(subscriptionAllowanceOf(keyHash)).toBeUndefined();
  });

  it('une vraie clé à no_recredit en base : aucune remise à zéro promise', async () => {
    relay.mockClear();
    const email = `norecredit-${RUN}-${++seq}@beta.example.net`;
    const made = generateApiKey(email)!;
    const { keyHash } = validateApiKey(made.api_key);
    getStatsDB().prepare('UPDATE api_keys SET no_recredit = 1 WHERE key_hash = ?').run(keyHash);
    buyPack(keyHash, made.key_prefix, 1000);
    const k = validateApiKey(made.api_key);
    expect(k.noRecredit).toBe(true);
    expect(
      await maybeSendCreditsWarning({
        keyHash,
        email,
        keyPrefix: made.key_prefix,
        remaining: 100,
        total: 1000,
        allowance: 200,
        noRecredit: k.noRecredit,
      }),
    ).toBe('sent');
    expect(relay.mock.calls.at(-1)![0].text).not.toContain('start over');
  });

  it('un abonnement terminé : plus d’allocation d’abonnement à annoncer', () => {
    const made = generateOemKey(
      `ended-${RUN}-${++seq}@beta.example.net`,
      PRO_MONTHLY_LIMIT,
      `cs_${RUN}_${seq}`,
      `sub_${RUN}_${seq}`,
    );
    const { keyHash } = validateApiKey(made.api_key!);
    expect(subscriptionAllowanceOf(keyHash)).toEqual({ requests: PRO_MONTHLY_LIMIT, plan: 'pro' });
    getStatsDB()
      .prepare("UPDATE api_keys SET subscription_ended_at = datetime('now') WHERE key_hash = ?")
      .run(keyHash);
    expect(subscriptionAllowanceOf(keyHash)).toBeUndefined();
  });
});
