import { createHash, randomBytes } from 'node:crypto';
import type DatabaseType from 'better-sqlite3';
import { getStatsDB } from './db.js';
import { adminEventAlert } from './admin-alerts.js';
import {
  anchoredPeriodAt,
  currentPeriodFor,
  crossedThresholds,
  periodLabelOf,
  type AlertThreshold,
} from './quota-period.js';

import { FREE_TIER_MONTHLY_LIMIT as DEFAULT_MONTHLY_LIMIT } from './tiers.js';
import {
  ANONYMOUS_CONTACT,
  ANONYMOUS_MONTHLY_LIMIT,
  FREE_TIER_MONTHLY_LIMIT as CLAIMED_LIMIT,
  type KeyTier,
} from './tiers.js';
import { normalizeEmail } from './email-norm.js';
import { burstRevocationFor } from './key-revocations.js';
import { recordKeyCreation } from './key-creation-guard.js';
import { recordKeyClaim, type KeyClaimMethod } from './key-claims.js';
import { linkPaidKeyToLineage, recordLineageBirth, recordLineageClaim } from './lineage-facts.js';

/** Ré-export conservé pour les consommateurs du middleware. */
export { FREE_TIER_MONTHLY_LIMIT } from './tiers.js';
const KEY_PREFIX = 'ifk_';

/**
 * The shape of every key this API mints: the prefix, then 32 bytes from
 * `randomBytes` in lowercase hex, i.e. 256 bits of entropy. That entropy is
 * why a single SHA-256 is the right way to store a key: there is no
 * dictionary to try against it, and the digest serves as an indexed lookup.
 * The import route holds imported keys to this same shape.
 */
export const API_KEY_SHAPE = /^ifk_[0-9a-f]{64}$/;

function hashKey(key: string): string {
  return createHash('sha256').update(key).digest('hex');
}

/** Ce que le handler sait de la naissance d'une clé ; tout est facultatif. */
export interface KeyBirth {
  ipHash?: string | null;
  userAgent?: string | null;
}

/**
 * `issuedByUs` marks a key WE minted and handed over, as opposed to one its
 * holder asked for. It changes nothing about quota, billing or auth — see the
 * migration in lib/db.ts for the single reading it exists to correct.
 *
 * Depuis le lot 2 du chantier « clé sans e-mail » (15/09/2026), cette fonction
 * est LE SEUL point de frappe d'une clé libre, et elle écrit elle-même la
 * ligne de naissance dans `key_creations`, inconditionnellement. Avant, la
 * ligne n'était écrite que par la route publique : le mint administratif et
 * la frappe sous nonce à venir produisaient des clés invisibles au disjoncteur
 * et définitivement irrévocables. La sentinelle 'unknown' compte sans ancre ;
 * la garde par réseau interroge un hash précis et l'ignore d'elle-même.
 *
 * `email` peut être null : la clé naît alors au palier anonyme, avec la
 * sentinelle (sans arobase, donc inatteignable par tout chemin de mail) et un
 * plafond ÉCRIT de 25. Pas laissé NULL : un NULL se relit `?? 200` plus bas, ce
 * qui donnerait silencieusement à une clé anonyme exactement ce que le palier
 * existe pour ne pas donner.
 *
 * 🚨 La garde « une clé par adresse et par jour » ne s'exécute que si une
 * adresse est fournie : la sentinelle étant partagée, elle trouverait la clé
 * anonyme précédente et rendrait null — une seule clé anonyme par jour pour le
 * monde entier. Elle porte sur la forme normalisée (plus d'étiquette, points
 * retirés chez gmail), sinon you+1@ et y.o.u@ sont trois personnes pour la
 * base et une boîte pour leur porteur.
 *
 * `provenMailbox` (lot 3) : vrai UNIQUEMENT quand un code à 6 chiffres vient
 * d'être vérifié pour cette création. Il pose alors `claimed_at` et
 * `claim_method = 'email_code'` DÈS LA NAISSANCE. Le palier reste 'email' —
 * cette clé n'a jamais été anonyme, rien n'a été « réclamé » — mais la PREUVE
 * de la boîte se lit désormais sur `claimed_at`.
 *
 * 🚨 Sans cette ligne, le bouclier du disjoncteur dégraderait le seul palier
 * que les fermes n'utilisent pas : la PREMIÈRE clé d'un réseau neuf n'exige
 * aucun code et naît donc au palier gratuit, non dégradée. Un prédicat
 * `tier === 'anonymous'` laisserait passer une ferme entière montée sur des
 * réseaux sans historique ; `claimed_at IS NULL` la couvre.
 *
 * ⚠️ Corollaire pour tout futur lecteur : après ce lot, `claimed_at IS NOT NULL`
 * ne veut plus dire « a été réclamée » mais « a prouvé une boîte ». Un compteur
 * de réclamations doit filtrer sur `tier`, jamais sur la seule nullité.
 */
export function generateApiKey(
  email: string | null,
  monthlyLimit?: number,
  source?: string,
  issuedByUs = false,
  birth?: KeyBirth,
  provenMailbox = false,
): { api_key: string; key_prefix: string; key_hash: string } | null {
  const db = getStatsDB();
  const emailNorm = email ? normalizeEmail(email) : null;
  if (emailNorm) {
    const existing = db
      .prepare(
        "SELECT id FROM api_keys WHERE email_norm = ? AND created_at >= datetime('now', '-1 day')",
      )
      .get(emailNorm) as { id: number } | undefined;
    if (existing) return null;
  }
  const tier: KeyTier = email ? 'email' : 'anonymous';
  const limit = monthlyLimit ?? (email ? null : ANONYMOUS_MONTHLY_LIMIT);

  // Trois tentatives, puis on laisse remonter : à 2^32 préfixes possibles,
  // trois collisions d'affilée ne sont pas de la malchance, c'est un
  // générateur cassé, et une clé de plus dans ce cas serait pire qu'une erreur.
  // key_prefix sert de clé de lecture au rapport d'usage et au radar : deux
  // porteurs sous un même préfixe se liraient l'un l'autre.
  const clash = db.prepare('SELECT 1 AS one FROM api_keys WHERE key_prefix = ?');
  const insert = db.prepare(
    // claimed_at par un CASE et non par un paramètre : la date doit venir de
    // datetime('now'), c'est-à-dire de SQLite en UTC, comme toutes les autres
    // dates de cette table. Une date calculée en JS y arriverait dans le fuseau
    // de la machine et ferait glisser toute fenêtre glissante qui la lit.
    // lineage_hash = la key_hash de cette clé-ci : elle EST la clé née, donc sa
    // propre lignée. La colonne voyage DANS la transaction de frappe parce que
    // c'est une identité et non de la télémétrie — une clé sans lignée serait
    // invisible à la mesure sans qu'aucun appel ne le signale (lot M).
    `INSERT INTO api_keys (key_hash, key_prefix, email, email_norm, monthly_limit, source, issued_by_us, tier,
                           claimed_at, claim_method, lineage_hash)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, CASE WHEN ? = 1 THEN datetime('now') ELSE NULL END, ?, ?)`,
  );
  for (let attempt = 0; attempt < 3; attempt++) {
    const rawKey = KEY_PREFIX + randomBytes(32).toString('hex');
    const keyHash = hashKey(rawKey);
    const keyPrefix = rawKey.slice(0, 12);
    if (clash.get(keyPrefix)) continue;
    // La clé et sa ligne de naissance dans la même transaction : l'invariant
    // « exactement une ligne par clé libre » ne souffre pas un crash entre les deux.
    db.transaction(() => {
      insert.run(
        keyHash,
        keyPrefix,
        email ?? ANONYMOUS_CONTACT,
        emailNorm,
        limit,
        source ?? null,
        issuedByUs ? 1 : 0,
        tier,
        // Une clé sans adresse n'a par construction aucune boîte à prouver : le
        // drapeau est ignoré sur la branche anonyme plutôt que cru sur parole.
        provenMailbox && email ? 1 : 0,
        provenMailbox && email ? 'email_code' : null,
        keyHash,
      );
      recordKeyCreation(birth?.ipHash ?? 'unknown', birth?.userAgent ?? null, keyPrefix);
    })();
    // HORS de la transaction, exprès : un refus d'écriture du fait de mesure ne
    // doit pas annuler une clé déjà frappée. La perte est réparable (la
    // migration reconstitue une naissance depuis api_keys, et le premier appel
    // métier crée la ligne manquante), l'inverse ne l'est pas.
    recordLineageBirth({ lineageHash: keyHash, tier, source: source ?? null, keyPrefix });
    return { api_key: rawKey, key_prefix: keyPrefix, key_hash: keyHash };
  }
  throw new Error('key_prefix collided three times in a row: the key generator is broken');
}

/**
 * Bundle credits — a key that consumes from a prepaid pool of N credits instead
 * of the monthly subscription model. Created after a successful x402 payment
 * on /v1/credits/buy. No daily-rate-limit on creation (the payment already
 * provided abuse-resistance).
 *
 * 🚨 `paymentRef` is what makes this rail survivable, and it is the reason the
 * card rail was safe while this one was not. `generateStripeKey` has always
 * written the raw key to `raw_key_one_time_view` and keyed it on the checkout
 * session, so a buyer whose success page never loaded can still fetch the key
 * once. This path stored NOTHING: the $5-to-$80 key existed only inside the
 * HTTP response, and a connection dropped after settlement left a buyer who
 * had paid and had nothing — with no way for us to hand it back either, since
 * we keep only the hash. It now behaves like the card rail:
 *
 *   - the raw key is retrievable exactly once, via GET /v1/credits/recover/:ref,
 *     until the key is first used (SEC-05#3, `forgetX402ViewOfUsedKey`);
 *   - a second call carrying the SAME settlement mints nothing and returns the
 *     first key's prefix, so one payment can never become two packs.
 *
 * `paymentRef` stays optional so a caller with no payment header (free mode,
 * tests, dev bypass) still gets a key — just not a recoverable one, which is
 * correct: nothing was paid.
 *
 * Lot B1 du chantier « clé unique » (25.09.2026) :
 *   - `monthly_limit = 0` ÉCRIT : une clé née d'un achat n'a aucune allocation
 *     propre. Laissé NULL, il se relisait « 200 » par défaut, et un lecteur
 *     de plus suffisait à plafonner un pack de 5 000 crédits à 200 appels.
 *   - `pending: true` : la clé naît INACTIVE, et seule la confirmation du
 *     règlement l'active (`activatePendingCreditKeyInTx`). Le SDK x402 exécute
 *     la route AVANT de régler : sans cela, un règlement refusé laissait une
 *     clé chargée, active, et récupérable par sa référence. Le rapprochement
 *     avec une lignée d'essai (`linkPaidKeyToLineage`) attend alors la même
 *     confirmation : un paiement refusé ne relie rien.
 */
export function generateCreditKey(
  email: string | null,
  credits: number,
  paymentRef?: string | null,
  source: string = 'x402-pack',
  opts: { pending?: boolean } = {},
): { api_key: string; key_prefix: string; key_hash: string; credits: number } {
  const db = getStatsDB();
  const rawKey = KEY_PREFIX + randomBytes(32).toString('hex');
  const keyHash = hashKey(rawKey);
  const keyPrefix = rawKey.slice(0, 12);
  // Use 'credits-buyer' as a non-personal placeholder if no email provided —
  // x402 callers don't always have an email and we don't want to gate the
  // bundle behind one.
  const storedEmail = email && email.includes('@') ? email : 'credits-buyer';
  const emailNorm = normalizeEmail(storedEmail);
  const pending = opts.pending === true;
  db.prepare(
    'INSERT INTO api_keys (key_hash, key_prefix, email, email_norm, monthly_limit, credits_remaining, credits_total, x402_payment_ref, raw_key_one_time_view, tier, lineage_hash, source, active) VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?)',
  ).run(
    keyHash,
    keyPrefix,
    storedEmail,
    emailNorm,
    credits,
    credits,
    paymentRef ?? null,
    paymentRef ? rawKey : null,
    'paid',
    keyHash,
    source,
    pending ? 0 : 1,
  );
  recordLineageBirth({ lineageHash: keyHash, tier: 'paid', source, keyPrefix });
  if (!pending) linkPaidKeyToLineage({ paidKeyHash: keyHash, email: storedEmail, emailNorm });
  return { api_key: rawKey, key_prefix: keyPrefix, key_hash: keyHash, credits };
}

/**
 * Active la clé qu'un règlement USDC vient de confirmer. Idempotente : ne
 * touche qu'une clé encore inactive et JAMAIS désactivée (`deactivated_at IS
 * NULL`), donc jamais une clé révoquée ou tournée entre-temps. Rend vrai quand
 * la clé a réellement été activée.
 */
export function activatePendingCreditKeyInTx(db: DatabaseType.Database, keyHash: string): boolean {
  const res = db
    .prepare(
      'UPDATE api_keys SET active = 1 WHERE key_hash = ? AND active = 0 AND deactivated_at IS NULL',
    )
    .run(keyHash);
  if (res.changes === 0) return false;
  const row = db
    .prepare('SELECT email, email_norm FROM api_keys WHERE key_hash = ?')
    .get(keyHash) as { email: string; email_norm: string | null } | undefined;
  if (row)
    linkPaidKeyToLineage({ paidKeyHash: keyHash, email: row.email, emailNorm: row.email_norm });
  return true;
}

/**
 * Le règlement d'une clé frappée en attente a été refusé : la clé reste morte,
 * datée comme telle, et sa clé brute est effacée. Une clé en clair pour un
 * paiement qui n'a pas eu lieu serait un secret sans propriétaire.
 */
export function failPendingCreditKeyInTx(db: DatabaseType.Database, keyHash: string): void {
  db.prepare(
    `UPDATE api_keys SET raw_key_one_time_view = NULL,
            deactivated_at = COALESCE(deactivated_at, datetime('now'))
      WHERE key_hash = ? AND active = 0`,
  ).run(keyHash);
}

/**
 * The pack this settlement already bought, if it bought one.
 *
 * Kept separate from `generateCreditKey` so that function keeps returning a key
 * and only a key — the caller asks "was this already paid for?" before asking
 * for a mint, instead of every existing call site having to handle a null key.
 *
 * One settlement, one pack: without this check a buyer replaying a request
 * whose response they never saw would be handed a SECOND $80 pack for a single
 * payment.
 */
export function findCreditKeyByPaymentRef(paymentRef: string): { key_prefix: string } | null {
  const row = getStatsDB()
    .prepare('SELECT key_prefix FROM api_keys WHERE x402_payment_ref = ?')
    .get(paymentRef) as { key_prefix: string } | undefined;
  return row ?? null;
}

/**
 * Stripe-paid credits — equivalent to generateCreditKey but also stores the
 * Stripe Checkout session id (for webhook idempotency) and the raw key in a
 * one-time-view column the success page can fetch via consumeOneTimeKey().
 *
 * Idempotent: if a key already exists for this stripe_session_id, returns
 * the existing key_prefix (without the raw key, since it was either already
 * consumed by the buyer or is still pending consumption — either way we
 * MUST NOT regenerate, as that would double-mint credits).
 */
export function generateStripeKey(
  email: string | null,
  credits: number,
  stripeSessionId: string,
  source: string = 'stripe-pack',
): { api_key: string | null; key_prefix: string; credits: number; idempotent: boolean } {
  const db = getStatsDB();
  const existing = db
    .prepare('SELECT key_prefix FROM api_keys WHERE stripe_session_id = ?')
    .get(stripeSessionId) as { key_prefix: string } | undefined;
  if (existing) {
    return { api_key: null, key_prefix: existing.key_prefix, credits, idempotent: true };
  }

  const rawKey = KEY_PREFIX + randomBytes(32).toString('hex');
  const keyHash = hashKey(rawKey);
  const keyPrefix = rawKey.slice(0, 12);
  const storedEmail = email && email.includes('@') ? email : 'stripe-buyer';
  const emailNorm = normalizeEmail(storedEmail);

  // monthly_limit = 0 ÉCRIT, pour la raison donnée sur generateCreditKey : une
  // clé née d'un achat n'a aucune allocation propre (lot B1, 25.09.2026).
  db.prepare(
    'INSERT INTO api_keys (key_hash, key_prefix, email, email_norm, monthly_limit, credits_remaining, credits_total, stripe_session_id, raw_key_one_time_view, tier, lineage_hash, source) VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?)',
  ).run(
    keyHash,
    keyPrefix,
    storedEmail,
    emailNorm,
    credits,
    credits,
    stripeSessionId,
    rawKey,
    'paid',
    keyHash,
    source,
  );
  recordLineageBirth({ lineageHash: keyHash, tier: 'paid', source, keyPrefix });
  linkPaidKeyToLineage({ paidKeyHash: keyHash, email: storedEmail, emailNorm });

  return { api_key: rawKey, key_prefix: keyPrefix, credits, idempotent: false };
}

/** The key a Stripe session minted, by its session id, or null. */
export function findKeyByStripeSession(
  stripeSessionId: string,
  db: DatabaseType.Database = getStatsDB(),
): { key_hash: string; key_prefix: string; lineage_hash: string } | null {
  const row = db
    .prepare(
      'SELECT key_hash, key_prefix, COALESCE(lineage_hash, key_hash) AS lineage_hash FROM api_keys WHERE stripe_session_id = ?',
    )
    .get(stripeSessionId) as
    { key_hash: string; key_prefix: string; lineage_hash: string } | undefined;
  return row ?? null;
}

// ---------------------------------------------------------------------------
// Recharge de la même clé (chantier « clé unique », lot B1, 25.09.2026)
// ---------------------------------------------------------------------------

/**
 * Ajoute `credits` au solde d'une clé ACTIVE, dans la transaction de
 * l'appelant (le registre des achats écrit sa ligne dans la même). Rend le
 * nouveau solde, ou null quand aucune clé active ne porte ce hash — révoquée
 * entre la lecture de la référence et le crédit : l'appelant se replie alors
 * sur une clé neuve, jamais sur une réactivation.
 *
 * `credits_total` devient le CUMUL acheté sur la clé, rotations comprises :
 * `refundCredit` plafonne à lui (un remboursement de 4xx après une recharge
 * ne doit pas ramener un solde de 1 900 à 1 000), et « consommé = total −
 * restant » reste juste pour tous les lecteurs qui le calculent.
 *
 * `credits_notice_base` = le solde juste après ce crédit : l'assiette de
 * l'alerte des 10 %. Dans un UPDATE, SQLite évalue chaque expression sur les
 * valeurs d'AVANT, d'où l'addition répétée plutôt qu'une lecture de la colonne
 * voisine.
 */
export function creditKeyInTx(
  db: DatabaseType.Database,
  keyHash: string,
  credits: number,
): number | null {
  const res = db
    .prepare(
      `UPDATE api_keys
          SET credits_remaining   = COALESCE(credits_remaining, 0) + ?,
              credits_total       = COALESCE(credits_total, 0) + ?,
              credits_notice_base = COALESCE(credits_remaining, 0) + ?
        WHERE key_hash = ? AND active = 1`,
    )
    .run(credits, credits, credits, keyHash);
  if (res.changes === 0) return null;
  const row = db
    .prepare('SELECT credits_remaining FROM api_keys WHERE key_hash = ?')
    .get(keyHash) as { credits_remaining: number };
  return row.credits_remaining;
}

/** Ce qu'une clé a sans payer, relevé à son premier achat (spec §1.2, ZG5). */
export interface AllowancePhoto {
  tier: KeyTier;
  monthlyLimit: number;
  noRecredit: number;
}

/**
 * Le premier achat d'une clé EXISTANTE (recharge par carte ou en USDC), dans la
 * transaction du crédit. Rend la photo de l'allocation propre que la règle A
 * rendra quand le client cessera de payer.
 *
 * Trois cas, décision du 24.09.2026 (règles A et B, zones grises ZG1 et ZG5) :
 *   - clé ANONYME : elle passe au palier payant avec une allocation propre à 0.
 *     Son gratuit n'a été ouvert par aucune adresse vérifiée ; un achat ne crée
 *     jamais de gratuit. La promotion se journalise comme une réclamation
 *     (`key_claims`, fait de lignée) avec `claimed_at`, et la clé quitte ainsi
 *     le seul palier que le radar coupe ;
 *   - clé née SOUS BOUCLIER (plafond réduit, `shield_episode`) : elle en sort,
 *     comme lors d'une réclamation, et retrouve l'allocation normale de son
 *     palier ;
 *   - toute autre clé garde son allocation telle quelle (gratuite, Pro, « 200
 *     une fois » à vie, ou 0 pour une clé née d'un achat).
 *
 * 🚨 Pas `claimKey` : il écrit 200 et `no_recredit = 1`, c'est-à-dire la
 * promotion « 200 une fois » que la décision retire à l'achat d'un pack.
 */
export function applyFirstPurchaseInTx(
  db: DatabaseType.Database,
  keyHash: string,
  method: 'stripe' | 'credits',
): AllowancePhoto | null {
  const row = db
    .prepare(
      'SELECT tier, monthly_limit, no_recredit, shield_episode, key_prefix FROM api_keys WHERE key_hash = ?',
    )
    .get(keyHash) as
    | {
        tier: KeyTier;
        monthly_limit: number | null;
        no_recredit: number;
        shield_episode: string | null;
        key_prefix: string;
      }
    | undefined;
  if (!row) return null;
  if (row.tier === 'anonymous') {
    const res = db
      .prepare(
        `UPDATE api_keys
            SET tier = 'paid', monthly_limit = 0, no_recredit = 0, shield_episode = NULL,
                claimed_at = datetime('now'), claim_method = ?
          WHERE key_hash = ? AND tier = 'anonymous'`,
      )
      .run(method, keyHash);
    if (res.changes > 0) {
      recordKeyClaim({
        event: 'claim',
        emailNorm: null,
        keyPrefix: row.key_prefix,
        keyHash,
        method,
        ipHash: null,
      });
      recordLineageClaim(db, keyHash, method);
    }
    return { tier: 'paid', monthlyLimit: 0, noRecredit: 0 };
  }
  if (row.shield_episode !== null) {
    db.prepare(
      `UPDATE api_keys SET monthly_limit = ?, no_recredit = 0, shield_episode = NULL
        WHERE key_hash = ?`,
    ).run(CLAIMED_LIMIT, keyHash);
    return { tier: row.tier, monthlyLimit: CLAIMED_LIMIT, noRecredit: 0 };
  }
  return {
    tier: row.tier,
    monthlyLimit: row.monthly_limit ?? ownAllowanceDefault(row.tier),
    noRecredit: row.no_recredit,
  };
}

/**
 * Retire au plus `credits` du solde d'une clé (reprise sur remboursement ou
 * litige, spec §9). Jamais sous zéro, jamais `active = 0`. Le cumul acheté
 * baisse d'autant, pour que « consommé = total − restant » ne compte pas comme
 * consommés des crédits qui ont été repris. Rend ce qui a réellement été
 * retiré.
 */
export function clawbackCreditsInTx(
  db: DatabaseType.Database,
  keyHash: string,
  credits: number,
): number {
  const row = db
    .prepare('SELECT credits_remaining FROM api_keys WHERE key_hash = ?')
    .get(keyHash) as { credits_remaining: number | null } | undefined;
  const balance = Math.max(0, row?.credits_remaining ?? 0);
  const removed = Math.max(0, Math.min(balance, credits));
  if (removed === 0) return 0;
  // L'assiette de l'alerte des 10 % baisse d'autant (relecture de la PR 259) :
  // elle se mesure sur ce qui reste vraiment acheté, pas sur un pack repris.
  // NULL reste NULL : l'alerte lit alors `credits_total`, déjà baissé.
  db.prepare(
    `UPDATE api_keys
        SET credits_remaining   = credits_remaining - ?,
            credits_total       = MAX(COALESCE(credits_total, 0) - ?, 0),
            credits_notice_base = CASE WHEN credits_notice_base IS NULL THEN NULL
                                       ELSE MAX(credits_notice_base - ?, 0) END
      WHERE key_hash = ?`,
  ).run(removed, removed, removed, keyHash);
  return removed;
}

/**
 * L'inverse exact de `clawbackCreditsInTx` : rend `credits` crédits à la clé
 * (solde, cumul acheté, assiette de l'alerte des 10 %). Seul appelant : le rendu
 * d'un pack dont le litige s'est refermé sans perte (décision de Claude-Alain du
 * 26.09.2026), qui ne rend jamais que ce que la reprise avait retiré. Ne touche
 * ni `active` ni l'allocation.
 */
export function reinstateCreditsInTx(
  db: DatabaseType.Database,
  keyHash: string,
  credits: number,
): number {
  const restored = Math.max(0, Math.floor(credits));
  if (restored === 0) return 0;
  db.prepare(
    `UPDATE api_keys
        SET credits_remaining   = COALESCE(credits_remaining, 0) + ?,
            credits_total       = COALESCE(credits_total, 0) + ?,
            credits_notice_base = CASE WHEN credits_notice_base IS NULL THEN NULL
                                       ELSE credits_notice_base + ? END
      WHERE key_hash = ?`,
  ).run(restored, restored, restored, keyHash);
  return restored;
}

/** Monthly request allowance attached to an Editor/OEM subscription key. */
export const OEM_MONTHLY_LIMIT = 50_000;

/**
 * Pro subscription: the PUBLIC monthly tier (2026-09-02, market study of 02/09:
 * the category enters at $20 to $99 a month). Same mechanics as OEM, a monthly
 * allowance that resets on the 1st, then on the renewal day once the key has
 * switched (src/lib/quota-period.ts, from 28.12.2026) (lot B2 : la clé survit à son abonnement),
 * for a fifth of the allowance, no SLA and no embedding rights. The price
 * lives in Stripe and in src/lib/payment-links.ts; only the allowance is
 * decided here.
 */
export const PRO_MONTHLY_LIMIT = 10_000;

/**
 * Stripe-paid Editor/OEM subscription key — monthly_limit-based (NOT credits):
 * the subscription buys embedding rights + a high monthly allowance that
 * resets on the 1st (on the renewal day once switched, src/lib/quota-period.ts),
 * not a prepaid pool. Same one-time-view delivery as
 * generateStripeKey. Stores the Stripe subscription id so a
 * customer.subscription.deleted webhook can end the subscription on the key
 * (lot B2 : la clé reste active, son allocation repasse à 0, règle A).
 *
 * Idempotent per checkout session: Stripe retries webhooks and we must not
 * mint twice.
 */
export function generateOemKey(
  email: string | null,
  monthlyLimit: number,
  stripeSessionId: string,
  stripeSubscriptionId: string | null,
  source: string = 'stripe-subscription',
): { api_key: string | null; key_prefix: string; monthly_limit: number; idempotent: boolean } {
  const db = getStatsDB();
  const existing = db
    .prepare('SELECT key_prefix FROM api_keys WHERE stripe_session_id = ?')
    .get(stripeSessionId) as { key_prefix: string } | undefined;
  if (existing) {
    return {
      api_key: null,
      key_prefix: existing.key_prefix,
      monthly_limit: monthlyLimit,
      idempotent: true,
    };
  }

  const rawKey = KEY_PREFIX + randomBytes(32).toString('hex');
  const keyHash = hashKey(rawKey);
  const keyPrefix = rawKey.slice(0, 12);
  const storedEmail = email && email.includes('@') ? email : 'oem-subscriber';
  const emailNorm = normalizeEmail(storedEmail);

  db.prepare(
    'INSERT INTO api_keys (key_hash, key_prefix, email, email_norm, monthly_limit, stripe_session_id, stripe_subscription_id, raw_key_one_time_view, tier, lineage_hash, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
  ).run(
    keyHash,
    keyPrefix,
    storedEmail,
    emailNorm,
    monthlyLimit,
    stripeSessionId,
    stripeSubscriptionId,
    rawKey,
    'paid',
    keyHash,
    source,
  );
  recordLineageBirth({ lineageHash: keyHash, tier: 'paid', source, keyPrefix });
  linkPaidKeyToLineage({ paidKeyHash: keyHash, email: storedEmail, emailNorm });

  return { api_key: rawKey, key_prefix: keyPrefix, monthly_limit: monthlyLimit, idempotent: false };
}

// ---------------------------------------------------------------------------
// L'abonnement sur la même clé (chantier « clé unique », lot B2, 25.09.2026)
// ---------------------------------------------------------------------------
//
// `deactivateBySubscription` n'existe plus : une résiliation ne désactive plus
// la clé (décision de Claude-Alain du 24.09.2026, règle A). Elle lui rend ce
// qu'elle avait avant l'abonnement ; une clé née de l'abonnement repasse à 0 et
// répond 402 avec les liens qui la rechargent ou la réabonnent.

/**
 * Vrai quand la clé porte un abonnement VIVANT : un identifiant Stripe et
 * aucune fin posée. Une clé dont l'abonnement est terminé garde l'identifiant
 * (il retrouve la clé d'un renouvellement et l'exclut du rayon du radar) : ce
 * n'est donc pas l'identifiant seul qui dit « abonné aujourd'hui ».
 */
export function hasActiveSubscription(
  keyHash: string,
  db: DatabaseType.Database = getStatsDB(),
): boolean {
  return !!db
    .prepare(
      `SELECT 1 AS one FROM api_keys
        WHERE key_hash = ? AND stripe_subscription_id IS NOT NULL
          AND subscription_ended_at IS NULL`,
    )
    .get(keyHash);
}

/**
 * Réarme les alertes de consommation de la période en cours quand la formule de
 * la clé change (pose ou fin d'un abonnement, 01.12.2026). Les verrous tiennent
 * par (clé, période, seuil) : une clé gratuite avertie à 80 % de ses 200 ne
 * recevait plus aucune alerte de son Pro le même mois. Les verrous des crédits
 * (`credits-…`) ne bougent pas : ils tiennent au pack, pas à la formule.
 */
function rearmUsageAlertsInTx(
  db: DatabaseType.Database,
  keyHash: string,
  /** L'étiquette de la période de la clé lue AVANT le changement de formule. */
  before: string,
): void {
  // Le mois civil, la période d'avant le changement et celle d'après (une
  // période ancrée rouverte le même jour de Zurich porte la même étiquette) :
  // rien d'autre, ni mois passés ni période ancrée plus ancienne, pour garder
  // l'historique des alertes envoyées.
  const civil = new Date().toISOString().slice(0, 7);
  const after = periodLabelOf(currentPeriodFor(keyHash));
  const labels = [...new Set([civil, before, after])];
  db.prepare('DELETE FROM quota_notices WHERE key_hash = ? AND month = ?').run(keyHash, civil);
  const del = db.prepare('DELETE FROM quota_threshold_notices WHERE key_hash = ? AND period = ?');
  for (const label of labels) {
    del.run(keyHash, label);
    del.run(keyHash, `ops-${label}`);
  }
}

/**
 * Pose un abonnement sur une clé ACTIVE existante, dans la transaction de
 * l'appelant (qui a pris la photo de l'allocation propre juste avant). Pendant
 * l'abonnement, l'allocation Pro REMPLACE l'allocation propre (spec, ZG5) et se
 * compte au mois (`no_recredit = 0`) ; une clé née sous bouclier en sort, comme
 * lors d'une réclamation. Les crédits ne bougent pas : ils passent après
 * l'allocation (règle B). Rend faux si aucune clé active ne porte ce hash.
 */
export function attachSubscriptionInTx(
  db: DatabaseType.Database,
  keyHash: string,
  stripeSubscriptionId: string,
  monthlyLimit: number,
  /** L'instant de l'évènement Stripe : l'ancre d'un réabonnement ne se pose pas à l'heure de traitement du webhook. */
  at?: Date,
): boolean {
  const labelBefore = periodLabelOf(currentPeriodFor(keyHash));
  const res = db
    .prepare(
      `UPDATE api_keys
          SET stripe_subscription_id = ?, monthly_limit = ?, no_recredit = 0,
              subscription_ended_at = NULL, shield_episode = NULL
        WHERE key_hash = ? AND active = 1`,
    )
    .run(stripeSubscriptionId, monthlyLimit, keyHash);
  // Un abonnement neuf repart au mois civil jusqu'à son premier renouvellement
  // payé. Exception : une clé DÉJÀ basculée qui se réabonne (résiliation
  // immédiate puis nouvel abonnement dans le même mois) reste sur la facturation :
  // la période s'ouvre à l'instant du rattachement avec un compteur neuf, pour
  // qu'un client qui vient de payer ne soit pas refusé jusqu'au 1er. Le MÊME
  // abonnement posé de nouveau (rattachement rejoué) ne touche à rien.
  if (res.changes > 0) {
    // Réarmement : sûr parce qu'un rattachement n'arrive ici qu'une fois par
    // abonnement (gardes en amont : `findPurchaseByRef`, `double_subscription`,
    // pierre tombale des abonnements morts) ; SQLite compterait une ligne
    // réécrite à l'identique, `res.changes` ne protège donc pas d'un rejeu.
    rearmUsageAlertsInTx(db, keyHash, labelBefore);
    const old = db
      .prepare('SELECT subscription_id FROM subscription_periods WHERE key_hash = ?')
      .get(keyHash) as { subscription_id: string } | undefined;
    if (old && old.subscription_id !== stripeSubscriptionId) {
      const now =
        at && Number.isFinite(at.getTime()) && at.getTime() <= Date.now() ? at : new Date();
      const fresh = anchoredPeriodAt(now.toISOString(), now);
      db.prepare(
        `UPDATE subscription_periods
            SET subscription_id = ?, anchor_start = ?, last_period_start = ?, anchored_at = datetime('now')
          WHERE key_hash = ?`,
      ).run(stripeSubscriptionId, now.toISOString(), now.toISOString(), keyHash);
      if (fresh) {
        db.prepare('DELETE FROM api_usage_period WHERE key_hash = ? AND period_start = ?').run(
          keyHash,
          fresh.start,
        );
      }
    }
  }
  return res.changes > 0;
}

/**
 * La fin d'un abonnement sur sa clé, dans la transaction de l'appelant : la clé
 * retrouve l'allocation propre photographiée au rattachement (0 pour une clé
 * née de l'abonnement), `subscription_ended_at` est posé, l'identifiant est
 * gardé (et écrit sur une copie tournée avant la PR 177 qui l'avait perdu), et
 * `active` n'est jamais touché. Les crédits restent.
 *
 * Idempotente : une clé déjà terminée, ou qui porte aujourd'hui un AUTRE
 * abonnement (un `deleted` tardif d'un ancien abonnement ne coupe jamais le
 * nouveau), n'est pas touchée. Rend vrai quand la fin a réellement été posée.
 */
export function endSubscriptionOnKeyInTx(
  db: DatabaseType.Database,
  keyHash: string,
  stripeSubscriptionId: string,
  photo: { monthlyLimit: number; noRecredit: number },
): boolean {
  const labelBefore = periodLabelOf(currentPeriodFor(keyHash));
  const res = db
    .prepare(
      `UPDATE api_keys
          SET monthly_limit = ?, no_recredit = ?, subscription_ended_at = datetime('now'),
              stripe_subscription_id = COALESCE(stripe_subscription_id, ?)
        WHERE key_hash = ? AND active = 1 AND subscription_ended_at IS NULL
          AND (stripe_subscription_id IS NULL OR stripe_subscription_id = ?)`,
    )
    .run(photo.monthlyLimit, photo.noRecredit, stripeSubscriptionId, keyHash, stripeSubscriptionId);
  if (res.changes > 0) rearmUsageAlertsInTx(db, keyHash, labelBefore);
  return res.changes > 0;
}

/**
 * Read the raw API key for a Stripe session ONCE, then null the column so it
 * can never be retrieved again. Returns null if the session was already
 * consumed or the webhook hasn't created the key yet.
 *
 * Why one-time-view: the raw key would otherwise have to be returned by every
 * GET on /v1/stripe/key/:session_id, but the session_id leaks into browser
 * history and could be sniffed. One-shot retrieval limits the attack window.
 */
export function consumeOneTimeKey(stripeSessionId: string): {
  api_key: string;
  credits_total: number | null;
  credits_remaining: number | null;
  monthly_limit: number | null;
  email: string | null;
} | null {
  const db = getStatsDB();
  const row = db
    .prepare(
      'SELECT raw_key_one_time_view, credits_total, credits_remaining, monthly_limit, email FROM api_keys WHERE stripe_session_id = ? AND raw_key_one_time_view IS NOT NULL AND active = 1',
    )
    .get(stripeSessionId) as
    | {
        raw_key_one_time_view: string;
        credits_total: number | null;
        credits_remaining: number | null;
        monthly_limit: number | null;
        email: string;
      }
    | undefined;

  if (!row) return null;

  db.prepare('UPDATE api_keys SET raw_key_one_time_view = NULL WHERE stripe_session_id = ?').run(
    stripeSessionId,
  );

  return {
    api_key: row.raw_key_one_time_view,
    credits_total: row.credits_total,
    credits_remaining: row.credits_remaining,
    monthly_limit: row.monthly_limit,
    email: row.email === 'stripe-buyer' || row.email === 'oem-subscriber' ? null : row.email,
  };
}

/**
 * The x402 twin of consumeOneTimeKey: read the raw key for a settlement ONCE,
 * then null the column. Same one-shot discipline and the same reason for it —
 * the reference travels in logs and retries, so the window must close after a
 * single read.
 */
export function consumeOneTimeKeyByPaymentRef(
  paymentRef: string,
): { api_key: string; credits_total: number | null; credits_remaining: number | null } | null {
  const db = getStatsDB();
  const row = db
    .prepare(
      'SELECT raw_key_one_time_view, credits_total, credits_remaining FROM api_keys WHERE x402_payment_ref = ? AND raw_key_one_time_view IS NOT NULL AND active = 1',
    )
    .get(paymentRef) as
    | {
        raw_key_one_time_view: string;
        credits_total: number | null;
        credits_remaining: number | null;
      }
    | undefined;
  if (!row) return null;
  db.prepare('UPDATE api_keys SET raw_key_one_time_view = NULL WHERE x402_payment_ref = ?').run(
    paymentRef,
  );
  return {
    api_key: row.raw_key_one_time_view,
    credits_total: row.credits_total,
    credits_remaining: row.credits_remaining,
  };
}

export interface ApiKeyValidation {
  valid: boolean;
  keyHash: string;
  email?: string;
  /** Le palier : 'anonymous' | 'email' | 'claimed' | 'paid'. Absent quand la clé est invalide. */
  tier?: KeyTier;
  monthlyLimit: number;
  /** When set, the key is a credit-based bundle key (NOT monthly subscription). */
  creditsRemaining?: number;
  creditsTotal?: number;
  /**
   * When true the monthly allowance does not start over on the 1st: the ceiling
   * is measured against usage across ALL months, so an allowance already spent
   * stays spent. Set on keys regrouped as one automated cohort.
   */
  noRecredit?: boolean;
  /**
   * Le solde juste après la dernière recharge (lot B1) : l'assiette de l'alerte
   * des 10 %. Absent = celle de `creditsTotal`, ce qui vaut pour toute clé qui
   * n'a jamais été rechargée.
   */
  creditsNoticeBase?: number;
  /**
   * Vrai quand la clé, née d'un achat en USDC, garde encore sa vue unique
   * (`raw_key_one_time_view`) : la première requête qui la présente l'efface
   * (SEC-05#3, voir `forgetX402ViewOfUsedKey`). Lu dans la même requête que la
   * validation, donc sans lecture de plus. Absent ailleurs que dans
   * `validateApiKey`.
   */
  x402ViewPending?: boolean;
}

/**
 * L'allocation propre d'une clé dont `monthly_limit` n'est pas écrit.
 *
 * 0 pour le palier payant : seules les frappes de pack produisaient une clé
 * payante sans plafond écrit (relu depuis toutes les écritures sur la table),
 * et une clé née d'un achat n'a aucune allocation propre. Le palier gratuit
 * sinon, comme avant. Défense en profondeur derrière la migration, qui écrit ce
 * 0 sur les clés d'avant (lot B1, 25.09.2026).
 */
export function ownAllowanceDefault(tier: KeyTier | undefined): number {
  return tier === 'paid' ? 0 : DEFAULT_MONTHLY_LIMIT;
}

/**
 * Self-service revocation: deactivate a key given the raw key itself. Returns
 * true if an active key was found and deactivated. A revoked key can never be
 * reactivated (rotate to get a fresh one). Idempotent: revoking twice returns
 * false the second time.
 */
export function revokeApiKey(key: string): boolean {
  if (!key.startsWith(KEY_PREFIX)) return false;
  const keyHash = hashKey(key);
  const result = getStatsDB()
    .prepare(
      "UPDATE api_keys SET active = 0, deactivated_at = datetime('now') WHERE key_hash = ? AND active = 1",
    )
    .run(keyHash);
  return result.changes > 0;
}

/**
 * Self-service rotation: given a valid raw key, mint a fresh key that inherits
 * the same email, monthly_limit and remaining credits, then revoke the old one
 * — atomically. A leaked key can thus be replaced without losing the plan or
 * the prepaid balance. Returns the new raw key, or null if the input key is
 * invalid/inactive.
 */
export function rotateApiKey(oldKey: string): {
  api_key: string;
  key_prefix: string;
  key_hash: string;
  monthly_limit: number | null;
  credits_remaining: number | null;
  tier: KeyTier;
  no_recredit: number;
} | null {
  if (!oldKey.startsWith(KEY_PREFIX)) return null;
  const db = getStatsDB();
  const oldHash = hashKey(oldKey);
  const row = db
    .prepare(
      `SELECT key_prefix, email, email_norm, monthly_limit, credits_remaining, credits_total, no_recredit,
              stripe_subscription_id, source, issued_by_us, tier, claimed_at, claim_method,
              shield_episode, origin_prefix, lineage_hash, credits_notice_base, subscription_ended_at
         FROM api_keys WHERE key_hash = ? AND active = 1`,
    )
    .get(oldHash) as
    | {
        key_prefix: string;
        email: string;
        email_norm: string | null;
        monthly_limit: number | null;
        credits_remaining: number | null;
        credits_total: number | null;
        no_recredit: number | null;
        stripe_subscription_id: string | null;
        source: string | null;
        issued_by_us: number | null;
        tier: KeyTier;
        claimed_at: string | null;
        claim_method: string | null;
        shield_episode: string | null;
        origin_prefix: string | null;
        lineage_hash: string | null;
        credits_notice_base: number | null;
        subscription_ended_at: string | null;
      }
    | undefined;
  if (!row) return null;

  const rawKey = KEY_PREFIX + randomBytes(32).toString('hex');
  const newHash = hashKey(rawKey);
  const keyPrefix = rawKey.slice(0, 12);

  const tx = db.transaction(() => {
    // Carry the opt-out flag across — without it, a key the cohort radar took
    // off the monthly reset would clear itself in one self-service /rotate call.
    // Conserver le lien d'abonnement : sa résiliation et ses renouvellements
    // doivent retrouver la nouvelle clé (lot B2 : la résiliation la garde active).
    //
    // Le palier, la preuve (claimed_at, claim_method), l'adresse normalisée et
    // l'épisode de bouclier voyagent pour la même raison que no_recredit : une
    // clé tournée qui retomberait sur le DEFAULT 'email' se lirait comme
    // réclamée sans jamais l'avoir été, et une clé dégradée remonterait à 200.
    //
    // 🚨 origin_prefix : le préfixe de la clé d'ORIGINE, celle dont la naissance
    // a une ligne dans key_creations, stable à travers N rotations. C'est ce qui
    // garde une clé tournée dans le rayon du radar. Aucune ligne key_creations
    // n'est recopiée sous le nouveau préfixe : le disjoncteur COMPTE ces lignes,
    // et une copie à chaque /rotate (route sans plafond) offrirait un moyen de
    // l'armer à volonté, donc de dégrader les clés que les autres créent.
    // 🚨 lineage_hash : la MÊME lignée que la clé d'origine, recopiée comme
    // origin_prefix l'est. Une lignée survit à la rotation — c'est le contrat de
    // mesure qui l'exige, et sans cette copie une clé tournée repartirait à zéro
    // de premier résultat, de jours actifs et de règlements. Repli sur
    // l'ancienne key_hash pour une clé antérieure à la colonne : elle devient
    // alors sa propre origine, ce qui est juste.
    // credits_notice_base (lot B1) voyage comme le solde qu'il accompagne : sans
    // lui, une clé rechargée puis tournée retomberait sur l'assiette du cumul et
    // l'alerte des 10 % partirait au mauvais seuil.
    // subscription_ended_at (lot B2) voyage avec l'identifiant qu'il qualifie :
    // sans lui, un abonnement terminé redeviendrait vivant par un /rotate.
    db.prepare(
      `INSERT INTO api_keys (key_hash, key_prefix, email, email_norm, monthly_limit, credits_remaining, credits_total,
                             no_recredit, stripe_subscription_id, source, issued_by_us, tier, claimed_at, claim_method,
                             shield_episode, origin_prefix, lineage_hash, credits_notice_base, subscription_ended_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      newHash,
      keyPrefix,
      row.email,
      row.email_norm,
      row.monthly_limit,
      row.credits_remaining,
      row.credits_total,
      row.no_recredit ?? 0,
      row.stripe_subscription_id,
      row.source,
      row.issued_by_us ?? 0,
      row.tier,
      row.claimed_at,
      row.claim_method,
      row.shield_episode,
      row.origin_prefix ?? row.key_prefix,
      row.lineage_hash ?? oldHash,
      row.credits_notice_base,
      row.subscription_ended_at,
    );
    // Move the usage ledger to the new key hash too. Otherwise the lifetime sum
    // (and the plain monthly count) restart at zero on rotation — which would
    // make rotation a one-call quota reset for anyone, flagged or not.
    db.prepare('UPDATE api_usage SET key_hash = ? WHERE key_hash = ?').run(newHash, oldHash);
    // Et, depuis le lot 2 du chantier du compte client (27.11.2026), l'ancre de
    // facturation et le compteur par période d'une clé d'abonnement : sans eux, une
    // rotation rendrait la clé au mois civil ET lui offrirait un compteur neuf.
    db.prepare('UPDATE subscription_periods SET key_hash = ? WHERE key_hash = ?').run(
      newHash,
      oldHash,
    );
    db.prepare('UPDATE api_usage_period SET key_hash = ? WHERE key_hash = ?').run(newHash, oldHash);
    // Et les verrous d'alerte (lot B1) : laissés sur l'ancienne clé, une
    // rotation rouvrirait l'alerte des 80 % du mois et celle des 10 % d'un pack
    // déjà averti, soit un second mail pour le même franchissement.
    db.prepare('UPDATE quota_notices SET key_hash = ? WHERE key_hash = ?').run(newHash, oldHash);
    // Et, depuis le chantier des alertes (27.11.2026), les verrous des autres
    // seuils, les seuils choisis et les destinataires ajoutés : une rotation ne
    // doit ni rouvrir une alerte déjà envoyée, ni perdre les réglages du client.
    for (const table of [
      'quota_threshold_notices',
      'quota_alert_settings',
      'quota_alert_recipients',
      'quota_alert_code_sends',
    ]) {
      db.prepare(`UPDATE ${table} SET key_hash = ? WHERE key_hash = ?`).run(newHash, oldHash);
    }
    // Et le journal de paiement : sinon une clé tournée repart d'un cumul de 0
    // et peut racheter la promotion à 1 $ autant de fois qu'elle tourne.
    db.prepare('UPDATE key_settlements SET key_hash = ?, key_prefix = ? WHERE key_hash = ?').run(
      newHash,
      keyPrefix,
      oldHash,
    );
    db.prepare(
      "UPDATE api_keys SET active = 0, deactivated_at = datetime('now') WHERE key_hash = ?",
    ).run(oldHash);
  });
  tx();

  return {
    api_key: rawKey,
    key_prefix: keyPrefix,
    key_hash: newHash,
    monthly_limit: row.monthly_limit,
    credits_remaining: row.credits_remaining,
    tier: row.tier,
    no_recredit: row.no_recredit ?? 0,
  };
}

/**
 * Les colonnes d'`api_keys` dont une validation est faite. Exportée pour que la
 * vue du compte (`src/lib/account.ts`) lise EXACTEMENT les mêmes.
 */
export interface ApiKeyValidationRow {
  email: string;
  monthly_limit: number | null;
  credits_remaining: number | null;
  credits_total: number | null;
  no_recredit: number | null;
  tier: KeyTier;
  credits_notice_base?: number | null;
}

/** La liste SQL de ces colonnes, pour la même raison : une seule lecture. */
export const API_KEY_VALIDATION_COLUMNS =
  'email, monthly_limit, credits_remaining, credits_total, no_recredit, tier, credits_notice_base';

/**
 * Une validation construite depuis une ligne ACTIVE d'`api_keys`, sans la clé
 * brute.
 *
 * Pourquoi elle existe (compte client, lot C1, 24.09.2026) : la page du compte
 * montre les clés d'une adresse à une session qui ne détient AUCUNE de ces
 * clés. Sans ce constructeur, elle aurait recomposé la validation à la main, et
 * le bloc d'usage (`usageBlock`) aurait pu servir sur le compte un autre chiffre
 * que `/v1/keys/usage` pour la même clé. `validateApiKey` passe par ici aussi :
 * un seul endroit décide ce que vaut un NULL (plafond par défaut, pas de crédit).
 */
export function validationFromRow(keyHash: string, row: ApiKeyValidationRow): ApiKeyValidation {
  return {
    valid: true,
    keyHash,
    email: row.email,
    tier: row.tier,
    // Le défaut dépend du palier depuis le lot B1 : une clé payante sans plafond
    // écrit est une clé de pack, sans allocation propre (voir ownAllowanceDefault).
    monthlyLimit: row.monthly_limit ?? ownAllowanceDefault(row.tier),
    creditsRemaining: row.credits_remaining ?? undefined,
    creditsTotal: row.credits_total ?? undefined,
    noRecredit: row.no_recredit === 1,
    creditsNoticeBase: row.credits_notice_base ?? undefined,
  };
}

export function validateApiKey(key: string): ApiKeyValidation {
  if (!key.startsWith(KEY_PREFIX))
    return { valid: false, keyHash: '', monthlyLimit: DEFAULT_MONTHLY_LIMIT };
  const keyHash = hashKey(key);
  // La vue unique d'une clé achetée en USDC : un drapeau lu avec la clé, dans
  // la même requête (SEC-05#3). Hors de API_KEY_VALIDATION_COLUMNS, que le
  // compte client lit aussi : lui ne la touche pas.
  const row = getStatsDB()
    .prepare(
      `SELECT ${API_KEY_VALIDATION_COLUMNS},
              (raw_key_one_time_view IS NOT NULL AND x402_payment_ref IS NOT NULL) AS x402_view_pending
         FROM api_keys WHERE key_hash = ? AND active = 1`,
    )
    .get(keyHash) as (ApiKeyValidationRow & { x402_view_pending: number }) | undefined;
  if (!row) return { valid: false, keyHash, monthlyLimit: DEFAULT_MONTHLY_LIMIT };
  const validation = validationFromRow(keyHash, row);
  return row.x402_view_pending === 1 ? { ...validation, x402ViewPending: true } : validation;
}

/**
 * La vue unique d'une clé achetée en USDC s'efface à la PREMIÈRE requête qui
 * présente la clé et que le middleware des clés reconnaît (SEC-05#3, audit du
 * 10.11.2026).
 *
 * Pourquoi la garder jusque-là : la réponse d'achat peut se perdre, et un
 * acheteur sans e-mail n'a alors que `GET /v1/credits/recover/:ref`. Rien côté
 * serveur ne prouve qu'il a lu cette réponse (un `finish` de la réponse Node
 * prouve seulement que le mandataire de production a reçu les octets) ; une clé
 * qui SERT, si : elle est entre ses mains. Pourquoi l'effacer alors : la
 * référence de récupération est l'empreinte de l'en-tête de paiement, que
 * l'audit juge reconstituable depuis la chaîne, et une vue gardée sept jours
 * après la remise ne sert plus que celui qui la recalculerait.
 *
 * Une seule écriture dans la vie de la clé : le middleware n'appelle ceci que
 * quand `validateApiKey` a lu `x402ViewPending`, et l'UPDATE ne touche que la
 * vue d'une clé x402 encore présente. Les clés achetées par carte
 * (`stripe_session_id`, sans `x402_payment_ref`) ne sont jamais touchées : leur
 * récupération reste celle d'avant. La purge de sept jours reste en place pour
 * une clé jamais utilisée.
 */
export function forgetX402ViewOfUsedKey(keyHash: string): boolean {
  const res = getStatsDB()
    .prepare(
      `UPDATE api_keys SET raw_key_one_time_view = NULL
        WHERE key_hash = ? AND x402_payment_ref IS NOT NULL AND raw_key_one_time_view IS NOT NULL`,
    )
    .run(keyHash);
  return res.changes > 0;
}

/**
 * Atomically decrement credits_remaining when a credit-based key serves a call.
 * `units` is the number of credits this request bills — 1 for every endpoint
 * except batch validation, which bills 1 credit per IBAN.
 *
 * All-or-nothing: when the balance is smaller than `units`, nothing is debited
 * and ok=false, so the caller can answer 402 with the exact shortfall instead
 * of silently draining a balance that can't cover the request.
 */
export function decrementCredits(keyHash: string, units = 1): { ok: boolean; remaining: number } {
  const db = getStatsDB();
  const result = db
    .prepare(
      'UPDATE api_keys SET credits_remaining = credits_remaining - ? WHERE key_hash = ? AND active = 1 AND credits_remaining >= ?',
    )
    .run(units, keyHash, units);
  const row = db
    .prepare('SELECT credits_remaining FROM api_keys WHERE key_hash = ?')
    .get(keyHash) as { credits_remaining: number | null } | undefined;
  return { ok: result.changes > 0, remaining: Math.max(0, row?.credits_remaining ?? 0) };
}

/**
 * Refund previously-decremented credits when the downstream handler returned
 * a 4xx (client error — bad input). Mirrors decrementQuota for monthly keys.
 */
export function refundCredit(keyHash: string, units = 1): void {
  // Cap the refund at credits_total so a stray double-refund can never inflate
  // the balance above what was purchased (mirrors the MAX(count-N,0) clamp in
  // decrementQuota).
  getStatsDB()
    .prepare(
      'UPDATE api_keys SET credits_remaining = MIN(credits_remaining + ?, credits_total) WHERE key_hash = ? AND credits_remaining IS NOT NULL',
    )
    .run(units, keyHash);
}

/**
 * `units` is the number of quota slots this request consumes — 1 for every
 * endpoint except batch validation, which consumes 1 slot per IBAN.
 * All-or-nothing: a batch that doesn't fit in the remaining allowance is
 * refused without consuming anything (`remaining` then tells the caller how
 * big a batch would still fit this month).
 */
/**
 * Share of the monthly allowance at which the holder is warned they are about
 * to be cut off. 80% leaves enough runway to pay before the wall — the point
 * is to convert BEFORE the block, not to apologize after it.
 */
export const QUOTA_NOTICE_RATIO = 0.8;

/**
 * Age of a key in hours, from api_keys.created_at (stored in UTC by
 * datetime('now')). null when the key or the timestamp is missing — callers
 * must treat null as "unknown", not as "old".
 */
export function getKeyAgeHours(keyHash: string): number | null {
  const row = getStatsDB()
    .prepare('SELECT created_at FROM api_keys WHERE key_hash = ?')
    .get(keyHash) as { created_at?: string } | undefined;
  if (!row?.created_at) return null;
  const t = Date.parse(row.created_at.replace(' ', 'T') + 'Z');
  if (Number.isNaN(t)) return null;
  return (Date.now() - t) / 3_600_000;
}

/**
 * Whether this key has been marked as belonging to a key farm.
 *
 * `no_recredit` is set by the cohort radar when a burst of keys is recognised
 * as one operator. The flag already stops the monthly re-credit; it should also
 * stop the mail, and until now it did not.
 *
 * What that cost, measured on 19/08/2026: a cohort was relabelled to
 * `@cohorte.invalid` and so became unroutable, but a farm key not yet grouped
 * still passed every filter, and the verification path mailed invented
 * addresses at a reputable domain. Nearly every incoming message in the
 * business mailbox over those three days was our own bounce.
 *
 * Returns false when the key is unknown: a caller must not be able to silence
 * mail by presenting a hash that does not exist.
 */
export function isNoRecredit(keyHash: string): boolean {
  const row = getStatsDB()
    .prepare('SELECT no_recredit FROM api_keys WHERE key_hash = ?')
    .get(keyHash) as { no_recredit?: number } | undefined;
  return row?.no_recredit === 1;
}

/**
 * Claim the right to warn this key once for this month. Returns true exactly
 * once per (key, month): the PRIMARY KEY makes the second caller a no-op, so a
 * burst of calls above the threshold cannot produce a burst of emails.
 */
export function recordQuotaNotice(keyHash: string, month: string): boolean {
  const result = getStatsDB()
    .prepare('INSERT OR IGNORE INTO quota_notices (key_hash, month) VALUES (?, ?)')
    .run(keyHash, month);
  return result.changes > 0;
}

/**
 * Release a claimed notice so it can be retried — used when the warning email
 * failed to leave, otherwise a transient SMTP outage would burn the single
 * warning that key gets this month.
 */
export function clearQuotaNotice(keyHash: string, month: string): void {
  getStatsDB()
    .prepare('DELETE FROM quota_notices WHERE key_hash = ? AND month = ?')
    .run(keyHash, month);
}

/**
 * Le compteur de la période d'une clé ancrée (`api_usage_period`) : la ligne est
 * créée à zéro si elle manque, puis lue. Toujours dans la transaction de
 * l'appelant, avec le compteur civil.
 */
function readPeriodCounter(
  db: DatabaseType.Database,
  keyHash: string,
  periodStart: string,
): number {
  db.prepare(
    'INSERT INTO api_usage_period (key_hash, period_start, count) VALUES (?, ?, 0) ON CONFLICT(key_hash, period_start) DO NOTHING',
  ).run(keyHash, periodStart);
  return (
    db
      .prepare('SELECT count FROM api_usage_period WHERE key_hash = ? AND period_start = ?')
      .get(keyHash, periodStart) as { count: number }
  ).count;
}

function addToPeriodCounter(
  db: DatabaseType.Database,
  keyHash: string,
  periodStart: string,
  units: number,
): void {
  db.prepare(
    'UPDATE api_usage_period SET count = count + ? WHERE key_hash = ? AND period_start = ?',
  ).run(units, keyHash, periodStart);
}

let lastAnchorAlertAt = 0;

/**
 * Vrai quand la table des ancres n'a pas pu être lue ET que la clé porte un abonnement
 * vivant : seule cette clé est laissée passer sans refus (son mois civil peut valoir
 * jusqu'à deux fois son plafond et refuserait à tort un client qui a payé). Toute
 * autre clé garde le comportement d'avant : mesurée sur le mois civil. Une alerte
 * d'exploitation part, au plus une par heure, sans jamais bloquer l'appel.
 */
function failOpenSubscriber(keyHash: string, period: { degraded?: boolean }): boolean {
  if (!period.degraded) return false;
  let live: boolean;
  try {
    live = hasActiveSubscription(keyHash);
  } catch {
    live = false;
  }
  if (live && Date.now() - lastAnchorAlertAt > 3_600_000) {
    lastAnchorAlertAt = Date.now();
    try {
      adminEventAlert(
        'quota:anchor-unreadable',
        "La table des ancres d'abonnement est illisible : les clés à abonnement vivant passent sans refus, comptées sur le mois civil, jusqu'à la remise en état.",
      );
    } catch {
      /* une alerte ne bloque jamais un appel */
    }
  }
  return live;
}

export function checkAndIncrementQuota(
  keyHash: string,
  monthlyLimit: number = DEFAULT_MONTHLY_LIMIT,
  units = 1,
  /**
   * When true, the ceiling is compared against usage summed over ALL months
   * rather than the current one, so the allowance does not start over on the
   * 1st. Usage is still written to the current month's row, which keeps every
   * existing per-month reading (CRM, stats, notices) unchanged.
   */
  noRecredit = false,
): {
  allowed: boolean;
  used: number;
  limit: number;
  remaining: number;
  month: string;
  /**
   * Le début de la période de facturation d'une clé d'abonnement ancrée : la clé
   * du compteur contre lequel l'allocation est mesurée, et celle d'un
   * remboursement. Null pour toute autre clé (mois civil).
   */
  periodStart: string | null;
  /** L'étiquette de période des verrous d'alerte : « AAAA-MM », ou « AAAA-MM-JJ » pour une période ancrée. */
  periodLabel: string;
  /**
   * True on the single call that carries usage from below QUOTA_NOTICE_RATIO to
   * at or above it. Detected here, in the increment, rather than by a daily
   * cron: a funnel audit measured a client burn nearly its whole monthly
   * allowance in a matter of minutes, a window no scheduled job can catch.
   */
  crossedNoticeThreshold: boolean;
  /**
   * Les seuils de la liste fermée (50, 80, 90, 100 %) que cet appel fait
   * franchir, calculés par simple arithmétique : aucune préférence n'est lue
   * sur le chemin chaud. Vide la plupart du temps.
   */
  crossedThresholds: AlertThreshold[];
} {
  const db = getStatsDB();
  const period = currentPeriodFor(keyHash);
  const month = period.month;
  // Une clé d'abonnement ancrée se mesure sur le compteur de SA période ; la
  // base « à vie » (`no_recredit`) passe avant, comme toujours.
  const periodStart = period.anchored && !noRecredit ? period.start : null;
  const periodLabel = periodLabelOf(period);
  // Ancre illisible ET clé à abonnement vivant : fail-open (voir `failOpenSubscriber`).
  // L'appel est compté sur le mois civil, mais jamais refusé.
  if (failOpenSubscriber(keyHash, period)) {
    const used = db.transaction(() => {
      db.prepare(
        'INSERT INTO api_usage (key_hash, month, count) VALUES (?, ?, 0) ON CONFLICT(key_hash, month) DO NOTHING',
      ).run(keyHash, month);
      db.prepare('UPDATE api_usage SET count = count + ? WHERE key_hash = ? AND month = ?').run(
        units,
        keyHash,
        month,
      );
      return (
        db
          .prepare('SELECT count FROM api_usage WHERE key_hash = ? AND month = ?')
          .get(keyHash, month) as { count: number }
      ).count;
    })();
    return {
      allowed: true,
      used,
      limit: monthlyLimit,
      remaining: Math.max(0, monthlyLimit - used),
      month,
      periodStart: null,
      periodLabel,
      crossedNoticeThreshold: false,
      crossedThresholds: [],
    };
  }
  // Read the counter and write it back in ONE transaction.
  //
  // The read and the write were two separate statements. better-sqlite3 is
  // synchronous and no `await` sits between them, so within this process the
  // pair is already indivisible — but `stats.sqlite` has writers outside it
  // (the admin scripts this codebase names in src/middleware/api-key.ts), and
  // against a second writer the pair is a classic read-modify-write race: two
  // callers read the same count, both find room, both write, and one call is
  // served free. The credit path was already guarded (`decrementCredits` is a
  // single conditional UPDATE); this aligns the quota path with it. SEC-09,
  // audit 2026-09-01.
  //
  // A transaction rather than a guarded UPDATE because the ceiling is not
  // always the row being written: on the `noRecredit` basis it is a SUM over
  // every month while the write lands on the current one, which no single
  // WHERE clause expresses.
  const decide = db.transaction((): { measured: number; allowed: boolean } => {
    db.prepare(
      'INSERT INTO api_usage (key_hash, month, count) VALUES (?, ?, 0) ON CONFLICT(key_hash, month) DO NOTHING',
    ).run(keyHash, month);
    const row = db
      .prepare('SELECT count FROM api_usage WHERE key_hash = ? AND month = ?')
      .get(keyHash, month) as {
      count: number;
    };
    // What the ceiling is measured against. Normally the current month; for a key
    // opted out of the monthly reset, every month it has ever used; for a
    // subscription key on its billing anniversary, the counter of its period.
    const measuredNow = periodStart
      ? readPeriodCounter(db, keyHash, periodStart)
      : noRecredit
        ? (
            db
              .prepare('SELECT COALESCE(SUM(count), 0) AS n FROM api_usage WHERE key_hash = ?')
              .get(keyHash) as { n: number }
          ).n
        : row.count;
    if (measuredNow + units > monthlyLimit) return { measured: measuredNow, allowed: false };
    db.prepare('UPDATE api_usage SET count = count + ? WHERE key_hash = ? AND month = ?').run(
      units,
      keyHash,
      month,
    );
    if (periodStart) addToPeriodCounter(db, keyHash, periodStart, units);
    return { measured: measuredNow, allowed: true };
  });
  // IMMEDIATE takes the write lock at BEGIN instead of on the first write, so a
  // concurrent writer collides at the start rather than half way through.
  const { measured, allowed } = decide.immediate();
  if (!allowed) {
    return {
      allowed: false,
      used: measured,
      limit: monthlyLimit,
      remaining: Math.max(0, monthlyLimit - measured),
      month,
      periodStart,
      periodLabel,
      crossedNoticeThreshold: false,
      crossedThresholds: [],
    };
  }
  // Reported on the same basis the ceiling was checked against, so `used` and
  // `remaining` stay coherent with the refusal above. Identical to the old
  // `row.count + units` for every key on the normal monthly basis.
  const used = measured + units;
  const threshold = Math.ceil(monthlyLimit * QUOTA_NOTICE_RATIO);
  return {
    allowed: true,
    used,
    limit: monthlyLimit,
    remaining: monthlyLimit - used,
    month,
    periodStart,
    periodLabel,
    // A batch can leap over the threshold without landing on it, hence the
    // before/after comparison rather than an equality on `used`.
    crossedNoticeThreshold: measured < threshold && used >= threshold,
    crossedThresholds: crossedThresholds(measured, used, monthlyLimit),
  };
}

/**
 * Count a call against this key's month WITHOUT testing any ceiling.
 *
 * 🚨 An observation counter, not a quota. A credit key never passes through
 * `checkAndIncrementQuota` — the middleware takes the `decrementCredits` branch
 * — so `api_usage` held nothing for it and every aggregate built on that ledger
 * (the CRM's months_by_key, the monthly sparkline, "how much did this customer
 * consume in July") read a paying customer as one who had never called.
 *
 * Why a separate function rather than a flag on `checkAndIncrementQuota`: that
 * one's job is to REFUSE, and a credit key's monthly_limit is NULL, which falls
 * back to DEFAULT_MONTHLY_LIMIT. One future reader away from capping a
 * 5,000-credit pack at 200 calls a month. There is no ceiling here to be
 * misread — no limit, no refusal, no notice threshold, no mail. The balance is
 * still the only thing that can turn a credit call away, and it is debited
 * exactly once, by decrementCredits.
 *
 * Returns the month the units landed on, so a 4xx refund crossing midnight on
 * the 1st decrements the row it incremented and not the fresh one.
 */
export function recordMonthlyObservation(keyHash: string, units = 1): string {
  const db = getStatsDB();
  const month = currentPeriodFor(keyHash).month;
  db.prepare(
    'INSERT INTO api_usage (key_hash, month, count) VALUES (?, ?, 0) ON CONFLICT(key_hash, month) DO NOTHING',
  ).run(keyHash, month);
  db.prepare('UPDATE api_usage SET count = count + ? WHERE key_hash = ? AND month = ?').run(
    units,
    keyHash,
    month,
  );
  return month;
}

/** Ce que rend la facturation d'une clé qui a une allocation ET des crédits. */
export interface MixedCharge {
  allowed: boolean;
  /** Unités prises sur l'allocation du mois (ou de la vie, sur l'assiette `no_recredit`). */
  fromAllowance: number;
  /** Unités prises sur le solde prépayé. */
  fromCredits: number;
  /** Le mois où l'appel a été écrit, pour qu'un remboursement de 4xx y retombe. */
  month: string;
  /** La période ancrée où l'appel a été écrit (null : mois civil), pour le même remboursement. */
  periodStart: string | null;
  /** L'étiquette de période des verrous d'alerte (voir checkAndIncrementQuota). */
  periodLabel: string;
  /** Ce qui était compté contre l'allocation AVANT cet appel. */
  measured: number;
  /** Le solde de crédits après cet appel (ou tel quel sur un refus). */
  creditsAfter: number;
  /** Vrai sur le seul appel qui fait franchir 80 % à la part d'allocation. */
  crossedNoticeThreshold: boolean;
  /** Les seuils de la liste fermée que la part d'allocation franchit (voir checkAndIncrementQuota). */
  crossedThresholds: AlertThreshold[];
}

/**
 * La règle B (décision du 24.09.2026) : sur une clé qui a les deux,
 * l'allocation du mois passe d'abord, puis les crédits payés. Un lot qui
 * déborde est DÉCOUPÉ : 50 IBAN quand il reste 30 d'allocation font 30 sur
 * l'allocation et 20 sur les crédits, dans une seule transaction, tout ou rien
 * si les crédits ne couvrent pas les 20.
 *
 * `api_usage.count` reçoit toutes les unités servies (la part d'allocation ET
 * l'observation de la part crédits) : il reste « tous les appels servis ce
 * mois-ci », ce que lisent le CRM et les graphiques. La part crédits n'arrive
 * qu'une fois l'allocation épuisée, donc l'observation ne peut plus manger
 * d'allocation, ce qu'elle aurait fait sans découpe.
 *
 * IMMEDIATE, comme checkAndIncrementQuota : la lecture du compteur et les deux
 * écritures ne font qu'un pour un second écrivain.
 */
export function chargeAllowanceThenCredits(
  keyHash: string,
  allowance: number,
  units: number,
  noRecredit = false,
): MixedCharge {
  const db = getStatsDB();
  const period = currentPeriodFor(keyHash);
  const month = period.month;
  const periodStart = period.anchored && !noRecredit ? period.start : null;
  const periodLabel = periodLabelOf(period);
  // Ancre illisible ET clé à abonnement vivant : fail-open, la part d'allocation
  // passe (comptée sur le mois civil, jamais refusée) et les crédits ne bougent pas.
  if (failOpenSubscriber(keyHash, period)) {
    db.transaction(() => {
      db.prepare(
        'INSERT INTO api_usage (key_hash, month, count) VALUES (?, ?, 0) ON CONFLICT(key_hash, month) DO NOTHING',
      ).run(keyHash, month);
      db.prepare('UPDATE api_usage SET count = count + ? WHERE key_hash = ? AND month = ?').run(
        units,
        keyHash,
        month,
      );
    })();
    return {
      allowed: true,
      fromAllowance: units,
      fromCredits: 0,
      month,
      periodStart: null,
      periodLabel,
      measured: 0,
      creditsAfter: 0,
      crossedNoticeThreshold: false,
      crossedThresholds: [],
    };
  }
  const decide = db.transaction((): MixedCharge => {
    db.prepare(
      'INSERT INTO api_usage (key_hash, month, count) VALUES (?, ?, 0) ON CONFLICT(key_hash, month) DO NOTHING',
    ).run(keyHash, month);
    const measured = periodStart
      ? readPeriodCounter(db, keyHash, periodStart)
      : noRecredit
        ? (
            db
              .prepare('SELECT COALESCE(SUM(count), 0) AS n FROM api_usage WHERE key_hash = ?')
              .get(keyHash) as { n: number }
          ).n
        : (
            db
              .prepare('SELECT count FROM api_usage WHERE key_hash = ? AND month = ?')
              .get(keyHash, month) as { count: number }
          ).count;
    const fromAllowance = Math.max(0, Math.min(units, allowance - measured));
    const fromCredits = units - fromAllowance;
    const balance = () =>
      (
        db.prepare('SELECT credits_remaining FROM api_keys WHERE key_hash = ?').get(keyHash) as
          { credits_remaining: number | null } | undefined
      )?.credits_remaining ?? 0;
    if (fromCredits > 0) {
      const debit = db
        .prepare(
          'UPDATE api_keys SET credits_remaining = credits_remaining - ? WHERE key_hash = ? AND active = 1 AND credits_remaining >= ?',
        )
        .run(fromCredits, keyHash, fromCredits);
      if (debit.changes === 0) {
        return {
          allowed: false,
          fromAllowance: 0,
          fromCredits: 0,
          month,
          periodStart,
          periodLabel,
          measured,
          creditsAfter: Math.max(0, balance()),
          crossedNoticeThreshold: false,
          crossedThresholds: [],
        };
      }
    }
    db.prepare('UPDATE api_usage SET count = count + ? WHERE key_hash = ? AND month = ?').run(
      units,
      keyHash,
      month,
    );
    if (periodStart) addToPeriodCounter(db, keyHash, periodStart, units);
    const threshold = Math.ceil(allowance * QUOTA_NOTICE_RATIO);
    return {
      allowed: true,
      fromAllowance,
      fromCredits,
      month,
      periodStart,
      periodLabel,
      measured,
      creditsAfter: Math.max(0, balance()),
      crossedNoticeThreshold:
        fromAllowance > 0 && measured < threshold && measured + fromAllowance >= threshold,
      crossedThresholds:
        fromAllowance > 0 ? crossedThresholds(measured, measured + fromAllowance, allowance) : [],
    };
  });
  return decide.immediate();
}

/**
 * Le remboursement d'un 4xx sur une clé mixte : les deux compteurs, sur le mois
 * FACTURÉ (voir decrementQuota), dans une transaction. Le solde reste plafonné
 * par le cumul acheté (refundCredit).
 */
export function refundMixed(
  keyHash: string,
  charge: Pick<MixedCharge, 'fromAllowance' | 'fromCredits' | 'month'> &
    Partial<Pick<MixedCharge, 'periodStart'>>,
): void {
  const db = getStatsDB();
  db.transaction(() => {
    decrementQuota(
      keyHash,
      charge.fromAllowance + charge.fromCredits,
      charge.month,
      charge.periodStart,
    );
    if (charge.fromCredits > 0) refundCredit(keyHash, charge.fromCredits);
  })();
}

export function getUsage(
  keyHash: string,
  monthlyLimit: number = DEFAULT_MONTHLY_LIMIT,
  noRecredit = false,
): { used: number; limit: number; remaining: number; month: string } {
  const db = getStatsDB();
  const period = currentPeriodFor(keyHash);
  const month = period.month;
  // Même base que le plafond : une clé hors du reset mensuel se mesure sur la
  // somme de vie, sinon /usage annoncerait un solde que le middleware refuse.
  // Une clé d'abonnement ancrée se lit sur le compteur de sa période.
  const used =
    period.anchored && !noRecredit
      ? ((
          db
            .prepare('SELECT count FROM api_usage_period WHERE key_hash = ? AND period_start = ?')
            .get(keyHash, period.start) as { count: number } | undefined
        )?.count ?? 0)
      : noRecredit
        ? (
            db
              .prepare('SELECT COALESCE(SUM(count), 0) AS n FROM api_usage WHERE key_hash = ?')
              .get(keyHash) as { n: number }
          ).n
        : ((
            db
              .prepare('SELECT count FROM api_usage WHERE key_hash = ? AND month = ?')
              .get(keyHash, month) as { count: number } | undefined
          )?.count ?? 0);
  return { used, limit: monthlyLimit, remaining: Math.max(0, monthlyLimit - used), month };
}

/**
 * Decrement the quota counter for this key+month. Used to refund consumed
 * slots when the underlying request failed with a client error (4xx) — we
 * should not punish callers for malformed input by eating their quota.
 *
 * `month` should be the one the increment was billed to (the caller passes
 * `quota.month`): a refund at 00:00 on the 1st for a call billed at 23:59 on the
 * 31st must land on the OLD month's row, not create a −1-then-clamped-to-0 on the
 * fresh one. For a key on the lifetime basis that difference is permanent.
 */
export function decrementQuota(
  keyHash: string,
  units = 1,
  month?: string,
  /**
   * Le début de la période ancrée où l'appel a été facturé (voir
   * checkAndIncrementQuota) : son compteur est remboursé dans la même
   * transaction. Absent pour une clé au mois civil.
   */
  periodStart?: string | null,
): void {
  const db = getStatsDB();
  const m = month ?? currentPeriodFor(keyHash).month;
  db.transaction(() => {
    db.prepare(
      'UPDATE api_usage SET count = MAX(count - ?, 0) WHERE key_hash = ? AND month = ?',
    ).run(units, keyHash, m);
    if (periodStart) {
      db.prepare(
        'UPDATE api_usage_period SET count = MAX(count - ?, 0) WHERE key_hash = ? AND period_start = ?',
      ).run(units, keyHash, periodStart);
    }
  })();
}

// ---------------------------------------------------------------------------
// Paliers (chantier « clé sans e-mail », lot 2)
// ---------------------------------------------------------------------------

export interface KeyTierRow {
  tier: KeyTier;
  monthly_limit: number | null;
  claimed_at: string | null;
  claim_method: string | null;
  no_recredit: number;
  shield_episode: string | null;
  origin_prefix: string | null;
  key_prefix: string;
}

/** Le palier d'une clé, par hash. Un seul nom pour cette lecture. */
/**
 * Une clé INACTIVE que le radar de cohortes a coupée pour rafale et pas encore
 * rendue (lot 6b). C'est la SEULE clé inactive que `POST /v1/keys/claim`
 * accepte : la réclamation est la réparation que le lot 6 exige avant toute
 * révocation automatique, et `CLAIM_REPAIR_LANDED` (tiers.ts) dit qu'elle
 * existe. Jamais une clé révoquée par son porteur ni par un abonnement clos :
 * celles-là n'ont aucune ligne `anon_burst` non restaurée, et `revokeApiKey`
 * garde son invariant (une clé révoquée par son porteur ne revient jamais).
 */
export function findBurstRevokedKey(key: string): { keyHash: string; keyPrefix: string } | null {
  if (!key.startsWith(KEY_PREFIX)) return null;
  const keyHash = hashKey(key);
  const row = getStatsDB()
    .prepare('SELECT key_prefix, active, tier FROM api_keys WHERE key_hash = ?')
    .get(keyHash) as { key_prefix: string; active: number; tier: string } | undefined;
  if (!row || row.active === 1 || row.tier !== 'anonymous') return null;
  return burstRevocationFor(keyHash) ? { keyHash, keyPrefix: row.key_prefix } : null;
}

export function getKeyTier(keyHash: string): KeyTierRow | null {
  const row = getStatsDB()
    .prepare(
      'SELECT tier, monthly_limit, claimed_at, claim_method, no_recredit, shield_episode, origin_prefix, key_prefix FROM api_keys WHERE key_hash = ?',
    )
    .get(keyHash) as KeyTierRow | undefined;
  return row ?? null;
}

/**
 * Faire passer une clé anonyme à un palier supérieur. Idempotente par
 * construction : le WHERE ne retient que le palier anonyme, donc un second
 * appel touche zéro ligne et renvoie false. C'est ce qui rend la réclamation
 * implicite (un règlement au seuil) sûre à appeler depuis un middleware, où
 * elle peut se déclencher deux fois sur une requête rejouée.
 *
 * `key_hash` et non `key_prefix` : key_prefix ne portait aucune unicité dans
 * la base héritée, et un UPDATE sans LIMIT sur une colonne non unique promeut
 * TOUTES les lignes du préfixe.
 *
 * no_recredit, et c'est le point que le contrat de mesure du 15/09 tranche :
 *   - code vérifié (email_code), signature d'agent, geste admin : EFFACÉ. Une
 *     boîte prouvée est le signe de vie que ce drapeau existe pour exiger ;
 *     sans cela une clé née sous bouclier vaudrait 200 À VIE pendant qu'on lui
 *     annonce 200 par mois.
 *   - rails payants (x402, credits, stripe) : POSÉ. 200 unités une fois pour
 *     CLAIM_MIN_PAID_USD, c'est le prix catalogue exact. Récurrent, ce serait
 *     un cadeau qui se revend.
 * shield_episode est effacé dans les deux cas : la réclamation est précisément
 * la preuve que la dégradation ne visait pas cette clé.
 *
 * 🚨 La ligne key_claims s'écrit dans la MÊME transaction que l'UPDATE, avant
 * que le 200 ne parte : une promotion qui ne se journalise pas est invisible
 * au plafond par réseau et non mesurable après coup.
 */
export function claimKey(
  keyHash: string,
  method: KeyClaimMethod,
  opts: { email?: string | null; ipHash?: string | null } = {},
): boolean {
  const byMailbox = method === 'email_code' || method === 'agent_signature' || method === 'admin';
  const tier: KeyTier = byMailbox ? 'claimed' : 'paid';
  const email = opts.email ?? null;
  const emailNorm = email ? normalizeEmail(email) : null;
  const db = getStatsDB();
  const tx = db.transaction((): boolean => {
    const res = db
      .prepare(
        `UPDATE api_keys
            SET tier = ?, monthly_limit = ?, claimed_at = datetime('now'), claim_method = ?,
                no_recredit = ?, shield_episode = NULL,
                email = COALESCE(?, email),
                email_norm = COALESCE(?, email_norm)
          WHERE key_hash = ? AND tier = 'anonymous' AND active = 1`,
      )
      .run(tier, CLAIMED_LIMIT, method, byMailbox ? 0 : 1, email, emailNorm, keyHash);
    if (res.changes === 0) return false;
    const row = db.prepare('SELECT key_prefix FROM api_keys WHERE key_hash = ?').get(keyHash) as {
      key_prefix: string;
    };
    recordKeyClaim({
      event: 'claim',
      emailNorm,
      keyPrefix: row.key_prefix,
      keyHash,
      method,
      ipHash: opts.ipHash ?? null,
    });
    // Le fait de mesure dans la MÊME transaction que la promotion (contrat du
    // 15/09) : les deux ne peuvent pas se désynchroniser. La fonction avale ses
    // propres erreurs, donc un défaut de télémétrie ne fait pas échouer une
    // réclamation légitime — et le fait perdu se relit sur api_keys.claimed_at.
    recordLineageClaim(db, keyHash, method);
    return true;
  });
  return tx();
}

// ---------------------------------------------------------------------------
// Bouclier du disjoncteur (chantier « clé sans e-mail », lot 5)
// ---------------------------------------------------------------------------

/**
 * Marque une clé comme NÉE SOUS ALERTE.
 *
 * Le plafond réduit lui-même est passé à `generateApiKey` et vit dans
 * `monthly_limit` ; ce qui s'écrit ici est ce qui rend la dégradation
 * RÉPARABLE : le drapeau anti-recharge, et l'épisode qui désigne le lot à
 * remonter au désarmement.
 *
 * 🚨 Par `key_hash`, jamais par `key_prefix`, et par un OBJET NOMMÉ. Deux
 * motifs, tous deux constatés dans ce dépôt :
 *   - `api_keys.key_prefix` n'a porté aucune contrainte d'unicité dans la base
 *     héritée, et un UPDATE sans LIMIT sur une colonne non unique touche TOUTES
 *     les lignes du préfixe ;
 *   - avec deux paramètres positionnels dont l'un ressemble à l'autre, un
 *     appelant qui passe le préfixe produit un UPDATE qui ne touche AUCUNE
 *     ligne : la clé sort bien au plafond réduit (il vient d'ailleurs) mais
 *     SANS `no_recredit` et SANS épisode. Elle se recharge donc au plafond
 *     réduit tous les mois, elle est invisible à la remontée du désarmement et
 *     inauditable — et rien ne le dit. L'objet nommé rend la faute impossible
 *     à écrire.
 *
 * Ne vit pas dans `creation-breaker.ts` : c'est une écriture sur `api_keys`, et
 * ce fichier est le propriétaire de cette table. Le disjoncteur importe d'ici,
 * jamais l'inverse — c'est ce qui garde le graphe d'import acyclique.
 */
export function markShieldBirth(p: { keyHash: string; episodeId: string | null }): void {
  getStatsDB()
    .prepare('UPDATE api_keys SET no_recredit = 1, shield_episode = ? WHERE key_hash = ?')
    .run(p.episodeId, p.keyHash);
}

/**
 * Rend son quota au lot d'un épisode qui se termine, et dit combien de clés ont
 * été remontées.
 *
 * 🚨 POURQUOI LA REMONTÉE EXISTE. Sans elle, quelques créations par heure
 * depuis un parc suffisent à maintenir l'alerte en permanence, et
 * `no_recredit` se mesure sur le total TOUS MOIS CONFONDUS : chaque clé
 * honnête née pendant l'épisode vaudrait le plafond réduit pour LA VIE DE LA
 * CLÉ. Ce que la remontée concède en face est un délai de une à trois heures à
 * une ferme patiente, qui retrouve le palier de départ et non le palier
 * gratuit. Le délai est le prix, et il est plus petit que l'autre.
 *
 * 🚨 LE PALIER RENDU DÉPEND DU PALIER DE LA CLÉ, et une constante unique serait
 * un bug muet : une clé née avec une adresse non vérifiée vaut le plafond
 * gratuit, pas le plafond de départ anonyme. Écrire une seule valeur
 * rétrograderait silencieusement toutes ces clés, et ni la réponse ni le
 * journal ne le diraient.
 *
 * 🚨 QUI EST REMONTÉ, ET POURQUOI CE PÉRIMÈTRE EXACTEMENT. Sont remontées les
 * clés ACTIVES de l'épisode qu'aucune cohorte n'a nommées. Le piège évité : le
 * déclenchement du radar est AVEUGLE À L'ANCRE, donc toute clé née dans la
 * fenêtre d'une rafale est « dans une rafale détectée », y compris le nouveau
 * venu isolé que le plancher d'ancre vient précisément d'épargner. Exclure
 * « les clés nées pendant une rafale » refuserait le remboursement exactement
 * à la population que ce plancher existe pour protéger. On exclut donc les clés
 * RÉELLEMENT coupées ou relabellisées, jamais les clés simplement
 * contemporaines d'une rafale.
 *
 * `all: true` lève cette dernière exclusion, pour la voie d'administration : un
 * opérateur qui a relu un épisode et conclu au faux positif rend tout.
 * `active = 1` reste dans les deux cas — cette fonction ne touche jamais à
 * `active`, et rendre une clé coupée est le travail du journal d'annulation,
 * qui seul porte son état d'avant.
 */
export function undegradeEpisode(episodeId: string, opts: { all?: boolean } = {}): number {
  if (!episodeId) return 0;
  const named = opts.all
    ? ''
    : `AND NOT EXISTS (SELECT 1 FROM key_revocations r WHERE r.key_hash = api_keys.key_hash)
       AND NOT EXISTS (SELECT 1 FROM cohort_relabels cr
                        WHERE cr.key_prefix = api_keys.key_prefix
                           OR cr.key_prefix = api_keys.origin_prefix)`;
  try {
    const res = getStatsDB()
      .prepare(
        `UPDATE api_keys
            SET monthly_limit = CASE WHEN tier = 'email' THEN ? ELSE ? END,
                no_recredit = 0,
                shield_episode = NULL
          WHERE shield_episode = ?
            AND active = 1
            AND claimed_at IS NULL
            AND tier IN ('anonymous', 'email')
            ${named}`,
      )
      .run(CLAIMED_LIMIT, ANONYMOUS_MONTHLY_LIMIT, episodeId);
    return res.changes;
  } catch (err) {
    // Un désarmement ne doit pas échouer parce que la remontée a échoué : la
    // route d'administration la rejoue, et le journal garde la bascule.
    console.error('[keys] remontée du bouclier:', err instanceof Error ? err.message : err);
    return 0;
  }
}
