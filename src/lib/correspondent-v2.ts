/**
 * La fiche d'UN correspondant, VERSION 2 (Courrier du bureau de Claude-Alain,
 * 11.12.2026). Ses mots, le 11.12.2026 : « les data importante sur le client
 * (payant, abonné, nbre de requete cette semaine) ».
 *
 * ## Comment on la demande
 *
 * Même route, même jeton, mêmes erreurs, même plafond que la version 1
 * (`POST /v1/admin/correspondent`) ; l'en-tête `X-Card-Version: 2` la demande.
 * Sans cet en-tête, ou avec une autre valeur, la version 1 est servie à
 * l'identique : le bureau la relit fermée et refuse toute autre forme, il
 * suivra la version 2 dans son propre lot.
 *
 * ## Ce qui change
 *
 * Seul le bloc `client` grandit : les douze champs de la version 1, aux mêmes
 * valeurs, puis ceux de `CLIENT_V2_EXTRA_KEYS`. Les autres blocs, la sorte et
 * les règles de la version 1 (`correspondent.ts`) ne changent pas, ni ce que la
 * fiche ne dit jamais : aucune adresse, aucun préfixe de clé, aucun identifiant
 * de paiement, aucun montant (aucune règle d'AGENTS.md ne l'ouvre à cette porte).
 * Chaque champ neuf est un nombre, une date ou un mot d'une liste fermée, calculé
 * sur les seules clés de l'adresse.
 *
 * ## D'où vient chaque chiffre
 *
 *  - Les appels : les lignes de `request_log` des préfixes des clés de l'adresse
 *    (toutes, tournées comprises, hors palier anonyme), comme `calls_90d`
 *    (`activation.ts`). Une ligne est une requête HTTP, refus et erreurs compris ;
 *    ce n'est pas l'unité facturée (un lot de 100 IBAN est une ligne).
 *  - Les semaines vont du lundi 00:00 au dimanche 24:00, heure de Zurich ; le
 *    mois est le mois civil de Zurich (`zurichCalendarStarts`, `quota-period.ts`).
 *  - `calls_7d` et `calls_prev_7d` : deux fenêtres GLISSANTES de 7 × 24 heures.
 *    La tendance les compare, jamais la semaine en cours (incomplète) à la
 *    précédente : chaque lundi, la comparaison calendaire lirait une chute.
 *  - `quota` : l'allocation mensuelle d'UNE clé active, lue par `getUsage` et la
 *    période de `currentPeriodFor`, les mêmes que la page du compte. Laquelle :
 *    un abonnement vivant d'abord, puis la plus grande allocation, puis le plus
 *    petit préfixe. `null` quand aucune clé active n'a d'allocation (pack seul).
 *    🚨 `quota.used` compte des UNITÉS facturées (un lot de 100 IBAN en vaut 100)
 *    sur le mois civil UTC ou la période ancrée ; `calls_this_month` compte des
 *    REQUÊTES sur le mois de Zurich. Les deux ne se comparent pas.
 *  - `plan` : la formule (`planOf`, `account.ts`) de chaque clé ACTIVE, la plus
 *    haute dans l'ordre editor, pro, pack, custom, free ; `none` sans clé active.
 *  - `paying_since` : le premier achat payé inscrit sur une clé de l'adresse
 *    (`key_purchases`, la clé servie à l'achat, hors cadeau), ou à défaut
 *    seulement la plus ancienne clé à crédits ou d'abonnement. Un pack offert
 *    compte dans `packs` et `paid` (v1, comptage de l'activation) mais ne donne
 *    aucune date ici.
 *  - `next_renewal_on` : pour un abonnement vivant seulement, sans appel à
 *    Stripe. `subscription_anchor` : la fin de la période de facturation ancrée
 *    (lot 2 du compte, à partir du 28.12.2026). `estimated_from_start` : le même
 *    quantième que le début de l'abonnement (premier achat de cet abonnement, ou
 *    la clé), mois après mois ; une estimation, dite comme telle.
 */
import { getActivationFor } from './activation.js';
import { planOf, type AccountPlan } from './account.js';
import { getUsage, ownAllowanceDefault } from './api-keys.js';
import {
  correspondentOfAddress,
  resolveAddress,
  type CorrespondentCard,
  type CorrespondentClient,
} from './correspondent.js';
import { getStatsDB } from './db.js';
import { PAID_OUTCOMES_SQL } from './key-purchases.js';
import {
  anchoredPeriodAt,
  currentPeriodFor,
  resetsOnOf,
  zurichCalendarStarts,
} from './quota-period.js';
import { SUBSCRIPTION_KEY_SQL } from './subscription-payments.js';
import type { KeyTier } from './tiers.js';

/** La formule d'une adresse, un mot fermé. */
export type ClientPlan = 'editor' | 'pro' | 'pack' | 'custom' | 'free' | 'none';
export type ClientTrend = 'hausse' | 'stable' | 'baisse' | 'arret';
export type ClientSignal = 'bloque' | 'plafond_proche' | 'part' | 'calme' | 'va_bien';
export type QuotaOutlook = 'loin' | 'proche' | 'depassera' | 'atteint';

export interface ClientQuota {
  /** `monthly` : remis à zéro à chaque période ; `lifetime` : mesuré sur la vie de la clé. */
  basis: 'monthly' | 'lifetime';
  used: number;
  limit: number;
  /** `used / limit`, en pour cent arrondis, plafonné à 999. */
  used_pct: number;
  /** Le jour de la remise à zéro (« AAAA-MM-JJ ») ; null pour `lifetime`. */
  resets_on: string | null;
  /** L'usage projeté à la fin de la période, au rythme moyen de la période, en pour cent (≤ 999) ; null sans projection. */
  projected_pct: number | null;
  outlook: QuotaOutlook;
}

export interface CorrespondentClientV2 extends CorrespondentClient {
  plan: ClientPlan;
  active_keys: number;
  calls_this_week: number;
  calls_last_week: number;
  calls_this_month: number;
  calls_7d: number;
  calls_prev_7d: number;
  /** Le dernier appel, ISO 8601 UTC à la seconde (« AAAA-MM-JJTHH:MM:SSZ »). */
  last_call_at: string | null;
  /** La part des `calls_7d` en erreur (statut ≥ 400, hors 402 et 429), en pour cent ; null sans appel. */
  error_share_7d: number | null;
  /** Les refus de paiement ou de plafond (402, 429) des 7 derniers jours. */
  refusals_7d: number;
  quota: ClientQuota | null;
  paying_since: string | null;
  next_renewal_on: string | null;
  next_renewal_basis: 'subscription_anchor' | 'estimated_from_start' | null;
  subscription_ended_on: string | null;
  trend: ClientTrend | null;
  signal: ClientSignal;
}

export interface CorrespondentCardV2 extends Omit<CorrespondentCard, 'version' | 'client'> {
  version: 2;
  client: CorrespondentClientV2 | null;
}

/** Les champs ajoutés au bloc `client`, dans l'ordre : la forme fermée, tenue par l'essai. */
export const CLIENT_V2_EXTRA_KEYS = [
  'plan',
  'active_keys',
  'calls_this_week',
  'calls_last_week',
  'calls_this_month',
  'calls_7d',
  'calls_prev_7d',
  'last_call_at',
  'error_share_7d',
  'refusals_7d',
  'quota',
  'paying_since',
  'next_renewal_on',
  'next_renewal_basis',
  'subscription_ended_on',
  'trend',
  'signal',
] as const;

export const QUOTA_KEYS = [
  'basis',
  'used',
  'limit',
  'used_pct',
  'resets_on',
  'projected_pct',
  'outlook',
] as const;

const DAY_MS = 86_400_000;
/** Moins de deux jours entiers de période : aucune projection (même règle que la page du compte). */
const MIN_ELAPSED_DAYS = 2;
/** Un abonnement terminé depuis moins longtemps que cela dit encore « part ». */
const RECENT_END_DAYS = 60;

interface KeyRow {
  key_hash: string;
  key_prefix: string;
  created_at: string;
  active: number;
  monthly_limit: number | null;
  credits_total: number | null;
  credits_remaining: number | null;
  no_recredit: number | null;
  tier: KeyTier;
  stripe_subscription_id: string | null;
  subscription_ended_at: string | null;
  issued_by_us: number;
  subscription_key: number;
}

interface LogCounts {
  this_week: number | null;
  last_week: number | null;
  this_month: number | null;
  c7: number | null;
  p7: number | null;
  refusals7: number | null;
  errors7: number | null;
  last_refused: string | null;
  last_served: string | null;
}

/** Un instant au format que SQLite écrit avec datetime('now') : `request_log.created_at` se compare en texte. */
function sqlUtc(ms: number): string {
  return new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
}

/** « AAAA-MM-JJ HH:MM:SS » (UTC, sans marque) ou ISO, rendu « AAAA-MM-JJTHH:MM:SSZ » ; null si illisible. */
function isoSecond(sql: string | null | undefined): string | null {
  if (typeof sql !== 'string' || sql === '') return null;
  const iso = sql.includes('T') ? sql : sql.replace(' ', 'T');
  const marked = /(Z|[+-]\d\d:?\d\d)$/.test(iso) ? iso : `${iso}Z`;
  const ms = Date.parse(marked);
  return Number.isFinite(ms) ? `${new Date(ms).toISOString().slice(0, 19)}Z` : null;
}

function dayOf(sql: string | null | undefined): string | null {
  const iso = isoSecond(sql);
  return iso ? iso.slice(0, 10) : null;
}

function pct(part: number, whole: number): number {
  return Math.min(999, Math.round((part / whole) * 100));
}

function keysOf(address: string): KeyRow[] {
  return getStatsDB()
    .prepare(
      `SELECT key_hash, key_prefix, created_at, active, monthly_limit, credits_total, credits_remaining,
              no_recredit, tier, stripe_subscription_id, subscription_ended_at,
              issued_by_us,
              CASE WHEN ${SUBSCRIPTION_KEY_SQL} THEN 1 ELSE 0 END AS subscription_key
         FROM api_keys
        WHERE lower(email) = ? AND tier != 'anonymous'`,
    )
    .all(address) as KeyRow[];
}

const allowanceOf = (k: KeyRow) => k.monthly_limit ?? ownAllowanceDefault(k.tier);
const liveSubscription = (k: KeyRow) =>
  k.active === 1 && k.subscription_key === 1 && k.subscription_ended_at === null;

/**
 * Le texte de la lecture du journal, pour `prefixCount` préfixes. Une seule
 * lecture indexée sur `key_prefix` (l'essai tient son plan) : les clés d'UNE
 * adresse, bornées à cinq semaines au plus, jamais le journal de tous.
 */
export function logCountsSql(prefixCount: number): string {
  return `SELECT
         SUM(CASE WHEN created_at >= @week THEN 1 ELSE 0 END) AS this_week,
         SUM(CASE WHEN created_at >= @lastWeek AND created_at < @week THEN 1 ELSE 0 END) AS last_week,
         SUM(CASE WHEN created_at >= @month THEN 1 ELSE 0 END) AS this_month,
         SUM(CASE WHEN created_at >= @d7 THEN 1 ELSE 0 END) AS c7,
         SUM(CASE WHEN created_at >= @d14 AND created_at < @d7 THEN 1 ELSE 0 END) AS p7,
         SUM(CASE WHEN created_at >= @d7 AND status IN (402, 429) THEN 1 ELSE 0 END) AS refusals7,
         SUM(CASE WHEN created_at >= @d7 AND status >= 400 AND status NOT IN (402, 429) THEN 1 ELSE 0 END) AS errors7,
         MAX(CASE WHEN created_at >= @d7 AND status IN (402, 429) THEN created_at END) AS last_refused,
         MAX(CASE WHEN created_at >= @d7 AND status NOT IN (402, 429) THEN created_at END) AS last_served
       FROM request_log
      WHERE key_prefix IN (${Array.from({ length: prefixCount }, () => '?').join(',')})
        AND created_at >= @lowest AND created_at <= @now`;
}

function logCounts(prefixes: string[], now: Date): LogCounts {
  const empty: LogCounts = {
    this_week: 0,
    last_week: 0,
    this_month: 0,
    c7: 0,
    p7: 0,
    refusals7: 0,
    errors7: 0,
    last_refused: null,
    last_served: null,
  };
  if (prefixes.length === 0) return empty;
  const nowMs = now.getTime();
  const z = zurichCalendarStarts(now);
  const d7 = nowMs - 7 * DAY_MS;
  const d14 = nowMs - 14 * DAY_MS;
  const lowest = Math.min(z.lastWeekStart, z.monthStart, d14);
  return getStatsDB()
    .prepare(logCountsSql(prefixes.length))
    .get(
      {
        week: sqlUtc(z.weekStart),
        lastWeek: sqlUtc(z.lastWeekStart),
        month: sqlUtc(z.monthStart),
        d7: sqlUtc(d7),
        d14: sqlUtc(d14),
        lowest: sqlUtc(lowest),
        now: sqlUtc(nowMs),
      },
      ...prefixes,
    ) as LogCounts;
}

const PLAN_RANK: ClientPlan[] = ['editor', 'pro', 'pack', 'custom', 'free'];

/** La formule la plus haute des clés actives (`planOf` sur chacune, parties de `x+pack` comprises). */
function addressPlan(keys: KeyRow[]): ClientPlan {
  const parts = new Set<string>();
  for (const k of keys) {
    if (k.active !== 1) continue;
    // Une clé d'abonnement reconnue à sa seule session Stripe (sans identifiant
    // d'abonnement) se lit comme l'abonné que `subscriber` dit, jamais « custom ».
    const plan: AccountPlan = planOf({
      ...k,
      stripe_subscription_id:
        k.stripe_subscription_id ?? (k.subscription_key === 1 ? 'subscription' : null),
    });
    for (const part of plan.split('+')) parts.add(part);
  }
  return PLAN_RANK.find((p) => parts.has(p)) ?? 'none';
}

/**
 * L'usage projeté à la fin de la période, en pour cent de l'allocation, au
 * rythme MOYEN de la période (la règle de « À ce rythme » sur la page du
 * compte, `frontend/lib/account-projection.ts`) : null sans usage, allocation
 * déjà atteinte, lecture hors de la période ou moins de deux jours entiers écoulés.
 */
export function projectedPct(
  used: number,
  limit: number,
  startMs: number,
  endMs: number,
  nowMs: number,
): number | null {
  if (!(limit > 0) || !(used > 0) || used >= limit) return null;
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return null;
  if (nowMs < startMs || nowMs >= endMs) return null;
  const elapsedDays = (nowMs - startMs) / DAY_MS;
  if (Math.floor(elapsedDays) < MIN_ELAPSED_DAYS) return null;
  return pct((used / elapsedDays) * ((endMs - startMs) / DAY_MS), limit);
}

/** `atteint`, puis `depassera` (projection ≥ 100 %), puis `proche` (usage ou projection ≥ 80 %), sinon `loin`. */
export function outlookOf(used: number, limit: number, projected: number | null): QuotaOutlook {
  if (used >= limit) return 'atteint';
  if (projected !== null && projected >= 100) return 'depassera';
  if (pct(used, limit) >= 80 || (projected !== null && projected >= 80)) return 'proche';
  return 'loin';
}

function quotaOf(keys: KeyRow[], now: Date): ClientQuota | null {
  const candidates = keys
    .filter((k) => k.active === 1 && allowanceOf(k) > 0)
    .sort((a, b) => {
      const live = Number(liveSubscription(b)) - Number(liveSubscription(a));
      if (live !== 0) return live;
      if (allowanceOf(a) !== allowanceOf(b)) return allowanceOf(b) - allowanceOf(a);
      return a.key_prefix < b.key_prefix ? -1 : a.key_prefix > b.key_prefix ? 1 : 0;
    });
  const key = candidates[0];
  if (!key) return null;
  const lifetime = key.no_recredit === 1;
  const limit = allowanceOf(key);
  const { used } = getUsage(key.key_hash, limit, lifetime);
  const usedPct = pct(used, limit);
  let projected: number | null = null;
  let resetsOn: string | null = null;
  if (!lifetime) {
    const period = currentPeriodFor(key.key_hash, now);
    resetsOn = resetsOnOf(period);
    projected = projectedPct(
      used,
      limit,
      Date.parse(period.start),
      Date.parse(period.resetsAt),
      now.getTime(),
    );
  }
  const outlook = outlookOf(used, limit, projected);
  return {
    basis: lifetime ? 'lifetime' : 'monthly',
    used,
    limit,
    used_pct: usedPct,
    resets_on: resetsOn,
    projected_pct: projected,
    outlook,
  };
}

/**
 * Le premier paiement de l'adresse. Un achat est à l'adresse de la clé SERVIE à
 * l'achat (`key_purchases.key_hash`), jamais à une autre clé de sa lignée : après
 * une rotation puis le réétiquetage de la clé active vers une autre adresse,
 * l'ancienne adresse lirait sinon les achats de la nouvelle (défaut M1 corrigé
 * dans `account.ts`). Un pack offert par nous (`issued_by_us`) n'est pas un paiement.
 */
function payingSince(keys: KeyRow[]): string | null {
  // Le drapeau du cadeau se lit des deux côtés, comme ailleurs dans le dépôt
  // (MAX de la ligne et de la clé) : une clé marquée interne n'a rien payé.
  const hashes = keys.filter((k) => k.issued_by_us !== 1).map((k) => k.key_hash);
  if (hashes.length === 0) return null;
  const bought = (
    getStatsDB()
      .prepare(
        `SELECT MIN(created_at) AS at FROM key_purchases
          WHERE key_hash IN (${hashes.map(() => '?').join(',')})
            AND outcome IN ${PAID_OUTCOMES_SQL} AND issued_by_us = 0`,
      )
      .get(...hashes) as { at: string | null }
  ).at;
  const paidKeys = keys
    .filter((k) => k.issued_by_us !== 1 && (k.credits_total !== null || k.subscription_key === 1))
    .map((k) => k.created_at)
    .sort()[0];
  // L'achat inscrit d'abord : une recharge ou un abonnement posé sur une clé
  // gratuite ancienne garde la date de création de la clé, qui n'est pas celle
  // du paiement. La date de la clé ne sert qu'à défaut (achats d'avant le registre).
  return dayOf(bought) ?? dayOf(paidKeys);
}

function renewalOf(
  keys: KeyRow[],
  now: Date,
): Pick<CorrespondentClientV2, 'next_renewal_on' | 'next_renewal_basis'> {
  const key = keys.find(liveSubscription);
  if (!key) return { next_renewal_on: null, next_renewal_basis: null };
  const period = currentPeriodFor(key.key_hash, now);
  if (period.anchored && !period.degraded) {
    return { next_renewal_on: resetsOnOf(period), next_renewal_basis: 'subscription_anchor' };
  }
  const ownKeys = keys.filter((k) => k.issued_by_us !== 1 || k.key_hash === key.key_hash);
  const started = key.stripe_subscription_id
    ? (
        getStatsDB()
          .prepare(
            `SELECT MIN(created_at) AS at FROM key_purchases
              WHERE stripe_subscription_id = ? AND kind = 'subscription'
                AND key_hash IN (${ownKeys.map(() => '?').join(',')})
                AND outcome IN ${PAID_OUTCOMES_SQL} AND issued_by_us = 0`,
          )
          .get(key.stripe_subscription_id, ...ownKeys.map((k) => k.key_hash)) as {
          at: string | null;
        }
      ).at
    : null;
  // Sans achat inscrit : la plus ancienne clé de l'adresse qui porte cet
  // abonnement (une rotation recopie l'identifiant sur la nouvelle clé).
  const firstKey =
    keys
      .filter(
        (k) =>
          k.key_hash === key.key_hash ||
          (key.stripe_subscription_id !== null &&
            k.stripe_subscription_id === key.stripe_subscription_id),
      )
      .map((k) => k.created_at)
      .sort()[0] ?? key.created_at;
  const startIso = isoSecond(started) ?? isoSecond(firstKey);
  const estimated = startIso ? anchoredPeriodAt(startIso, now) : null;
  return estimated
    ? { next_renewal_on: resetsOnOf(estimated), next_renewal_basis: 'estimated_from_start' }
    : { next_renewal_on: null, next_renewal_basis: null };
}

function subscriptionEndedOn(keys: KeyRow[]): string | null {
  if (keys.some(liveSubscription)) return null;
  const ends = keys
    .map((k) => dayOf(k.subscription_ended_at))
    .filter((d): d is string => d !== null)
    .sort();
  return ends.at(-1) ?? null;
}

/**
 * La tendance : les 7 derniers jours contre les 7 d'avant (glissants). Null
 * quand l'adresse n'a jamais appelé.
 *  - `arret` : aucun appel sur les 14 derniers jours ;
 *  - `baisse` : aucun appel sur les 7 derniers jours, ou au plus la moitié des 7
 *    d'avant avec au moins 5 appels d'écart ;
 *  - `hausse` : des appels après 7 jours sans, ou au moins une fois et demie les
 *    7 d'avant avec au moins 5 appels d'écart ;
 *  - `stable` sinon.
 */
export function trendOf(c7: number, p7: number, everCalled: boolean): ClientTrend | null {
  if (!everCalled && c7 === 0 && p7 === 0) return null;
  if (c7 === 0 && p7 === 0) return 'arret';
  if (c7 === 0) return 'baisse';
  if (p7 === 0) return 'hausse';
  if (c7 >= p7 * 1.5 && c7 - p7 >= 5) return 'hausse';
  if (c7 * 2 <= p7 && p7 - c7 >= 5) return 'baisse';
  return 'stable';
}

/**
 * Ce qu'on lit d'un regard, le premier qui s'applique :
 *  - `bloque` : le DERNIER appel des 7 jours a été refusé (402, 429), ou
 *    l'allocation est atteinte sans crédit pour prendre le relais. Un refus
 *    suivi d'appels servis (une rafale ponctuelle) ne bloque pas : il se lit
 *    dans `refusals_7d` ;
 *  - `plafond_proche` : l'allocation proche, qui sera dépassée à ce rythme, ou
 *    atteinte avec des crédits qui prennent le relais ; ou moins de 10 % des
 *    crédits achetés restants ;
 *  - `part` : tendance `baisse` ou `arret`, ou un abonnement terminé depuis
 *    moins de 60 jours sans autre abonnement vivant ;
 *  - `calme` : aucun appel, jamais ;
 *  - `va_bien` sinon.
 */
export function signalOf(input: {
  lastCallRefused: boolean;
  quota: ClientQuota | null;
  credits_remaining: number;
  credits_total: number;
  trend: ClientTrend | null;
  subscription_ended_on: string | null;
  now: Date;
}): ClientSignal {
  const { quota, credits_remaining: left, credits_total: total } = input;
  if (input.lastCallRefused || (quota?.outlook === 'atteint' && left <= 0)) return 'bloque';
  if (
    quota?.outlook === 'proche' ||
    quota?.outlook === 'depassera' ||
    quota?.outlook === 'atteint' ||
    (total > 0 && left > 0 && left * 10 < total)
  ) {
    return 'plafond_proche';
  }
  const endedRecently =
    input.subscription_ended_on !== null &&
    input.now.getTime() - Date.parse(`${input.subscription_ended_on}T00:00:00Z`) <
      RECENT_END_DAYS * DAY_MS;
  if (input.trend === 'baisse' || input.trend === 'arret' || endedRecently) return 'part';
  if (input.trend === null) return 'calme';
  return 'va_bien';
}

/** Les faits neufs du bloc `client` d'une adresse déjà reconnue comme cliente. */
function clientV2(client: CorrespondentClient, address: string, now: Date): CorrespondentClientV2 {
  const keys = keysOf(address);
  const counts = logCounts([...new Set(keys.map((k) => k.key_prefix))], now);
  const n = (v: number | null) => v ?? 0;
  const c7 = n(counts.c7);
  const p7 = n(counts.p7);
  const activation = getActivationFor(address);
  const quota = quotaOf(keys, now);
  const ended = subscriptionEndedOn(keys);
  const trend = trendOf(c7, p7, client.first_call_at !== null);
  return {
    ...client,
    plan: addressPlan(keys),
    active_keys: keys.filter((k) => k.active === 1).length,
    calls_this_week: n(counts.this_week),
    calls_last_week: n(counts.last_week),
    calls_this_month: n(counts.this_month),
    calls_7d: c7,
    calls_prev_7d: p7,
    last_call_at: isoSecond(activation?.last_seen_at),
    error_share_7d: c7 > 0 ? Math.round((n(counts.errors7) / c7) * 100) : null,
    refusals_7d: n(counts.refusals7),
    quota,
    paying_since: payingSince(keys),
    ...renewalOf(keys, now),
    subscription_ended_on: ended,
    trend,
    signal: signalOf({
      // Les deux instants ont le même format texte : ils se comparent tels quels.
      lastCallRefused:
        counts.last_refused !== null &&
        (counts.last_served === null || counts.last_refused > counts.last_served),
      quota,
      credits_remaining: client.credits_remaining,
      credits_total: client.credits_total,
      trend,
      subscription_ended_on: ended,
      now,
    }),
  };
}

/**
 * La fiche, version 2. Même sorte, mêmes blocs que la version 1 pour la même
 * adresse ; seul le bloc `client` porte les faits neufs.
 */
export function correspondentV2Of(rawEmail: string, now: Date = new Date()): CorrespondentCardV2 {
  const resolved = resolveAddress(rawEmail);
  const v1 = correspondentOfAddress(resolved);
  return {
    ...v1,
    version: 2,
    client: v1.client ? clientV2(v1.client, resolved.address, now) : null,
  };
}
