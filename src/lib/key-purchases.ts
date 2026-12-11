/**
 * Le registre des achats et la recharge de la même clé (chantier « clé unique »,
 * lot B1, 25.09.2026 ; décision de Claude-Alain du 24.09.2026).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * CE QUE CE MODULE GARANTIT
 * ─────────────────────────────────────────────────────────────────────────────
 * 1. Une ligne par paiement, `payment_ref` unique (`stripe:<session>` ou
 *    `x402:<référence>`). Chaque crédit s'écrit dans la MÊME transaction que sa
 *    ligne : une session Stripe rejouée, ou `async_payment_succeeded` après
 *    `completed` (même session, autre évènement), ne crédite qu'une fois.
 * 2. La référence de recharge (`ifr_` + 128 bits) est tirée au hasard, jamais
 *    dérivée de la clé, rattachée à la LIGNÉE (elle survit à la rotation) et
 *    servie seulement à qui s'est authentifié. Elle ne donne qu'un droit :
 *    payer pour cette clé. Ni lecture, ni solde, ni identité.
 * 3. Jamais un paiement perdu : une référence inconnue, une clé révoquée ou
 *    inactive, deux clés actives sur une lignée, tout cas non nominal frappe
 *    une clé NEUVE comme avant ce lot, et l'appelant alerte. Jamais de
 *    réactivation d'une clé inactive.
 * 4. Sur le rail USDC, rien n'est crédité avant un règlement CONFIRMÉ : la
 *    route ouvre une ligne `pending`, l'enrobage x402 la confirme ou l'échoue
 *    une fois le règlement connu (le SDK exécute la route AVANT de régler).
 *
 * Aucun appel à Stripe ici, ni sur le chemin d'une requête : le lien de
 * paiement existant porte la référence (`?client_reference_id=`), et Stripe la
 * rend dans `checkout.session.completed`.
 */
import { randomBytes } from 'node:crypto';
import type DatabaseType from 'better-sqlite3';
import { getStatsDB } from './db.js';
import { TOPUP_REF_PATTERN } from './payment-links.js';
import {
  activatePendingCreditKeyInTx,
  applyFirstPurchaseInTx,
  attachSubscriptionInTx,
  clawbackCreditsInTx,
  creditKeyInTx,
  endSubscriptionOnKeyInTx,
  failPendingCreditKeyInTx,
  findKeyByStripeSession,
  generateCreditKey,
  generateOemKey,
  generateStripeKey,
  hasActiveSubscription,
  ownAllowanceDefault,
  reinstateCreditsInTx,
  type AllowancePhoto,
} from './api-keys.js';
import { ANONYMOUS_MONTHLY_LIMIT, type KeyTier } from './tiers.js';
import { markLineagePurchase } from './lineage-facts.js';
import { recordCreditsPurchase } from './stats.js';

type Db = DatabaseType.Database;

export type PurchaseRail = 'card' | 'usdc';
export type PurchaseKind = 'pack' | 'subscription';
export type PurchaseOutcome =
  | 'pending'
  | 'credited'
  | 'minted'
  | 'minted_fallback'
  | 'attached'
  | 'failed'
  | 'refunded'
  | 'disputed'
  | 'reinstated';

/**
 * Les issues qui font d'une ligne une VENTE d'un pack : l'argent est arrivé et
 * les crédits sont sur une clé. `pending` et `failed` n'en sont pas, un pack
 * remboursé ou disputé non plus. `reinstated` en est une : un pack disputé dont
 * le litige s'est refermé sans perte, ses crédits rendus (décision de
 * Claude-Alain du 26.09.2026). Fragment SQL, à mettre derrière `outcome IN`.
 */
export const SALE_OUTCOMES_SQL = "('credited', 'minted', 'minted_fallback', 'reinstated')";

/** Les issues qui disent qu'une lignée a payé au moins une fois. */
export const PAID_OUTCOMES_SQL =
  "('credited', 'minted', 'minted_fallback', 'reinstated', 'attached')";

export interface PurchaseRow {
  id: number;
  payment_ref: string;
  rail: PurchaseRail;
  kind: PurchaseKind;
  outcome: PurchaseOutcome;
  lineage_hash: string;
  key_hash: string;
  key_prefix: string;
  bundle: string | null;
  credits: number | null;
  balance_after: number | null;
  amount_minor: number | null;
  currency: string | null;
  quoted_amount_usd: number | null;
  stripe_session_id: string | null;
  stripe_payment_intent: string | null;
  stripe_subscription_id: string | null;
  topup_ref: string | null;
  payer_email: string | null;
  prev_tier: string | null;
  prev_monthly_limit: number | null;
  prev_no_recredit: number | null;
  clawback_credits: number | null;
  issued_by_us: number;
  backfilled: number;
  created_at: string;
  settled_at: string | null;
  ended_at: string | null;
  /** Rail USDC (relecture de la PR 259, D10) : l'adresse qui paie, jamais la signature. */
  payer_address: string | null;
  /** Le nonce de l'autorisation signée. */
  auth_nonce: string | null;
  /** Le hash de transaction rendu par le facilitateur, réglé ou diffusé. */
  tx_hash: string | null;
  /** Le litige Stripe qui a repris les crédits (26.09.2026) ; NULL sinon. */
  dispute_id: string | null;
  /**
   * Pourquoi la fermeture sans perte de ce litige ne rendra PAS les crédits
   * d'elle-même : `second_dispute` (un autre litige ouvert sur le même paiement
   * pendant celui-ci) ou `partial_refund` (un remboursement partiel pendant le
   * litige). NULL : le rendu automatique reste possible.
   */
  reinstate_blocked: string | null;
}

/** Une ligne dont l'argent est arrivé et les crédits sont sur une clé. */
export function isSaleOutcome(outcome: PurchaseOutcome): boolean {
  return (
    outcome === 'credited' ||
    outcome === 'minted' ||
    outcome === 'minted_fallback' ||
    outcome === 'reinstated'
  );
}

// ─── La lignée et la référence de recharge ───────────────────────────────────

/**
 * La lignée d'une clé. `COALESCE` : une clé importée après le démarrage n'a pas
 * encore sa lignée écrite, elle est alors sa propre origine.
 */
export function lineageOf(keyHash: string, db: Db = getStatsDB()): string | null {
  const row = db
    .prepare('SELECT COALESCE(lineage_hash, key_hash) AS lineage FROM api_keys WHERE key_hash = ?')
    .get(keyHash) as { lineage: string } | undefined;
  return row?.lineage ?? null;
}

/** La référence de recharge d'une clé, si elle en a déjà une. Lecture seule. */
export function topupRefFor(keyHash: string, db: Db = getStatsDB()): string | null {
  const row = db
    .prepare(
      `SELECT r.ref FROM key_topup_refs r
         JOIN api_keys k ON r.lineage_hash = COALESCE(k.lineage_hash, k.key_hash)
        WHERE k.key_hash = ?`,
    )
    .get(keyHash) as { ref: string } | undefined;
  return row?.ref ?? null;
}

/**
 * La référence de recharge d'une clé, créée à la première demande : une ligne
 * par lignée au plus (`lineage_hash UNIQUE`), jamais une par requête. La
 * lecture passe d'abord, pour qu'une référence existante ne coûte aucun verrou
 * d'écriture.
 *
 * Jamais régénérée, même à la rotation : un lien d'un ancien mail doit continuer
 * de recharger la clé courante de la lignée.
 *
 * 🚨 Appelée sur des chemins de lecture et sur le 402 : une base qui refuse
 * l'écriture rend `null`, et l'appelant retombe sur l'offre d'une clé neuve.
 * Un verrou ne transforme jamais un 402 en 500.
 */
export function ensureTopupRef(keyHash: string): string | null {
  try {
    const existing = topupRefFor(keyHash);
    if (existing) return existing;
    const db = getStatsDB();
    const lineage = lineageOf(keyHash, db);
    if (!lineage) return null;
    const ref = `ifr_${randomBytes(16).toString('hex')}`;
    db.prepare('INSERT OR IGNORE INTO key_topup_refs (ref, lineage_hash) VALUES (?, ?)').run(
      ref,
      lineage,
    );
    return topupRefFor(keyHash, db);
  } catch (err) {
    console.error(
      '[topup] reference unavailable:',
      err instanceof Error ? err.message : String(err),
    );
    return null;
  }
}

export type RefResolution =
  | { ok: true; keyHash: string; keyPrefix: string; lineageHash: string }
  | { ok: false; reason: 'malformed_ref' | 'unknown_ref' | 'no_active_key' | 'ambiguous' };

/**
 * La clé ACTIVE que vise une référence. Une rotation désactive l'ancienne clé
 * dans sa propre transaction : il y a donc au plus une clé active par lignée,
 * et zéro ou deux se replient (clé neuve, alerte), jamais un crédit deviné.
 */
export function resolveTopupRef(ref: string, db: Db = getStatsDB()): RefResolution {
  if (!TOPUP_REF_PATTERN.test(ref)) return { ok: false, reason: 'malformed_ref' };
  const known = db.prepare('SELECT lineage_hash FROM key_topup_refs WHERE ref = ?').get(ref) as
    { lineage_hash: string } | undefined;
  if (!known) return { ok: false, reason: 'unknown_ref' };
  const keys = db
    .prepare(
      `SELECT key_hash, key_prefix FROM api_keys
        WHERE COALESCE(lineage_hash, key_hash) = ? AND active = 1
        LIMIT 2`,
    )
    .all(known.lineage_hash) as Array<{ key_hash: string; key_prefix: string }>;
  if (keys.length === 0) return { ok: false, reason: 'no_active_key' };
  if (keys.length > 1) return { ok: false, reason: 'ambiguous' };
  return {
    ok: true,
    keyHash: keys[0].key_hash,
    keyPrefix: keys[0].key_prefix,
    lineageHash: known.lineage_hash,
  };
}

// ─── Lectures du registre ────────────────────────────────────────────────────

export function findPurchaseByRef(paymentRef: string, db: Db = getStatsDB()): PurchaseRow | null {
  const row = db.prepare('SELECT * FROM key_purchases WHERE payment_ref = ?').get(paymentRef) as
    PurchaseRow | undefined;
  return row ?? null;
}

export function findPurchaseById(id: number, db: Db = getStatsDB()): PurchaseRow | null {
  const row = db.prepare('SELECT * FROM key_purchases WHERE id = ?').get(id) as
    PurchaseRow | undefined;
  return row ?? null;
}

/** Vrai quand la lignée a payé au moins une fois (pack ou abonnement réglé). */
export function lineageHasPurchase(lineageHash: string, db: Db = getStatsDB()): boolean {
  return !!db
    .prepare(
      `SELECT 1 AS one FROM key_purchases
        WHERE lineage_hash = ? AND outcome IN ${PAID_OUTCOMES_SQL} LIMIT 1`,
    )
    .get(lineageHash);
}

/** Même question, posée depuis une clé. */
export function keyHasPurchase(keyHash: string, db: Db = getStatsDB()): boolean {
  const lineage = lineageOf(keyHash, db);
  return lineage !== null && lineageHasPurchase(lineage, db);
}

/** Les achats d'une lignée en attente de règlement, ou tous (administration). */
export function listPurchases(
  filter: { outcome?: PurchaseOutcome; limit?: number } = {},
  db: Db = getStatsDB(),
): PurchaseRow[] {
  const limit = Math.min(Math.max(Math.trunc(filter.limit ?? 50), 1), 500);
  if (filter.outcome) {
    return db
      .prepare('SELECT * FROM key_purchases WHERE outcome = ? ORDER BY id DESC LIMIT ?')
      .all(filter.outcome, limit) as PurchaseRow[];
  }
  return db
    .prepare('SELECT * FROM key_purchases ORDER BY id DESC LIMIT ?')
    .all(limit) as PurchaseRow[];
}

// ─── Écriture d'une ligne ────────────────────────────────────────────────────

interface NewPurchase {
  paymentRef: string;
  rail: PurchaseRail;
  kind: PurchaseKind;
  outcome: PurchaseOutcome;
  lineageHash: string;
  keyHash: string;
  keyPrefix: string;
  bundle?: string | null;
  credits?: number | null;
  balanceAfter?: number | null;
  amountMinor?: number | null;
  currency?: string | null;
  quotedAmountUsd?: number | null;
  stripeSessionId?: string | null;
  stripePaymentIntent?: string | null;
  stripeSubscriptionId?: string | null;
  topupRef?: string | null;
  payerEmail?: string | null;
  photo?: AllowancePhoto | null;
  settled?: boolean;
}

/** `INSERT OR IGNORE` : rend l'identifiant de la ligne insérée, ou null si la référence existait. */
function insertPurchase(db: Db, p: NewPurchase): number | null {
  const res = db
    .prepare(
      `INSERT OR IGNORE INTO key_purchases
         (payment_ref, rail, kind, outcome, lineage_hash, key_hash, key_prefix, bundle, credits,
          balance_after, amount_minor, currency, quoted_amount_usd, stripe_session_id,
          stripe_payment_intent, stripe_subscription_id, topup_ref, payer_email, prev_tier,
          prev_monthly_limit, prev_no_recredit, settled_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
               CASE WHEN ? = 1 THEN datetime('now') END)`,
    )
    .run(
      p.paymentRef,
      p.rail,
      p.kind,
      p.outcome,
      p.lineageHash,
      p.keyHash,
      p.keyPrefix,
      p.bundle ?? null,
      p.credits ?? null,
      p.balanceAfter ?? null,
      p.amountMinor ?? null,
      p.currency ?? null,
      p.quotedAmountUsd ?? null,
      p.stripeSessionId ?? null,
      p.stripePaymentIntent ?? null,
      p.stripeSubscriptionId ?? null,
      p.topupRef ?? null,
      p.payerEmail ?? null,
      p.photo?.tier ?? null,
      p.photo?.monthlyLimit ?? null,
      p.photo?.noRecredit ?? null,
      p.settled === false ? 0 : 1,
    );
  return res.changes > 0 ? Number(res.lastInsertRowid) : null;
}

/**
 * Crédite une clé existante et écrit sa ligne, dans la transaction de
 * l'appelant. La photo de l'allocation propre n'est prise qu'au PREMIER achat
 * de la lignée (règle A : c'est à elle que la clé revient). Rend null si la clé
 * n'est plus active : l'appelant se replie, rien n'a été écrit.
 */
function creditExistingKeyInTx(
  db: Db,
  target: { keyHash: string; keyPrefix: string; lineageHash: string },
  purchase: Omit<NewPurchase, 'outcome' | 'lineageHash' | 'keyHash' | 'keyPrefix' | 'photo'> & {
    credits: number;
  },
  method: 'stripe' | 'credits',
): { purchaseId: number; balanceAfter: number } | null {
  const first = !lineageHasPurchase(target.lineageHash, db);
  // Le crédit d'abord : s'il ne trouve aucune clé active, rien d'autre ne
  // s'écrit et l'appelant se replie. La photo ne lit ni ne touche les colonnes
  // du solde, elle se prend donc juste après sans rien perdre.
  const balanceAfter = creditKeyInTx(db, target.keyHash, purchase.credits);
  if (balanceAfter === null) return null;
  const photo = first ? applyFirstPurchaseInTx(db, target.keyHash, method) : null;
  const purchaseId = insertPurchase(db, {
    ...purchase,
    outcome: 'credited',
    lineageHash: target.lineageHash,
    keyHash: target.keyHash,
    keyPrefix: target.keyPrefix,
    balanceAfter,
    photo,
  });
  if (purchaseId === null) {
    // La référence existait : l'appelant a vérifié avant, dans la même
    // transaction. Jeter annule le crédit plutôt que de l'écrire deux fois.
    throw new Error(`key purchase ${purchase.paymentRef} already recorded`);
  }
  markLineagePurchase(db, target.lineageHash, target.keyHash);
  return { purchaseId, balanceAfter };
}

// ─── Le rail carte (webhook Stripe) ──────────────────────────────────────────

export interface CardPackPayment {
  sessionId: string;
  bundle: string;
  credits: number;
  amountMinor: number | null;
  currency: string | null;
  paymentIntent: string | null;
  /** L'adresse saisie chez Stripe : contact de service, jamais l'identité de la clé. */
  payerEmail: string | null;
  /** `client_reference_id` de la session, tel quel. */
  clientReferenceId: string | null;
}

export type CardPackOutcome =
  | { kind: 'idempotent'; purchase: PurchaseRow }
  | {
      kind: 'credited';
      purchaseId: number;
      keyHash: string;
      keyPrefix: string;
      creditsAdded: number;
      balanceAfter: number;
    }
  | {
      kind: 'minted';
      purchaseId: number | null;
      keyHash: string | null;
      keyPrefix: string;
      /** La clé brute, seulement sur une frappe NEUVE (null sur un rejeu). */
      rawKey: string | null;
      /** Pourquoi la référence n'a pas servi, quand il y en avait une. */
      fallback: Exclude<RefResolution, { ok: true }>['reason'] | 'key_inactive' | null;
    };

/**
 * Un pack payé par carte, à appeler DANS la transaction du webhook (qui y
 * écrit aussi `processed_webhooks`). Trois issues :
 *
 *  - `idempotent` : cette session a déjà sa ligne. Rien d'autre ne s'écrit ;
 *  - `credited` : la référence mène à exactement une clé active de sa lignée,
 *    créditée sur place ;
 *  - `minted` : pas de référence (page publique, ancien lien, paramètre retiré),
 *    ou une référence qui ne mène pas à une clé active : une clé NEUVE, comme
 *    avant ce lot. `fallback` dit pourquoi, pour l'alerte de l'appelant.
 */
export function applyCardPackPaymentInTx(db: Db, p: CardPackPayment): CardPackOutcome {
  const paymentRef = `stripe:${p.sessionId}`;
  const existing = findPurchaseByRef(paymentRef, db);
  if (existing) return { kind: 'idempotent', purchase: existing };

  let fallback: Exclude<CardPackOutcome, { kind: 'idempotent' | 'credited' }>['fallback'] = null;
  // Une référence qui n'a pas la forme d'une référence de recharge est traitée
  // comme ABSENTE (spec §4.2 ; relecture de la PR 259, D8) : n'importe quel
  // payeur peut retoucher l'URL d'un lien de paiement, et ce n'est pas un
  // paiement perdu. Un journal, jamais une alerte ; la valeur n'est ni gardée
  // ni journalisée.
  const raw = p.clientReferenceId?.trim() || null;
  const ref = raw && TOPUP_REF_PATTERN.test(raw) ? raw : null;
  if (raw && !ref) {
    console.warn(
      `[key-purchases] a card pack carried a client_reference_id that is not a recharge reference (${raw.length} characters): treated as absent, a new key is minted.`,
    );
  }
  if (ref) {
    const target = resolveTopupRef(ref, db);
    if (target.ok) {
      const credited = creditExistingKeyInTx(
        db,
        target,
        {
          paymentRef,
          rail: 'card',
          kind: 'pack',
          bundle: p.bundle,
          credits: p.credits,
          amountMinor: p.amountMinor,
          currency: p.currency,
          stripeSessionId: p.sessionId,
          stripePaymentIntent: p.paymentIntent,
          topupRef: ref,
          payerEmail: p.payerEmail,
        },
        'stripe',
      );
      if (credited) {
        return {
          kind: 'credited',
          purchaseId: credited.purchaseId,
          keyHash: target.keyHash,
          keyPrefix: target.keyPrefix,
          creditsAdded: p.credits,
          balanceAfter: credited.balanceAfter,
        };
      }
      fallback = 'key_inactive';
    } else {
      fallback = target.reason;
    }
  }

  // Une clé neuve, par le chemin d'avant ce lot. `generateStripeKey` est
  // idempotente sur la session : un rejeu ne frappe rien de plus.
  const mint = generateStripeKey(p.payerEmail, p.credits, p.sessionId);
  const minted = findKeyByStripeSession(p.sessionId, db);
  // Ce que Stripe a réellement encaissé, sur la clé que cette session a frappée
  // (premier écrit gagnant, comme avant ce lot).
  if (p.amountMinor != null && p.currency != null) {
    db.prepare(
      `UPDATE api_keys SET amount_paid_minor = ?, amount_paid_currency = ?
        WHERE stripe_session_id = ? AND amount_paid_minor IS NULL`,
    ).run(p.amountMinor, p.currency, p.sessionId);
  }
  let purchaseId: number | null = null;
  if (minted) {
    purchaseId = insertPurchase(db, {
      paymentRef,
      rail: 'card',
      kind: 'pack',
      outcome: fallback ? 'minted_fallback' : 'minted',
      lineageHash: minted.lineage_hash,
      keyHash: minted.key_hash,
      keyPrefix: minted.key_prefix,
      bundle: p.bundle,
      credits: p.credits,
      balanceAfter: p.credits,
      amountMinor: p.amountMinor,
      currency: p.currency,
      stripeSessionId: p.sessionId,
      stripePaymentIntent: p.paymentIntent,
      topupRef: ref,
      payerEmail: p.payerEmail,
      // Née d'un achat : aucune allocation propre à rendre.
      photo: { tier: 'paid', monthlyLimit: 0, noRecredit: 0 },
    });
  }
  return {
    kind: 'minted',
    purchaseId,
    keyHash: minted?.key_hash ?? null,
    keyPrefix: mint.key_prefix,
    rawKey: mint.api_key,
    fallback,
  };
}

/**
 * La ligne d'un abonnement frappé par le webhook (Pro, éditeur) sur une clé
 * NEUVE : pas de référence de recharge, ou une référence qui n'a pas pu servir
 * (`minted_fallback`). Née de l'abonnement, la clé n'a aucune allocation
 * propre à rendre à sa fin (règle A) : sa photo est 0.
 */
export function recordSubscriptionMintInTx(
  db: Db,
  p: {
    sessionId: string;
    plan: string;
    subscriptionId: string | null;
    amountMinor: number | null;
    currency: string | null;
    paymentIntent: string | null;
    payerEmail: string | null;
    outcome?: 'minted' | 'minted_fallback';
    topupRef?: string | null;
  },
): number | null {
  const key = findKeyByStripeSession(p.sessionId, db);
  if (!key) return null;
  return insertPurchase(db, {
    paymentRef: `stripe:${p.sessionId}`,
    rail: 'card',
    kind: 'subscription',
    outcome: p.outcome ?? 'minted',
    lineageHash: key.lineage_hash,
    keyHash: key.key_hash,
    keyPrefix: key.key_prefix,
    bundle: p.plan,
    amountMinor: p.amountMinor,
    currency: p.currency,
    stripeSessionId: p.sessionId,
    stripePaymentIntent: p.paymentIntent,
    stripeSubscriptionId: p.subscriptionId,
    topupRef: p.topupRef ?? null,
    payerEmail: p.payerEmail,
    photo: { tier: 'paid', monthlyLimit: 0, noRecredit: 0 },
  });
}

// ─── L'abonnement sur la même clé (lot B2) ───────────────────────────────────

export interface CardSubscriptionPayment {
  sessionId: string;
  plan: string;
  /** L'allocation mensuelle de la formule (Pro, éditeur). */
  monthlyLimit: number;
  subscriptionId: string | null;
  amountMinor: number | null;
  currency: string | null;
  paymentIntent: string | null;
  /** L'adresse saisie chez Stripe : contact de service, jamais l'identité de la clé. */
  payerEmail: string | null;
  /** `client_reference_id` de la session, tel quel. */
  clientReferenceId: string | null;
  /** L'instant de l'évènement Stripe (secondes) : l'heure du rattachement d'une clé déjà basculée, pas celle du traitement. */
  eventCreated?: number | null;
}

export type SubscriptionFallback =
  | Exclude<RefResolution, { ok: true }>['reason']
  | 'key_inactive'
  /** La clé porte déjà un abonnement vivant (ZG10) : deux factures sur une clé. */
  | 'double_subscription'
  /** Une session sans abonnement : rien à terminer un jour, rien à rattacher. */
  | 'no_subscription';

export type CardSubscriptionOutcome =
  | { kind: 'idempotent'; purchase: PurchaseRow }
  | {
      kind: 'attached';
      purchaseId: number;
      keyHash: string;
      keyPrefix: string;
      monthlyLimit: number;
      /** Ce que la clé retrouvera à la fin de l'abonnement. */
      photo: AllowancePhoto;
    }
  | {
      kind: 'minted';
      purchaseId: number | null;
      keyPrefix: string;
      /** La clé brute, seulement sur une frappe NEUVE (null sur un rejeu). */
      rawKey: string | null;
      monthlyLimit: number;
      fallback: SubscriptionFallback | null;
    };

/**
 * Pose l'abonnement sur la clé active de la référence. La photo de l'allocation
 * propre est prise AVANT d'écrire le Pro, dans la même transaction : c'est elle
 * que la fin de l'abonnement rendra (spec ZG5). Elle est écrite sur CHAQUE ligne
 * d'abonnement, pas seulement au premier achat de la lignée. Au premier achat,
 * une clé anonyme passe au palier payant à 0 et une clé née sous bouclier en
 * sort (`applyFirstPurchaseInTx`, comme une recharge). Rend null si la clé n'est
 * plus active : l'appelant se replie, rien n'a été écrit.
 */
function attachToExistingKeyInTx(
  db: Db,
  target: { keyHash: string; keyPrefix: string; lineageHash: string },
  p: CardSubscriptionPayment & { subscriptionId: string },
  ref: string,
): { purchaseId: number; photo: AllowancePhoto } | null {
  const row = db
    .prepare(
      'SELECT tier, monthly_limit, no_recredit, shield_episode FROM api_keys WHERE key_hash = ? AND active = 1',
    )
    .get(target.keyHash) as
    | {
        tier: KeyTier;
        monthly_limit: number | null;
        no_recredit: number | null;
        shield_episode: string | null;
      }
    | undefined;
  if (!row) return null;
  const first = !lineageHasPurchase(target.lineageHash, db);
  let photo: AllowancePhoto | null;
  if (first && row.tier === 'anonymous') {
    // 🚨 Une clé ANONYME dont le Pro est le PREMIER achat : la photo est prise
    // AVANT la promotion ZG1 (spec §4 : « photo prev_* et promotion ZG1 », dans
    // cet ordre ; décision de la session principale du 25.09.2026, qui fait
    // suivre au code la phrase Q11 publiée : « it returns to what it had before
    // the subscription (its free allowance if it had one…) »). La fin de son Pro
    // lui rend son allocation anonyme ; la clé reste au palier payant, réclamée
    // par paiement, donc hors du rayon du radar. Née sous bouclier, elle
    // retrouve l'allocation normale de son palier, pas le plafond réduit (ZG5).
    // Une clé anonyme qui a d'abord acheté un pack n'arrive pas ici : son
    // premier achat l'a déjà passée à 0 (ZG1), et c'est ce 0 qu'elle avait
    // avant l'abonnement.
    const shielded = row.shield_episode !== null;
    photo = {
      tier: 'anonymous',
      monthlyLimit: shielded
        ? ANONYMOUS_MONTHLY_LIMIT
        : (row.monthly_limit ?? ANONYMOUS_MONTHLY_LIMIT),
      noRecredit: shielded ? 0 : (row.no_recredit ?? 0),
    };
    applyFirstPurchaseInTx(db, target.keyHash, 'stripe');
  } else {
    photo = first
      ? applyFirstPurchaseInTx(db, target.keyHash, 'stripe')
      : {
          tier: row.tier,
          monthlyLimit: row.monthly_limit ?? ownAllowanceDefault(row.tier),
          noRecredit: row.no_recredit ?? 0,
        };
  }
  if (!photo) return null;
  // La clé vient d'être lue active dans cette transaction IMMEDIATE : aucun
  // autre écrivain ne peut l'avoir désactivée entre-temps. Jeter annule tout,
  // photo comprise, plutôt que d'écrire un abonnement à moitié.
  if (
    !attachSubscriptionInTx(
      db,
      target.keyHash,
      p.subscriptionId,
      p.monthlyLimit,
      typeof p.eventCreated === 'number' ? new Date(p.eventCreated * 1000) : undefined,
    )
  ) {
    throw new Error(`subscription ${p.sessionId}: the key turned inactive mid-transaction`);
  }
  const purchaseId = insertPurchase(db, {
    paymentRef: `stripe:${p.sessionId}`,
    rail: 'card',
    kind: 'subscription',
    outcome: 'attached',
    lineageHash: target.lineageHash,
    keyHash: target.keyHash,
    keyPrefix: target.keyPrefix,
    bundle: p.plan,
    amountMinor: p.amountMinor,
    currency: p.currency,
    stripeSessionId: p.sessionId,
    stripePaymentIntent: p.paymentIntent,
    stripeSubscriptionId: p.subscriptionId,
    topupRef: ref,
    payerEmail: p.payerEmail,
    photo,
  });
  if (purchaseId === null) {
    throw new Error(`key purchase stripe:${p.sessionId} already recorded`);
  }
  markLineagePurchase(db, target.lineageHash, target.keyHash);
  return { purchaseId, photo };
}

/**
 * Un abonnement payé par carte (Pro, éditeur), à appeler DANS la transaction du
 * webhook (qui y écrit aussi `processed_webhooks`, et a déjà écarté un
 * abonnement mort par sa pierre tombale). Trois issues :
 *
 *  - `idempotent` : cette session a déjà sa ligne ; rien d'autre ne s'écrit ;
 *  - `attached` : la référence mène à exactement une clé active, sans
 *    abonnement vivant ; l'abonnement se pose sur CETTE clé (T4) ;
 *  - `minted` : pas de référence (page publique, ancien lien), ou une référence
 *    qui n'a pas pu servir : une clé NEUVE, comme avant ce lot. Une clé qui
 *    porte déjà un abonnement vivant n'en reçoit jamais un second (ZG10 :
 *    double facturation silencieuse) : `double_subscription`, et l'appelant
 *    alerte pour qu'un humain rembourse ou résilie.
 */
export function applyCardSubscriptionPaymentInTx(
  db: Db,
  p: CardSubscriptionPayment,
): CardSubscriptionOutcome {
  const paymentRef = `stripe:${p.sessionId}`;
  const existing = findPurchaseByRef(paymentRef, db);
  if (existing) return { kind: 'idempotent', purchase: existing };

  let fallback: SubscriptionFallback | null = null;
  // Même règle que pour un pack (relecture de la PR 259, D8) : une référence
  // qui n'a pas la forme d'une référence de recharge est ABSENTE. Un journal,
  // jamais une alerte ; la valeur n'est ni gardée ni journalisée.
  const raw = p.clientReferenceId?.trim() || null;
  const ref = raw && TOPUP_REF_PATTERN.test(raw) ? raw : null;
  if (raw && !ref) {
    console.warn(
      `[key-purchases] a subscription carried a client_reference_id that is not a recharge reference (${raw.length} characters): treated as absent, a new key is minted.`,
    );
  }
  if (ref) {
    const target = resolveTopupRef(ref, db);
    if (!target.ok) {
      fallback = target.reason;
    } else if (!p.subscriptionId) {
      fallback = 'no_subscription';
    } else if (hasActiveSubscription(target.keyHash, db)) {
      fallback = 'double_subscription';
    } else {
      const attached = attachToExistingKeyInTx(
        db,
        target,
        { ...p, subscriptionId: p.subscriptionId },
        ref,
      );
      if (attached) {
        return {
          kind: 'attached',
          purchaseId: attached.purchaseId,
          keyHash: target.keyHash,
          keyPrefix: target.keyPrefix,
          monthlyLimit: p.monthlyLimit,
          photo: attached.photo,
        };
      }
      fallback = 'key_inactive';
    }
  }

  // Une clé neuve, par le chemin d'avant ce lot, idempotente sur la session.
  const mint = generateOemKey(p.payerEmail, p.monthlyLimit, p.sessionId, p.subscriptionId);
  const purchaseId = recordSubscriptionMintInTx(db, {
    sessionId: p.sessionId,
    plan: p.plan,
    subscriptionId: p.subscriptionId,
    amountMinor: p.amountMinor,
    currency: p.currency,
    paymentIntent: p.paymentIntent,
    payerEmail: p.payerEmail,
    outcome: fallback ? 'minted_fallback' : 'minted',
    topupRef: ref,
  });
  return {
    kind: 'minted',
    purchaseId,
    keyPrefix: mint.key_prefix,
    rawKey: mint.api_key,
    monthlyLimit: mint.monthly_limit,
    fallback,
  };
}

export type SubscriptionEndOutcome =
  /** La fin est posée : la clé a retrouvé son allocation d'avant. */
  | {
      status: 'ended';
      keyHash: string;
      keyPrefix: string;
      allowanceRestoredTo: number;
      /** Vrai quand l'allocation rendue se compte sur la vie de la clé (« 200 une fois »). */
      lifetime: boolean;
      purchase: PurchaseRow | null;
    }
  /** Déjà terminé (rejeu sous un autre identifiant d'évènement) : rien de plus. */
  | { status: 'already_ended'; keyPrefix: string; purchase: PurchaseRow | null }
  /** La clé porte aujourd'hui un AUTRE abonnement : on n'y touche pas. */
  | { status: 'moved_on'; keyPrefix: string; purchase: PurchaseRow | null }
  /** Plus aucune clé active dans la lignée (révoquée), ou deux : rien de touché. */
  | { status: 'no_active_key' | 'ambiguous'; purchase: PurchaseRow | null }
  /** Rien de connu : la résiliation arrive avant la frappe (ordre non garanti). */
  | { status: 'unknown' };

/**
 * La fin d'un abonnement (`customer.subscription.deleted`, T5), à appeler DANS
 * la transaction du webhook.
 *
 *  - La pierre tombale est TOUJOURS posée : une frappe ou un rattachement de cet
 *    abonnement arrivé après sa fin (Stripe ne garantit aucun ordre) refuse.
 *  - L'achat est retrouvé au registre par l'abonnement, puis la clé ACTIVE de sa
 *    lignée : une clé tournée est donc retrouvée même quand la rotation ne
 *    recopiait pas l'abonnement (clés tournées avant la PR 177). Sans ligne au
 *    registre, repli sur la clé active qui porte l'identifiant.
 *  - La clé retrouve la photo prise au rattachement (0 pour une clé née de
 *    l'abonnement), garde ses crédits, son identifiant, et reste active.
 *  - La ligne du registre prend sa date de fin, une fois.
 */
export function endSubscriptionInTx(db: Db, subscriptionId: string): SubscriptionEndOutcome {
  db.prepare('INSERT OR IGNORE INTO dead_subscriptions (subscription_id) VALUES (?)').run(
    subscriptionId,
  );
  const purchase =
    (db
      .prepare(
        `SELECT * FROM key_purchases
          WHERE kind = 'subscription' AND stripe_subscription_id = ?
          ORDER BY id DESC LIMIT 1`,
      )
      .get(subscriptionId) as PurchaseRow | undefined) ?? null;
  if (purchase) {
    db.prepare(
      `UPDATE key_purchases SET ended_at = COALESCE(ended_at, datetime('now')) WHERE id = ?`,
    ).run(purchase.id);
  }
  type KeyRow = {
    key_hash: string;
    key_prefix: string;
    stripe_subscription_id: string | null;
    subscription_ended_at: string | null;
  };
  const keys = (
    purchase
      ? db
          .prepare(
            `SELECT key_hash, key_prefix, stripe_subscription_id, subscription_ended_at
               FROM api_keys
              WHERE COALESCE(lineage_hash, key_hash) = ? AND active = 1 LIMIT 2`,
          )
          .all(purchase.lineage_hash)
      : db
          .prepare(
            `SELECT key_hash, key_prefix, stripe_subscription_id, subscription_ended_at
               FROM api_keys
              WHERE stripe_subscription_id = ? AND active = 1 LIMIT 2`,
          )
          .all(subscriptionId)
  ) as KeyRow[];
  if (!purchase && keys.length === 0) return { status: 'unknown' };
  if (keys.length === 0) return { status: 'no_active_key', purchase };
  if (keys.length > 1) return { status: 'ambiguous', purchase };
  const key = keys[0];
  if (key.stripe_subscription_id && key.stripe_subscription_id !== subscriptionId) {
    return { status: 'moved_on', keyPrefix: key.key_prefix, purchase };
  }
  if (key.subscription_ended_at) {
    return { status: 'already_ended', keyPrefix: key.key_prefix, purchase };
  }
  // La photo de la ligne d'abonnement. Sans ligne (clé écrite hors du webhook),
  // 0 : un abonnement ne crée jamais de gratuit.
  const photo = {
    monthlyLimit: purchase?.prev_monthly_limit ?? 0,
    noRecredit: purchase?.prev_no_recredit ?? 0,
  };
  if (!endSubscriptionOnKeyInTx(db, key.key_hash, subscriptionId, photo)) {
    return { status: 'already_ended', keyPrefix: key.key_prefix, purchase };
  }
  return {
    status: 'ended',
    keyHash: key.key_hash,
    keyPrefix: key.key_prefix,
    allowanceRestoredTo: photo.monthlyLimit,
    lifetime: photo.noRecredit === 1,
    purchase,
  };
}

// ─── Le rail USDC, en deux temps ─────────────────────────────────────────────

/**
 * Ce qu'il faut pour rapprocher un achat USDC à la main (relecture de sécurité
 * de la PR 259, D10) : l'adresse qui paie, le nonce de l'autorisation et le
 * hash de transaction que le facilitateur a rendu. Jamais la signature :
 * l'enrobage x402 ne lit que ces trois champs, chacun à sa forme. Un champ déjà
 * écrit n'est pas effacé ; le hash le plus récent l'emporte (une relance du
 * SDK rend la même transaction).
 */
export function notePurchaseSettlement(
  id: number,
  facts: { payer: string | null; nonce: string | null; transaction: string | null },
): void {
  getStatsDB()
    .prepare(
      `UPDATE key_purchases
          SET payer_address = COALESCE(payer_address, ?),
              auth_nonce    = COALESCE(auth_nonce, ?),
              tx_hash       = COALESCE(?, tx_hash)
        WHERE id = ? AND rail = 'usdc'`,
    )
    .run(facts.payer, facts.nonce, facts.transaction, id);
}

export interface UsdcPackRequest {
  /** `x402:<référence>` */
  paymentRef: string;
  bundle: string;
  credits: number;
  quotedUsd: number;
  /** Le champ `email` du corps : contact de service seulement (ZG8). */
  payerEmail: string | null;
}

/**
 * Premier temps d'une recharge USDC de la clé PRÉSENTÉE : la ligne `pending`,
 * rien d'autre. Rend l'identifiant de la ligne ouverte, ou la ligne existante
 * quand ce paiement a déjà été vu (requête rejouée).
 */
export function openUsdcTopup(
  target: { keyHash: string; keyPrefix: string },
  p: UsdcPackRequest,
): { opened: number } | { existing: PurchaseRow } {
  const db = getStatsDB();
  return db
    .transaction((): { opened: number } | { existing: PurchaseRow } => {
      const existing = findPurchaseByRef(p.paymentRef, db);
      if (existing) return { existing };
      const lineage = lineageOf(target.keyHash, db) ?? target.keyHash;
      const id = insertPurchase(db, {
        paymentRef: p.paymentRef,
        rail: 'usdc',
        kind: 'pack',
        outcome: 'pending',
        lineageHash: lineage,
        keyHash: target.keyHash,
        keyPrefix: target.keyPrefix,
        bundle: p.bundle,
        credits: p.credits,
        quotedAmountUsd: p.quotedUsd,
        payerEmail: p.payerEmail,
        settled: false,
      });
      return { opened: id as number };
    })
    .immediate();
}

/**
 * Premier temps d'un pack USDC SANS clé présentée : la clé neuve naît
 * INACTIVE, sa clé brute gardée pour une récupération unique, et la ligne
 * `pending`. La confirmation l'active ; un refus la laisse morte.
 */
export function openUsdcMint(
  email: string | null,
  p: UsdcPackRequest & { ref: string },
):
  | { opened: number; mint: { api_key: string; key_prefix: string; key_hash: string } }
  | { existing: PurchaseRow } {
  const db = getStatsDB();
  return db
    .transaction(() => {
      const existing = findPurchaseByRef(p.paymentRef, db);
      if (existing) return { existing };
      const mint = generateCreditKey(email, p.credits, p.ref, 'x402-pack', { pending: true });
      const id = insertPurchase(db, {
        paymentRef: p.paymentRef,
        rail: 'usdc',
        kind: 'pack',
        outcome: 'pending',
        lineageHash: mint.key_hash,
        keyHash: mint.key_hash,
        keyPrefix: mint.key_prefix,
        bundle: p.bundle,
        credits: p.credits,
        balanceAfter: p.credits,
        quotedAmountUsd: p.quotedUsd,
        payerEmail: p.payerEmail,
        photo: { tier: 'paid', monthlyLimit: 0, noRecredit: 0 },
        settled: false,
      });
      return { opened: id as number, mint };
    })
    .immediate();
}

export type ConfirmOutcome =
  | { status: 'credited'; keyPrefix: string; balanceAfter: number; purchase: PurchaseRow }
  | { status: 'minted'; keyPrefix: string; purchase: PurchaseRow }
  | {
      status: 'minted_fallback';
      keyPrefix: string;
      purchase: PurchaseRow;
      /** La clé brute d'une frappe de repli, récupérable une fois par la référence. */
      rawKey: string;
    }
  | { status: 'unchanged'; purchase: PurchaseRow }
  | { status: 'not_found' };

/** La clé que CE paiement a frappée, si c'est une frappe en attente. */
function mintedByThisPayment(db: Db, row: PurchaseRow): boolean {
  const ref = row.payment_ref.startsWith('x402:') ? row.payment_ref.slice(5) : null;
  if (!ref) return false;
  return !!db
    .prepare('SELECT 1 AS one FROM api_keys WHERE key_hash = ? AND x402_payment_ref = ?')
    .get(row.key_hash, ref);
}

/**
 * Second temps : le règlement est CONFIRMÉ. Une transaction, et la condition
 * `outcome = 'pending'` en tête : un second appel (rejeu, rapprochement à la
 * main après coup) ne crédite rien de plus.
 *
 *  - frappe : la clé neuve s'active ;
 *  - recharge : la clé ACTIVE de la lignée est créditée (celle d'aujourd'hui si
 *    le porteur a tourné sa clé entre-temps). Plus aucune clé active : une clé
 *    neuve de repli, récupérable une fois par la référence du paiement, et
 *    l'appelant alerte. Jamais de réactivation.
 *
 * Le revenu du jour (`daily_stats`) ne s'inscrit qu'ici : un pack dont le
 * règlement a été refusé n'est pas une vente.
 */
export function confirmPurchase(id: number): ConfirmOutcome {
  const db = getStatsDB();
  return db
    .transaction((): ConfirmOutcome => {
      const row = findPurchaseById(id, db);
      if (!row) return { status: 'not_found' };
      if (row.outcome !== 'pending') return { status: 'unchanged', purchase: row };
      const credits = row.credits ?? 0;

      if (mintedByThisPayment(db, row)) {
        activatePendingCreditKeyInTx(db, row.key_hash);
        db.prepare(
          `UPDATE key_purchases SET outcome = 'minted', settled_at = datetime('now')
            WHERE id = ? AND outcome = 'pending'`,
        ).run(id);
        bookUsdcSale(row);
        return {
          status: 'minted',
          keyPrefix: row.key_prefix,
          purchase: findPurchaseById(id, db) as PurchaseRow,
        };
      }

      const keys = db
        .prepare(
          `SELECT key_hash, key_prefix FROM api_keys
            WHERE COALESCE(lineage_hash, key_hash) = ? AND active = 1 LIMIT 2`,
        )
        .all(row.lineage_hash) as Array<{ key_hash: string; key_prefix: string }>;
      if (keys.length === 1) {
        const first = !lineageHasPurchase(row.lineage_hash, db);
        const balanceAfter = creditKeyInTx(db, keys[0].key_hash, credits);
        if (balanceAfter !== null) {
          const photo = first ? applyFirstPurchaseInTx(db, keys[0].key_hash, 'credits') : null;
          db.prepare(
            `UPDATE key_purchases
                SET outcome = 'credited', settled_at = datetime('now'), balance_after = ?,
                    prev_tier = COALESCE(prev_tier, ?),
                    prev_monthly_limit = COALESCE(prev_monthly_limit, ?),
                    prev_no_recredit = COALESCE(prev_no_recredit, ?)
              WHERE id = ? AND outcome = 'pending'`,
          ).run(
            balanceAfter,
            photo?.tier ?? null,
            photo?.monthlyLimit ?? null,
            photo?.noRecredit ?? null,
            id,
          );
          markLineagePurchase(db, row.lineage_hash, keys[0].key_hash);
          bookUsdcSale(row);
          return {
            status: 'credited',
            keyPrefix: keys[0].key_prefix,
            balanceAfter,
            purchase: findPurchaseById(id, db) as PurchaseRow,
          };
        }
      }

      // Repli : la clé visée n'est plus active (révoquée entre la requête et la
      // confirmation, ou lignée ambiguë). Une clé neuve, récupérable une fois
      // par la référence de ce paiement, comme un pack acheté sans clé.
      const ref = row.payment_ref.slice(5);
      const mint = generateCreditKey(row.payer_email, credits, ref, 'x402-pack');
      db.prepare(
        `UPDATE key_purchases
            SET outcome = 'minted_fallback', settled_at = datetime('now'), key_hash = ?,
                key_prefix = ?, lineage_hash = ?, balance_after = ?,
                prev_tier = 'paid', prev_monthly_limit = 0, prev_no_recredit = 0
          WHERE id = ? AND outcome = 'pending'`,
      ).run(mint.key_hash, mint.key_prefix, mint.key_hash, credits, id);
      bookUsdcSale(row);
      return {
        status: 'minted_fallback',
        keyPrefix: mint.key_prefix,
        rawKey: mint.api_key,
        purchase: findPurchaseById(id, db) as PurchaseRow,
      };
    })
    .immediate();
}

/**
 * Le revenu du jour d'un pack USDC réglé, au prix que le paywall a coté. Même
 * écriture qu'avant ce lot, déplacée de la route à la confirmation.
 */
function bookUsdcSale(row: PurchaseRow): void {
  if (row.rail !== 'usdc' || row.quoted_amount_usd == null) return;
  recordCreditsPurchase(row.bundle ?? 'unknown', row.quoted_amount_usd, true);
}

/**
 * Le règlement a été REFUSÉ : la ligne passe `failed`, rien n'est crédité, et
 * une clé frappée en attente reste morte, sans sa clé brute.
 */
export function failPurchase(id: number): { status: 'failed' | 'unchanged' | 'not_found' } {
  const db = getStatsDB();
  return db
    .transaction((): { status: 'failed' | 'unchanged' | 'not_found' } => {
      const row = findPurchaseById(id, db);
      if (!row) return { status: 'not_found' };
      if (row.outcome !== 'pending') return { status: 'unchanged' };
      if (mintedByThisPayment(db, row)) failPendingCreditKeyInTx(db, row.key_hash);
      db.prepare(
        `UPDATE key_purchases SET outcome = 'failed', ended_at = datetime('now')
          WHERE id = ? AND outcome = 'pending'`,
      ).run(id);
      return { status: 'failed' };
    })
    .immediate();
}

// ─── La reprise sur remboursement ou litige ──────────────────────────────────

export type ReversalReason = 'refunded' | 'disputed';

export type ClawbackOutcome =
  | {
      status: 'clawed_back';
      removed: number;
      keyPrefix: string | null;
      purchase: PurchaseRow;
    }
  | { status: 'unchanged'; purchase: PurchaseRow }
  | { status: 'not_found' }
  | { status: 'not_a_pack'; purchase: PurchaseRow }
  | { status: 'not_settled'; purchase: PurchaseRow };

/**
 * Reprend les crédits d'un pack remboursé ou disputé (spec §9), dans la
 * transaction de l'appelant. Deux appelants, un seul code :
 *
 *  - la route d'administration (`POST /v1/admin/purchases/:id/clawback`), par
 *    `clawbackPurchase` ci-dessous ;
 *  - le webhook Stripe, sur `charge.refunded` (remboursement TOTAL) et
 *    `charge.dispute.created` (décision de Claude-Alain du 25.09.2026 : retrait
 *    automatique après la mise en ligne de la recharge), par
 *    `reverseCardPurchaseInTx`, dans la même transaction que
 *    `processed_webhooks`.
 *
 * Bornée aux crédits DE CET ACHAT et au solde présent : jamais sous zéro,
 * jamais `active = 0`. Une carte volée utilisée sur la référence d'une
 * victime, puis rétrofacturée, ne peut donc lui retirer que ce pack-là.
 * Idempotente : l'issue de la ligne (`refunded`, `disputed`) est la barrière,
 * un second appel sur la même ligne ne reprend rien de plus, quelle que soit
 * sa raison. Un remboursement PARTIEL n'est pas une reprise : il se négocie
 * et se consigne à la main, aucun des deux appelants ne le fait.
 */
export function clawbackPurchaseInTx(
  db: Db,
  id: number,
  reason: ReversalReason,
  disputeId: string | null = null,
): ClawbackOutcome {
  const row = findPurchaseById(id, db);
  if (!row) return { status: 'not_found' };
  if (row.outcome === 'refunded' || row.outcome === 'disputed') {
    // Un remboursement TOTAL d'un pack qu'un litige a déjà repris : rien de plus
    // n'est repris, mais l'issue dit désormais que l'argent est reparti par le
    // remboursement. Sans cela, la fermeture du litige (`warning_closed`, une
    // demande de renseignements réglée par ce remboursement) rendrait les
    // crédits d'un argent rendu au payeur (décision du 26.09.2026 : rendre
    // seulement quand l'argent reste).
    if (reason === 'refunded' && row.outcome === 'disputed') {
      db.prepare(
        `UPDATE key_purchases SET outcome = 'refunded' WHERE id = ? AND outcome = 'disputed'`,
      ).run(id);
      return { status: 'unchanged', purchase: findPurchaseById(id, db) as PurchaseRow };
    }
    // Un second litige sur un paiement qu'un premier litige, encore ouvert, a
    // déjà repris : rien de plus n'est repris, mais le rendu automatique est
    // bloqué. Stripe peut ouvrir plusieurs litiges sur un même paiement, chacun
    // pour une part : la fermeture gagnée de l'un ne dit pas que l'argent de
    // l'autre est resté (relecture du 26.09.2026).
    if (
      reason === 'disputed' &&
      row.outcome === 'disputed' &&
      disputeId !== null &&
      row.dispute_id !== disputeId
    ) {
      db.prepare(
        `UPDATE key_purchases SET reinstate_blocked = 'second_dispute'
          WHERE id = ? AND outcome = 'disputed'`,
      ).run(id);
      return { status: 'unchanged', purchase: findPurchaseById(id, db) as PurchaseRow };
    }
    return { status: 'unchanged', purchase: row };
  }
  if (row.kind !== 'pack') return { status: 'not_a_pack', purchase: row };
  if (!isSaleOutcome(row.outcome)) return { status: 'not_settled', purchase: row };
  const active = db
    .prepare(
      `SELECT key_hash, key_prefix FROM api_keys
        WHERE COALESCE(lineage_hash, key_hash) = ? AND active = 1 LIMIT 2`,
    )
    .all(row.lineage_hash) as Array<{ key_hash: string; key_prefix: string }>;
  const target = active.length === 1 ? active[0] : null;
  const removed = target ? clawbackCreditsInTx(db, target.key_hash, row.credits ?? 0) : 0;
  // Le litige qui reprend est mémorisé : seule SA fermeture sans perte pourra
  // rendre. Une nouvelle reprise repart d'un rendu non bloqué.
  db.prepare(
    `UPDATE key_purchases SET outcome = ?, clawback_credits = ?, ended_at = datetime('now'),
                              dispute_id = ?, reinstate_blocked = NULL
      WHERE id = ?`,
  ).run(reason, removed, reason === 'disputed' ? disputeId : null, id);
  return {
    status: 'clawed_back',
    removed,
    keyPrefix: target?.key_prefix ?? null,
    purchase: findPurchaseById(id, db) as PurchaseRow,
  };
}

/** La reprise, dans sa propre transaction (route d'administration). */
export function clawbackPurchase(id: number, reason: ReversalReason): ClawbackOutcome {
  const db = getStatsDB();
  return db.transaction((): ClawbackOutcome => clawbackPurchaseInTx(db, id, reason)).immediate();
}

/**
 * Les achats qu'une intention de paiement Stripe a réglés. Au plus deux lus :
 * un seul est attendu (une session de Checkout, une intention), deux disent
 * une anomalie que le webhook ne tranche pas.
 *
 * 🚨 Seuls les achats écrits par le webhook depuis le lot B1 portent leur
 * intention : les lignes rattrapées depuis `api_keys` (packs d'avant le lot)
 * n'en ont pas, et ne sont donc jamais retrouvées ici. Leur reprise passe par
 * la route d'administration.
 */
export function findPurchasesByPaymentIntent(
  paymentIntent: string,
  db: Db = getStatsDB(),
): PurchaseRow[] {
  return db
    .prepare('SELECT * FROM key_purchases WHERE stripe_payment_intent = ? ORDER BY id LIMIT 2')
    .all(paymentIntent) as PurchaseRow[];
}

export type CardReversal =
  | { kind: 'no_payment_intent' }
  | { kind: 'unknown' }
  | { kind: 'ambiguous'; purchases: PurchaseRow[] }
  | { kind: 'partial_refund'; purchase: PurchaseRow }
  | { kind: 'partial_refund_on_dispute'; purchase: PurchaseRow }
  | { kind: 'reversed'; outcome: Exclude<ClawbackOutcome, { status: 'not_found' }> };

/**
 * Un remboursement ou un litige Stripe, à appeler DANS la transaction du
 * webhook (qui y écrit aussi `processed_webhooks`). Rien n'y alerte ni n'y
 * journalise : l'appelant le fait hors de la transaction, d'après l'issue.
 *
 *  - pas d'intention de paiement, ou aucune ligne qui la porte : `no_payment_intent`
 *    ou `unknown`, rien d'écrit. Le compte Stripe porte aussi les paiements
 *    d'un autre projet et les audits de fichier : ce n'est pas une anomalie ;
 *  - deux lignes : `ambiguous`, rien d'écrit, jamais une reprise devinée ;
 *  - remboursement partiel : `partial_refund`, rien d'écrit (spec §9), mais
 *    seulement sur un pack pas encore repris (relecture de la PR 263, D3) : un
 *    partiel livré APRÈS un remboursement total (Stripe ne garantit aucun
 *    ordre) ou après une reprise par la route d'administration rend
 *    `unchanged`, et un partiel sur une ligne qui n'est pas un pack rend
 *    `not_a_pack`, sans jamais rien écrire ;
 *  - remboursement partiel d'un pack repris par un litige encore ouvert :
 *    `partial_refund_on_dispute`, rien de plus n'est repris, mais le rendu
 *    automatique de ce litige est bloqué (une part de l'argent est repartie) ;
 *  - sinon la reprise commune (`clawbackPurchaseInTx`), qui mémorise le litige.
 */
export function reverseCardPurchaseInTx(
  db: Db,
  p: {
    paymentIntent: string | null;
    reason: ReversalReason;
    partial: boolean;
    disputeId?: string | null;
  },
): CardReversal {
  if (!p.paymentIntent) return { kind: 'no_payment_intent' };
  const purchases = findPurchasesByPaymentIntent(p.paymentIntent, db);
  if (purchases.length === 0) return { kind: 'unknown' };
  if (purchases.length > 1) return { kind: 'ambiguous', purchases };
  const purchase = purchases[0];
  if (p.partial) {
    // La barrière de l'issue et la nature de l'achat d'abord : l'alerte d'un
    // partiel propose de reprendre le pack entier, ce qui serait faux sur un
    // pack déjà repris ou sur un abonnement. Aucune écriture sur un partiel.
    if (purchase.outcome === 'disputed' && purchase.kind === 'pack') {
      db.prepare(
        `UPDATE key_purchases SET reinstate_blocked = 'partial_refund'
          WHERE id = ? AND outcome = 'disputed'`,
      ).run(purchase.id);
      return {
        kind: 'partial_refund_on_dispute',
        purchase: findPurchaseById(purchase.id, db) as PurchaseRow,
      };
    }
    if (purchase.outcome === 'refunded' || purchase.outcome === 'disputed') {
      return { kind: 'reversed', outcome: { status: 'unchanged', purchase } };
    }
    if (purchase.kind !== 'pack') {
      return { kind: 'reversed', outcome: { status: 'not_a_pack', purchase } };
    }
    return { kind: 'partial_refund', purchase };
  }
  const outcome = clawbackPurchaseInTx(db, purchase.id, p.reason, p.disputeId ?? null);
  // La ligne vient d'être lue dans cette transaction : elle existe.
  if (outcome.status === 'not_found') return { kind: 'unknown' };
  return { kind: 'reversed', outcome };
}

// ─── Le rendu, quand un litige se referme sans perte ─────────────────────────

/**
 * Les statuts d'un litige refermé qui laissent l'argent au vendeur : `won`
 * (litige gagné, les fonds reviennent) et `warning_closed` (demande de
 * renseignements refermée sans devenir un litige, les fonds n'ont jamais quitté
 * le compte). `lost`, et tout autre statut, ne rendent rien.
 */
export const DISPUTE_CLOSED_WITHOUT_LOSS: ReadonlySet<string> = new Set(['won', 'warning_closed']);

export type ReinstateOutcome =
  | { status: 'reinstated'; restored: number; keyPrefix: string; purchase: PurchaseRow }
  | { status: 'no_single_active_key'; purchase: PurchaseRow }
  | { status: 'other_dispute'; purchase: PurchaseRow }
  | { status: 'blocked'; reason: string; purchase: PurchaseRow }
  | { status: 'unchanged'; purchase: PurchaseRow }
  | { status: 'not_a_pack'; purchase: PurchaseRow }
  | { status: 'not_found' };

/**
 * Rend les crédits qu'un litige avait repris, quand il se referme sans perte
 * (décision de Claude-Alain du 26.09.2026, choix 4 du bilan : « rendre les
 * crédits tout seuls quand je garde l'argent »), dans la transaction de
 * l'appelant.
 *
 *  - Exactement ce que la reprise avait retiré (`clawback_credits`), jamais
 *    plus : un pack repris sur un solde déjà entamé ne rend que ce solde.
 *  - À la clé active de la lignée, comme la reprise ; aucune, ou plusieurs :
 *    rien n'est rendu, l'issue reste `disputed` et un humain le sait. Un
 *    litige qui n'avait rien repris redevient une vente sans rien rendre.
 *  - Une seule fois : seule l'issue `disputed` se rend, et elle devient
 *    `reinstated`. Un pack remboursé entre-temps (`refunded`) ne rend rien :
 *    l'argent est reparti au payeur.
 *  - Seulement la fermeture du litige qui a repris (`dispute_id`) : celle d'un
 *    autre litige, ou d'une reprise faite avant ce mécanisme (sans litige
 *    mémorisé), rend `other_dispute` sans rien écrire.
 *  - Jamais quand le rendu est bloqué (`reinstate_blocked` : second litige,
 *    remboursement partiel) : un humain décide.
 */
export function reinstateDisputedPurchaseInTx(
  db: Db,
  id: number,
  disputeId: string | null,
): ReinstateOutcome {
  const row = findPurchaseById(id, db);
  if (!row) return { status: 'not_found' };
  if (row.kind !== 'pack') return { status: 'not_a_pack', purchase: row };
  if (row.outcome !== 'disputed') return { status: 'unchanged', purchase: row };
  if (row.dispute_id === null || row.dispute_id !== disputeId) {
    return { status: 'other_dispute', purchase: row };
  }
  if (row.reinstate_blocked) {
    return { status: 'blocked', reason: row.reinstate_blocked, purchase: row };
  }
  const taken = Math.max(0, row.clawback_credits ?? 0);
  if (taken === 0) {
    // Le litige n'avait rien repris (aucune clé active, ou un solde à zéro) :
    // rien à rendre, l'argent reste, la ligne redevient une vente.
    db.prepare(
      `UPDATE key_purchases SET outcome = 'reinstated' WHERE id = ? AND outcome = 'disputed'`,
    ).run(id);
    return {
      status: 'reinstated',
      restored: 0,
      keyPrefix: row.key_prefix,
      purchase: findPurchaseById(id, db) as PurchaseRow,
    };
  }
  const active = db
    .prepare(
      `SELECT key_hash, key_prefix FROM api_keys
        WHERE COALESCE(lineage_hash, key_hash) = ? AND active = 1 LIMIT 2`,
    )
    .all(row.lineage_hash) as Array<{ key_hash: string; key_prefix: string }>;
  if (active.length !== 1) return { status: 'no_single_active_key', purchase: row };
  const restored = reinstateCreditsInTx(db, active[0].key_hash, taken);
  db.prepare(
    `UPDATE key_purchases SET outcome = 'reinstated' WHERE id = ? AND outcome = 'disputed'`,
  ).run(id);
  return {
    status: 'reinstated',
    restored,
    keyPrefix: active[0].key_prefix,
    purchase: findPurchaseById(id, db) as PurchaseRow,
  };
}

export type DisputeClosure =
  | { kind: 'no_payment_intent' }
  | { kind: 'unknown' }
  | { kind: 'ambiguous'; purchases: PurchaseRow[] }
  | { kind: 'kept'; purchase: PurchaseRow; ownDispute: boolean }
  | { kind: 'closed'; outcome: Exclude<ReinstateOutcome, { status: 'not_found' }> };

/**
 * La fermeture d'un litige Stripe (`charge.dispute.closed`), à appeler DANS la
 * transaction du webhook, comme `reverseCardPurchaseInTx`. Rien n'y alerte ni
 * n'y journalise.
 *
 *  - pas d'intention de paiement, aucune ligne, deux lignes : comme la reprise ;
 *  - un statut qui ne laisse pas l'argent (`lost`, ou inconnu) : `kept`, rien
 *    d'écrit, les crédits repris le restent ; un litige perdu peut encore être
 *    gagné plus tard (Stripe le documente), et la ligne reste alors prête ;
 *  - sinon le rendu commun (`reinstateDisputedPurchaseInTx`).
 */
export function closeCardDisputeInTx(
  db: Db,
  p: { paymentIntent: string | null; status: string | null; disputeId: string | null },
): DisputeClosure {
  if (!p.paymentIntent) return { kind: 'no_payment_intent' };
  const purchases = findPurchasesByPaymentIntent(p.paymentIntent, db);
  if (purchases.length === 0) return { kind: 'unknown' };
  if (purchases.length > 1) return { kind: 'ambiguous', purchases };
  const purchase = purchases[0];
  if (p.status === null || !DISPUTE_CLOSED_WITHOUT_LOSS.has(p.status)) {
    const ownDispute =
      purchase.outcome === 'disputed' &&
      purchase.dispute_id !== null &&
      purchase.dispute_id === p.disputeId;
    return { kind: 'kept', purchase, ownDispute };
  }
  const outcome = reinstateDisputedPurchaseInTx(db, purchase.id, p.disputeId);
  // La ligne vient d'être lue dans cette transaction : elle existe.
  if (outcome.status === 'not_found') return { kind: 'unknown' };
  return { kind: 'closed', outcome };
}
