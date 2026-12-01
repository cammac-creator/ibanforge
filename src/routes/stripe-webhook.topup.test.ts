/**
 * Le webhook carte du lot B1 (chantier « clé unique », 25.09.2026) : un pack
 * payé avec la référence d'une clé la recharge, et seules les issues réelles
 * produisent une notification.
 */
import { afterAll, describe, expect, it } from 'vitest';
import type Stripe from 'stripe';
import { Hono } from 'hono';
import { processStripeEvent, STRIPE_BUNDLES } from './stripe-webhook.js';
import { stripeRetrieve } from './stripe-retrieve.js';
import {
  generateApiKey,
  generateOemKey,
  PRO_MONTHLY_LIMIT,
  validateApiKey,
} from '../lib/api-keys.js';
import { ensureTopupRef, findPurchaseByRef } from '../lib/key-purchases.js';
import { closeAll, getStatsDB } from '../lib/db.js';

afterAll(() => closeAll());

let seq = 0;
function uniq(tag: string): string {
  seq += 1;
  return `${tag}_${Date.now()}_${seq}`;
}

function packEvent(opts: {
  sessionId: string;
  bundle?: string;
  ref?: string | null;
  email?: string | null;
  amountTotal?: number | null;
  currency?: string;
  paymentStatus?: string;
}): Stripe.Event {
  return {
    id: `evt_${uniq('topup')}`,
    type: 'checkout.session.completed',
    data: {
      object: {
        id: opts.sessionId,
        metadata: { bundle: opts.bundle ?? '1k' },
        customer_email: opts.email ?? null,
        customer_details: opts.email ? { email: opts.email } : null,
        payment_status: opts.paymentStatus ?? 'paid',
        amount_total: opts.amountTotal === undefined ? 400 : opts.amountTotal,
        currency: opts.currency ?? 'usd',
        client_reference_id: opts.ref ?? null,
        payment_intent: `pi_${opts.sessionId}`,
      },
    },
  } as unknown as Stripe.Event;
}

describe('recharge par référence', () => {
  it('crédite la clé de la référence, sans en frapper une neuve', () => {
    const key = generateApiKey(`${uniq('card')}@alpha.example.net`)!;
    const ref = ensureTopupRef(key.key_hash)!;
    const keysBefore = (
      getStatsDB().prepare('SELECT COUNT(*) AS n FROM api_keys').get() as { n: number }
    ).n;
    const session = `cs_test_${uniq('card')}`;
    const result = processStripeEvent(
      packEvent({ sessionId: session, ref, bundle: '5k', amountTotal: 2000 }),
    );
    expect(result.status).toBe(200);
    expect(result.body.topup).toEqual({
      key_prefix: key.key_prefix,
      credits_added: 5000,
      outcome: 'credited',
    });
    expect(result.body.key_prefix).toBeUndefined();
    expect(result.notify).toBeUndefined();
    expect(
      (getStatsDB().prepare('SELECT COUNT(*) AS n FROM api_keys').get() as { n: number }).n,
    ).toBe(keysBefore);
    const v = validateApiKey(key.api_key);
    expect(v.creditsRemaining).toBe(5000);
    // Règle A : une clé gratuite rechargée garde son gratuit.
    expect(v.monthlyLimit).toBe(200);
    const p = findPurchaseByRef(`stripe:${session}`)!;
    expect(p).toMatchObject({
      outcome: 'credited',
      rail: 'card',
      amount_minor: 2000,
      stripe_payment_intent: `pi_${session}`,
      topup_ref: ref,
    });
  });

  it('une clé anonyme rechargée par carte passe au palier payant, sans gratuit', () => {
    const key = generateApiKey(null)!;
    const ref = ensureTopupRef(key.key_hash)!;
    processStripeEvent(packEvent({ sessionId: `cs_test_${uniq('anon')}`, ref }));
    const row = getStatsDB()
      .prepare(
        'SELECT tier, monthly_limit, no_recredit, claim_method, credits_remaining FROM api_keys WHERE key_hash = ?',
      )
      .get(key.key_hash);
    expect(row).toEqual({
      tier: 'paid',
      monthly_limit: 0,
      no_recredit: 0,
      claim_method: 'stripe',
      credits_remaining: 1000,
    });
  });
});

describe('notification seulement sur insertion réelle', () => {
  it('une recharge annonce une fois, un rejeu jamais', () => {
    const key = generateApiKey(`${uniq('notify')}@alpha.example.net`)!;
    const ref = ensureTopupRef(key.key_hash)!;
    const event = packEvent({ sessionId: `cs_test_${uniq('notify')}`, ref });
    const first = processStripeEvent(event);
    expect(first.recharge).toMatchObject({
      keyPrefix: key.key_prefix,
      creditsAdded: 1000,
      balance: 1000,
      bundle: '1k',
    });
    // Le contact de service : l'adresse joignable de la clé.
    expect(first.recharge?.to).toContain('@alpha.example.net');
    const again = processStripeEvent(event);
    expect(again.recharge).toBeUndefined();
    expect(again.notify).toBeUndefined();
  });

  it('une clé sans adresse joignable reçoit la recharge à l’adresse du payeur', () => {
    const key = generateApiKey(null)!;
    const ref = ensureTopupRef(key.key_hash)!;
    const result = processStripeEvent(
      packEvent({ sessionId: `cs_test_${uniq('payer')}`, ref, email: 'acme@example.com' }),
    );
    expect(result.recharge?.to).toBe('acme@example.com');
  });
});

describe('montant de la notification = amount_total (constat C3)', () => {
  it('annonce ce que Stripe a encaissé, pas un tarif', () => {
    expect(STRIPE_BUNDLES['1k'].price_usd).toBe(4);
    const minted = processStripeEvent(
      packEvent({ sessionId: `cs_test_${uniq('c3')}`, amountTotal: 350 }),
    );
    expect(minted.notify?.priceUsd).toBe(3.5);
    const key = generateApiKey(`${uniq('c3r')}@alpha.example.net`)!;
    const recharged = processStripeEvent(
      packEvent({
        sessionId: `cs_test_${uniq('c3r')}`,
        ref: ensureTopupRef(key.key_hash)!,
        amountTotal: 400,
      }),
    );
    expect(recharged.recharge?.amountUsd).toBe(4);
    // Une devise autre que le dollar : le prix du pack, faute de mieux.
    const eur = processStripeEvent(
      packEvent({ sessionId: `cs_test_${uniq('c3e')}`, amountTotal: 380, currency: 'eur' }),
    );
    expect(eur.notify?.priceUsd).toBe(4);
  });
});

describe('bundle inconnu : alerte (constat C6)', () => {
  it('répond comme avant, ne frappe rien, et lance une alerte sans donnée client', () => {
    const before = (
      getStatsDB().prepare('SELECT COUNT(*) AS n FROM api_keys').get() as { n: number }
    ).n;
    const result = processStripeEvent(
      packEvent({
        sessionId: `cs_test_${uniq('c6')}`,
        bundle: 'mystery',
        email: 'acme@example.com',
      }),
    );
    expect(result.body).toMatchObject({
      received: true,
      error: 'unknown_bundle',
      bundle: 'mystery',
    });
    expect(result.alert?.key).toMatch(/^stripe:unknown-bundle:/);
    expect(result.alert?.detail).not.toContain('acme@example.com');
    expect(result.alert?.detail).not.toContain('cs_test_');
    expect(
      (getStatsDB().prepare('SELECT COUNT(*) AS n FROM api_keys').get() as { n: number }).n,
    ).toBe(before);
  });
});

/**
 * Par précaution (relecture de sécurité de la PR 259) : Checkout refuse en
 * principe un code promotionnel à 100 % en mode paiement, mais la garde ne
 * doit pas en dépendre. Un pack réglé à zéro ne crédite rien, ni une clé
 * existante par sa référence, ni une clé neuve, et un humain est prévenu.
 */
describe('un pack réglé à zéro (no_payment_required)', () => {
  it('ne crédite ni ne frappe rien, et lève une alerte', () => {
    const key = generateApiKey(`${uniq('zero')}@alpha.example.net`)!;
    const ref = ensureTopupRef(key.key_hash)!;
    const session = `cs_test_${uniq('zero')}`;
    const result = processStripeEvent(
      packEvent({
        sessionId: session,
        ref,
        amountTotal: 0,
        paymentStatus: 'no_payment_required',
      }),
    );
    expect(result.status).toBe(200);
    expect(result.notify).toBeUndefined();
    expect(result.recharge).toBeUndefined();
    expect(result.alert?.key).toMatch(/^stripe:unpaid-pack:/);
    expect(validateApiKey(key.api_key).creditsRemaining).toBeUndefined();
    expect(findPurchaseByRef(`stripe:${session}`)).toBeNull();
    expect(
      (
        getStatsDB()
          .prepare('SELECT COUNT(*) AS n FROM api_keys WHERE stripe_session_id = ?')
          .get(session) as { n: number }
      ).n,
    ).toBe(0);
  });
});

describe('la page de succès reçoit recharged', () => {
  it('sert le préfixe et les crédits ajoutés, jamais la clé ni le solde', async () => {
    const key = generateApiKey(`${uniq('success')}@alpha.example.net`)!;
    const ref = ensureTopupRef(key.key_hash)!;
    const session = `cs_test_${uniq('success')}`;
    processStripeEvent(packEvent({ sessionId: session, ref }));
    const app = new Hono();
    app.route('/', stripeRetrieve);
    const res = await app.request(`/v1/stripe/key/${session}`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toMatchObject({
      recharged: true,
      key_prefix: key.key_prefix,
      credits_added: 1000,
    });
    expect(body.api_key).toBeUndefined();
    expect(JSON.stringify(body)).not.toContain('credits_remaining');
    expect(JSON.stringify(body)).not.toContain(key.api_key);
    // Relisible : aucun secret n'y est, la page peut se recharger.
    expect((await app.request(`/v1/stripe/key/${session}`)).status).toBe(200);
  });

  it('une clé neuve reste servie une seule fois, comme avant', async () => {
    const session = `cs_test_${uniq('fresh')}`;
    processStripeEvent(packEvent({ sessionId: session }));
    const app = new Hono();
    app.route('/', stripeRetrieve);
    const first = (await (await app.request(`/v1/stripe/key/${session}`)).json()) as {
      api_key?: string;
      plan?: string;
    };
    expect(first.api_key).toMatch(/^ifk_/);
    expect(first.plan).toBe('credits');
    expect((await app.request(`/v1/stripe/key/${session}`)).status).toBe(404);
  });
});

describe('recharge d’une clé abonnée (01.12.2026)', () => {
  it('le mail de recharge reçoit l’abonnement, qui passe avant les crédits', () => {
    const sub = uniq('sub');
    const made = generateOemKey(
      `${uniq('pro')}@alpha.example.net`,
      PRO_MONTHLY_LIMIT,
      `cs_${sub}`,
      `sub_${sub}`,
    );
    const { keyHash } = validateApiKey(made.api_key!);
    const ref = ensureTopupRef(keyHash)!;
    const result = processStripeEvent(
      packEvent({ sessionId: `cs_test_${uniq('pro25k')}`, ref, bundle: '25k', amountTotal: 8000 }),
    );
    expect(result.recharge).toMatchObject({
      creditsAdded: 25000,
      planAllowance: { requests: PRO_MONTHLY_LIMIT, plan: 'pro' },
    });
  });

  it('un abonnement Éditeur : plan « subscription » ; terminé : plus rien', () => {
    const sub = uniq('oem');
    const made = generateOemKey(
      `${uniq('oem')}@alpha.example.net`,
      50000,
      `cs_${sub}`,
      `sub_${sub}`,
    );
    const { keyHash } = validateApiKey(made.api_key!);
    const ref = ensureTopupRef(keyHash)!;
    const first = processStripeEvent(
      packEvent({ sessionId: `cs_test_${uniq('oem5k')}`, ref, bundle: '5k', amountTotal: 2000 }),
    );
    expect(first.recharge?.planAllowance).toEqual({ requests: 50000, plan: 'subscription' });
    getStatsDB()
      .prepare("UPDATE api_keys SET subscription_ended_at = datetime('now') WHERE key_hash = ?")
      .run(keyHash);
    const after = processStripeEvent(packEvent({ sessionId: `cs_test_${uniq('oem1k')}`, ref }));
    expect(after.recharge).toBeDefined();
    expect(after.recharge?.planAllowance).toBeUndefined();
  });

  it('une clé sans abonnement n’en reçoit aucun', () => {
    const key = generateApiKey(`${uniq('free')}@alpha.example.net`)!;
    const ref = ensureTopupRef(key.key_hash)!;
    const result = processStripeEvent(packEvent({ sessionId: `cs_test_${uniq('free1k')}`, ref }));
    expect(result.recharge).toBeDefined();
    expect(result.recharge?.planAllowance).toBeUndefined();
  });
});
