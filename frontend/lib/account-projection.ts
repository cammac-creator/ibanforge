/**
 * « À ce rythme » : la prévision qui s'affiche sous la jauge de la page du
 * compte, pour une clé qui a une allocation mensuelle.
 *
 * 🚨 AUCUNE DONNÉE NEUVE. Le rythme est la MOYENNE DE LA PÉRIODE : les unités
 * facturées depuis le début de la période en cours (le compteur que l'API sert
 * déjà, `allowance.used`), divisées par les jours écoulés depuis ce début
 * (`period_start`, la même valeur que `resets_at` vient de la même fonction de
 * période). Ce n'est PAS un rythme « des sept derniers jours » : devant un pic
 * tardif il est moins vif, mais il est juste pour les lots (une unité par IBAN,
 * pas par requête HTTP) et il ne conserve rien de plus. Le texte le dit tel quel.
 *
 * Fonction pure, sans DOM, sans traduction, sans horloge (l'instant est donné)
 * et sans `Intl` (règle 8 d'AGENTS.md) : le lanceur du site ne monte pas de
 * composants, et tout ce qui peut se tromper ici est une règle de lecture.
 *
 * Ce que la fonction ne fait jamais :
 *  - une prévision pour une clé sans allocation mensuelle (crédits seuls, assiette
 *    de vie, `limit` absent), ni quand l'allocation est déjà atteinte (les textes
 *    existants de la page et du 402 le disent) ;
 *  - une prévision sur moins de deux jours entiers de période, ou sans aucun usage,
 *    ou quand le rythme arrondi vaut moins d'un appel par jour ;
 *  - promettre une remise à zéro sans condition quand la clé porte (ou peut porter)
 *    un abonnement : une résiliation programmée pour la fin de la période n'est
 *    pas visible de l'API (règle du 01.12.2026, PR 686 et 687).
 */

import type { KeySheet } from './account-overview';

const DAY_MS = 86_400_000;

/** Moins de deux jours entiers depuis le début de la période : aucune prévision. */
export const MIN_ELAPSED_DAYS = 2;

export interface ProjectionInput {
  /** Unités facturées depuis le début de la période (`allowance.used`). */
  used: number;
  /** L'allocation de la période ; null ou nulle : pas d'allocation mensuelle. */
  limit: number | null;
  /** Le solde de crédits prépayés de la clé, null quand elle n'en a pas. */
  creditsRemaining: number | null;
  /** Début de la période et remise à zéro (ISO 8601 UTC), tels que l'API les sert. */
  periodStart: string | null;
  resetsAt: string | null;
  /** L'instant de la lecture (ms). */
  now: number;
  /** Vrai quand l'allocation est mesurée sur la vie de la clé : pas de période. */
  lifetime?: boolean;
}

/** Quand l'allocation serait atteinte, jour UTC. */
export interface ReachDay {
  /** Le quantième (1 à 31), jour UTC. */
  day: number;
  /** Même mois (UTC) que l'instant de la lecture : « vers le 24 » se lit sans ambiguïté. */
  sameMonth: boolean;
  /** « AAAA-MM-JJ », pour le cas où le mois n'est pas celui d'aujourd'hui. */
  iso: string;
}

export type Projection =
  | { kind: 'steady'; perDay: number }
  | {
      kind: 'reach';
      perDay: number;
      reach: ReachDay;
      /**
       * Ce qui se passe alors : `credits` (le solde de crédits prend le relais),
       * `refused` (les appels sont refusés jusqu'à la remise à zéro).
       */
      then: 'credits' | 'refused';
    };

function instant(raw: string | null): number | null {
  if (!raw) return null;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * La prévision, ou null quand rien ne doit s'afficher. `perDay` est un entier
 * d'au moins 1, arrondi : la page dit « environ N » devant ce nombre.
 */
export function projectQuota(input: ProjectionInput): Projection | null {
  const { used, limit, creditsRemaining, now } = input;
  if (input.lifetime) return null;
  if (typeof limit !== 'number' || !Number.isFinite(limit) || limit <= 0) return null;
  if (!Number.isFinite(used) || used <= 0) return null;
  // Déjà atteinte : pas de prévision, les textes existants le disent.
  if (used >= limit) return null;

  const start = instant(input.periodStart);
  const end = instant(input.resetsAt);
  if (start === null || end === null || end <= start || !Number.isFinite(now)) return null;
  // Une lecture hors de sa période (horloge du navigateur, réponse ancienne) ne prédit rien.
  if (now >= end || now < start) return null;

  const elapsedDays = (now - start) / DAY_MS;
  if (Math.floor(elapsedDays) < MIN_ELAPSED_DAYS) return null;

  const perDayExact = used / elapsedDays;
  const perDay = Math.round(perDayExact);
  // Moins d'un appel par jour en moyenne : « environ 0 appel par jour » ne dit rien.
  if (perDay < 1) return null;

  const reachMs = now + ((limit - used) / perDayExact) * DAY_MS;
  // Atteinte au plus tôt à la remise à zéro : la période se termine avant.
  if (reachMs >= end) return { kind: 'steady', perDay };

  const at = new Date(reachMs);
  const iso = at.toISOString().slice(0, 10);
  const nowIso = new Date(now).toISOString();
  const reach: ReachDay = {
    day: at.getUTCDate(),
    sameMonth: iso.slice(0, 7) === nowIso.slice(0, 7),
    iso,
  };
  const then = typeof creditsRemaining === 'number' && creditsRemaining > 0 ? 'credits' : 'refused';
  return { kind: 'reach', perDay, reach, then };
}

/**
 * Sous quelle condition la remise à zéro est dite après un refus :
 *  - `subscription` : un abonnement (`pro`, `editor`, ou période ancrée sur lui) ;
 *    la phrase vérifiée le 01.12.2026 (« si l'abonnement court encore à cette date »),
 *    parce qu'une résiliation programmée pour la fin de la période n'est pas visible ;
 *  - `unknown` : formule non servie (clé collée) ou inconnue du site, sans base
 *    d'abonnement : on ne peut pas exclure un abonnement, tournure neutre ;
 *  - `none` : formule connue sans abonnement (`free`, `custom`, avec ou sans pack).
 *    `custom` est « allocation relevée SANS abonnement vivant » (`planOf`) : un
 *    abonné encore au mois civil est `pro` ou `editor`, jamais `custom`.
 */
export type ResetCondition = 'none' | 'subscription' | 'unknown';

export function resetCondition(
  planParts: readonly string[] | null,
  basis: 'subscription' | 'calendar' | null,
): ResetCondition {
  if (basis === 'subscription') return 'subscription';
  if (planParts && planParts.some((part) => part === 'pro' || part === 'editor')) return 'subscription';
  if (!planParts || planParts.length === 0) return 'unknown';
  return planParts.every((part) => part === 'free' || part === 'custom' || part === 'pack') ? 'none' : 'unknown';
}

/**
 * La prévision d'une fiche, avec ce que la fiche sait déjà : l'allocation
 * mensuelle (jamais « à vie »), les crédits, le début et la fin de période.
 * `condition` dit sous quelle condition la remise à zéro s'écrit (`resetCondition`).
 */
export function projectSheet(
  sheet: KeySheet,
  now: number,
): (Projection & { condition: ResetCondition }) | null {
  const allowance = sheet.allowance;
  if (!allowance || allowance.lifetime) return null;
  const projection = projectQuota({
    // La fiche porte le reste, pas l'usage : `limit - remaining` est le compteur de la période.
    used: allowance.limit === null ? 0 : allowance.limit - allowance.remaining,
    limit: allowance.limit,
    creditsRemaining: sheet.credits?.remaining ?? null,
    periodStart: sheet.periodStart,
    resetsAt: sheet.resetsAt,
    now,
  });
  if (!projection) return null;
  return { ...projection, condition: resetCondition(sheet.plan?.parts ?? null, sheet.resetsBasis) };
}
