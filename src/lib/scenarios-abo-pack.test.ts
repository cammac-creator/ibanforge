/**
 * Banc d'essai des textes d'un client abonné et/ou porteur de pack (01.12.2026).
 *
 * Ce fichier ne corrige rien et ne juge rien : il fait passer onze situations de
 * client par les VRAIS chemins (application Hono complète, `processStripeEvent`,
 * middleware de clé, avertissements de quota et de crédits) et écrit, mot pour
 * mot, tout ce que le client et l'exploitant reçoivent dans
 * `docs/internal/audit-textes-abo-pack/instantane.md`.
 *
 * Ce qui est simulé : le relais de courrier (`sendViaRelay`) et le canal
 * d'alerte de l'exploitant (`adminEventAlertSent`). Aucun réseau : ni Stripe, ni
 * Telegram. Base d'essai de vitest seulement. Adresses inventées sur
 * example.net (dépôt public).
 *
 * Deux raccourcis, dits dans l'instantané :
 *  - le compteur du mois (`api_usage`, ou `api_usage_period` pour une clé ancrée)
 *    et le solde de crédits sont écrits directement en base pour franchir les
 *    seuils sans faire des milliers d'appels ; l'appel qui franchit le seuil,
 *    lui, est un vrai appel à travers l'application ;
 *  - les mails d'achat (recharge, abonnement posé ou terminé, remise de clé) et le
 *    message Telegram des achats sont sautés par `stripe-webhook.ts` sous
 *    `VITEST` : le banc rejoue ici, ligne pour ligne, ce que la route fait après
 *    `processStripeEvent` (mêmes fonctions, mêmes arguments).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type Stripe from 'stripe';

type Mail = { to: string; subject: string; text: string; html?: string };

const { relayed, operated, stage } = vi.hoisted(() => ({
  relayed: [] as Array<{ stage: string; mail: { to: string; subject: string; text: string } }>,
  operated: [] as Array<{ stage: string; kind: string; text: string }>,
  stage: { label: '' },
}));

vi.mock('./mail-transport.js', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return {
    ...actual,
    isRelayConfigured: () => true,
    sendViaRelay: async (mail: Mail) => {
      relayed.push({ stage: stage.label, mail });
      return true;
    },
  };
});
vi.mock('./admin-alerts.js', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return {
    ...actual,
    adminEventAlertSent: async (kind: string, text: string) => {
      operated.push({ stage: stage.label, kind, text });
      return true;
    },
  };
});

const { processStripeEvent } = await import('../routes/stripe-webhook.js');
const { buildApp } = await import('../app.js');
const { resetX402Paywall } = await import('../middleware/x402.js');
const { generateApiKey, PRO_MONTHLY_LIMIT, validateApiKey } = await import('./api-keys.js');
const { ensureTopupRef } = await import('./key-purchases.js');
const { currentPeriodFor } = await import('./quota-period.js');
const { writeThresholds } = await import('./quota-alerts.js');
const {
  sendRechargeEmail,
  sendSubscriptionAttachedEmail,
  sendApiKeyEmail,
  sendSubscriptionKeyEmail,
} = await import('./email.js');
const { sendSubscriptionEndedNotice } = await import('./subscription-ended-notice.js');
const { purchaseAlertText } = await import('./notify.js');
const { ownerLabelForKeyPrefix } = await import('./owner-label.js');
const { closeAll, getStatsDB } = await import('./db.js');
const { startFakeFacilitator } = await import('../test-support/fake-facilitator.js');

// ─── Le document ────────────────────────────────────────────────────────────

const DOC_PATH = fileURLToPath(
  new URL('../../docs/internal/audit-textes-abo-pack/instantane.md', import.meta.url),
);
const doc: string[] = [];
const w = (line = ''): void => {
  doc.push(line);
};

/** Ce qui change d'une exécution à l'autre (clés, références, adresses) est remplacé par un repère stable. */
const addrMap = new Map<string, string>();
const prefixMap = new Map<string, string>();
const refMap = new Map<string, string>();
function scrub(text: string): string {
  return text
    .replace(/ifk_[a-f0-9]{64}/g, 'ifk_<clé complète masquée>')
    .replace(/ifk_[a-f0-9]{8}(?![a-f0-9])/g, (m) => {
      if (!prefixMap.has(m))
        prefixMap.set(m, `ifk_CLE${String(prefixMap.size + 1).padStart(4, '0')}`);
      return prefixMap.get(m)!;
    })
    .replace(/ifr_[a-f0-9]{32}/g, (m) => {
      if (!refMap.has(m)) refMap.set(m, `ifr_REF${refMap.size + 1}`);
      return refMap.get(m)!;
    })
    .replace(/[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}/g, (m) => {
      const k = m.toLowerCase();
      if (!addrMap.has(k)) addrMap.set(k, `client-${addrMap.size + 1}@example.net`);
      return addrMap.get(k)!;
    })
    .replace(/\d{13}/g, 'RUN')
    .replace(/(stripe:dispute:\d+:)[0-9a-f]{12}/g, '$1<empreinte>');
}
const fence = (text: string, lang = 'text'): void => {
  w(`~~~${lang}`);
  w(scrub(text).trimEnd());
  w('~~~');
  w();
};

let scenarioNo = 0;
let stepNo = 0;
function scenarioTitle(title: string, intro: string): void {
  scenarioNo += 1;
  stepNo = 0;
  w();
  w(`## Scénario ${scenarioNo} : ${title}`);
  w();
  w(intro);
  w();
}
function step(text: string): void {
  stepNo += 1;
  stage.label = `${scenarioNo}.${stepNo}`;
  w(`### ${scenarioNo}.${stepNo} ${text}`);
  w();
}
const note = (text: string): void => {
  w(`> ${text}`);
  w();
};

/** Imprime, mot pour mot, les mails et les messages à l'exploitant partis depuis la dernière fois. */
function flush(): void {
  const mails = relayed.splice(0, relayed.length);
  const ops = operated.splice(0, operated.length);
  if (mails.length === 0) w('Aucun mail parti au client.\n');
  for (const m of mails) {
    w(
      `**Mail au client** : destinataire \`${scrub(m.mail.to)}\`, sujet : « ${scrub(m.mail.subject)} »`,
    );
    w();
    fence(m.mail.text);
  }
  if (ops.length === 0) w('Aucun message à l’exploitant (relais d’alertes).\n');
  for (const o of ops) {
    w(`**Message à l’exploitant** : \`kind\` = \`${o.kind}\``);
    w();
    fence(o.text);
  }
}

// ─── Les fabriques d'évènements Stripe (modèles : stripe-webhook.*.test.ts) ─────────

let seq = 0;
const RUN = Date.now();
function uniq(tag: string): string {
  seq += 1;
  return `${tag}_${RUN}_${seq}`;
}

function proCheckout(o: {
  sessionId: string;
  subscriptionId: string;
  ref?: string | null;
  email?: string | null;
  plan?: 'pro' | 'oem';
}): Stripe.Event {
  return {
    id: `evt_${uniq('sub')}`,
    type: 'checkout.session.completed',
    data: {
      object: {
        id: o.sessionId,
        metadata: { plan: o.plan ?? 'pro' },
        customer_email: o.email ?? null,
        customer_details: o.email ? { email: o.email } : null,
        payment_status: 'paid',
        mode: 'subscription',
        subscription: o.subscriptionId,
        amount_total: o.plan === 'oem' ? 14900 : 2900,
        currency: 'usd',
        client_reference_id: o.ref ?? null,
        payment_intent: null,
      },
    },
  } as unknown as Stripe.Event;
}
const BUNDLE_CENTS: Record<string, number> = { '1k': 400, '5k': 2000, '25k': 8000 };
function packCheckout(o: {
  sessionId: string;
  bundle: '1k' | '5k' | '25k';
  ref?: string | null;
  email?: string | null;
}): Stripe.Event {
  return {
    id: `evt_${uniq('pack')}`,
    type: 'checkout.session.completed',
    data: {
      object: {
        id: o.sessionId,
        metadata: { bundle: o.bundle },
        customer_email: o.email ?? null,
        customer_details: o.email ? { email: o.email } : null,
        payment_status: 'paid',
        amount_total: BUNDLE_CENTS[o.bundle],
        currency: 'usd',
        client_reference_id: o.ref ?? null,
        payment_intent: `pi_${o.sessionId}`,
      },
    },
  } as unknown as Stripe.Event;
}
const subscriptionDeleted = (subscriptionId: string): Stripe.Event =>
  ({
    id: `evt_${uniq('deleted')}`,
    type: 'customer.subscription.deleted',
    data: { object: { id: subscriptionId } },
  }) as unknown as Stripe.Event;
const subscriptionUpdatedCancelAtEnd = (subscriptionId: string): Stripe.Event =>
  ({
    id: `evt_${uniq('updated')}`,
    type: 'customer.subscription.updated',
    data: {
      object: {
        id: subscriptionId,
        object: 'subscription',
        status: 'active',
        cancel_at_period_end: true,
        cancel_at: 1_798_761_600,
      },
    },
  }) as unknown as Stripe.Event;
const paymentFailed = (subscriptionId: string): Stripe.Event =>
  ({
    id: `evt_${uniq('failed')}`,
    type: 'invoice.payment_failed',
    created: 1_796_000_000,
    data: {
      object: {
        id: `in_${uniq('failed')}`,
        object: 'invoice',
        billing_reason: 'subscription_cycle',
        amount_due: 2900,
        currency: 'usd',
        status: 'open',
        attempt_count: 1,
        parent: {
          type: 'subscription_details',
          subscription_details: { subscription: subscriptionId, metadata: {} },
          quote_details: null,
        },
      },
    },
  }) as unknown as Stripe.Event;
const subscriptionPastDue = (subscriptionId: string): Stripe.Event =>
  ({
    id: `evt_${uniq('pastdue')}`,
    type: 'customer.subscription.updated',
    data: { object: { id: subscriptionId, object: 'subscription', status: 'past_due' } },
  }) as unknown as Stripe.Event;
const chargeRefunded = (paymentIntent: string, amount: number): Stripe.Event =>
  ({
    id: `evt_${uniq('refund')}`,
    type: 'charge.refunded',
    data: {
      object: {
        id: `ch_${uniq('refund')}`,
        object: 'charge',
        payment_intent: paymentIntent,
        refunded: true,
        amount,
        amount_refunded: amount,
      },
    },
  }) as unknown as Stripe.Event;
const disputeCreated = (paymentIntent: string): Stripe.Event =>
  ({
    id: `evt_${uniq('dispute')}`,
    type: 'charge.dispute.created',
    data: {
      object: {
        id: `dp_${uniq('dispute')}`,
        object: 'dispute',
        payment_intent: paymentIntent,
        status: 'needs_response',
      },
    },
  }) as unknown as Stripe.Event;

type WebhookResult = ReturnType<typeof processStripeEvent>;

/**
 * Ce que la route Stripe fait APRÈS `processStripeEvent` (stripe-webhook.ts, de
 * « if (result.recharge) » à « return c.json »), rejoué avec les mêmes fonctions et
 * les mêmes arguments. Le Telegram des achats est rendu par `purchaseAlertText`
 * (le texte exact, jamais envoyé : aucun réseau).
 */
async function replayWebhook(label: string, result: WebhookResult): Promise<void> {
  w(`Évènement : ${label}`);
  w();
  w(`Réponse du webhook : HTTP ${result.status}`);
  w();
  fence(JSON.stringify(result.body, null, 2), 'json');
  const telegram: string[] = [];
  if (result.alert) {
    operated.push({
      stage: stage.label,
      kind: `${result.alert.key} (alerte d’exploitation de la route Stripe, opsFail)`,
      text: result.alert.detail,
    });
  }
  if (result.recharge) {
    telegram.push(
      purchaseAlertText({
        amountUsd: result.recharge.amountUsd,
        bundle: result.recharge.bundle,
        credits: result.recharge.creditsAdded,
        keyPrefix: result.recharge.keyPrefix,
        recharge: true,
        clientLabel: ownerLabelForKeyPrefix(result.recharge.keyPrefix),
      }),
    );
    if (result.recharge.to) {
      await sendRechargeEmail({
        to: result.recharge.to,
        keyPrefix: result.recharge.keyPrefix,
        creditsAdded: result.recharge.creditsAdded,
        balance: result.recharge.balance,
        bundle: result.recharge.bundle,
        ...(result.recharge.planAllowance ? { planAllowance: result.recharge.planAllowance } : {}),
      }).catch(() => {});
    }
  }
  if (result.subscription?.kind === 'attached') {
    const s = result.subscription;
    telegram.push(
      purchaseAlertText({
        amountUsd: s.amountUsd,
        bundle: s.plan,
        credits: 0,
        keyPrefix: s.keyPrefix,
        plan: s.plan,
        monthlyLimit: s.monthlyLimit,
        attached: true,
        clientLabel: ownerLabelForKeyPrefix(s.keyPrefix),
      }),
    );
    if (s.to) {
      await sendSubscriptionAttachedEmail({
        to: s.to,
        keyPrefix: s.keyPrefix,
        plan: s.plan,
        monthlyLimit: s.monthlyLimit,
      }).catch(() => {});
    }
  }
  if (result.subscription?.kind === 'ended' && result.subscription.to) {
    const s = result.subscription;
    await sendSubscriptionEndedNotice({
      to: s.to as string,
      keyPrefix: s.keyPrefix,
      plan: s.plan,
      allowance: s.allowance,
      lifetime: s.lifetime,
      remaining: s.remaining,
      creditsRemaining: s.creditsRemaining,
      topupRef: s.topupRef,
    }).catch(() => {});
  }
  if (result.notify) {
    telegram.push(
      purchaseAlertText({
        amountUsd: result.notify.priceUsd,
        bundle: result.notify.bundle,
        credits: result.notify.credits,
        keyPrefix: result.notify.keyPrefix,
        plan: result.notify.plan,
        monthlyLimit: result.notify.monthlyLimit,
        clientLabel: ownerLabelForKeyPrefix(result.notify.keyPrefix),
      }),
    );
    if (result.notify.email && result.notify.email.includes('@')) {
      if (result.notify.plan) {
        await sendSubscriptionKeyEmail({
          to: result.notify.email,
          rawKey: result.notify.rawKey,
          monthlyLimit: result.notify.monthlyLimit ?? 0,
          plan: result.notify.plan,
        }).catch(() => {});
      } else {
        await sendApiKeyEmail({
          to: result.notify.email,
          rawKey: result.notify.rawKey,
          credits: result.notify.credits,
          bundle: result.notify.bundle,
        }).catch(() => {});
      }
    }
  }
  for (const t of telegram) {
    operated.push({
      stage: stage.label,
      kind: 'achat Stripe (Telegram, notifyPurchaseTelegram)',
      text: t,
    });
  }
  await settle();
  note(
    'Mails d’achat et Telegram des achats : rejoués comme la route le fait après le webhook (sautés sous vitest).',
  );
  flush();
}

// ─── Aides sur la base et sur l'application ────────────────────────────────────────

const VALID_IBAN = 'CH9300762011623852957';
let ip = 0;
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 40));
let facilitator: Awaited<ReturnType<typeof startFakeFacilitator>>;
const originalEnv = { ...process.env };

async function api(path: string, key: string, init: RequestInit = {}): Promise<Response> {
  ip += 1;
  return buildApp().request(`https://api.ibanforge.com${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${key}`,
      'x-real-ip': `198.51.100.${(ip % 250) + 1}`,
      ...(init.headers as Record<string, string> | undefined),
    },
  });
}
const validate = (key: string): Promise<Response> =>
  api('/v1/iban/validate', key, { method: 'POST', body: JSON.stringify({ iban: VALID_IBAN }) });

const SHOWN = /^(x-quota|x-credits|x-charged-from)/i;
function shownHeaders(res: Response): string {
  const lines: string[] = [];
  res.headers.forEach((v, k) => {
    if (SHOWN.test(k)) lines.push(`${k}: ${v}`);
  });
  return lines.sort().join('\n');
}

interface Ctx {
  email: string;
  keyHash: string;
  prefix: string;
  rawKey: string;
  subId?: string;
  calls: number;
}

/** Un appel payant, à travers toute l'application ; ce que le client reçoit est imprimé. */
async function call(ctx: Ctx, what: string, opts: { body402?: boolean } = {}): Promise<Response> {
  ctx.calls += 1;
  const res = await validate(ctx.rawKey);
  const text = await res.text();
  w(`**Appel ${what}** : \`POST /v1/iban/validate\` → HTTP ${res.status}`);
  w();
  const h = shownHeaders(res);
  if (h) fence(h);
  if (res.status !== 200 || opts.body402) {
    w('Corps de la réponse :');
    w();
    try {
      fence(JSON.stringify(JSON.parse(text), null, 2), 'json');
    } catch {
      fence(text);
    }
  }
  await settle();
  return res;
}

function row(keyHash: string) {
  return getStatsDB()
    .prepare(
      `SELECT active, monthly_limit, credits_remaining, no_recredit, tier,
              stripe_subscription_id, subscription_ended_at
         FROM api_keys WHERE key_hash = ?`,
    )
    .get(keyHash) as {
    active: number;
    monthly_limit: number | null;
    credits_remaining: number | null;
    no_recredit: number;
    tier: string;
    stripe_subscription_id: string | null;
    subscription_ended_at: string | null;
  };
}
function counters(keyHash: string): string {
  const db = getStatsDB();
  const civil = db
    .prepare('SELECT month, count FROM api_usage WHERE key_hash = ? ORDER BY month')
    .all(keyHash) as Array<{ month: string; count: number }>;
  const anch = db
    .prepare(
      'SELECT period_start, count FROM api_usage_period WHERE key_hash = ? ORDER BY period_start',
    )
    .all(keyHash) as Array<{ period_start: string; count: number }>;
  const parts = [
    ...civil.map((r) => `mois ${r.month} : ${r.count}`),
    ...anch.map((r) => `période ancrée ${r.period_start} : ${r.count}`),
  ];
  return parts.length ? parts.join(' ; ') : 'aucun';
}
/** L'état de la clé en base, sur une ligne lisible. */
function etatBase(ctx: Ctx): void {
  const r = row(ctx.keyHash);
  const aboActif = r.stripe_subscription_id !== null && r.subscription_ended_at === null;
  const per = currentPeriodFor(ctx.keyHash);
  fence(
    [
      `monthly_limit      = ${r.monthly_limit}`,
      `credits_remaining  = ${r.credits_remaining}`,
      `no_recredit        = ${r.no_recredit}`,
      `tier               = ${r.tier}`,
      `active             = ${r.active}`,
      `abonnement actif   = ${aboActif ? 'oui' : 'non'} (stripe_subscription_id = ${r.stripe_subscription_id ? 'posé' : 'aucun'}, subscription_ended_at = ${r.subscription_ended_at ? 'posé (horloge réelle de SQLite, valeur non reprise)' : 'null'})`,
      `période courante   = ${per.anchored ? 'ancrée' : 'mois civil'}, début ${per.start}, remise à zéro ${per.resetsAt}`,
      `compteurs en base  = ${counters(ctx.keyHash)}`,
    ].join('\n'),
  );
}
/** Le même état plus les deux lectures du client, avec la clé. */
async function etat(ctx: Ctx, complet = true): Promise<void> {
  w('État de la clé en base :');
  w();
  etatBase(ctx);
  if (!complet) return;
  for (const path of ['/v1/keys/usage', '/v1/credits/balance']) {
    const res = await api(path, ctx.rawKey);
    const t = await res.text();
    w(`\`GET ${path}\` (avec la clé) → HTTP ${res.status}`);
    w();
    try {
      fence(JSON.stringify(JSON.parse(t), null, 2), 'json');
    } catch {
      fence(t);
    }
  }
}

function ageKey(keyHash: string): void {
  getStatsDB()
    .prepare("UPDATE api_keys SET created_at = '2026-11-01 00:00:00' WHERE key_hash = ?")
    .run(keyHash);
}
/** Écrit directement le compteur de la période courante de la clé (raccourci d'essai). */
function setUsage(ctx: Ctx, count: number): void {
  const per = currentPeriodFor(ctx.keyHash);
  const db = getStatsDB();
  if (per.anchored) {
    db.prepare(
      `INSERT INTO api_usage_period (key_hash, period_start, count) VALUES (?, ?, ?)
       ON CONFLICT(key_hash, period_start) DO UPDATE SET count = excluded.count`,
    ).run(ctx.keyHash, per.start, count);
  } else {
    db.prepare(
      `INSERT INTO api_usage (key_hash, month, count) VALUES (?, ?, ?)
       ON CONFLICT(key_hash, month) DO UPDATE SET count = excluded.count`,
    ).run(ctx.keyHash, per.month, count);
  }
}
function setCredits(ctx: Ctx, n: number): void {
  getStatsDB()
    .prepare('UPDATE api_keys SET credits_remaining = ? WHERE key_hash = ?')
    .run(n, ctx.keyHash);
}
function allThresholds(ctx: Ctx): void {
  writeThresholds(ctx.keyHash, [50, 80, 90, 100]);
  note(
    'Réglage d’essai : la clé reçoit les alertes à 50, 80, 90 et 100 % (par défaut un client n’a que 80 %), pour voir tous les textes.',
  );
}

function ctxOf(email: string, rawKey: string): Ctx {
  const v = validateApiKey(rawKey);
  ageKey(v.keyHash);
  return { email, keyHash: v.keyHash, prefix: rawKey.slice(0, 12), rawKey, calls: 0 };
}

/** Pro acheté seul : une clé est frappée (aucune référence), le client reçoit sa clé par mail. */
async function buyProNewKey(email: string, plan: 'pro' | 'oem' = 'pro'): Promise<Ctx> {
  const subscriptionId = `sub_test_${uniq('abo')}`;
  const result = processStripeEvent(
    proCheckout({
      sessionId: `cs_test_${uniq('pro').replace(/-/g, '_')}`,
      subscriptionId,
      email,
      plan,
    }),
  );
  expect(result.notify?.rawKey).toMatch(/^ifk_/);
  const ctx = ctxOf(email, result.notify!.rawKey);
  ctx.subId = subscriptionId;
  await replayWebhook(
    plan === 'oem'
      ? '`checkout.session.completed` (abonnement Éditeur/OEM, sans référence de recharge)'
      : '`checkout.session.completed` (abonnement Pro, sans référence de recharge)',
    result,
  );
  return ctx;
}
async function buyPack(
  ctx: Ctx,
  bundle: '1k' | '5k' | '25k',
  payerEmail: string | null,
): Promise<string> {
  const ref = ensureTopupRef(ctx.keyHash)!;
  const sessionId = `cs_test_${uniq(`pack${bundle}`).replace(/-/g, '_')}`;
  const result = processStripeEvent(packCheckout({ sessionId, bundle, ref, email: payerEmail }));
  await replayWebhook(
    `\`checkout.session.completed\` (pack ${bundle} par la référence de recharge de la clé)`,
    result,
  );
  return sessionId;
}
async function endSubscription(ctx: Ctx): Promise<void> {
  const result = processStripeEvent(subscriptionDeleted(ctx.subId!));
  await replayWebhook('`customer.subscription.deleted` (fin réelle de l’abonnement)', result);
}

/** Fait franchir `pct` % de `limit` par un VRAI appel (le compteur est posé juste avant le seuil). */
async function crossThreshold(ctx: Ctx, pct: number, limit: number): Promise<void> {
  const target = Math.ceil((limit * pct) / 100);
  setUsage(ctx, target - 1);
  stage.label = `${scenarioNo}.${stepNo}`;
  note(
    `Raccourci d’essai : compteur de la période écrit à ${target - 1} sur ${limit}, puis un vrai appel le fait passer à ${target} (${pct} %).`,
  );
  await call(ctx, `qui franchit ${pct} % (${target} sur ${limit})`);
  flush();
}

// ─── Mise en place ───────────────────────────────────────────────────────────

beforeAll(async () => {
  facilitator = await startFakeFacilitator();
  vi.useFakeTimers({ toFake: ['Date'] });
  w('# Instantané : les textes d’une clé abonnée et/ou porteuse de pack');
  w();
  w(
    'Écrit par `src/lib/scenarios-abo-pack.test.ts` à chaque exécution. Rien de réel : base d’essai, relais de courrier et canal de l’exploitant simulés, aucun réseau. Adresses inventées (anonymisées en `client-N@example.net`), préfixes de clé et références de recharge remplacés par des repères stables (`ifk_CLEnnnn`, `ifr_REFn`).',
  );
  w();
  w('Ce document dit ce qui part, mot pour mot. Il ne juge aucun texte.');
  w();
  w('Raccourcis d’essai, dits à chaque endroit où ils servent :');
  w();
  w(
    '- le compteur du mois (`api_usage`, ou `api_usage_period` pour une clé ancrée) et le solde de crédits sont écrits directement en base pour franchir les seuils ; l’appel qui franchit le seuil est un vrai appel à travers l’application complète ;',
  );
  w(
    '- les mails d’achat et le Telegram des achats, sautés par la route Stripe sous `VITEST`, sont rejoués avec les mêmes fonctions et les mêmes arguments que la route ;',
  );
  w(
    '- le temps est simulé (`Date` seulement), l’âge de chaque clé est fixé à plus de 24 heures (sinon aucun mail automatique ne part).',
  );
  w();
});

afterAll(async () => {
  vi.useRealTimers();
  // L'instantané ne s'écrit que sur demande (AUDIT_TEXTES=1) : la CI joue les
  // scénarios et leurs assertions sans rien écrire sur le disque.
  if (process.env.AUDIT_TEXTES === '1') {
    mkdirSync(
      fileURLToPath(new URL('../../docs/internal/audit-textes-abo-pack/', import.meta.url)),
      {
        recursive: true,
      },
    );
    writeFileSync(DOC_PATH, doc.join('\n') + '\n', 'utf8');
  }
  await facilitator.close();
  process.env = originalEnv;
  closeAll();
});

beforeEach(() => {
  process.env = { ...originalEnv };
  process.env.NODE_ENV = 'test';
  process.env.X402_ENABLED = 'true';
  process.env.WALLET_ADDRESS = '0x00000000000000000000000000000000000000A1';
  process.env.FACILITATOR_URL = facilitator.url;
  delete process.env.CDP_API_KEY_ID;
  delete process.env.CDP_API_KEY_SECRET;
  delete process.env.IBANFORGE_FREE_MODE;
  delete process.env.TELEGRAM_BOT_TOKEN;
  delete process.env.TELEGRAM_CHAT_ID;
  resetX402Paywall();
  relayed.splice(0, relayed.length);
  operated.splice(0, operated.length);
  vi.setSystemTime(new Date('2026-12-10T10:00:00.000Z'));
});

/** Chaque scénario est joué jusqu'au bout ; une interruption est écrite dans l'instantané puis relancée. */
async function play(name: string, fn: () => Promise<void>): Promise<void> {
  try {
    await fn();
    w('_Scénario joué jusqu’au bout._');
    w();
  } catch (err) {
    w(
      `**Scénario interrompu** (${name}) : ${scrub(err instanceof Error ? err.message : String(err))}`,
    );
    w();
    throw err;
  }
}

const addr = (tag: string): string => `${tag}-${RUN}-${++seq}@example.net`;

// ─── Les scénarios ─────────────────────────────────────────────────────────────

describe('textes d’une clé abonnée et/ou porteuse de pack', () => {
  it('1. Pro, pack de 25 000, résiliation programmée, fin réelle, épuisement, mois suivant', async () => {
    scenarioTitle(
      'Pro, puis pack de 25 000 sur la même clé, résiliation programmée, fin réelle',
      'Date simulée au départ : 10.12.2026, avant la bascule du 28.12.2026 (mois civil).',
    );
    await play('1', async () => {
      step('Achat de Pro (abonnement à 29 $, nouvelle clé)');
      const ctx = await buyProNewKey(addr('pro'));
      allThresholds(ctx);
      await etat(ctx);

      step('Achat d’un pack de 25 000 crédits sur la même clé (par la référence de recharge)');
      await buyPack(ctx, '25k', ctx.email);
      await etat(ctx);

      step(
        'Résiliation programmée pour la fin de période (`customer.subscription.updated`, `cancel_at_period_end: true`)',
      );
      const upd = processStripeEvent(subscriptionUpdatedCancelAtEnd(ctx.subId!));
      await replayWebhook('`customer.subscription.updated` avec `cancel_at_period_end: true`', upd);
      etatBase(ctx);

      step('Appels pendant la période : 50 %, 80 %, 90 % puis 100 % de l’abonnement');
      for (const pct of [50, 80, 90, 100]) await crossThreshold(ctx, pct, PRO_MONTHLY_LIMIT);

      step('Appels au-delà de l’abonnement : la facturation passe aux crédits');
      await call(ctx, 'juste après les 10 000');
      flush();
      await etat(ctx);

      step('Les crédits arrivent à 10 % du pack (2 500 sur 25 000), abonnement toujours vivant');
      setCredits(ctx, 2501);
      note(
        'Raccourci d’essai : solde de crédits écrit à 2 501, puis un vrai appel le fait passer à 2 500.',
      );
      await call(ctx, 'qui fait passer les crédits à 2 500');
      flush();

      step('Fin réelle de l’abonnement (`customer.subscription.deleted`)');
      await endSubscription(ctx);
      await etat(ctx);

      step('Appels après la fin : l’abonnement n’est plus là, les crédits restent');
      await call(ctx, 'après la fin');
      flush();
      etatBase(ctx);

      step('Épuisement des crédits jusqu’au 402');
      setCredits(ctx, 1);
      note('Raccourci d’essai : solde de crédits écrit à 1.');
      await call(ctx, 'qui prend le dernier crédit');
      flush();
      await call(ctx, 'sans plus aucun crédit', { body402: true });
      flush();
      await etat(ctx);

      step('Passage au mois suivant (01.01.2027)');
      vi.setSystemTime(new Date('2027-01-01T09:00:00.000Z'));
      await call(ctx, 'le 1er janvier 2027', { body402: true });
      flush();
      await etat(ctx);
      expect(ctx.calls).toBeGreaterThan(5);
    });
  });

  it('2. Pro + pack, période ancrée, résiliation et fin le jour de la remise à zéro', async () => {
    scenarioTitle(
      'Pro + pack, période ancrée sur la facturation, fin le jour de la remise à zéro',
      'Une ligne `subscription_periods` est posée à la main (comme `email.abo-et-pack.test.ts`) : ancre au 10 de chaque mois (début de période 2026-11-09T23:00Z, soit le 10.11.2026 à 00:00 à Zurich). Date simulée au départ : 05.12.2026. La remise à zéro suivante tombe le 10.12.2026 à 00:00 à Zurich (09.12.2026 23:00 UTC).',
    );
    await play('2', async () => {
      vi.setSystemTime(new Date('2026-12-05T10:00:00.000Z'));
      step('Achat de Pro, ancre de facturation posée, puis pack de 25 000');
      const ctx = await buyProNewKey(addr('anc'));
      getStatsDB()
        .prepare(
          `INSERT INTO subscription_periods (key_hash, subscription_id, anchor_start, last_period_start)
           VALUES (?, ?, '2026-11-09T23:00:00.000Z', '2026-11-09T23:00:00.000Z')`,
        )
        .run(ctx.keyHash, ctx.subId);
      allThresholds(ctx);
      await buyPack(ctx, '25k', ctx.email);
      await etat(ctx);
      expect(currentPeriodFor(ctx.keyHash).anchored).toBe(true);

      step('Appels : 80 % puis 100 % de la période ancrée, puis les crédits');
      await crossThreshold(ctx, 80, PRO_MONTHLY_LIMIT);
      await crossThreshold(ctx, 100, PRO_MONTHLY_LIMIT);
      await call(ctx, 'au-delà de l’abonnement');
      flush();
      setCredits(ctx, 2501);
      note(
        'Raccourci d’essai : solde de crédits écrit à 2 501, puis un vrai appel le fait passer à 2 500.',
      );
      await call(ctx, 'qui fait passer les crédits à 2 500');
      flush();
      await etat(ctx);

      step('Le jour de la remise à zéro (10.12.2026, 08:00 UTC) : la période repart');
      vi.setSystemTime(new Date('2026-12-10T08:00:00.000Z'));
      await call(ctx, 'dans la nouvelle période');
      flush();
      await etat(ctx);

      step('Résiliation programmée, puis fin réelle, le même jour');
      const upd = processStripeEvent(subscriptionUpdatedCancelAtEnd(ctx.subId!));
      await replayWebhook('`customer.subscription.updated` avec `cancel_at_period_end: true`', upd);
      await endSubscription(ctx);
      await etat(ctx);

      step('Appels après la fin');
      await call(ctx, 'après la fin');
      flush();
      etatBase(ctx);
      setCredits(ctx, 0);
      note('Raccourci d’essai : solde de crédits écrit à 0.');
      await call(ctx, 'sans abonnement ni crédit', { body402: true });
      flush();
    });
  });

  it('3. Pack sur clé gratuite, puis Pro, puis fin de Pro', async () => {
    scenarioTitle(
      'Pack d’abord sur une clé gratuite, puis Pro, puis fin de Pro',
      'Clé gratuite (200 requêtes par mois) créée avec une adresse joignable. Pack de 5 000 crédits, puis Pro posé sur la même clé par la référence de recharge, puis fin de Pro. Date : 10.12.2026.',
    );
    await play('3', async () => {
      step('Clé gratuite créée, pack de 5 000 sur la même clé');
      const email = addr('free');
      const made = generateApiKey(email)!;
      const ctx = ctxOf(email, made.api_key);
      allThresholds(ctx);
      await buyPack(ctx, '5k', email);
      await etat(ctx);

      step('Appels sur le gratuit : 50, 80, 90, 100 % de 200, puis les crédits');
      for (const pct of [50, 80, 90, 100]) await crossThreshold(ctx, pct, 200);
      await call(ctx, 'au-delà des 200 gratuits');
      flush();

      step('Pro posé sur la même clé (pack déjà là)');
      const subscriptionId = `sub_test_${uniq('free_pro')}`;
      ctx.subId = subscriptionId;
      const ref = ensureTopupRef(ctx.keyHash)!;
      const attached = processStripeEvent(
        proCheckout({
          sessionId: `cs_test_${uniq('free_pro').replace(/-/g, '_')}`,
          subscriptionId,
          ref,
          email,
        }),
      );
      await replayWebhook(
        '`checkout.session.completed` (Pro par la référence de recharge d’une clé gratuite qui a un pack)',
        attached,
      );
      await etat(ctx);

      step('Appels sous Pro : 80 % et 100 % de 10 000, puis crédits à 10 %');
      await crossThreshold(ctx, 80, PRO_MONTHLY_LIMIT);
      await crossThreshold(ctx, 100, PRO_MONTHLY_LIMIT);
      setCredits(ctx, 501);
      note(
        'Raccourci d’essai : solde de crédits écrit à 501 (le pack d’origine est de 5 000), puis un vrai appel.',
      );
      await call(ctx, 'qui fait passer les crédits à 500');
      flush();

      step('Fin de Pro');
      await endSubscription(ctx);
      await etat(ctx);

      step('Que retrouve la clé ? Appels après la fin de Pro');
      await call(ctx, 'juste après la fin de Pro');
      flush();
      setUsage(ctx, 159);
      note(
        'Raccourci d’essai : compteur du mois écrit à 159 sur 200 (le gratuit revenu), puis un vrai appel.',
      );
      await call(ctx, 'qui franchit 80 % du gratuit retrouvé (160 sur 200)');
      flush();
      setCredits(ctx, 0);
      setUsage(ctx, 200);
      note('Raccourci d’essai : crédits à 0 et compteur à 200.');
      await call(ctx, 'gratuit épuisé et sans crédit', { body402: true });
      flush();
      await etat(ctx);
    });
  });

  it('4. Réabonnement à Pro sur la même clé après une fin, crédits restants', async () => {
    scenarioTitle(
      'Réabonnement à Pro sur la même clé après une fin, avec des crédits restants',
      'Pro acheté (clé née de l’abonnement), pack de 5 000, fin de Pro, puis nouveau Pro sur la même clé par sa référence. Date : 10.12.2026.',
    );
    await play('4', async () => {
      step('Pro, pack de 5 000, fin de Pro');
      const ctx = await buyProNewKey(addr('rea'));
      allThresholds(ctx);
      await buyPack(ctx, '5k', ctx.email);
      setCredits(ctx, 3200);
      note('Raccourci d’essai : solde de crédits écrit à 3 200 (des crédits ont servi).');
      await endSubscription(ctx);
      await etat(ctx);

      step('Appel avant le réabonnement : allocation à 0, crédits seuls');
      await call(ctx, 'sans abonnement');
      flush();

      step('Réabonnement à Pro sur la même clé (référence de recharge de la clé)');
      const newSub = `sub_test_${uniq('rea2')}`;
      const ref = ensureTopupRef(ctx.keyHash)!;
      const again = processStripeEvent(
        proCheckout({
          sessionId: `cs_test_${uniq('rea2').replace(/-/g, '_')}`,
          subscriptionId: newSub,
          ref,
          email: ctx.email,
        }),
      );
      ctx.subId = newSub;
      await replayWebhook(
        '`checkout.session.completed` (Pro de nouveau, par la référence de recharge, clé à crédits restants)',
        again,
      );
      await etat(ctx);

      step('Appels sous le nouveau Pro : 80 % et 100 %, puis crédits');
      await crossThreshold(ctx, 80, PRO_MONTHLY_LIMIT);
      await crossThreshold(ctx, 100, PRO_MONTHLY_LIMIT);
      await call(ctx, 'au-delà de l’abonnement');
      flush();
      await etat(ctx);
    });
  });

  it('5. Clé gratuite + pack', async () => {
    scenarioTitle(
      'Clé gratuite + pack',
      'Clé gratuite (200 par mois) et pack de 1 000 crédits. Date : 10.12.2026.',
    );
    await play('5', async () => {
      step('Clé gratuite, pack de 1 000');
      const email = addr('gp');
      const ctx = ctxOf(email, generateApiKey(email)!.api_key);
      allThresholds(ctx);
      await buyPack(ctx, '1k', email);
      await etat(ctx);

      step('Seuils du gratuit : 50, 80, 90, 100 % de 200');
      for (const pct of [50, 80, 90, 100]) await crossThreshold(ctx, pct, 200);

      step('Au-delà du gratuit : les crédits, puis les 10 % du pack');
      await call(ctx, 'au-delà des 200 gratuits');
      flush();
      setCredits(ctx, 101);
      note('Raccourci d’essai : solde de crédits écrit à 101 sur 1 000, puis un vrai appel.');
      await call(ctx, 'qui fait passer les crédits à 100');
      flush();

      step('Épuisement : dernier crédit, puis 402');
      setCredits(ctx, 1);
      await call(ctx, 'qui prend le dernier crédit');
      flush();
      await call(ctx, 'sans crédit', { body402: true });
      flush();
      await etat(ctx);

      step('Passage au mois suivant (01.01.2027) : le gratuit revient');
      vi.setSystemTime(new Date('2027-01-01T09:00:00.000Z'));
      await call(ctx, 'le 1er janvier 2027');
      flush();
      await etat(ctx);
    });
  });

  it('6. Pack seul, clé née d’un achat par carte', async () => {
    scenarioTitle(
      'Pack seul (clé née d’un achat par carte, sans référence)',
      'Pack de 5 000 acheté par carte sans référence de recharge : une clé est frappée, le client la reçoit par mail. Date : 10.12.2026.',
    );
    await play('6', async () => {
      step('Achat du pack, clé frappée');
      const email = addr('seul');
      const sessionId = `cs_test_${uniq('seul').replace(/-/g, '_')}`;
      const result = processStripeEvent(packCheckout({ sessionId, bundle: '5k', email }));
      expect(result.notify?.rawKey).toMatch(/^ifk_/);
      const ctx = ctxOf(email, result.notify!.rawKey);
      await replayWebhook('`checkout.session.completed` (pack de 5 000, sans référence)', result);
      await etat(ctx);

      step('Appels, puis 10 % du pack (500 sur 5 000)');
      await call(ctx, 'premier appel');
      flush();
      setCredits(ctx, 501);
      note('Raccourci d’essai : solde de crédits écrit à 501, puis un vrai appel.');
      await call(ctx, 'qui fait passer les crédits à 500');
      flush();

      step('Épuisement : dernier crédit, puis 402');
      setCredits(ctx, 1);
      await call(ctx, 'qui prend le dernier crédit');
      flush();
      await call(ctx, 'sans crédit', { body402: true });
      flush();
      await etat(ctx);
    });
  });

  it('7. Abonnement Éditeur/OEM + pack', async () => {
    scenarioTitle(
      'Abonnement Éditeur/OEM + pack',
      'Abonnement Éditeur/OEM (plafond de 50 000 par mois, 149 $) acheté, puis pack de 5 000 sur la même clé. Date : 10.12.2026.',
    );
    await play('7', async () => {
      step('Achat de l’abonnement Éditeur/OEM');
      const ctx = await buyProNewKey(addr('oem'), 'oem');
      allThresholds(ctx);
      await etat(ctx, false);
      expect(row(ctx.keyHash).monthly_limit).not.toBe(PRO_MONTHLY_LIMIT);
      const limit = row(ctx.keyHash).monthly_limit!;

      step('Pack de 5 000 sur la même clé');
      await buyPack(ctx, '5k', ctx.email);
      await etat(ctx);

      step(`Appels : 50, 80, 90, 100 % de ${limit}, puis crédits`);
      for (const pct of [50, 80, 90, 100]) await crossThreshold(ctx, pct, limit);
      await call(ctx, 'au-delà de l’abonnement');
      flush();
      setCredits(ctx, 501);
      note('Raccourci d’essai : solde de crédits écrit à 501, puis un vrai appel.');
      await call(ctx, 'qui fait passer les crédits à 500');
      flush();

      step('Épuisement des crédits : 402 avec l’abonnement vivant');
      setCredits(ctx, 0);
      await call(ctx, 'sans crédit, allocation épuisée', { body402: true });
      flush();
      await etat(ctx);

      step('Fin de l’abonnement');
      await endSubscription(ctx);
      await etat(ctx, false);
    });
  });

  it('8. Clé à no_recredit + pack', async () => {
    scenarioTitle(
      'Clé à `no_recredit` + pack',
      'Clé gratuite dont le drapeau `no_recredit` est posé à la main (allocation comptée sur la vie de la clé, jamais remise à zéro). Pack de 1 000. Date : 10.12.2026.',
    );
    await play('8', async () => {
      step('Clé gratuite à `no_recredit = 1`, pack de 1 000');
      const email = addr('norec');
      const ctx = ctxOf(email, generateApiKey(email)!.api_key);
      getStatsDB()
        .prepare('UPDATE api_keys SET no_recredit = 1 WHERE key_hash = ?')
        .run(ctx.keyHash);
      allThresholds(ctx);
      await buyPack(ctx, '1k', email);
      await etat(ctx);

      step('Seuils de l’allocation de vie : 50, 80, 90, 100 % de 200');
      for (const pct of [50, 80, 90, 100]) await crossThreshold(ctx, pct, 200);

      step('Au-delà : crédits, 10 % du pack, 402');
      await call(ctx, 'au-delà des 200');
      flush();
      setCredits(ctx, 101);
      await call(ctx, 'qui fait passer les crédits à 100');
      flush();
      setCredits(ctx, 0);
      await call(ctx, 'sans crédit', { body402: true });
      flush();

      step('Mois suivant (01.01.2027)');
      vi.setSystemTime(new Date('2027-01-01T09:00:00.000Z'));
      await call(ctx, 'le 1er janvier 2027', { body402: true });
      flush();
      await etat(ctx);
    });
  });

  it('9. Pro + pack, remboursement puis contestation du pack', async () => {
    scenarioTitle(
      'Pro + pack, puis remboursement ou contestation du pack',
      'Pro et un pack de 25 000 ; un second pack de 5 000 sert à la contestation. Date : 10.12.2026.',
    );
    await play('9', async () => {
      step('Pro, puis deux packs (25 000 et 5 000)');
      const ctx = await buyProNewKey(addr('rb'));
      allThresholds(ctx);
      const sessionA = await buyPack(ctx, '25k', ctx.email);
      const sessionB = await buyPack(ctx, '5k', ctx.email);
      setCredits(ctx, 27000);
      note('Raccourci d’essai : solde de crédits écrit à 27 000 sur 30 000 (3 000 ont servi).');
      await etat(ctx);

      step('Remboursement total du pack de 25 000 (`charge.refunded`)');
      const refund = processStripeEvent(chargeRefunded(`pi_${sessionA}`, 8000));
      await replayWebhook('`charge.refunded` (total, pack de 25 000)', refund);
      await etat(ctx);

      step('Contestation du pack de 5 000 (`charge.dispute.created`)');
      const dispute = processStripeEvent(disputeCreated(`pi_${sessionB}`));
      await replayWebhook('`charge.dispute.created` (pack de 5 000)', dispute);
      await etat(ctx);

      step('Appels après les reprises');
      await call(ctx, 'après remboursement et litige');
      flush();
    });
  });

  it('10. Pro + pack, échec de paiement du renouvellement', async () => {
    scenarioTitle(
      'Pro + pack, échec de paiement du renouvellement',
      'Pro et pack de 25 000. Stripe envoie `invoice.payment_failed`, puis un statut `past_due`, puis la fin. Date : 10.12.2026.',
    );
    await play('10', async () => {
      step('Pro et pack de 25 000');
      const ctx = await buyProNewKey(addr('pf'));
      allThresholds(ctx);
      await buyPack(ctx, '25k', ctx.email);

      step('`invoice.payment_failed` sur le renouvellement');
      const failed = processStripeEvent(paymentFailed(ctx.subId!));
      await replayWebhook('`invoice.payment_failed`', failed);
      etatBase(ctx);

      step('`customer.subscription.updated` avec le statut `past_due`');
      const pd = processStripeEvent(subscriptionPastDue(ctx.subId!));
      await replayWebhook('`customer.subscription.updated` (`status: past_due`)', pd);
      etatBase(ctx);

      step('Appel pendant l’impayé');
      await call(ctx, 'pendant l’impayé');
      flush();

      step('Fin de l’abonnement après les relances (`customer.subscription.deleted`)');
      await endSubscription(ctx);
      await etat(ctx);
    });
  });

  it('11. Pro + pack, plafond relevé à la main puis remis en cours de mois', async () => {
    scenarioTitle(
      'Pro + pack, plafond relevé à 20 000 à la main, puis remis à 10 000 avec 9 000 déjà consommés',
      'Relèvement par `POST /v1/admin/keys/raise-limit` (secret d’administration d’essai), à travers l’application. Date : 10.12.2026.',
    );
    await play('11', async () => {
      process.env.ADMIN_SECRET = 'secret-administration-d-essai-0123456789';
      const raise = async (limit: number): Promise<void> => {
        ip += 1;
        const res = await buildApp().request(
          'https://api.ibanforge.com/v1/admin/keys/raise-limit',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Admin-Secret': process.env.ADMIN_SECRET!,
              'x-real-ip': `198.51.100.${(ip % 250) + 1}`,
            },
            body: JSON.stringify({ key_prefix: ctx.prefix, monthly_limit: limit }),
          },
        );
        w(`**Plafond posé à ${limit}** : \`POST /v1/admin/keys/raise-limit\` → HTTP ${res.status}`);
        w();
        fence(await res.text(), 'json');
        await settle();
      };
      step('Pro et pack de 25 000');
      const ctx = await buyProNewKey(addr('rl'));
      allThresholds(ctx);
      await buyPack(ctx, '25k', ctx.email);

      step('Plafond relevé à 20 000 à la main');
      await raise(20000);
      flush();
      etatBase(ctx);

      step('Consommation jusqu’à 9 000 sous le plafond de 20 000');
      setUsage(ctx, 8999);
      note(
        'Raccourci d’essai : compteur écrit à 8 999, puis un vrai appel le fait passer à 9 000.',
      );
      await call(ctx, 'qui fait passer le compteur à 9 000 (45 % de 20 000)');
      flush();
      await etat(ctx, false);

      step('Plafond remis à 10 000 en cours de mois, 9 000 déjà consommés');
      await raise(10000);
      flush();
      await etat(ctx);

      step('Appels suivants : 9 001, puis jusqu’à 100 % de 10 000');
      await call(ctx, 'juste après la remise du plafond (9 001)');
      flush();
      setUsage(ctx, 9999);
      note(
        'Raccourci d’essai : compteur écrit à 9 999, puis un vrai appel le fait passer à 10 000.',
      );
      await call(ctx, 'qui atteint 10 000');
      flush();
      await call(ctx, 'au-delà de 10 000 (crédits)');
      flush();
      await etat(ctx);
    });
  });

  // La garde des textes (01.12.2026, après lecture de l'instantané) : les défauts
  // trouvés ne doivent pas revenir. Joue après les onze scénarios (même fichier,
  // ordre de déclaration).
  it('12. les textes recueillis tiennent les règles du 01.12.2026', () => {
    const all = doc.join('\n');
    // Aucun tiret long dans les refus de ce lot (les descriptions de l'API en gardent
    // ailleurs, hors de ce lot).
    expect(all).not.toMatch(/requests used\) \u2014|against a payment \u2014/);
    // Un abonnement résilié pour la fin de sa période n'est pas visible : aucune
    // remise à zéro d'un abonnement n'est promise sans condition.
    expect(all).not.toContain('The counter starts over on');
    expect(all).not.toContain('HTTP 402 until the counter starts over');
    expect(all).not.toMatch(/Remise à zéro le [^\n]*UTC\)?\.(?!\S)/);
    // Une clé avec des crédits n'est jamais invitée à « continuer » en achetant.
    expect(all).not.toContain('About 0 calls left');
    expect(all).not.toMatch(
      /prepaid credits on this key take over[^\n]*\n+Keep it running, pay by card/,
    );
    // Une allocation accordée une fois n'est jamais « free requests for <mois> ».
    expect(all).toContain('requests granted once to this key (they do not start over on the 1st)');
    // Une clé gratuite qui prend Pro en cours de mois reçoit les alertes de son Pro.
    // (dans la section du scénario 3, après la pose de Pro : jamais un numéro
    // d'adresse anonymisée, qui dépend de l'ordre des scénarios)
    const s3 = all.slice(all.indexOf('## Scénario 3 '), all.indexOf('## Scénario 4 '));
    expect(s3.indexOf('### 3.3')).toBeGreaterThan(0);
    expect(s3.slice(s3.indexOf('### 3.3'))).toContain('of your IBANforge Pro plan (80% alert)');
    // Des crédits épuisés sont dits dans le refus qui suit.
    expect(all).toContain('The prepaid credits on this key are used up too');
  });
});
