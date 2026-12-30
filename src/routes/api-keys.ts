import { opsFail } from '../lib/ops-alert.js';
import {
  ANONYMOUS_MONTHLY_LIMIT,
  CLAIM_MIN_PAID_USD,
  FREE_TIER_MONTHLY_LIMIT,
  KEY_CLAIM_URL,
  SHIELD_MONTHLY_LIMIT,
  type KeyTier,
} from '../lib/tiers.js';
import { evaluateBreakerOnCreation } from '../lib/creation-breaker.js';
import { grantReservationCount } from '../lib/device-grant.js';
import { normalizeEmail } from '../lib/email-norm.js';
import { isPlainEmail } from '../lib/email-shape.js';
import { Hono } from 'hono';
import type { Context } from 'hono';
import { createHash } from 'node:crypto';
import { adminKeyOf, authorizeAdmin, isAdminAuthorized, BACKUP_ROUTE } from '../lib/admin-auth.js';
import { adminEventAlert } from '../lib/admin-alerts.js';
import { installAdminJournal } from '../lib/admin-journal.js';
import { anchoredPeriodUsage, currentPeriodFor, resetsOnOf } from '../lib/quota-period.js';
import { removeAllRecipientsOfPrefix } from '../lib/quota-alerts.js';
import { BUNDLES } from '../lib/bundles.js';
import {
  generateApiKey,
  validateApiKey,
  getUsage,
  revokeApiKey,
  rotateApiKey,
  getKeyTier,
  claimKey,
  findBurstRevokedKey,
  markShieldBirth,
  ownAllowanceDefault,
  hasActiveSubscription,
  PRO_MONTHLY_LIMIT,
  API_KEY_SHAPE,
} from '../lib/api-keys.js';
import { ensureTopupRef, SALE_OUTCOMES_SQL } from '../lib/key-purchases.js';
import { countClaimsBySource, hasClaimedRecently, recordKeyClaim } from '../lib/key-claims.js';
import { paidSoFarUsd } from '../lib/key-settlements.js';
import { CREDITS_NOTICE_LOCK_PREFIX } from '../lib/quota-notice.js';
import { restoreBurstRevocation } from '../lib/key-revocations.js';
import {
  PRO_PAYMENT_LINK,
  PRO_PORTAL_URL,
  PRO_PRICE_USD,
  ANONYMOUS_TOPUP_NOTE,
  proLink,
  topupLinks,
} from '../lib/payment-links.js';
import { getStatsDB } from '../lib/db.js';
import { getKeyReport } from '../lib/key-report.js';
import { exportPaidState } from '../lib/backup.js';
import { clientProfileWindow, extractClientIp } from '../lib/stats.js';
import { readStats } from '../lib/stats-offload.js';
import { isDisposableDomain } from '../lib/disposable-domains.js';
import {
  DAILY_KEY_CREATION_LIMIT,
  VERIFY_WINDOW_DAYS,
  VERIFICATION_TTL_MINUTES,
  VERIFICATION_MAX_ATTEMPTS,
  CLAIM_SUCCESS_PER_SOURCE_DAY,
  keyCreationSource,
  countKeyCreations,
  createVerificationChallenge,
  checkVerificationCode,
  challengeSendAllowed,
  recordVerificationSend,
  markVerificationOutcome,
  takeFreeKeyMailSlot,
  unauthenticatedMailAllowed,
} from '../lib/key-creation-guard.js';
import { recordEvent } from '../lib/events.js';
import { getVisibility, recordVisibility, isVisibilityState } from '../lib/visibility.js';
import {
  getOrphans,
  recordOrphan,
  resolveOrphan,
  countPendingOrphans,
  isOrphanKind,
  reopenOrphan,
  setOrphanGist,
  setOrphanTranslation,
} from '../lib/orphan-mail.js';
import {
  addAlias,
  listAliases,
  loadAliasMap,
  removeAlias,
  toCanonical,
} from '../lib/email-aliases.js';
import {
  listNoReplySenders,
  loadNoReplySenders,
  isRuleEligibleSender,
  normalizeSenderAddress,
  setNoReplySender,
} from '../lib/no-reply-senders.js';
import {
  deleteInstitutionalContact,
  listInstitutionalContacts,
  upsertInstitutionalContact,
  type InstitutionalContactInput,
} from '../lib/institutional-contacts.js';
import { getWeeklyFacts, saveWeeklyDigest, getWeeklyDigests } from '../lib/weekly-facts.js';
import { notifyPurchaseTelegram } from '../lib/notify.js';
import { ownerLabelForKeyPrefix } from '../lib/owner-label.js';
import {
  isProspectBackfillRunning,
  lastProspectBackfillReport,
  runProspectBackfill,
} from '../lib/prospect-radar-server.js';
import {
  isCohortScanRunning,
  lastCohortReport,
  runCohortScan,
  getCohortRelabels,
} from '../lib/cohort-radar-server.js';
import {
  getNudgeLedger,
  isActivationPassRunning,
  isNudgeDisabled,
  lastActivationReport,
  runActivationPass,
} from '../lib/activation-nudge-server.js';
import {
  VALIDATED_PROFILE_SOURCES,
  carryCompanyProfile,
  getCompanyProfiles,
  upsertCompanyProfile,
  type ProfileSource,
} from '../lib/company-profiles.js';
import { parseAttribution, recordSignupAttribution } from '../lib/signup-attribution.js';
import { normalizeOrigin } from '../lib/key-origins.js';
import { domainAcceptsMail, domainOf } from '../lib/mail-domain.js';
import { createAccountRoutes } from './account.js';
import { planOf } from '../lib/account.js';
import {
  sendApiKeyEmail,
  sendFreeKeyEmail,
  deliverKeyVerificationEmail,
  isEmailConfigured,
  alertKeyDeliveryFailure,
} from '../lib/email.js';

// The credit packs (src/lib/bundles.ts) and the admin gate (src/lib/admin-auth.ts)
// moved out of this file on 10/11/2026 (audit ARCH-02): the rate limiter and the
// paywall no longer import a route file. Re-exported here for the callers that
// still import them from this module, until they move too.
export { BUNDLES, isAdminAuthorized };

// Le journal des entrées d'administration (C10, SEC-01#3) se branche sur la porte
// ici, au chargement du module qui porte la plupart des routes d'administration :
// toute application qui les monte (le service, et `buildApp()` dans les tests) a
// donc son journal. Voir src/lib/admin-journal.ts.
installAdminJournal();

const apiKeys = new Hono();

// Domains we refuse for free-tier signups to keep the stats funnel honest.
// They get re-allowed when IBANFORGE_ADMIN_TEST_KEYS=true (CI/automation only).
const BLOCKED_EMAIL_DOMAINS =
  /@(example|test|invalid|localhost|mailinator|tempmail|guerrillamail|10minutemail|throwaway|dispostable|trashmail|fakeinbox|getnada|maildrop|sharklasers|yopmail)\.(com|org|net|io|me|fr|ch|de)$/i;

/**
 * L'interrupteur du palier anonyme (A10).
 *
 * Il existe pour une raison de sûreté : si la porte sans e-mail se faisait
 * moissonner le premier jour, le seul recours aurait été un redéploiement, sous
 * la pression, sur le chemin le plus chaud du service. Même forme que les
 * autres interrupteurs du dépôt (ACTIVATION_NUDGE_DISABLED, OPS_*_DISABLED).
 *
 * 🚨 Appelé DANS le handler, à chaque requête, jamais au niveau du module : un
 * drapeau lu à l'import demanderait justement le redéploiement qu'il évite.
 * Absent = palier ACTIF : ce qui protège part armé, ce qui coupe part éteint.
 * Les clés anonymes déjà nées continuent de servir, et la réclamation continue
 * de fonctionner : le drapeau arrête le FLUX, il n'annule rien.
 */
function anonymousTierDisabled(): boolean {
  const v = (process.env.ANONYMOUS_TIER_DISABLED ?? '').trim().toLowerCase();
  return v === '1' || v === 'true' || v === 'yes';
}

/**
 * Ce que la réponse 201 dit d'une clé née pendant une alerte du disjoncteur.
 *
 * 🚨 AUCUN champ `shield`, et ce texte ne nomme JAMAIS la rafale. Le plafond
 * servi est déjà un oracle : `monthly_limit` réduit apprend au lecteur que
 * l'alerte court, aussi sûrement qu'un booléen, et il n'existe pas de version
 * de ce module qui serve un quota dégradé sans le dire. Puisque le secret
 * n'existe pas, la réponse ne gagne rien à être muette — mais elle ne gagne
 * rien non plus à commenter l'incident. Elle dit donc le plafond attribué et
 * le chemin pour le relever, rien de plus.
 *
 * 🚨 « It goes back up on its own » est une promesse TENUE : c'est la remontée
 * automatique au désarmement (`undegradeEpisode`). Ce texte n'aurait pas dû
 * exister tant que cette remontée n'existait pas.
 *
 * Les deux nombres viennent des constantes de paliers, jamais d'un littéral :
 * une valeur tapée ici serait une énième autorité sur un plafond, et elle
 * mentirait le jour où le palier bouge.
 */
function shieldNotice(tier: 'anonymous' | 'email'): string {
  // Seul le palier anonyme peut être réclamé. Une clé email, même réduite,
  // reçoit 409 sur ce chemin : lui indiquer son rapport d'usage à la place.
  return (
    `This key was issued with a reduced allowance of ${SHIELD_MONTHLY_LIMIT} requests this month. ` +
    'It goes back up on its own within a few hours. ' +
    (tier === 'anonymous'
      ? `To lift it to ${FREE_TIER_MONTHLY_LIMIT} right away, claim it: POST /v1/keys/claim.`
      : 'This key is already linked to an email address. ' +
        'Check GET /v1/keys/usage for its current allowance.')
  );
}

apiKeys.post('/v1/keys/generate', async (c) => {
  // 🚨 Lecture par TEXTE, et c'est la seule forme correcte. `c.req.json()`
  // jette sur un corps ABSENT comme sur un corps CASSÉ, et le catch répondait
  // 400 aux deux. Faire de ce catch la branche anonyme aurait rendu une clé au
  // palier de départ à l'appelant qui a mal tapé son JSON, au lieu du 400 qui
  // lui dit quoi corriger. Seul le VIDE est anonyme ; l'illisible garde son 400.
  const raw = (await c.req.text().catch(() => '')).trim();
  let body: {
    email?: unknown;
    source?: unknown;
    attribution?: unknown;
    code?: unknown;
    anonymous?: unknown;
  } = {};
  if (raw !== '') {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return c.json({ error: 'invalid_json', message: 'Request body must be valid JSON' }, 400);
    }
    // Un scalaire ou un tableau est du JSON valide et n'est pas un corps de
    // requête : le refuser ici évite de lire `.email` sur `null` plus bas.
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return c.json({ error: 'invalid_json', message: 'Request body must be a JSON object' }, 400);
    }
    body = parsed as typeof body;
  }

  const rawEmail = body.email;
  // `{"email": null}` et `{"email": ""}` partent en anonyme : ne rien donner et
  // donner du vide sont la même intention. `{"email": 42}` n'en est pas une —
  // c'est une tentative d'adresse, elle garde son 400 `invalid_email`.
  const wantsEmail = typeof rawEmail === 'string' ? rawEmail.trim() !== '' : rawEmail != null;

  if (!wantsEmail && anonymousTierDisabled()) {
    // A10 : l'interrupteur du palier anonyme, lu à CHAQUE requête et jamais au
    // niveau du module — un drapeau lu à l'import demanderait un redéploiement
    // pour s'appliquer, ce qui annule exactement ce pour quoi il existe :
    // refermer la porte anonyme sans redéployer sous la pression. Drapeau
    // ABSENT = palier ACTIF (ce qui protège part armé, ce qui coupe part
    // éteint). Le refus est le 400 d'avant le chantier, mot pour mot.
    return c.json({ error: 'invalid_email', message: 'A valid email address is required' }, 400);
  }

  // 🚨 Le contrôle de TYPE, avant tout usage de chaîne. `{"email": 42}`,
  // `{"email": true}` ou `{"email": {}}` sont des tentatives d'adresse, pas des
  // intentions anonymes — et `.includes('@')` sur un nombre ou un booléen
  // JETTE, donc rend un 500 sur la route publique la plus chaude là où le
  // contrat promet un 400 qui dit quoi corriger. Un `as string` est une
  // assertion, pas une conversion : rien ne le rattrape à la compilation, et
  // aucun test qui ne poste que des chaînes ne le voit.
  if (wantsEmail && typeof rawEmail !== 'string') {
    return c.json({ error: 'invalid_email', message: 'A valid email address is required' }, 400);
  }
  const email = wantsEmail ? (rawEmail as string) : null;

  if (email !== null) {
    if (!email.includes('@') || email.length > 255) {
      return c.json({ error: 'invalid_email', message: 'A valid email address is required' }, 400);
    }

    // Une seule adresse simple (src/lib/email-shape.ts) : ni « test@ », ni
    // « foo@bar », ni rien qu'un en-tête de mail lirait comme deux adresses.
    if (!isPlainEmail(email)) {
      return c.json(
        { error: 'invalid_email', message: 'Email must be a valid address (e.g. you@company.com)' },
        400,
      );
    }

    // Block disposable / fictional domains unless explicitly allowed (CI tests).
    // Two layers: the historical exact-TLD regex, plus the curated suffix +
    // brand-substring library — the 2026-08-17 signup wave used
    // tempmail.edu.ge, a suffix the regex could not carry.
    if (
      process.env.IBANFORGE_ADMIN_TEST_KEYS !== 'true' &&
      (BLOCKED_EMAIL_DOMAINS.test(email) || isDisposableDomain(email))
    ) {
      return c.json(
        {
          error: 'disposable_email',
          // 🚨 Ne dit PLUS que le palier gratuit EXIGE une adresse : depuis le
          // palier anonyme, un POST sans corps rend une clé sans rien demander.
          // Ce refus ne vaut que parce qu'une adresse a été fournie, et la
          // phrase donne la sortie qui n'en demande aucune.
          message:
            'An address was supplied, and this one is a disposable domain: example.com, mailinator and the ' +
            'like are blocked. Either send an address you can read, or send no body at all — a key with no ' +
            'address is issued on the spot.',
        },
        400,
      );
    }

    // A domain with no mail server cannot receive the key, the code or anything
    // else, and every send to one costs the mailbox's reputation at the provider
    // (02/09/2026: blocked for "spam" after days of exactly that). Refused here,
    // before a key exists. Skipped under vitest: the suite's fixture domains are
    // documentation names, and a test must not depend on a resolver.
    if (!process.env.VITEST && !(await domainAcceptsMail(domainOf(email)))) {
      return c.json(
        {
          error: 'undeliverable_email',
          message:
            'The domain of this address has no mail server, so no key or verification code could reach it. ' +
            'Check the address, or use another mailbox you can read.',
        },
        400,
      );
    }
  }

  // Per-NETWORK creation guard. The per-email one-per-day rule below is
  // useless against invented addresses (a burst of keys within seconds, each
  // with a fresh random gmail, 2026-08-17) — so the network is the unit that
  // pays:
  //   - first key in a week: instant, unchanged ("one step" is the bet);
  //   - second key onwards: prove you can read the mailbox (6-digit code);
  //   - more than DAILY_KEY_CREATION_LIMIT in 24h: come back tomorrow.
  // Fail-open when the IP is unknown: bricking signups on a header change
  // would cost more than a farm does. The burst still shows on the radar.
  const clientIp = extractClientIp({
    'x-forwarded-for': c.req.header('x-forwarded-for') ?? null,
    'x-real-ip': c.req.header('x-real-ip') ?? null,
  });
  const creationSource = keyCreationSource(clientIp);
  // Vrai seulement si un code à 6 chiffres a été vérifié ci-dessous. Il fait
  // écrire `claimed_at` et `claim_method = 'email_code'` à la naissance : voir
  // generateApiKey pour ce que le bouclier à venir en tire.
  let provenMailbox = false;
  if (creationSource && process.env.IBANFORGE_ADMIN_TEST_KEYS !== 'true') {
    // 🚨 La réservation est PARTAGÉE avec le device grant : un grant encore en
    // attente est une clé promise, il occupe une place. Compter `key_creations`
    // seul laissait six clés sortir pour un budget de trois (trois grants
    // ouverts, puis trois clés ici, puis les trois approbations) — mesuré le
    // 15/09/2026 sur base neuve, un seul réseau. `grantReservationCount` somme
    // les deux termes, et `openGrant` lit la même somme dans l'autre sens.
    if (grantReservationCount(creationSource) >= DAILY_KEY_CREATION_LIMIT) {
      return c.json(
        {
          error: 'key_creation_limit',
          message:
            `At most ${DAILY_KEY_CREATION_LIMIT} free keys per network per day — existing keys keep working. ` +
            // The price is read from BUNDLES: a retyped "$5" outlived the move to $4
            // here for five weeks (found on 21/10/2026).
            `Need more capacity today? Prepaid credits are instant ($${BUNDLES['1k'].price_usdc} per 1,000, POST /v1/credits/buy/1k) ` +
            'and x402 pay-per-call needs no key at all.',
        },
        429,
      );
    }
    // 🚨 Le pas d'identité par boîte ne s'applique QU'À la branche avec
    // adresse. Sur la branche anonyme il n'a aucun objet : il n'y a pas de
    // boîte à prouver, et c'est cette branche-là qui a posté des codes à des
    // adresses inventées pendant trois jours. Ce qui tient le palier anonyme
    // est le plafond par réseau ci-dessus, puis le disjoncteur global.
    if (email !== null && countKeyCreations(creationSource, 24 * VERIFY_WINDOW_DAYS) >= 1) {
      const code =
        typeof (body as { code?: unknown }).code === 'string'
          ? String((body as { code?: unknown }).code).trim()
          : '';
      if (!code) {
        // Bound the code SEND before issuing/mailing it. The daily creation cap
        // above counts successes only, so without this a caller with one key on
        // the network could loop generate with fresh addresses and mail a code
        // to an arbitrary third party on every call (bounded only by the global
        // 100/min). Cap per recipient (anti-bombing) and per source.
        const sendCheck = challengeSendAllowed(creationSource, email.trim().toLowerCase());
        if (!sendCheck.ok) {
          return c.json(
            {
              error: 'verification_rate_limited',
              message:
                sendCheck.reason === 'recipient'
                  ? 'Too many verification codes were requested for this address today. Try again tomorrow, or use the most recent code you already received.'
                  : sendCheck.reason === 'domain'
                    ? 'Too many verification codes were sent to addresses at this domain today. Existing keys keep working; try again tomorrow, or use another mailbox you can read.'
                    : 'Too many verification codes were requested from this network today. Existing keys keep working; prepaid credits are instant (POST /v1/credits/buy/1k) and x402 needs no key.',
            },
            429,
          );
        }
        // C12 : le plafond GLOBAL de l'heure, après les plafonds précis et
        // avant l'inscription et le défi (voir `unauthenticatedMailAllowed`).
        // Même `error` que la panne du relais : le contrat et le site le
        // connaissent déjà, et vue d'ici la cause est la même, chez nous.
        const ceiling = unauthenticatedMailAllowed();
        if (!ceiling.ok) {
          c.header('Retry-After', String(ceiling.retryAfterSeconds));
          return c.json(
            {
              error: 'verification_unavailable',
              message:
                'Verification codes are paused on our side for a while, so this key cannot be issued with ' +
                'an address yet. Existing keys keep working. Try again later: the Retry-After header gives ' +
                'the wait in seconds.',
              retry_after: ceiling.retryAfterSeconds,
            },
            503,
          );
        }
        const sendId = recordVerificationSend(creationSource, email.trim().toLowerCase());
        // Défi de CRÉATION : aucune cible de clé (troisième argument absent),
        // ce qui est exactement le comportement d'avant la réclamation. Le
        // refus `in_flight` ne peut donc pas survenir ici — un défi de
        // création n'écrase jamais qu'un autre défi de création, qui vise la
        // même cible nulle. La garde est écrite quand même : elle est ce qui
        // rend le type honnête, et un futur appel avec cible la trouverait.
        const challenge = createVerificationChallenge(email.trim().toLowerCase(), creationSource);
        if (typeof challenge !== 'string') {
          return c.json(
            {
              error: 'verification_in_flight',
              message:
                'A verification code was just sent for this address. Use it, or try again in a moment.',
            },
            409,
          );
        }
        const outcome = await deliverKeyVerificationEmail({
          to: email.trim().toLowerCase(),
          code: challenge,
        });
        const sent = outcome === 'sent';
        // The outcome is written whichever way it went: a refusal that leaves
        // no trace is exactly how this channel failed unnoticed for three days.
        markVerificationOutcome(sendId, sent);
        if (outcome === 'undeliverable') {
          // The mail server for that domain refused the address. No retry and
          // no alert can fix it, and "try again in a few minutes" would have
          // been a lie: it is the caller's address to fix.
          return c.json(
            {
              error: 'undeliverable_email',
              message:
                'The mail server for this address refused it, so no verification code could be delivered. ' +
                'Check the address, or use another mailbox you can read.',
            },
            400,
          );
        }
        if (!sent) {
          // A month of 503s here turned out to be one script feeding addresses
          // that cannot exist, with the relay healthy throughout (02/09/2026):
          // those now answer 400 above. What remains is ours: the relay down,
          // its mailbox unconfigured, or a shared secret that no longer
          // matches. Threshold 3: one hiccup does not wake anyone, a run does.
          void opsFail(
            'mail:verification',
            'Verification codes are not leaving: the free-key signup answers 503 while the relay refuses or cannot be reached.',
            3,
          );
          return c.json(
            {
              error: 'verification_unavailable',
              message:
                'A verification mail could not be sent right now. Try again in a few minutes.',
            },
            503,
          );
        }
        return c.json(
          {
            error: 'verification_required',
            message:
              'A key was already issued from this network recently, so this one needs a verified mailbox: ' +
              `we sent a 6-digit code to ${email.trim().toLowerCase()}. ` +
              'Repeat this request within 15 minutes as {"email": "...", "code": "123456"}.',
          },
          403,
        );
      }
      const check = checkVerificationCode(email.trim().toLowerCase(), code);
      if (!check.ok) {
        return c.json(
          {
            error: 'verification_failed',
            reason: check.reason,
            message:
              check.reason === 'expired' || check.reason === 'no_challenge'
                ? 'This code is no longer valid — request a key again without a code to receive a fresh one.'
                : `Wrong code. Check the most recent mail; the challenge locks after ${VERIFICATION_MAX_ATTEMPTS} attempts.`,
          },
          403,
        );
      }
      // Cette clé-ci naît avec une boîte PROUVÉE. Le palier reste 'email' —
      // elle n'a jamais été anonyme, rien n'a été « réclamé » — et c'est
      // claimed_at qui porte la preuve.
      provenMailbox = true;
    }
  }

  // Acquisition channel, carried by our own outbound links (?src=npm, the n8n
  // node, directory listings…).
  //
  // 🚨 An absent or malformed value used to become NULL, and that is how nearly
  // every external key ended up with no origin at all: a caller who did not
  // arrive on a `?src=` URL wrote nothing, and nothing is unrecoverable
  // afterwards. It now falls back to the DOOR, which is always true: a body
  // carrying an `attribution` object came from a browser (the dialog always
  // sends one, even empty), anything else is a curl, an SDK or an agent.
  // Attribution still never blocks a key — a bad value is replaced, not refused.
  //
  // `parseAttribution` is the ONE reader of that object, here and in the
  // telemetry line further down: a second rule for "is this a browser" would
  // drift from it the first time either changes.
  const attribution = parseAttribution(body.attribution);
  const source = normalizeOrigin(body.source, attribution ? 'site-signup' : 'api-direct');

  // Disjoncteur global, TOUTES IP CONFONDUES (lot 5). Il ne refuse JAMAIS : il
  // dégrade. Évalué AVANT la frappe, donc le compteur porte sur les créations
  // PRÉCÉDENTES, et la première clé au-delà du seuil est la première dégradée.
  const shield = evaluateBreakerOnCreation();

  // 🚨 LE PRÉDICAT EST « alerte armée ET pas de boîte prouvée », jamais
  // « alerte armée ET palier anonyme ».
  //
  // Le code à 6 chiffres n'est exigé qu'à partir de la DEUXIÈME clé du réseau
  // en 7 jours : la première clé d'un réseau neuf part donc avec une adresse
  // NON vérifiée, au palier de l'adresse, à plein tarif. Une ferme montée sur
  // un parc de réseaux sans historique n'utilise que ce chemin-là. Un prédicat
  // écrit sur le palier anonyme dégraderait le seul palier que la ferme
  // n'emprunte pas, et le module entier ne servirait à rien.
  //
  // `provenMailbox` est exactement « `claimed_at` sera posé à la naissance » :
  // generateApiKey écrit `claimed_at = datetime('now')` sur cette seule
  // branche, et l'ignore quand il n'y a pas d'adresse. Le prédicat de la spec,
  // `claimed_at IS NULL`, se lit donc ici comme `!provenMailbox` — avant même
  // que la ligne existe, ce qui évite un aller-retour en base.
  //
  // Les clés PAYANTES ne passent pas par cette route (elles sont frappées par
  // les rails à crédits et Stripe) : aucune clé payée ne peut tomber ici.
  const degrade = shield.armed && !provenMailbox;

  // La ligne de naissance (key_creations) est écrite par generateApiKey
  // elle-même, dans la transaction de la frappe : c'est le seul point de
  // frappe d'une clé libre depuis le lot 2. Le handler ne fait que passer ce
  // qu'il sait de l'appelant.
  const result = generateApiKey(
    // null = palier anonyme : la clé naît avec la sentinelle sans arobase et un
    // plafond ÉCRIT, jamais laissé NULL (un NULL se relit « palier gratuit »).
    email === null ? null : email.trim().toLowerCase(),
    // undefined = le plafond du palier, inchangé. Le plafond réduit se passe
    // ici plutôt que par un UPDATE d'après-coup : la colonne ne doit jamais
    // porter une valeur que la réponse contredit.
    degrade ? SHIELD_MONTHLY_LIMIT : undefined,
    source,
    false,
    { ipHash: creationSource, userAgent: c.req.header('user-agent') ?? null },
    provenMailbox,
  );

  // 🚨 Par key_hash et par objet nommé : voir markShieldBirth. Ce qui s'écrit
  // ici est ce qui rend la dégradation réparable — sans l'épisode, la clé est
  // invisible à la remontée automatique du désarmement.
  if (result && degrade) {
    markShieldBirth({ keyHash: result.key_hash, episodeId: shield.episode_id });
  }

  if (!result) {
    return c.json(
      {
        error: 'rate_limited',
        message: 'Only one API key can be generated per email per day. Try again tomorrow.',
      },
      429,
    );
  }

  // Where this signup came from: the landing page, the referring site and the
  // campaign labels the dialog captured on arrival. Telemetry, never a gate.
  try {
    recordSignupAttribution(result.key_prefix, source, attribution);
  } catch {
    // The stats database refusing a write must not cost anyone their key.
  }

  // Deliver the key to the mailbox too, with the command that proves it works.
  //
  // Until 2026-08-29 a free signup produced no mail at all: the key lived only
  // in this response, and the reader who did not catch it had nothing. Most
  // keys never carry a single call, so the mail is not a courtesy here, it is
  // the second chance at a first call.
  //
  // NOT awaited, exactly like the Stripe rail: a relay that hangs must never
  // hold a signup open (the transport caps itself at 6s, the caller waits 0).
  //
  // Skipped under vitest because example-emails.test.ts drives this very route
  // with every example address published in the repo; with a relay configured
  // in the shell, `npm run check` would mail real people documentation samples.
  //
  // 🚨 Sauté ENTIÈREMENT sur la branche anonyme : il n'y a pas d'adresse.
  // L'appeler avec la sentinelle poserait un envoi vers « anonymous », sans
  // arobase, refusé par le relais, et compté comme un échec de délivrance qui
  // réveillerait l'alerte de livraison. Aucun mail ne part pour une clé
  // anonyme, et aucune fiche de prospection n'est ouverte.
  //
  // C12 (10.11.2026) : ce mail part vers une adresse que personne n'a prouvée,
  // donc il passe par le plafond global de l'heure. Au-delà, la clé est rendue
  // quand même et SANS son mail, et la réponse le dit (`key_mailed: false`) :
  // aucune promesse d'un mail qui ne viendra pas.
  // Contrôle et inscription d'un seul geste, seulement quand un mail partirait.
  const keyMailSkipped = email !== null && !process.env.VITEST && !takeFreeKeyMailSlot();
  if (email !== null && !process.env.VITEST && !keyMailSkipped) {
    // QUA-13 (2026-09-01): a free key that never reaches its mailbox is the
    // cheapest possible explanation for "this key never made a call", and until
    // now it produced nothing at all. The relay's own refusal alerts from inside
    // src/lib/email.ts; a throw before it answers alerts from here. No address
    // in the text: Telegram is not a declared processor.
    void sendFreeKeyEmail({
      to: email.trim().toLowerCase(),
      rawKey: result.api_key,
      monthlyLimit: FREE_TIER_MONTHLY_LIMIT,
    }).catch(() => {
      alertKeyDeliveryFailure('free key delivery threw before the relay answered');
    });
  }

  if (email === null) {
    // 🚨 AUCUN champ `email` : la sentinelle est un détail de stockage, et la
    // publier apprendrait à un agent à recopier le mot « anonymous » comme si
    // c'était une adresse. Il finirait dans un formulaire.
    //
    // Le message vend ce que la clé a de vrai et de non chiffrable — un quota
    // NOMMÉ que les autres locataires du réseau ne partagent pas, une identité
    // stable entre deux redémarrages, un rapport d'usage — plutôt qu'un volume
    // que l'essai sans clé bat. Les nombres viennent des constantes.
    return c.json(
      {
        api_key: result.api_key,
        key_prefix: result.key_prefix,
        tier: 'anonymous',
        monthly_limit: degrade ? SHIELD_MONTHLY_LIMIT : ANONYMOUS_MONTHLY_LIMIT,
        claim_url: KEY_CLAIM_URL,
        ...(degrade ? { notice: shieldNotice('anonymous') } : {}),
        message: degrade
          ? 'Save this key - it will not be shown again.'
          : `Save this key - it will not be shown again. ${ANONYMOUS_MONTHLY_LIMIT} requests a month that are yours alone: ` +
            'a named quota nobody else on your network shares, a stable identity across restarts, and a usage report at ' +
            `GET /v1/keys/usage. No email, no card. Claim it with a mailbox you can read to raise it to ${FREE_TIER_MONTHLY_LIMIT} ` +
            'a month: POST /v1/keys/claim.',
        terms_url: 'https://ibanforge.com/legal/terms',
      },
      201,
    );
  }

  return c.json(
    {
      api_key: result.api_key,
      key_prefix: result.key_prefix,
      email: email.trim().toLowerCase(),
      // Additif : le palier que la clé porte en base, pour que l'appelant n'ait
      // pas à le déduire de la présence d'un champ. Pas de claim_url ici, il
      // n'y a rien à réclamer.
      tier: 'email',
      monthly_limit: degrade ? SHIELD_MONTHLY_LIMIT : FREE_TIER_MONTHLY_LIMIT,
      ...(degrade ? { notice: shieldNotice('email') } : {}),
      // Additif, et présent SEULEMENT quand le mail n'est pas parti : un
      // `key_mailed: true` promettrait une livraison que l'envoi sans attente
      // ne garantit pas.
      ...(keyMailSkipped
        ? {
            key_mailed: false,
            mail_notice:
              'This key was not sent by e-mail: e-mail delivery of free keys is paused on our side for a ' +
              'while, so this response is its only copy. Save it now.',
          }
        : {}),
      message: 'Save this key — it will not be shown again.',
      terms_url: 'https://ibanforge.com/legal/terms',
    },
    201,
  );
});

/**
 * Bundle credits endpoint — agents (or humans) pay once via x402, get a key
 * with N prepaid credits. The endpoint is gated by the x402 middleware in
 * src/middleware/x402.ts at the configured price for each bundle. When the
 * payment clears, the handler runs and we mint a fresh credit-based key.
 *
 * GET /v1/credits/bundles  — public, lists the 3 bundles + prices
 * POST /v1/credits/buy/:bundle  — gated 5/20/80 USDC, returns the key on success
 * GET /v1/credits/balance  — auth-gated by the API key middleware
 */
apiKeys.get('/v1/credits/bundles', (c) => {
  return c.json({
    bundles: Object.entries(BUNDLES).map(([slug, b]) => ({
      slug,
      credits: b.credits,
      price_usdc: b.price_usdc,
      price_per_call_usdc: Math.round((b.price_usdc / b.credits) * 1_000_000) / 1_000_000,
      buy_endpoint: `POST /v1/credits/buy/${slug}`,
    })),
    payment_method: 'x402 USDC on Base mainnet',
    documentation: 'https://ibanforge.com/agents#credits',
    // The recurring alternative, for a client that would rather budget a flat
    // monthly amount than top up packs (2026-09-02). Card only: a subscription
    // has no x402 rail.
    subscription: {
      plan: 'pro',
      monthly_requests: PRO_MONTHLY_LIMIT,
      price_usd_per_month: PRO_PRICE_USD,
      checkout: PRO_PAYMENT_LINK,
      payment_method: 'card (Stripe)',
    },
  });
});

// NOTE: POST /v1/credits/buy/:bundle lives in src/routes/credits-buy.ts
// because it must be mounted AFTER the x402 middleware to be payment-gated.
// `apiKeys` here is mounted before x402 (free routes only).

/**
 * Les liens pour recharger CETTE clé (lot B1, 25.09.2026), servis seulement à
 * qui s'est authentifié : par la clé elle-même, ou par la session du compte
 * pour une clé de son adresse (SPEC-COMPTE §8, point 12bis). La référence ne
 * donne qu'un droit, payer pour cette clé. `null` si la base refuse l'écriture
 * de la référence : la lecture ne tombe jamais en 500 pour elle.
 *
 * `pro` (lot B2) : le lien Pro porteur de la même référence, qui pose
 * l'abonnement sur CETTE clé. Absent quand la clé porte déjà un abonnement
 * vivant : le webhook refuse d'en poser un second (ZG10).
 */
function topupBlock(v: ReturnType<typeof validateApiKey>): Record<string, unknown> | null {
  const ref = ensureTopupRef(v.keyHash);
  if (!ref) return null;
  return {
    same_key: true,
    by_card: topupLinks(ref),
    ...(hasActiveSubscription(v.keyHash) ? {} : { pro: proLink(ref) }),
    by_usdc: 'POST /v1/credits/buy/1k|5k|25k with this key presented: the credits land on it',
    ...(v.tier === 'anonymous'
      ? {
          note: ANONYMOUS_TOPUP_NOTE,
        }
      : {}),
  };
}

apiKeys.get('/v1/credits/balance', (c) => {
  // Les trois dialectes des routes facturées (lot B1) : un client qui envoie
  // `X-API-Key` lisait ici un 401 qui ressemble à « clé invalide ».
  const key = presentedKey(c);
  if (!key) {
    return c.json({ error: 'missing_key', message: MISSING_KEY_MESSAGE }, 401);
  }
  const v = validateApiKey(key);
  if (!v.valid) {
    return c.json({ error: 'invalid_key', message: 'API key not found or inactive' }, 401);
  }
  // L'allocation du mois d'une clé qui en a une, sur la MÊME assiette que le
  // plafond (usageBlock). `null` pour une clé née d'un achat, qui n'en a pas.
  const allowance =
    v.monthlyLimit > 0
      ? (() => {
          const u = getUsage(v.keyHash, v.monthlyLimit, v.noRecredit === true);
          return {
            basis: v.noRecredit === true ? 'lifetime' : 'monthly',
            limit: u.limit,
            used: u.used,
            remaining: u.remaining,
            month: u.month,
          };
        })()
      : null;
  const topup = topupBlock(v);
  if (typeof v.creditsRemaining !== 'number') {
    return c.json({
      type: 'subscription',
      key_prefix: key.slice(0, 12),
      message:
        'This key draws on a monthly allowance and holds no prepaid credits. Use GET /v1/keys/usage for monthly stats; ' +
        'credits bought with the links in `topup` land on this same key.',
      allowance,
      topup,
    });
  }
  return c.json({
    type: 'credit_bundle',
    key_prefix: key.slice(0, 12),
    credits_remaining: v.creditsRemaining,
    // Le CUMUL acheté sur la clé depuis le lot B1 : une recharge l'augmente.
    credits_total: v.creditsTotal ?? 0,
    credits_used: (v.creditsTotal ?? 0) - v.creditsRemaining,
    topup_endpoints: Object.keys(BUNDLES).map((s) => `POST /v1/credits/buy/${s}`),
    allowance,
    ...(allowance ? { billing_order: 'allowance_then_credits' } : {}),
    topup,
  });
});

/**
 * The monthly block a key holder is served, on every surface that serves one.
 *
 * A credit key's monthly row is an OBSERVATION (see recordMonthlyObservation),
 * and `limit` is the default nothing is enforced against for it. The three
 * numeric fields stay in place for contract stability — the published SDK types
 * them as numbers — but the truth travels with them: `basis` names which ceiling
 * actually governs, and the balance that governs it is served alongside.
 * Without this, the day the observation counter landed, any pack holder past the
 * free-tier allowance began reading a NEGATIVE `remaining` — a shortfall against
 * a ceiling nothing was ever going to enforce.
 *
 * One helper, and not a block copied into each route, precisely because there
 * are two: /v1/keys/usage and /v1/keys/report both answer the holder's own key,
 * and a holder must not read one figure on one and another on the other.
 *
 * Trois surfaces depuis le lot C1 (24.09.2026) : la page du compte le reçoit par
 * `createAccountRoutes` (fin de fichier) et l'applique à une validation construite
 * par `validationFromRow`, puisqu'une session ne détient pas la clé brute.
 */
function usageBlock(v: ReturnType<typeof validateApiKey>): Record<string, unknown> {
  // Depuis le lot B1, une clé peut avoir une allocation ET des crédits (clé
  // mixte). `basis` dit alors l'assiette de l'allocation, qui passe d'abord, et
  // le solde est servi à côté avec l'ordre de facturation. `credits` reste
  // réservé à la clé sans allocation propre, née d'un achat.
  const hasCredits = typeof v.creditsRemaining === 'number';
  const isCreditKey = hasCredits && v.monthlyLimit <= 0;
  const isMixed = hasCredits && v.monthlyLimit > 0;
  const noRecredit = v.noRecredit === true;
  // 🚨 Mesuré sur la MÊME assiette que le plafond. `checkAndIncrementQuota`
  // compare une clé hors du reset mensuel à la somme de TOUS ses mois ; ce bloc
  // annonçait le mois courant et un `remaining` calculé contre le mauvais
  // total, pendant qu'un plafond de vie l'arrêtait. Défaut pré-existant devenu
  // visible : jusqu'ici seules des clés qui ne lisent pas leur rapport
  // portaient ce drapeau ; le chantier en crée deux populations qui le liront.
  //
  // 🚨 Une clé née d'un achat n'a pas d'allocation propre (0 écrit en base
  // depuis le lot B1), mais son `limit`/`remaining` restent servis comme avant
  // ce lot : le repli d'affichage sur le palier gratuit, opposé à rien, que sa
  // note dit. Les passer à 0 changerait la réponse d'un porteur existant (un
  // client qui lit `remaining` au lieu de `credits_remaining` s'arrêterait
  // net) : c'est une décision, pas une conséquence de la migration.
  const usage = getUsage(
    v.keyHash,
    isCreditKey ? FREE_TIER_MONTHLY_LIMIT : v.monthlyLimit,
    noRecredit,
  );
  const tier = v.tier ?? 'email';
  // Quand le compteur repart à zéro (additif, 27.11.2026). Seule une assiette
  // MENSUELLE a une remise à zéro : « lifetime » et « credits » n'en ont pas
  // (null). La date vient de la fonction unique de période.
  const monthly = !isCreditKey && !noRecredit;
  const period = currentPeriodFor(v.keyHash);
  return {
    ...usage,
    period_start: monthly ? period.start : null,
    resets_at: monthly ? period.resetsAt : null,
    // Sur quoi repose la remise à zéro (additif, lot 2, 27.11.2026) : « subscription »
    // quand l'allocation repart à la date anniversaire de l'abonnement, « calendar »
    // quand elle repart le 1er du mois (UTC). `month` reste le mois civil dans les deux cas.
    period_basis: monthly ? (period.anchored ? 'subscription' : 'calendar') : null,
    // Le jour de la remise à zéro, « AAAA-MM-JJ » (jour de Zurich pour un abonnement ancré).
    resets_on: monthly ? resetsOnOf(period) : null,
    // Le quantième d'ancrage d'un abonnement (1 à 31) : « le 31 de chaque mois » même
    // quand le mois en cours est plus court. Null pour le mois civil.
    renewal_day: monthly ? period.renewalDay : null,
    // Trois valeurs, et c'est `basis` qui dit laquelle gouverne :
    //   credits  — un solde prépayé, rien n'est opposé à limit/remaining ;
    //   lifetime — le plafond se mesure sur la vie de la clé (no_recredit) ;
    //   monthly  — le cas normal, remis à zéro le 1er.
    // Une clé anonyme ORDINAIRE est mensuelle : 25 par mois. Seules une clé
    // née sous alerte et une clé promue par paiement sont « à vie ».
    basis: isCreditKey ? 'credits' : noRecredit ? 'lifetime' : 'monthly',
    // Le palier, servi ici parce que c'est le seul endroit où un porteur lit sa
    // propre clé. Il n'existait pas, et la preuve de bout en bout l'attend.
    tier,
    ...(isCreditKey
      ? {
          credits_remaining: v.creditsRemaining,
          credits_total: v.creditsTotal ?? 0,
          note:
            'This key draws on a prepaid credit bundle. `used` counts the calls billed this month, for information only — ' +
            'nothing is enforced against `limit`/`remaining`. What can turn a call away is credits_remaining. ' +
            'Full balance: GET /v1/credits/balance.',
        }
      : {}),
    ...(isMixed
      ? {
          credits_remaining: v.creditsRemaining,
          credits_total: v.creditsTotal ?? 0,
          billing_order: 'allowance_then_credits',
          note:
            'This key has an allowance and prepaid credits: each call draws on the allowance first, then on the credits. ' +
            '`used` counts every call served in the period, credits included, so `remaining` is what is left of the ' +
            'allowance alone. Full balance: GET /v1/credits/balance.',
        }
      : {}),
    ...(!hasCredits && noRecredit
      ? {
          note:
            '`month` is the current calendar month, not the basis: this key is measured over its whole life, so ' +
            '`used` and `remaining` count every month it has ever served. The allowance does not start over on the 1st.',
        }
      : {}),
    // Recharger CETTE clé (lot B1) : les liens portent sa référence.
    topup: topupBlock(v),
    // Le chemin de sortie, servi uniquement à qui peut l'emprunter. Structuré
    // et non en prose : un agent lit mieux un compteur qu'une phrase.
    ...(tier === 'anonymous'
      ? {
          claim: {
            url: KEY_CLAIM_URL,
            raises_limit_to: FREE_TIER_MONTHLY_LIMIT,
            methods: ['email_code', 'x402', 'credits'],
            paid_so_far_usd: paidSoFarUsd(v.keyHash),
            paid_needed_usd: CLAIM_MIN_PAID_USD,
          },
        }
      : {}),
  };
}

/**
 * The three places a caller may present its key, on the two self-service read
 * endpoints.
 *
 * Deliberately identical to `extractKey` in src/middleware/api-key.ts, which is
 * what every billed route already accepts and what the docs advertise. These two
 * routes took `Authorization: Bearer` only, so a client following the documented
 * `X-API-Key` dialect got a 401 that reads exactly like "your key is invalid"
 * while trying to read its own usage report. That is a self-inflicted cause of
 * silence after a purchase (security audit, improvement 1, 2026-09-01).
 *
 * NOT imported from the middleware: `extractKey` is not exported there, and that
 * file belongs to another change in flight. Reproduced here rather than
 * exported, so this stays a read-only fix; the two copies must stay identical,
 * and a new dialect belongs in both or in neither.
 */
function presentedKey(c: Context): string | null {
  const auth = c.req.header('Authorization');
  if (auth?.startsWith('Bearer ')) {
    const v = auth.slice(7);
    if (v.startsWith('ifk_')) return v;
  }
  const xKey = c.req.header('X-API-Key') ?? c.req.header('x-api-key');
  if (xKey?.startsWith('ifk_')) return xKey;
  const queryKey = c.req.query('api_key');
  if (queryKey?.startsWith('ifk_')) return queryKey;
  return null;
}

const MISSING_KEY_MESSAGE =
  'Provide your API key via Authorization: Bearer ifk_xxx, X-API-Key: ifk_xxx or ?api_key=ifk_xxx';

apiKeys.get('/v1/keys/usage', (c) => {
  const key = presentedKey(c);
  if (!key) {
    return c.json({ error: 'missing_key', message: MISSING_KEY_MESSAGE }, 401);
  }

  const validation = validateApiKey(key);

  if (!validation.valid) {
    return c.json({ error: 'invalid_key', message: 'API key not found or inactive' }, 401);
  }

  return c.json({ ...usageBlock(validation), key_prefix: key.slice(0, 12) });
});

/**
 * The customer's own report: their traffic, their failures, their footprint.
 *
 * Same auth as `/v1/keys/usage` — the key itself — and the prefix is derived
 * from the presented key rather than read from the request, so a caller can
 * only ever obtain their own rows.
 *
 * Why this exists: a key holder could see four numbers and nothing that
 * explained a failure. Every "why did my call fail" had to become an email, so
 * the ones who did not write stayed stuck in silence. The heavy lifting is in
 * `getKeyReport`; this route is auth plus a window clamp.
 */
/**
 * A dump of what customers paid for.
 *
 * There is no backup of `stats.sqlite` at all: it lives on one Railway volume,
 * and it holds the keys, the quotas and the prepaid balances. Losing that
 * volume means every customer loses access they already paid for, with no way
 * to give it back or even to know who was owed what.
 *
 * 🚨 The response is customer data — addresses and key hashes. Admin secret
 * or backup token only, and a dump must never be committed, attached to a
 * public page, or written anywhere inside the repository.
 *
 * The backup token (BACKUP_TOKEN, same X-Admin-Secret header, 10/11/2026,
 * audit OPS-24) opens this route and no other: the nightly backup script on the
 * server no longer needs the secret that opens every admin route. The full
 * admin secret still opens it. See src/lib/admin-auth.ts.
 *
 * Restoring is deliberately NOT an endpoint. A restore is destructive-adjacent
 * and rare; it belongs in someone's hands with the file in front of them, not
 * behind an HTTP route that a leaked secret could reach.
 */
apiKeys.get(BACKUP_ROUTE, (c) => {
  if (!authorizeAdmin(c)) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  const payload = exportPaidState(new Date().toISOString());
  return c.json(payload, 200, {
    // Named so a file on disk says what it is and when it was taken.
    'Content-Disposition': `attachment; filename="ibanforge-paid-state-${payload.taken_at.slice(0, 10)}.json"`,
  });
});

apiKeys.get('/v1/keys/report', (c) => {
  const key = presentedKey(c);
  if (!key) {
    return c.json({ error: 'missing_key', message: MISSING_KEY_MESSAGE }, 401);
  }

  const validation = validateApiKey(key);

  if (!validation.valid) {
    return c.json({ error: 'invalid_key', message: 'API key not found or inactive' }, 401);
  }

  // Clamped, not trusted: an unbounded window is a full-table scan any holder
  // could ask for repeatedly.
  const requested = Number(c.req.query('days') ?? 30);
  const windowDays = Number.isFinite(requested)
    ? Math.min(Math.max(Math.trunc(requested), 1), 365)
    : 30;

  return c.json({
    key_prefix: key.slice(0, 12),
    // The same block /v1/keys/usage serves, helper and all: this endpoint is
    // that one's successor surface, not a lesser one, and a credit holder must
    // not read a negative allowance here after it was closed there.
    usage: usageBlock(validation),
    report: getKeyReport(key.slice(0, 12), windowDays),
  });
});

/**
 * Self-service revocation. Auth is the key itself (Authorization: Bearer ifk_*)
 * — if you hold the key, you may kill it. Lets a holder disable a leaked key
 * immediately without contacting support.
 */
apiKeys.post('/v1/keys/revoke', (c) => {
  const authHeader = c.req.header('Authorization');
  if (!authHeader?.startsWith('Bearer ifk_')) {
    return c.json(
      {
        error: 'missing_key',
        message: 'Provide the key to revoke via Authorization: Bearer ifk_xxx',
      },
      401,
    );
  }
  const key = authHeader.slice(7);
  // Ce que la révocation emporte, lu AVANT elle (lot B1, constat C7) : les
  // crédits restants sont perdus avec la clé, et un abonnement qui y est
  // attaché continue d'être facturé par Stripe. `/rotate` garde les deux.
  const before = validateApiKey(key);
  // Un abonnement VIVANT seulement (lot B2) : une clé dont l'abonnement est
  // terminé garde son identifiant, mais plus rien n'est facturé.
  const subscription = before.valid
    ? (
        getStatsDB()
          .prepare(
            'SELECT stripe_subscription_id FROM api_keys WHERE key_hash = ? AND subscription_ended_at IS NULL',
          )
          .get(before.keyHash) as { stripe_subscription_id: string | null } | undefined
      )?.stripe_subscription_id
    : null;
  const revoked = revokeApiKey(key);
  if (!revoked) {
    return c.json({ error: 'invalid_key', message: 'Key not found or already revoked.' }, 404);
  }
  const lostCredits =
    typeof before.creditsRemaining === 'number' && before.creditsRemaining > 0
      ? before.creditsRemaining
      : 0;
  const warnings: string[] = [];
  if (lostCredits > 0) {
    warnings.push(
      `The ${lostCredits} prepaid credits left on this key are gone with it. ` +
        'To replace a leaked key without losing them, POST /v1/keys/rotate instead: the new key keeps the balance.',
    );
  }
  if (subscription) {
    warnings.push(
      'A subscription is attached to this key and is still billed: revoking the key does not cancel it. ' +
        `Cancel it in the customer portal (${PRO_PORTAL_URL}) or write to support@ibanforge.com.`,
    );
  }
  return c.json({
    revoked: true,
    key_prefix: key.slice(0, 12),
    message: 'Key permanently deactivated. Rotate to get a fresh one.',
    ...(warnings.length > 0 ? { warning: warnings.join(' ') } : {}),
  });
});

/**
 * Self-service rotation. Auth is the (still valid) key itself. Mints a fresh key
 * inheriting the same plan + remaining credits and revokes the old one atomically.
 */
apiKeys.post('/v1/keys/rotate', (c) => {
  const authHeader = c.req.header('Authorization');
  if (!authHeader?.startsWith('Bearer ifk_')) {
    return c.json(
      {
        error: 'missing_key',
        message: 'Provide the key to rotate via Authorization: Bearer ifk_xxx',
      },
      401,
    );
  }
  const key = authHeader.slice(7);
  const rotated = rotateApiKey(key);
  if (!rotated) {
    return c.json({ error: 'invalid_key', message: 'Key not found or inactive.' }, 404);
  }
  // L'allocation propre ÉCRITE, avec le défaut du palier (lot B1) : 0 pour une
  // clé née d'un achat. Une telle clé se lit `credits`.
  const ownAllowance = rotated.monthly_limit ?? ownAllowanceDefault(rotated.tier);
  const creditOnly = typeof rotated.credits_remaining === 'number' && ownAllowance <= 0;
  return c.json(
    {
      api_key: rotated.api_key,
      key_prefix: rotated.key_prefix,
      // Pour une clé à crédits, la valeur servie avant le lot B1 (le repli sur
      // le palier gratuit, opposé à rien) : même motif que `usageBlock`.
      monthly_limit: creditOnly ? FREE_TIER_MONTHLY_LIMIT : ownAllowance,
      credits_remaining: rotated.credits_remaining,
      // Le palier SURVIT à la rotation, et le dire ici est ce qui le prouve à
      // son porteur : une clé anonyme tournée reste anonyme, une clé réclamée
      // reste réclamée. Le `basis` suit le drapeau recopié par la rotation,
      // sans quoi une clé « à vie » se relirait « par mois » après un /rotate.
      tier: rotated.tier,
      basis: creditOnly ? 'credits' : rotated.no_recredit === 1 ? 'lifetime' : 'monthly',
      message: 'New key issued and the old one revoked. Save this — it will not be shown again.',
    },
    201,
  );
});

/**
 * POST /v1/keys/claim — faire passer une clé anonyme au palier gratuit.
 *
 * La clé se présente par EN-TÊTE, via `presentedKey`, jamais dans le corps :
 * une clé dans un corps JSON finit dans un journal de requêtes, un historique
 * de shell et un exemple de documentation, et les trois dialectes d'en-tête
 * existent précisément pour cela. La clé ne change pas — une réclamation qui
 * obligerait à la remplacer dans une configuration serait une raison de ne pas
 * réclamer.
 *
 * Deux temps sur le rail de l'adresse : `{"email":"…"}` rend 202 et poste un
 * code à 6 chiffres, puis la MÊME requête avec `"code"` réclame. Le rail payant
 * est implicite et n'est pas ici : une route qui demande un paiement entre dans
 * la table x402, et une route de cette table est cotée 402 à CHAQUE appel, ce
 * qui tuerait le rail gratuit sur le même chemin.
 *
 * 🚨 Trois règles portent la sûreté de cette route, et chacune a son motif :
 *  1. la clé doit avoir SERVI au moins un appel. Sans cette condition, une clé
 *     gratuite obtenue n'importe où ouvrait un mail vers une adresse
 *     arbitraire ; avec elle, chaque mail coûte un appel réellement servi ;
 *  2. `already_claimed_elsewhere` ne se déclenche qu'APRÈS le bon code. Avant,
 *     ce serait un oracle d'existence de compte offert à n'importe qui ;
 *  3. le plafond par réseau se vérifie après le code et avant la promotion :
 *     avant le code il serait un oracle, après la promotion il ne servirait à
 *     rien.
 */
apiKeys.post('/v1/keys/claim', async (c) => {
  const key = presentedKey(c);
  if (!key) {
    return c.json({ error: 'missing_key', message: MISSING_KEY_MESSAGE }, 401);
  }
  const validation = validateApiKey(key);
  // Lot 6b : une clé coupée POUR RAFALE par le radar de cohortes est la SEULE
  // clé inactive acceptée ici. La réclamation est sa réparation : le radar ne
  // coupe automatiquement que si ce chemin existe (CLAIM_REPAIR_LANDED). Une
  // clé révoquée par son porteur, ou inconnue, garde son 401.
  const repair = validation.valid ? null : findBurstRevokedKey(key);
  if (!validation.valid && !repair) {
    return c.json({ error: 'invalid_key', message: 'API key not found or inactive' }, 401);
  }
  const keyHash = validation.valid ? validation.keyHash : repair!.keyHash;

  // Même lecture que /v1/keys/generate, pour la même raison : un corps vide est
  // légitime (il ne mène nulle part ici, mais il ne doit pas passer pour cassé)
  // et un corps illisible garde son 400.
  const raw = (await c.req.text().catch(() => '')).trim();
  let body: { email?: unknown; code?: unknown } = {};
  if (raw !== '') {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return c.json({ error: 'invalid_json', message: 'Request body must be valid JSON' }, 400);
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return c.json({ error: 'invalid_json', message: 'Request body must be a JSON object' }, 400);
    }
    body = parsed as typeof body;
  }

  const tierRow = getKeyTier(keyHash);
  if (!tierRow || tierRow.tier !== 'anonymous') {
    return c.json(
      {
        error: 'already_claimed',
        message:
          'This key is already past the anonymous tier - nothing to claim. ' +
          'Check GET /v1/keys/usage for its current allowance.',
      },
      409,
    );
  }

  const rawEmail = body.email;
  if (typeof rawEmail !== 'string' || rawEmail.trim() === '' || rawEmail.length > 255) {
    return c.json({ error: 'invalid_email', message: 'A valid email address is required' }, 400);
  }
  const email = rawEmail.trim().toLowerCase();
  if (!isPlainEmail(email)) {
    return c.json(
      { error: 'invalid_email', message: 'Email must be a valid address (e.g. you@company.com)' },
      400,
    );
  }
  // Les deux mêmes couches que /generate, et pour la même raison : un code
  // posté vers un domaine jetable ou sans serveur de mail coûte la réputation
  // de la boîte d'envoi sans rien prouver.
  if (
    process.env.IBANFORGE_ADMIN_TEST_KEYS !== 'true' &&
    (BLOCKED_EMAIL_DOMAINS.test(email) || isDisposableDomain(email))
  ) {
    return c.json(
      {
        error: 'disposable_email',
        message:
          'Claiming a key needs a real mailbox you can read. example.com, mailinator and other disposable domains are blocked.',
      },
      400,
    );
  }
  if (!process.env.VITEST && !(await domainAcceptsMail(domainOf(email)))) {
    return c.json(
      {
        error: 'undeliverable_email',
        message:
          'The domain of this address has no mail server, so no verification code could reach it. ' +
          'Check the address, or use another mailbox you can read.',
      },
      400,
    );
  }
  const emailNorm = normalizeEmail(email) ?? email;

  // 🚨 SUM(count) et non l'existence d'une ligne. `checkAndIncrementQuota`
  // insère la ligne du mois à zéro AVANT de décider, dans une transaction qui
  // commit même quand la décision est « refusé », et un 4xx remboursé laisse
  // une ligne à 0 : la condition était donc satisfaite pour ZÉRO unité, par un
  // seul appel volontairement invalide. La somme couvre aussi les mois
  // antérieurs — une clé qui a servi le mois dernier et rien ce mois-ci passe.
  const served = (
    getStatsDB()
      .prepare('SELECT COALESCE(SUM(count), 0) AS n FROM api_usage WHERE key_hash = ?')
      .get(keyHash) as { n: number }
  ).n;
  // 🚨 Une clé COUPÉE POUR RAFALE est exemptée de « a servi au moins un appel » :
  // le radar coupe sur la naissance, jamais sur l'usage, et une clé frappée dans
  // une rafale puis coupée avant son premier appel ne pourra jamais en servir un.
  // Sans cette exemption, le 402 « claim it back » l'envoyait dans une boucle
  // (revue adversariale du 15/09, lentille textes, constat 3). Le coût d'un code
  // reste borné par les plafonds d'envoi par (adresse, réseau) et par domaine.
  if (served <= 0 && !repair) {
    return c.json(
      {
        error: 'unused_key',
        message:
          'This key has not served a call yet. Validate one IBAN with it first, then claim it - ' +
          'a key that has never been used has nothing to raise.',
      },
      403,
    );
  }

  const clientIp = extractClientIp({
    'x-forwarded-for': c.req.header('x-forwarded-for') ?? null,
    'x-real-ip': c.req.header('x-real-ip') ?? null,
  });
  const claimSource = keyCreationSource(clientIp);
  const code = typeof body.code === 'string' ? body.code.trim() : '';

  // ── Temps 1 : poster le code ───────────────────────────────────────────────
  //
  // 🚨 L'ordre des quatre gestes est une contrainte du contrat, reprise à
  // l'identique de /generate : plafond d'envoi, enregistrement de l'envoi,
  // création du défi, envoi réel. Créer le défi avant de mesurer l'envoi
  // offrirait des remises à zéro gratuites du compteur d'essais ; le créer
  // après un envoi réussi laisserait partir un code sans défi en base. Le
  // budget d'envoi est donc consommé même quand le relais refuse, et c'est
  // voulu.
  if (!code) {
    const sendCheck = challengeSendAllowed(claimSource, email);
    if (!sendCheck.ok) {
      return c.json(
        {
          error: 'verification_rate_limited',
          message:
            sendCheck.reason === 'recipient'
              ? 'Too many verification codes were requested for this address today. Try again tomorrow, or use the most recent code you already received.'
              : sendCheck.reason === 'domain'
                ? 'Too many verification codes were sent to addresses at this domain today. Existing keys keep working; try again tomorrow, or use another mailbox you can read.'
                : 'Too many verification codes were requested from this network today. Existing keys keep working, and this one keeps its current allowance.',
        },
        429,
      );
    }
    // C12 : le plafond GLOBAL de l'heure, à la même place que sur /generate :
    // après les plafonds précis, avant l'inscription et le défi.
    const ceiling = unauthenticatedMailAllowed();
    if (!ceiling.ok) {
      c.header('Retry-After', String(ceiling.retryAfterSeconds));
      return c.json(
        {
          error: 'verification_unavailable',
          message:
            'Verification codes are paused on our side for a while. This key keeps its current allowance ' +
            'and can be claimed later: the Retry-After header gives the wait in seconds.',
          retry_after: ceiling.retryAfterSeconds,
        },
        503,
      );
    }
    const sendId = recordVerificationSend(claimSource, email);
    // La cible : ce défi vise CETTE clé. Sans elle, le code serait consommable
    // pour créer une autre clé, ou pour réclamer une clé voisine.
    const challenge = createVerificationChallenge(email, claimSource, tierRow.key_prefix);
    if (typeof challenge !== 'string') {
      return c.json(
        {
          error: 'verification_in_flight',
          message:
            'A verification code for that address was issued moments ago for another key. ' +
            'Use it, or try again in a couple of minutes.',
        },
        409,
      );
    }
    const outcome = await deliverKeyVerificationEmail({ to: email, code: challenge });
    const sent = outcome === 'sent';
    markVerificationOutcome(sendId, sent);
    if (outcome === 'undeliverable') {
      return c.json(
        {
          error: 'undeliverable_email',
          message:
            'The mail server for this address refused it, so no verification code could be delivered. ' +
            'Check the address, or use another mailbox you can read.',
        },
        400,
      );
    }
    if (!sent) {
      // Fail-CLOSED, comme sur /generate : sans relais, aucune clé ne monte de
      // palier. Le seuil de 3 évite de réveiller quelqu'un pour un hoquet.
      void opsFail(
        'mail:verification',
        'Verification codes are not leaving: the key claim answers 503 while the relay refuses or cannot be reached.',
        3,
      );
      return c.json(
        {
          error: 'verification_unavailable',
          message: 'A verification mail could not be sent right now. Try again in a few minutes.',
        },
        503,
      );
    }
    // Le journal des envois de réclamation, en ajout seul. Il ne compte pas
    // contre le plafond par réseau (qui ne lit que les SUCCÈS) : il est là pour
    // que la conversion du palier soit mesurable après coup.
    try {
      recordKeyClaim({
        event: 'send',
        emailNorm,
        keyPrefix: tierRow.key_prefix,
        keyHash: keyHash,
        method: 'email_code',
        ipHash: claimSource,
      });
    } catch (err) {
      // Un journal qui refuse une écriture ne doit pas annuler un code déjà
      // parti : l'appelant a son code, la promotion reste possible.
      console.error('[keys] claim send journal failed:', err instanceof Error ? err.message : err);
    }
    // 202 et non 403 : le 403 `verification_required` de /generate est juste
    // là-bas, où la mission est de créer une clé et où l'on refuse de la créer.
    // Ici la mission est de réclamer, et l'étape 1 sur 2 a RÉUSSI.
    return c.json(
      {
        status: 'code_sent',
        key_prefix: tierRow.key_prefix,
        expires_in_minutes: VERIFICATION_TTL_MINUTES,
        message:
          `A 6-digit code was sent to that address. Repeat this request within ${VERIFICATION_TTL_MINUTES} minutes ` +
          `as {"email":"...","code":"123456"} to raise this key to ${FREE_TIER_MONTHLY_LIMIT} requests a month.`,
      },
      202,
    );
  }

  // ── Temps 2 : le code, puis les deux plafonds, puis la promotion ──────────
  const check = checkVerificationCode(email, code, tierRow.key_prefix);
  if (!check.ok) {
    return c.json(
      {
        error: 'verification_failed',
        reason: check.reason,
        message:
          check.reason === 'expired' || check.reason === 'no_challenge'
            ? 'This code is no longer valid — repeat this request without a code to receive a fresh one.'
            : // Mêmes mots pour `wrong_code` et `wrong_target`, délibérément :
              // l'appelant ne doit pas pouvoir distinguer « mauvaise cible » de
              // « mauvais code », sinon la réponse devient un oracle.
              `Wrong code. Check the most recent mail; the challenge locks after ${VERIFICATION_MAX_ATTEMPTS} attempts.`,
      },
      403,
    );
  }

  // (a) multiplicité : l'adresse porte déjà une clé VIVANTE au palier gratuit.
  //     C'est la règle des CGU — le palier gratuit est attaché à la personne,
  //     pas à la boîte.
  const holder = getStatsDB()
    .prepare(
      `SELECT key_prefix FROM api_keys
        WHERE email_norm = ? AND active = 1 AND tier IN ('email', 'claimed') LIMIT 1`,
    )
    .get(emailNorm) as { key_prefix: string } | undefined;
  // (b) rythme : l'adresse a réclamé récemment, clés MORTES comprises. Mesuré
  //     sur un journal que le porteur ne peut pas effacer : la révocation est
  //     en libre-service, donc « porte-t-elle une clé active » s'efface dans
  //     l'instant. Ce que la règle fait, dit sans l'arrondir : elle ne rend pas
  //     la boucle impossible, elle la ramène à la parité de /generate, soit une
  //     clé au palier gratuit par adresse et par jour.
  const recentlyClaimed = hasClaimedRecently(emailNorm, 24);
  if (holder || recentlyClaimed) {
    return c.json(
      {
        error: 'already_claimed_elsewhere',
        message:
          (holder
            ? `That address already holds an active key (${holder.key_prefix}) with ${FREE_TIER_MONTHLY_LIMIT} requests a month. `
            : 'That address claimed a key in the last 24 hours. ') +
          'The free tier is attached to the person, not to the mailbox, so it is not raised twice: ' +
          `use that key here too, or keep this one at ${ANONYMOUS_MONTHLY_LIMIT} a month, which needs nothing from you.`,
      },
      409,
    );
  }

  // Fail-open quand la source est inconnue, comme la garde de création : bloquer
  // les réclamations sur un changement d'en-tête coûterait plus qu'une ferme.
  if (claimSource && countClaimsBySource(claimSource, 24) >= CLAIM_SUCCESS_PER_SOURCE_DAY) {
    return c.json(
      {
        error: 'claim_rate_limited',
        message:
          `Too many keys were raised from this network today (at most ${CLAIM_SUCCESS_PER_SOURCE_DAY} per day, ` +
          'the same cap POST /v1/keys/generate applies to key creation). Existing keys keep working; ' +
          `this one stays at ${ANONYMOUS_MONTHLY_LIMIT} a month and can be claimed tomorrow.`,
      },
      429,
    );
  }

  // La promotion et sa ligne de journal dans la MÊME transaction (voir
  // claimKey) : une promotion qui ne se journalise pas est invisible au plafond
  // par réseau. Idempotente par son WHERE sur le palier anonyme.
  // Rendre PUIS promouvoir, dans une seule transaction : une clé coupée pour
  // rafale revient d'abord telle qu'elle était (restoreBurstRevocation), et la
  // promotion la fait monter ensuite. Si l'une des deux échoue, rien n'est écrit.
  const promoted = getStatsDB().transaction((): boolean => {
    if (repair && !restoreBurstRevocation(keyHash)) return false;
    return claimKey(keyHash, 'email_code', { email, ipHash: claimSource });
  })();
  if (!promoted) {
    return c.json(
      {
        error: 'already_claimed',
        message:
          'This key is already past the anonymous tier - nothing to claim. ' +
          'Check GET /v1/keys/usage for its current allowance.',
      },
      409,
    );
  }
  const after = getKeyTier(keyHash);
  return c.json(
    {
      claimed: true,
      key_prefix: tierRow.key_prefix,
      tier: after?.tier ?? 'claimed',
      claim_method: 'email_code',
      monthly_limit: FREE_TIER_MONTHLY_LIMIT,
      // 'monthly' et non 'lifetime' : le rail de l'adresse EFFACE no_recredit.
      // Une boîte prouvée est le signe de vie que ce drapeau existe pour
      // exiger, et sans l'effacement la clé vaudrait 200 à vie pendant qu'on
      // lui annonce 200 par mois. Les rails payants, eux, le POSENT.
      basis: 'monthly',
      previous_monthly_limit: ANONYMOUS_MONTHLY_LIMIT,
      claimed_at: after?.claimed_at ?? null,
      // Vrai quand la clé avait été coupée pour rafale : elle est de nouveau
      // active, et c'est la phrase que le 402 lui promettait.
      restored: repair !== null,
      message: repair
        ? `This key is active again and now allows ${FREE_TIER_MONTHLY_LIMIT} requests a month, out of reach of the burst sweep. Same key, nothing to replace.`
        : `This key now allows ${FREE_TIER_MONTHLY_LIMIT} requests a month. Same key, nothing to replace.`,
    },
    200,
  );
});

apiKeys.post('/v1/admin/keys', async (c) => {
  if (!authorizeAdmin(c)) {
    return c.json({ error: 'unauthorized' }, 401);
  }

  let body: { email?: unknown; monthly_limit?: unknown; issued_by_us?: unknown };
  try {
    body = await c.req.json<{ email?: unknown; monthly_limit?: unknown; issued_by_us?: unknown }>();
  } catch {
    return c.json({ error: 'invalid_json' }, 400);
  }

  const email = body.email;
  if (!email || typeof email !== 'string' || !email.includes('@')) {
    return c.json({ error: 'invalid_email' }, 400);
  }

  const monthlyLimit = typeof body.monthly_limit === 'number' ? body.monthly_limit : undefined;
  // Optional, and false unless the caller says otherwise: a key minted here is
  // usually one WE hand over (a pilot, a demo, a key for someone who asked by
  // mail), but this endpoint is also how a key gets created on a customer's
  // behalf during a support exchange. Only the operator knows which, so it is
  // declared rather than inferred from the route.
  const issuedByUs = body.issued_by_us === true;
  // 'admin' plutôt que `undefined` : une clé frappée à la main est une porte
  // comme une autre, et une origine vide la rendrait indiscernable des clés
  // muettes que ce chantier existe pour ne plus produire.
  const result = generateApiKey(email.trim().toLowerCase(), monthlyLimit, 'admin', issuedByUs);
  if (!result) {
    return c.json({ error: 'rate_limited' }, 429);
  }

  return c.json(
    {
      api_key: result.api_key,
      key_prefix: result.key_prefix,
      email: email.trim().toLowerCase(),
      monthly_limit: monthlyLimit ?? FREE_TIER_MONTHLY_LIMIT,
      issued_by_us: issuedByUs,
    },
    201,
  );
});

apiKeys.post('/v1/admin/keys/import', async (c) => {
  if (!authorizeAdmin(c)) {
    return c.json({ error: 'unauthorized' }, 401);
  }

  let body: { api_key?: unknown; email?: unknown; monthly_limit?: unknown };
  try {
    body = await c.req.json<{ api_key?: unknown; email?: unknown; monthly_limit?: unknown }>();
  } catch {
    return c.json({ error: 'invalid_json' }, 400);
  }

  const apiKey = body.api_key;
  const email = body.email;
  // The exact shape the generator mints, not just the prefix: the key is
  // stored as a single SHA-256, which is only sound for a 256-bit random
  // secret. A hand-typed `ifk_test` would sit in the table as a hash anyone
  // could reverse from a dictionary.
  if (typeof apiKey !== 'string' || !API_KEY_SHAPE.test(apiKey)) {
    return c.json(
      {
        error: 'invalid_key',
        message: 'api_key must be ifk_ followed by 64 lowercase hexadecimal characters',
      },
      400,
    );
  }
  if (!email || typeof email !== 'string' || !email.includes('@')) {
    return c.json({ error: 'invalid_email' }, 400);
  }

  const keyHash = createHash('sha256').update(apiKey).digest('hex');
  const keyPrefix = apiKey.slice(0, 12);
  const monthlyLimit = typeof body.monthly_limit === 'number' ? body.monthly_limit : null;

  const db = getStatsDB();
  const existing = db.prepare('SELECT id FROM api_keys WHERE key_hash = ?').get(keyHash);
  if (existing) {
    return c.json({ error: 'key_exists', key_prefix: keyPrefix }, 409);
  }

  db.prepare(
    'INSERT INTO api_keys (key_hash, key_prefix, email, email_norm, monthly_limit, source) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(
    keyHash,
    keyPrefix,
    email.trim().toLowerCase(),
    normalizeEmail(email.trim().toLowerCase()),
    monthlyLimit,
    'admin',
  );

  return c.json(
    {
      imported: true,
      key_prefix: keyPrefix,
      email: email.trim().toLowerCase(),
      monthly_limit: monthlyLimit ?? FREE_TIER_MONTHLY_LIMIT,
    },
    201,
  );
});

/**
 * Regroup a set of keys under one synthetic contact address.
 *
 * The CRM builds one dossier per address, so relabeling N abuse keys to a
 * single cohort contact collapses N fake "customers" into one named row —
 * without deleting anything: usage history, quotas and key hashes stay
 * untouched, only the display identity changes.
 *
 * Conventions for the cohort address:
 *  - use an UNROUTABLE TLD (e.g. cohort-name@cohorte.invalid) so no automated
 *    mail can ever target the cohort (quota-notice refuses those outright);
 *  - 'cohorte.invalid' is also on the lifecycle radar's internal list, so a
 *    regrouped key can never resurface as a commercial lead.
 *
 * Reversibility: the response returns the previous (key_prefix, email) pairs.
 * The caller stores that mapping BEFORE relying on the new labels.
 */
apiKeys.post('/v1/admin/keys/relabel', async (c) => {
  if (!authorizeAdmin(c)) {
    return c.json({ error: 'unauthorized' }, 401);
  }

  const body = (await c.req.json().catch(() => null)) as {
    key_prefixes?: unknown;
    email?: unknown;
    no_recredit?: unknown;
  } | null;
  const prefixes = Array.isArray(body?.key_prefixes)
    ? body.key_prefixes.filter((p): p is string => typeof p === 'string' && p.length > 0)
    : [];
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  // Optional and tri-state: absent leaves the flag untouched (a relabel must
  // not silently change quota behaviour), true opts the keys out of the monthly
  // reset, false puts them back on it — which is what makes this reversible.
  const noRecredit = typeof body?.no_recredit === 'boolean' ? body.no_recredit : null;

  if (prefixes.length === 0 || prefixes.length > 200) {
    return c.json({ error: 'key_prefixes must be a non-empty array (max 200)' }, 400);
  }
  if (!email.includes('@')) {
    return c.json({ error: 'email must contain @' }, 400);
  }

  const db = getStatsDB();
  // no_recredit travels in `previous` too: restoring the mapping restores the
  // quota behaviour along with the address, so the whole call stays undoable.
  const read = db.prepare(
    'SELECT key_prefix, email, no_recredit FROM api_keys WHERE key_prefix = ?',
  );
  const write = db.prepare('UPDATE api_keys SET email = ? WHERE key_prefix = ?');
  const writeFlag = db.prepare('UPDATE api_keys SET no_recredit = ? WHERE key_prefix = ?');

  const previous: Array<{ key_prefix: string; email: string; no_recredit: number }> = [];
  const notFound: string[] = [];
  for (const prefix of prefixes) {
    const rows = read.all(prefix) as Array<{
      key_prefix: string;
      email: string;
      no_recredit: number | null;
    }>;
    if (rows.length === 0) {
      notFound.push(prefix);
      continue;
    }
    previous.push(...rows.map((r) => ({ ...r, no_recredit: r.no_recredit ?? 0 })));
    write.run(email, prefix);
    // Les adresses ajoutées aux alertes avaient été confirmées pour l'ANCIENNE
    // adresse de la clé : elles ne la suivent pas.
    removeAllRecipientsOfPrefix(prefix);
    if (noRecredit !== null) writeFlag.run(noRecredit ? 1 : 0, prefix);
  }
  // The company profile follows the address, so that none stays behind under
  // an address no key carries any more (see carryCompanyProfile).
  for (const old of new Set(previous.map((p) => p.email))) carryCompanyProfile(old, email);

  return c.json({
    relabeled: previous.length,
    email,
    no_recredit: noRecredit,
    not_found: notFound,
    previous,
  });
});

apiKeys.get('/v1/admin/keys', (c) => {
  if (!authorizeAdmin(c)) {
    return c.json({ error: 'unauthorized' }, 401);
  }

  const db = getStatsDB();
  const now = new Date();
  const month = now.toISOString().slice(0, 7);
  // Previous calendar month (UTC, year-boundary safe) for the usage trend.
  const prevMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1))
    .toISOString()
    .slice(0, 7);
  // Rich per-customer payload for the CRM tab. credits_total/credits_remaining
  // and `paid` are what actually separate a paying customer (Stripe/x402 credit
  // pack) from a free key — the previous SELECT exposed neither, so the two were
  // indistinguishable. used_all_time / last_active_month / used_prev power the
  // activation, recency and trend indicators. All read-only.
  //
  // TWO LEDGERS, AND ONLY ONE WAS READ
  //
  // api_usage is the MONTHLY ledger. A credit key used to take the other branch
  // in the middleware — decrementCredits — which touched credits_remaining and
  // nothing else. So every prepaid customer read as `used_all_time: 0`, and the
  // dashboard showed a customer who had just spent thousands of units as one who
  // had never called.
  //
  // 🚨 UPDATED: the credits branch now ALSO writes api_usage, as an observation
  // counter with no ceiling attached (see recordMonthlyObservation). That fixes
  // the per-MONTH blindness this read-side patch could never reach — a lifetime
  // figure cannot say what a customer consumed in July.
  //
  // Which makes the old sum a DOUBLE COUNT: `t.total` now carries the very units
  // `credits_total - credits_remaining` already measures. Hence the CASE. The
  // credits delta stays the source for a credit key rather than the api_usage
  // sum, because it is complete: it covers the months that predate the
  // observation counter, which api_usage will never hold.
  //
  // AND `source`, WHICH NOBODY COULD READ
  //
  // The attribution column has existed since the 06/08/2026 campaign: db.ts adds
  // it, the key-generation route writes it from the `?src=` the signup dialog
  // forwards. It was never in this SELECT, so no surface could read it, and the
  // only question the whole campaign existed to answer — which surface produces
  // the arrivals — had no instrument, for twenty-four days, while the data
  // accumulated in the table. An instrument that is built and never wired up
  // reads exactly like one that was never built: silence.
  const rows = db
    .prepare(
      // k.tier, k.claimed_at et k.claim_method traversent tels quels vers le
      // JSON par le `...r` plus bas. Trois lecteurs en ont besoin : le radar de
      // cycle de vie (qui pousse sur Telegram et ne doit PAS voir les clés
      // anonymes), le CRM du site (qui n'en fait aucun contact) et la lecture
      // « cette clé a-t-elle prouvé une boîte ».
      `SELECT k.key_hash, k.key_prefix, k.email, k.monthly_limit, k.active, k.created_at,
            k.tier, k.claimed_at, k.claim_method,
            k.credits_total, k.credits_remaining, k.amount_paid_minor, k.amount_paid_currency, k.issued_by_us, k.source,
            -- Lus pour la formule (le champ plan, plus bas) et retirés avant la réponse :
            -- l'identifiant Stripe ne sort jamais de l'API.
            k.stripe_subscription_id, k.subscription_ended_at,
            -- « Payée » : frappée par une session Stripe, ou une lignée qui a un
            -- achat inscrit au registre (lot B1). Une clé gratuite rechargée par
            -- carte ne porte aucune session : sans le registre, elle se lisait
            -- gratuite au CRM alors qu'elle venait de payer. Un abonnement posé
            -- sur une clé existante (issue attached, lot B2) aussi : sans lui,
            -- une clé Pro rattachée se lisait « free » à 10 000 par mois.
            CASE WHEN k.stripe_session_id IS NOT NULL
                   OR EXISTS (SELECT 1 FROM key_purchases kp
                               WHERE kp.lineage_hash = COALESCE(k.lineage_hash, k.key_hash)
                                 AND (kp.outcome IN ${SALE_OUTCOMES_SQL}
                                      OR (kp.kind = 'subscription' AND kp.outcome = 'attached')))
                 THEN 1 ELSE 0 END AS paid,
            COALESCE(u.count, 0) AS used,
            COALESCE(p.count, 0) AS used_prev,
            -- Le delta des crédits seulement pour une clé SANS allocation propre
            -- (née d'un achat) ; une clé mixte (lot B1) consomme aussi son
            -- allocation, que seul le registre mensuel voit en entier.
            CASE WHEN k.credits_remaining IS NOT NULL
                  AND COALESCE(k.monthly_limit,
                               CASE WHEN k.tier = 'paid' THEN 0 ELSE ${FREE_TIER_MONTHLY_LIMIT} END) <= 0
                 THEN MAX(COALESCE(k.credits_total, 0) - COALESCE(k.credits_remaining, 0), 0)
                 ELSE COALESCE(t.total, 0)
            END AS used_all_time,
            MAX(COALESCE(k.credits_total, 0) - COALESCE(k.credits_remaining, 0), 0) AS credits_used,
            lam.last_active_month AS last_active_month,
            COALESCE(es.mail_count, 0) AS mail_count,
            COALESCE(es.received, 0) AS mail_received,
            es.last_date AS mail_last_date,
            es.last_subject AS mail_last_subject
     FROM api_keys k
     LEFT JOIN api_usage u ON u.key_hash = k.key_hash AND u.month = ?
     LEFT JOIN api_usage p ON p.key_hash = k.key_hash AND p.month = ?
     LEFT JOIN (SELECT key_hash, SUM(count) AS total FROM api_usage GROUP BY key_hash) t
            ON t.key_hash = k.key_hash
     LEFT JOIN (SELECT key_hash, MAX(month) AS last_active_month FROM api_usage GROUP BY key_hash) lam
            ON lam.key_hash = k.key_hash
     LEFT JOIN email_summaries es ON es.email = k.email
     ORDER BY k.created_at DESC`,
    )
    .all(month, prevMonth) as Array<Record<string, unknown> & { key_hash: string }>;

  // Per-customer monthly usage series (last 6 months) → CRM sparkline.
  const months: string[] = [];
  for (let i = 5; i >= 0; i--) {
    months.push(
      new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1)).toISOString().slice(0, 7),
    );
  }
  const usage = db
    .prepare('SELECT key_hash, month, count FROM api_usage WHERE month >= ?')
    .all(months[0]) as Array<{ key_hash: string; month: string; count: number }>;
  const byHash = new Map<string, Map<string, number>>();
  for (const u of usage) {
    let m = byHash.get(u.key_hash);
    if (!m) {
      m = new Map();
      byHash.set(u.key_hash, m);
    }
    m.set(u.month, u.count);
  }

  // Same blind spot as used_all_time, one level down: a credit key writes no
  // api_usage row, so its sparkline was a flat zero and last_active_month was
  // null — the CRM read an active customer as dormant.
  //
  // request_log carries key_prefix on every authenticated call and covers both
  // payment modes, so it fills the gap for keys api_usage never saw. It counts
  // CALLS where api_usage counts billed units, and the two differ on batch (one
  // call can bill a hundred). That is why it only fills in where the quota
  // ledger is silent, rather than replacing it: mixing the units inside a single
  // series would make two customers incomparable without saying so.
  const callRows = db
    .prepare(
      `SELECT key_prefix, substr(created_at, 1, 7) AS month, COUNT(*) AS calls
         FROM request_log
        WHERE key_prefix IS NOT NULL AND created_at >= ?
        GROUP BY 1, 2`,
    )
    .all(`${months[0]}-01`) as Array<{ key_prefix: string; month: string; calls: number }>;
  const byPrefix = new Map<string, Map<string, number>>();
  for (const r of callRows) {
    let m = byPrefix.get(r.key_prefix);
    if (!m) {
      m = new Map();
      byPrefix.set(r.key_prefix, m);
    }
    m.set(r.month, r.calls);
  }

  // Une clé d'abonnement ancrée se mesure sur sa période de facturation, pas sur le
  // mois civil : `quota_used` est ce que le radar compare au plafond (lot 2).
  const periodUsed = anchoredPeriodUsage(db, now);
  const keys = rows.map((r) => {
    const quota = byHash.get(r.key_hash);
    const calls = byPrefix.get(String(r.key_prefix));
    // The fallback is decided per MONTH, not per key. Since the credits branch
    // began writing an observation row, a prepaid customer active before that
    // change has quota rows for the recent months and none for the older ones —
    // a per-key choice would draw those older months as flat zeros and read as a
    // customer who had stopped.
    const series = months.map((mo) => quota?.get(mo) ?? calls?.get(mo) ?? 0);
    const fromQuota = months.some((mo) => quota?.get(mo) !== undefined);
    const fromCalls = months.some(
      (mo) => quota?.get(mo) === undefined && calls?.get(mo) !== undefined,
    );
    const out: Record<string, unknown> = {
      ...r,
      ...(periodUsed.has(r.key_hash) ? { quota_used: periodUsed.get(r.key_hash) } : {}),
      series,
      // Says which ledger the series came from, so a reader never has to guess
      // whether a number is billed units or HTTP calls — the two differ on
      // batch, where one call bills a hundred. 'mixed' is what the per-month
      // fallback can now produce, and naming it is the whole point: mixing the
      // units silently is what would make two customers incomparable.
      series_unit: fromQuota && fromCalls ? 'mixed' : fromCalls ? 'calls' : 'units',
    };
    // Only when the quota ledger has nothing to say, so a monthly key keeps its
    // own answer.
    if (!r.last_active_month && calls?.size) {
      out.last_active_month = [...calls.keys()].sort().pop();
    }
    // La formule ACTUELLE de la clé (27.11.2026), lue par la même fonction que
    // la page du compte. `paid` dit « a payé un jour » et reste à 1 quand
    // l'abonnement est terminé, alors que l'allocation est revenue à son niveau
    // d'avant : le relevé quotidien lisait donc un abonné Pro comme « quota
    // gratuit » (aucun pack), puis, corrigé sur `paid`, aurait lu un ancien
    // abonné comme « abonnement ». `plan` dit ce que la clé a aujourd'hui.
    out.plan = planOf({
      monthly_limit: r.monthly_limit as number | null,
      tier: r.tier as KeyTier,
      credits_remaining: r.credits_remaining as number | null,
      stripe_subscription_id: r.stripe_subscription_id as string | null,
      subscription_ended_at: r.subscription_ended_at as string | null,
    });
    delete out.key_hash; // internal join key, never exposed
    delete out.stripe_subscription_id; // Stripe identifier, read for `plan` only
    delete out.subscription_ended_at;
    return out;
  });
  return c.json({ month, prev_month: prevMonth, months, keys });
});

interface EmailSummaryInput {
  email?: unknown;
  mail_count?: unknown;
  received?: unknown;
  sent?: unknown;
  last_date?: unknown;
  last_subject?: unknown;
  last_snippet?: unknown;
}

/**
 * Ingest per-customer email-exchange summaries synced from the tabornio mail DB
 * (separate VPS). Body: { summaries: [{ email, mail_count, received, sent,
 * last_date, last_subject, last_snippet }] }. Upserts by email; the CRM reads
 * them back via the LEFT JOIN in GET /v1/admin/keys.
 */
apiKeys.post('/v1/admin/email-summary', async (c) => {
  if (!authorizeAdmin(c)) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  let body: { summaries?: unknown };
  try {
    body = await c.req.json<{ summaries?: unknown }>();
  } catch {
    return c.json({ error: 'invalid_json', message: 'Request body must be valid JSON' }, 400);
  }
  if (!Array.isArray(body.summaries)) {
    return c.json({ error: 'invalid_body', message: 'Expected { summaries: [...] }' }, 400);
  }

  const db = getStatsDB();
  const upsert = db.prepare(
    `INSERT INTO email_summaries (email, mail_count, received, sent, last_date, last_subject, last_snippet, updated_at)
     VALUES (@email, @mail_count, @received, @sent, @last_date, @last_subject, @last_snippet, datetime('now'))
     ON CONFLICT(email) DO UPDATE SET
       mail_count = excluded.mail_count, received = excluded.received, sent = excluded.sent,
       last_date = excluded.last_date, last_subject = excluded.last_subject,
       last_snippet = excluded.last_snippet, updated_at = datetime('now')`,
  );
  const str = (v: unknown): string | null =>
    typeof v === 'string' && v.length ? v.slice(0, 500) : null;
  const num = (v: unknown): number => (Number.isFinite(Number(v)) ? Number(v) : 0);

  // Safety net: a caller that forgot the alias table still lands the row on
  // the canonical address (the VPS sync merges alias rows BEFORE posting; this
  // catches any other path so an alias can never split a customer in two).
  const aliasMap = loadAliasMap();
  const tx = db.transaction((rows: EmailSummaryInput[]) => {
    let n = 0;
    for (const r of rows) {
      if (!r || typeof r.email !== 'string' || !r.email.includes('@')) continue;
      upsert.run({
        email: toCanonical(r.email, aliasMap),
        mail_count: num(r.mail_count),
        received: num(r.received),
        sent: num(r.sent),
        last_date: str(r.last_date),
        last_subject: str(r.last_subject),
        last_snippet: str(r.last_snippet),
      });
      n++;
    }
    return n;
  });
  const upserted = tx(body.summaries as EmailSummaryInput[]);
  return c.json({ upserted });
});

interface EmailMessageInput {
  id?: unknown;
  customer_email?: unknown;
  direction?: unknown;
  msg_date?: unknown;
  subject?: unknown;
  snippet?: unknown;
  snippet_fr?: unknown;
  /** L'objet traduit en français, pour la lecture seulement (voir db.ts). */
  subject_fr?: unknown;
  lang?: unknown;
  body?: unknown;
  counterparty?: unknown;
  /**
   * Who pressed send, for an outbound row. See ORIGINS below for the closed
   * vocabulary, and the column's comment in db.ts for why it is nullable.
   *
   * Unlike no_reply_needed beside it, this one IS part of the input: the
   * marker cannot be computed here, because "the agent sent this without a
   * click" is knowledge only the caller holds.
   */
  origin?: unknown;
}

/**
 * The two origins a caller may declare. Anything else — an unknown word, a
 * typo, a value from a future the dashboard does not draw yet — reads as
 * "not declared" and stores NULL, which the upsert then treats as "keeps
 * whatever is there".
 *
 * A closed list rather than free TEXT, unlike `category` on the institutional
 * contacts: this column is drawn as a badge on every sent line of the journal,
 * so an unforeseen value would render as an unlabelled pill with nothing on
 * screen to say where it came from. There is no operator here to file a value
 * the vocabulary did not foresee — the writers are this codebase and the sync
 * scripts.
 */
const ORIGINS = new Set(['claude', 'dashboard']);

/** The declared origin, or null when nothing usable was declared. */
function readOrigin(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  // Trimmed and folded before the test: a stray 'Claude' from a hand-written
  // marking POST would otherwise fall to null, COALESCE would preserve the old
  // value, and the request would report success having changed nothing — the
  // silent no-op on the very operation this column exists for.
  const s = v.trim().toLowerCase();
  return ORIGINS.has(s) ? s : null;
}

/**
 * Ingest full per-customer email messages (one row per message) synced from the
 * tabornio mail DB + Sent folders. Upserts by stable id. Powers the CRM
 * conversation cockpit (GET /v1/admin/email-messages).
 */
/**
 * One message, one row, whatever id its writer computed.
 *
 * Two writers record the same outbound mail: the sender at the moment it
 * leaves (the dashboard's recordSent, or the agent's send script) and the IMAP
 * sync fifteen minutes later, from the copy in Sent. Both derive the id as
 * md5(address|out|minute|subject), and the scheme is what keeps them from
 * doubling each other — as long as they hash the same bytes. Measured on
 * 2026-09-07 with eight letters sent by the agent: seven came back twice.
 * Two reasons, both about the subject. The SMTP library folds a subject past
 * 78 characters across two header lines, and the sync reads the folded value
 * back with its "\r\n " inside, so the md5 differs; and a send that lands
 * a few seconds before the minute boundary is stamped one minute later by
 * the writer that records it after the relay answers. The one subject short
 * enough not to fold was the one that matched.
 *
 * Rather than teaching every writer the same normalisation (the sync lives on
 * the VPS, outside this repository), the store reconciles here: an incoming
 * row whose address, direction, minute (give or take one) and whitespace-
 * collapsed subject already exist under another id is written onto THAT id.
 * Drafts are excluded — they are keyed by address alone and rewritten in
 * place by design.
 */
function sameMessageId(
  db: ReturnType<typeof getStatsDB>,
  email: string,
  direction: string,
  msgDate: unknown,
  subject: unknown,
  incomingId: string,
): string | null {
  if (direction === 'draft' || typeof msgDate !== 'string') return null;
  // Une ligne désignée par un id que nous tenons déjà se met à jour elle-même.
  // La réconciliation ci-dessous sert aux ids NOUVEAUX d'un second écrivain ; elle
  // ne doit jamais détourner la mise à jour d'une ligne existante vers sa jumelle.
  // Vécu le 24.09.2026 : des lettres enregistrées deux fois avant cette
  // réconciliation, le robot de traduction posait la traduction de la copie A…
  // sur la copie B, et retraduisait A tous les quarts d'heure, pour rien.
  if (db.prepare('SELECT 1 FROM email_messages WHERE id = ?').get(incomingId)) return incomingId;
  const at = new Date(
    msgDate.length === 16 ? `${msgDate}:00Z` : msgDate.endsWith('Z') ? msgDate : `${msgDate}Z`,
  );
  if (Number.isNaN(at.getTime())) return null;
  const minute = (d: Date): string => d.toISOString().slice(0, 16);
  const lower = minute(new Date(at.getTime() - 60_000));
  const upper = minute(new Date(at.getTime() + 120_000));
  const norm = normaliseSubject(subject).toLowerCase();
  const rows = db
    .prepare(
      'SELECT id, subject FROM email_messages WHERE customer_email = ? AND direction = ? AND msg_date >= ? AND msg_date < ?',
    )
    .all(email, direction, lower, upper) as Array<{ id: string; subject: string | null }>;
  const twin = rows.find((r) => normaliseSubject(r.subject).toLowerCase() === norm);
  return twin?.id ?? null;
}

/**
 * Folding whitespace collapsed to one space, clipped where the sync clips.
 * Stored this way too, so a folded subject never shows its line break.
 */
function normaliseSubject(subject: unknown): string {
  return typeof subject === 'string' ? subject.replace(/\s+/g, ' ').trim().slice(0, 200) : '';
}

/**
 * What the SITE key may write here (audit C10, section 5, 11/11/2026).
 *
 * This route is also how an automated send gets scheduled: a draft carrying the
 * agent's origin ('claude') is sent at its time by a job on the server, from the
 * real mailbox. The dashboard never declares that origin (its composer writes
 * 'dashboard' on a sent mail, nothing on a draft), and it never rewrites the
 * history: it records a mail it just sent under a fresh id, and saves its draft
 * over the one draft row of a contact. So, for the site key only:
 *  - a message declaring the agent's origin is refused (403);
 *  - a message landing on an EXISTING row is refused unless both are drafts:
 *    received and sent mail cannot be rewritten, and a draft cannot be turned
 *    into a sent mail.
 * Saving over a draft the agent scheduled stays possible, because that is the
 * operator correcting it from the CRM before it leaves; it keeps its schedule
 * (the upsert keeps the stored origin), and it now alerts, since a leaked site
 * key could otherwise put its own words in a mail the server sends by itself.
 * Every other key, the full secret and the script families, is unchanged.
 */
class SiteMessageRefusal extends Error {
  constructor(
    readonly reason: 'origin_not_allowed' | 'rewrite_not_allowed',
    message: string,
  ) {
    super(message);
  }
}

apiKeys.post('/v1/admin/email-messages', async (c) => {
  if (!authorizeAdmin(c)) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  let body: { messages?: unknown };
  try {
    body = await c.req.json<{ messages?: unknown }>();
  } catch {
    return c.json({ error: 'invalid_json', message: 'Request body must be valid JSON' }, 400);
  }
  if (!Array.isArray(body.messages)) {
    return c.json({ error: 'invalid_body', message: 'Expected { messages: [...] }' }, 400);
  }

  const db = getStatsDB();
  const clip = (v: unknown, n: number): string | null =>
    typeof v === 'string' && v.length ? v.slice(0, n) : null;
  const upsert = db.prepare(
    `INSERT INTO email_messages (id, customer_email, direction, msg_date, subject, snippet, snippet_fr, subject_fr, lang, body, counterparty, no_reply_needed, origin)
     VALUES (@id, @customer_email, @direction, @msg_date, @subject, @snippet, @snippet_fr, @subject_fr, @lang, @body, @counterparty, @no_reply_needed, @origin)
     -- 🚨 no_reply_needed is deliberately ABSENT from the update list below, so
     -- an omitted column keeps its stored value. Ids are stable md5s and the
     -- whole mailbox is re-ingested every night: assigning it here would erase
     -- every hand-placed mark on the next sync, and a sender rule added today
     -- would retroactively bury months of already-answered threads. Placed at
     -- insert, never touched again. COALESCE is no help — 0 is not NULL.
     ON CONFLICT(id) DO UPDATE SET
       customer_email = excluded.customer_email, direction = excluded.direction,
       msg_date = excluded.msg_date, subject = excluded.subject,
       snippet = excluded.snippet,
       -- Preserve an existing FR translation / detected language when a later
       -- re-sync of the same message carries none (translations are set out-of-band
       -- by translate-messages.py; a raw re-sync must not wipe them).
       snippet_fr = COALESCE(excluded.snippet_fr, snippet_fr),
       subject_fr = COALESCE(excluded.subject_fr, subject_fr),
       lang = COALESCE(excluded.lang, lang),
       -- Same shape as the two above, for a different pair of writers. The
       -- nightly re-ingestion reads the mailbox and cannot know that a mail was
       -- written by the agent rather than by hand, so it sends no origin and
       -- must not erase one; a second POST that DOES know can still place the
       -- mark on rows already stored, which is how mail sent before this column
       -- existed gets labelled. COALESCE buys both, and it can here because
       -- "not declared" is NULL rather than a value (see db.ts).
       origin = COALESCE(excluded.origin, origin),
       body = excluded.body, counterparty = excluded.counterparty`,
  );
  // An outgoing message to a prospect's contact_email means it HAS been
  // contacted — flip the stale preparation status so the API reflects reality
  // (the UI already derives contacted/replied from the thread, but scripts and
  // GET /v1/admin/prospects read the raw status). Message ids are stable
  // (md5 of email|dir|date|subject), so re-syncs retroactively backfill this.
  const markContacted = db.prepare(
    `UPDATE prospects SET status = 'contacte', updated_at = datetime('now')
     WHERE lower(contact_email) = ? AND status IN ('a_mailer', 'a_enrichir')`,
  );
  const aliasMap = loadAliasMap();
  // The "always, for this correspondent" rule, read once for the whole batch
  // like the alias map beside it. Whole addresses, lowercased on both sides;
  // see the table's comment in db.ts for why a fragment is out of the question.
  const noReplySenders = loadNoReplySenders();
  const bySite = adminKeyOf(c) === 'SITE_ADMIN_TOKEN';
  const storedRow = db.prepare('SELECT direction, origin FROM email_messages WHERE id = ?');
  let scheduledRewrites = 0;
  const tx = db.transaction((rows: EmailMessageInput[]) => {
    let n = 0;
    for (const r of rows) {
      if (
        !r ||
        typeof r.id !== 'string' ||
        typeof r.customer_email !== 'string' ||
        !r.customer_email.includes('@')
      )
        continue;
      // Alias-resolved so a second address can never split a thread in two.
      const email = toCanonical(r.customer_email, aliasMap);
      // 'draft' = a CRM-native draft awaiting review in the dashboard. It lives
      // in the same table so the thread UI can show it in place, but it must
      // never count as real correspondence (no prospect status flip below).
      const direction = r.direction === 'out' ? 'out' : r.direction === 'draft' ? 'draft' : 'in';
      // Only an INBOUND message can be "nothing to answer": our own mail never
      // put the ball in our court, and a draft is not correspondence at all.
      //
      // Matched on BOTH the address as sent and its canonical form: the operator
      // clicks the rule on the address he sees, and an alias registered later
      // would otherwise make the rule silently stop firing — the failure mode
      // nobody would ever report, because its symptom is mail reappearing.
      // no_reply_needed is NOT part of EmailMessageInput on purpose: it is
      // computed here, so no ingester can mark a message by asking.
      const raw = r.customer_email.trim().toLowerCase();
      // `counterparty` is the address the message actually CAME FROM, and it is
      // the one the operator sets a rule on — an acknowledgement arrives from
      // no-reply@authority while the thread is filed under the desk we write
      // to, so the two differ in precisely the case this rule exists for.
      // Comparing only the thread key made the intended case never fire while
      // the dangerous one (an ordinary human correspondent) always did; the
      // 30/08/2026 review reproduced both halves. The thread key stays in the
      // comparison for a direct correspondent, where the two are the same
      // string. `direction === 'in'` is load-bearing here, not tidiness: the
      // CRM writes OUR OWN sending mailbox into counterparty on outbound rows,
      // and without the guard a rule could match our own address.
      const from = normalizeSenderAddress(String(r.counterparty ?? ''));
      const noReply =
        direction === 'in' &&
        (noReplySenders.has(email) ||
          noReplySenders.has(raw) ||
          (from !== '' && noReplySenders.has(from)))
          ? 1
          : 0;
      // See sameMessageId: a second writer's id for a row we already hold
      // lands on the row, not beside it.
      const ownId = r.id.slice(0, 200);
      const id = sameMessageId(db, email, direction, r.msg_date, r.subject, ownId) ?? ownId;
      if (bySite) {
        if (readOrigin(r.origin) === 'claude') {
          throw new SiteMessageRefusal(
            'origin_not_allowed',
            'The dashboard key cannot schedule an automated send.',
          );
        }
        const stored = storedRow.get(id) as
          { direction: string; origin: string | null } | undefined;
        if (stored && (stored.direction !== 'draft' || direction !== 'draft')) {
          throw new SiteMessageRefusal(
            'rewrite_not_allowed',
            'The dashboard key cannot rewrite a recorded message.',
          );
        }
        if (stored?.origin === 'claude') scheduledRewrites += 1;
      }
      upsert.run({
        id,
        customer_email: email,
        direction,
        msg_date: clip(r.msg_date, 40),
        subject: normaliseSubject(r.subject) || null,
        snippet: clip(r.snippet, 300),
        snippet_fr: clip(r.snippet_fr, 8000),
        subject_fr: normaliseSubject(r.subject_fr) || null,
        lang: clip(r.lang, 8),
        // 50 000, aligned with the send route and the draft store (dashboard
        // audit 2026-09-01, TABS-10): the 8 000 clip here silently amputated the
        // longest mails after the frontend limit had already been lifted.
        body: clip(r.body, 50_000),
        counterparty: clip(r.counterparty, 255),
        no_reply_needed: noReply,
        origin: readOrigin(r.origin),
      });
      if (direction === 'out') markContacted.run(email);
      n++;
    }
    return n;
  });
  let upserted: number;
  try {
    upserted = tx(body.messages as EmailMessageInput[]);
  } catch (err) {
    // The whole batch is rolled back: nothing of a refused call is written.
    if (err instanceof SiteMessageRefusal) {
      return c.json({ error: 'forbidden', reason: err.reason, message: err.message }, 403);
    }
    throw err;
  }
  if (scheduledRewrites > 0) {
    adminEventAlert(
      'admin:scheduled-draft-rewritten',
      `✉️ IBANforge — brouillon programmé pour un envoi automatique réécrit par la clé du ` +
        `tableau de bord (POST /v1/admin/email-messages). Il partira avec le nouveau texte. ` +
        `Si ce n’est pas vous depuis le CRM : changer SITE_ADMIN_TOKEN et relire le brouillon.`,
    );
  }
  return c.json({ upserted });
});

/**
 * The whole mailbox, or a lighter cut of it.
 *
 * Two OPTIONAL query parameters, added 2026-09-01 for the dashboard audit
 * findings TABS-12 and TABS-03. Both default to the answer this endpoint has
 * always given, because the CRM pages and this API ship from two platforms:
 * between the two pushes, an older caller must keep receiving exactly what it
 * received before.
 *
 *  - `fields=summary` drops `body`. Bodies are the bulk of this payload by a
 *    wide margin, and every list view re-downloads all of them to render the
 *    snippets it already has. The open thread asks again without the parameter.
 *  - `since=YYYY-MM-DD` keeps the rows dated on or after that day. Compared as
 *    text on purpose: msg_date is free-form TEXT, so a row we cannot place in
 *    time simply falls out, which is what every reader of this column already
 *    does with it. Anything that is not a plain ISO day is ignored rather than
 *    guessed at, so a malformed parameter widens to the full list instead of
 *    silently emptying it.
 */
apiKeys.get('/v1/admin/email-messages', (c) => {
  if (!authorizeAdmin(c)) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  const db = getStatsDB();
  const summaryOnly = c.req.query('fields') === 'summary';
  const sinceRaw = c.req.query('since') ?? '';
  const since = /^\d{4}-\d{2}-\d{2}$/.test(sinceRaw) ? sinceRaw : null;
  // `origin` is served by BOTH cuts. It is one short word, so it costs the
  // summary nothing, and the journal that reads it is precisely a list view:
  // dropping it from the light cut would make the caller with the least reason
  // to download bodies the only one unable to say who sent a mail.
  const columns = summaryOnly
    ? `id, customer_email, direction, msg_date, subject, snippet, snippet_fr, subject_fr, lang, counterparty, no_reply_needed, origin`
    : `id, customer_email, direction, msg_date, subject, snippet, snippet_fr, subject_fr, lang, body, counterparty, no_reply_needed, origin`;
  const rows = since
    ? db
        .prepare(`SELECT ${columns} FROM email_messages WHERE msg_date >= ? ORDER BY msg_date ASC`)
        .all(since)
    : db.prepare(`SELECT ${columns} FROM email_messages ORDER BY msg_date ASC`).all();
  return c.json({ messages: rows });
});

/**
 * Delete a CRM draft — and ONLY a draft. Sent/received history is immutable
 * through this endpoint by design: the WHERE clause refuses anything whose
 * direction isn't 'draft'. Used by the dashboard when a draft is sent (the
 * instant recordSent 'out' row replaces it) or discarded.
 */
apiKeys.post('/v1/admin/email-messages/delete', async (c) => {
  if (!authorizeAdmin(c)) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  let body: { id?: unknown };
  try {
    body = await c.req.json<{ id?: unknown }>();
  } catch {
    return c.json({ error: 'invalid_json', message: 'Request body must be valid JSON' }, 400);
  }
  if (typeof body.id !== 'string' || !body.id) {
    return c.json({ error: 'invalid_body', message: 'Expected { id: "…" }' }, 400);
  }
  const db = getStatsDB();
  const res = db
    .prepare(`DELETE FROM email_messages WHERE id = ? AND direction = 'draft'`)
    .run(body.id);
  return c.json({ deleted: res.changes });
});

/**
 * « Rien à répondre » — mark ONE inbound message as needing no answer.
 *
 * The mark lives on the message rather than on the contact, and that is the
 * whole point: a thread leaves « À répondre » while its last datable inbound
 * carries the mark, and comes back by itself the day a new unmarked inbound
 * arrives. Nothing to expire, nothing to reopen, and it works for contacts who
 * have no prospect row at all — self-service customers, institutional
 * correspondence — which the prospect `outcome` values could never reach.
 *
 * Only direction = 'in' can be marked, the same way /delete only accepts a
 * draft: our own outbound never put the ball in our court, and a draft is not
 * correspondence. An unknown id, an outbound or a draft answers
 * { updated: 0 } with a 200 — the operation is idempotent, and refusing it
 * loudly would only teach the UI to treat a no-op as a failure.
 *
 * Body: { id, value }. Re-clicking with value:false takes the mark back, which
 * is how a misplaced one is undone.
 */
apiKeys.post('/v1/admin/email-messages/no-reply', async (c) => {
  if (!authorizeAdmin(c)) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  let body: { id?: unknown; value?: unknown };
  try {
    body = await c.req.json<{ id?: unknown; value?: unknown }>();
  } catch {
    return c.json({ error: 'invalid_json', message: 'Request body must be valid JSON' }, 400);
  }
  if (typeof body.id !== 'string' || !body.id) {
    return c.json(
      { error: 'invalid_body', message: 'Expected { id: "…", value: true|false }' },
      400,
    );
  }
  // Strictly boolean, never coerced: a body whose `value` arrived as the string
  // "false" or as undefined would otherwise quietly UNMARK a message the
  // operator meant to mark, and a silent wrong write is the one outcome this
  // endpoint has no way to show him.
  if (typeof body.value !== 'boolean') {
    return c.json({ error: 'invalid_body', message: 'value must be a boolean' }, 400);
  }
  const db = getStatsDB();
  const res = db
    .prepare(`UPDATE email_messages SET no_reply_needed = ? WHERE id = ? AND direction = 'in'`)
    .run(body.value ? 1 : 0, body.id);
  return c.json({ updated: res.changes });
});

/**
 * The standing version of the same judgement: every FUTURE inbound message
 * from this address arrives already marked (applied by
 * POST /v1/admin/email-messages at insert time).
 *
 * Never set as a side effect of marking one message — the UI must ask a second
 * time. A rule posted silently would bury an authority's next mail, and the
 * only way to notice would be that nothing ever arrived.
 *
 * Removing an address stops the stamping and deliberately leaves already-marked
 * messages alone: each of those was a judgement about a message that was
 * true when it was made, and rewriting history here would resurrect threads
 * that were legitimately settled.
 */
apiKeys.get('/v1/admin/no-reply-senders', (c) => {
  if (!authorizeAdmin(c)) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  return c.json({ senders: listNoReplySenders() });
});

apiKeys.post('/v1/admin/no-reply-senders', async (c) => {
  if (!authorizeAdmin(c)) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  let body: { address?: unknown; value?: unknown };
  try {
    body = await c.req.json<{ address?: unknown; value?: unknown }>();
  } catch {
    return c.json({ error: 'invalid_json', message: 'Request body must be valid JSON' }, 400);
  }
  // A whole address or nothing: an entry without '@' could only be a fragment,
  // and a fragment is precisely what must never enter this table.
  const address = typeof body.address === 'string' ? normalizeSenderAddress(body.address) : '';
  if (!address.includes('@')) {
    return c.json(
      { error: 'invalid_body', message: 'Expected { address: "…@…", value: true|false }' },
      400,
    );
  }
  if (typeof body.value !== 'boolean') {
    return c.json({ error: 'invalid_body', message: 'value must be a boolean' }, 400);
  }
  // Setting a rule is refused on any address a person could write from; see
  // isRuleEligibleSender for the case that closed this door. Removing one is
  // always allowed — an address that slipped in before this guard, or one whose
  // shape we read wrong, must never be un-removable.
  if (body.value && !isRuleEligibleSender(address)) {
    return c.json(
      {
        error: 'sender_not_eligible',
        message:
          'A standing rule marks mail nobody has read yet, so it is only accepted on addresses that are never a person (no-reply@, notifications@, mailer-daemon@ and the like). Mark this correspondent message by message instead.',
      },
      422,
    );
  }
  setNoReplySender(address, body.value);
  return c.json({ address, value: body.value });
});

/**
 * Per-customer API activity for the CRM: which endpoints each key calls + the
 * per-day activity over the last 30 days. Keyed by key_prefix. Populated
 * forward-only since request_log.key_prefix was added (historical rows NULL).
 */
apiKeys.get('/v1/admin/client-activity', (c) => {
  if (!authorizeAdmin(c)) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  const db = getStatsDB();
  const endpoints = db
    .prepare(
      `SELECT key_prefix, path, COUNT(*) AS count
       FROM request_log
       WHERE key_prefix IS NOT NULL AND status < 400
       GROUP BY key_prefix, path
       ORDER BY key_prefix, count DESC`,
    )
    .all() as Array<{ key_prefix: string; path: string; count: number }>;
  const days = db
    .prepare(
      `SELECT key_prefix, date(created_at) AS day, COUNT(*) AS count
       FROM request_log
       WHERE key_prefix IS NOT NULL AND created_at >= date('now', '-30 days')
       GROUP BY key_prefix, day
       ORDER BY key_prefix, day`,
    )
    .all() as Array<{ key_prefix: string; day: string; count: number }>;

  type Activity = {
    endpoints: Array<{ path: string; count: number }>;
    days: Array<{ day: string; count: number }>;
  };
  const byKey: Record<string, Activity> = {};
  const ensure = (k: string): Activity => (byKey[k] ??= { endpoints: [], days: [] });
  for (const e of endpoints) ensure(e.key_prefix).endpoints.push({ path: e.path, count: e.count });
  for (const d of days) ensure(d.key_prefix).days.push({ day: d.day, count: d.count });
  return c.json({ by_key: byKey });
});

/**
 * Raise the monthly limit of one key — the missing gesture behind the CRM's
 * "blocked" banner. Bounded on purpose (never unlimited: this is a relief
 * valve, not a tap), journaled in `events`, effective on the customer's very
 * next request because validateApiKey re-reads monthly_limit each call.
 *
 * The ceiling moved from 20 000 to 1 000 000 on 2026-09-07. The lower bound
 * was sized for a free key that had hit its 200: relief, not a plan. It also
 * capped the ONLY gesture that can set an allowance above what a subscription
 * mints — the vendor licence is minted at OEM_MONTHLY_LIMIT (50 000), and a
 * vendor embedding the API validates hundreds of thousands of lines a month.
 * Serving that customer meant a deploy with a hand-edited constant, which is
 * why the roadmap carried "lift the 50 000 ceiling before approaching the L
 * and XL segments" for weeks. A million a month is the largest allowance the
 * per-call price list contemplates; above it the conversation is a contract,
 * not a field. Still admin-only, still journaled, still never unlimited.
 */
export const RAISE_LIMIT_MAX = 1_000_000;
export const RAISE_LIMIT_MIN = 100;

/**
 * What the SITE key may do here (audit C10, section 5, 11/11/2026): raise a free
 * key, up to 20 000 a month, and nothing else. 20 000 is the largest step the
 * CRM's control offers (frontend/components/crm/raise-limit-control.tsx), and the
 * control only ever offers a value above the current one. A leaked site key
 * could otherwise hand anyone a million calls a month, or cut a paying
 * customer down to 100. The full admin secret keeps the whole range, lowering
 * included. Every successful raise also alerts (src/lib/admin-alerts.ts).
 */
export const SITE_RAISE_LIMIT_MAX = 20_000;

apiKeys.post('/v1/admin/keys/raise-limit', async (c) => {
  if (!authorizeAdmin(c)) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  let body: { key_prefix?: unknown; monthly_limit?: unknown };
  try {
    body = await c.req.json<{ key_prefix?: unknown; monthly_limit?: unknown }>();
  } catch {
    return c.json({ error: 'invalid_json' }, 400);
  }
  const keyPrefix = typeof body.key_prefix === 'string' ? body.key_prefix.trim() : '';
  const limit = typeof body.monthly_limit === 'number' ? Math.floor(body.monthly_limit) : NaN;
  if (!/^ifk_[a-f0-9]{8}$/.test(keyPrefix)) {
    return c.json({ error: 'invalid_input', message: 'key_prefix attendu (ifk_xxxxxxxx)' }, 400);
  }
  const bySite = adminKeyOf(c) === 'SITE_ADMIN_TOKEN';
  const max = bySite ? SITE_RAISE_LIMIT_MAX : RAISE_LIMIT_MAX;
  if (!Number.isFinite(limit) || limit < RAISE_LIMIT_MIN || limit > max) {
    return c.json(
      {
        error: 'invalid_input',
        message: `monthly_limit borné à [${RAISE_LIMIT_MIN}, ${max}]${bySite ? ' depuis le tableau de bord' : ''}`,
      },
      400,
    );
  }
  const db = getStatsDB();
  const before = db
    .prepare('SELECT monthly_limit, email FROM api_keys WHERE key_prefix = ?')
    .get(keyPrefix) as { monthly_limit: number | null; email: string } | undefined;
  if (!before) return c.json({ error: 'not_found' }, 404);
  if (bySite && limit <= (before.monthly_limit ?? FREE_TIER_MONTHLY_LIMIT)) {
    return c.json(
      {
        error: 'invalid_input',
        message: `le tableau de bord ne fait que relever un plafond (actuel : ${before.monthly_limit ?? FREE_TIER_MONTHLY_LIMIT}/mois)`,
      },
      400,
    );
  }
  db.prepare('UPDATE api_keys SET monthly_limit = ? WHERE key_prefix = ?').run(limit, keyPrefix);
  db.prepare(`INSERT INTO events (kind, label) VALUES ('manual', ?)`).run(
    `quota relevé via CRM : ${keyPrefix} ${before.monthly_limit ?? FREE_TIER_MONTHLY_LIMIT} → ${limit}/mois`,
  );
  console.log(
    `[admin] raise-limit ${keyPrefix}: ${before.monthly_limit ?? FREE_TIER_MONTHLY_LIMIT} -> ${limit}`,
  );
  return c.json({
    key_prefix: keyPrefix,
    previous_limit: before.monthly_limit ?? FREE_TIER_MONTHLY_LIMIT,
    monthly_limit: limit,
  });
});

/**
 * Hour-by-hour activity of ONE customer over the last 24 h, all their keys
 * combined — the finest scale of the Clients activity chart. Buckets are UTC
 * (SQLite stores UTC); the client renders them in local time. Fetched lazily
 * when the operator picks the 24 h scale, so it stays out of the page load.
 */
apiKeys.get('/v1/admin/client-hours', (c) => {
  if (!authorizeAdmin(c)) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  const email = (c.req.query('email') ?? '').trim().toLowerCase();
  if (!email) return c.json({ error: 'invalid_input', message: 'email requis' }, 400);
  const now = new Date();
  const start = new Date(now.getTime() - 86_400_000).toISOString();
  c.header('Cache-Control', 'private, no-store');
  const rows = getStatsDB()
    .prepare(
      `SELECT strftime('%Y-%m-%dT%H:00', r.created_at) AS hour,
              COUNT(*) AS count,
              SUM(CASE WHEN r.status >= 400 THEN 1 ELSE 0 END) AS bad
       FROM request_log r
       WHERE julianday(r.created_at) >= julianday(?) AND julianday(r.created_at) <= julianday(?)
         AND r.key_prefix IN (SELECT key_prefix FROM api_keys WHERE LOWER(email) = ?)
       GROUP BY strftime('%Y-%m-%dT%H:00', r.created_at)
       ORDER BY hour`,
    )
    .all(start, now.toISOString(), email) as Array<{ hour: string; count: number; bad: number }>;
  return c.json({
    email,
    hours: rows,
    timezone: 'UTC',
    generated_at: now.toISOString(),
    window_start: start,
  });
});

/**
 * Everything the Clients tab needs about each customer's API use, in one call:
 * volume and verdict mix, endpoints, countries checked, latency they actually
 * experience, the shape of their day, their stack, and how many machines call.
 *
 * Separate from /v1/admin/client-activity, which stays as-is: that one feeds the
 * sparkline on the Contacts page and is fetched on every render of it.
 */
apiKeys.get('/v1/admin/client-profiles', async (c) => {
  if (!authorizeAdmin(c)) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  c.header('Cache-Control', 'private, no-store');
  const daysParam = parseInt(c.req.query('days') ?? '90', 10);
  const days = Number.isNaN(daysParam) ? 90 : Math.max(1, Math.min(365, daysParam));
  const now = new Date();
  const db = getStatsDB();
  // Monthly consumption per key, so the panel can show the trend rather than
  // only the current month. api_usage is keyed by hash; the CRM knows prefixes.
  const usage = db
    .prepare(
      `SELECT k.key_prefix, u.month, u.count
       FROM api_usage u JOIN api_keys k ON k.key_hash = u.key_hash
       ORDER BY k.key_prefix, u.month`,
    )
    .all() as Array<{ key_prefix: string; month: string; count: number }>;
  const monthsByKey: Record<string, Array<{ month: string; count: number }>> = {};
  for (const r of usage)
    (monthsByKey[r.key_prefix] ??= []).push({ month: r.month, count: r.count });
  // Which keys we have already warned about their quota, so the panel does not
  // suggest sending a notice twice. Des mois seulement : l'avertissement des
  // packs partage cette table sous une clé `credits-` (voir
  // maybeSendCreditsWarning), et le CRM affiche chaque valeur d'ici comme
  // « avertie à 80 % en <mois> ».
  const warned = db
    .prepare(
      `SELECT k.key_prefix, q.month FROM quota_notices q JOIN api_keys k ON k.key_hash = q.key_hash
       WHERE q.month NOT LIKE ?`,
    )
    .all(`${CREDITS_NOTICE_LOCK_PREFIX}%`) as Array<{ key_prefix: string; month: string }>;
  const warnedByKey: Record<string, string[]> = {};
  for (const r of warned) (warnedByKey[r.key_prefix] ??= []).push(r.month);
  // Lot 2 : l'alerte des 80 % d'une période ANCRÉE (clé d'abonnement) est sur la
  // table des seuils, étiquetée du jour de Zurich où la période a commencé.
  for (const r of db
    .prepare(
      `SELECT k.key_prefix, q.period FROM quota_threshold_notices q JOIN api_keys k ON k.key_hash = q.key_hash
       WHERE q.threshold = 80 AND q.period GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'`,
    )
    .all() as Array<{ key_prefix: string; period: string }>) {
    (warnedByKey[r.key_prefix] ??= []).push(r.period);
  }

  return c.json({
    ...clientProfileWindow(days, now),
    profiles: await readStats('getClientProfiles', days, now),
    months_by_key: monthsByKey,
    quota_warned_by_key: warnedByKey,
  });
});

/**
 * The activation picture the dashboard's Clients view reads: everything
 * aggregated per EMAIL (a buyer's pack lives on a separate key whose monthly
 * counter stays at zero — any per-key reading shows a paying customer as
 * unused). Two periods only: the dashboard's own selector offers 30 and 90.
 */
apiKeys.get('/v1/admin/activation', async (c) => {
  if (!authorizeAdmin(c)) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  const daysParam = parseInt(c.req.query('days') ?? '30', 10);
  const days = daysParam === 90 ? 90 : 30;
  return c.json(await readStats('getActivation', days));
});

/**
 * Manual chart annotation — "rotation du secret", "campagne annuaire",
 * "mention presse". One line on the dashboard charts is what turns a traffic
 * move from a mystery into a caption.
 */
apiKeys.post('/v1/admin/events', async (c) => {
  if (!authorizeAdmin(c)) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  let body: { label?: unknown };
  try {
    body = await c.req.json<{ label?: unknown }>();
  } catch {
    return c.json({ error: 'invalid_json' }, 400);
  }
  const label = typeof body.label === 'string' ? body.label.trim() : '';
  if (!label) {
    return c.json({ error: 'label_required', message: 'A non-empty label is required.' }, 400);
  }
  recordEvent('manual', label);
  return c.json({ recorded: true }, 201);
});

/**
 * The listing watch. A VPS probe walks the directories daily and posts what it
 * saw; the overview reads it back. Getting listed is a one-off effort, staying
 * listed is nobody's job, and a purge is silent.
 */
apiKeys.get('/v1/admin/visibility', (c) => {
  if (!authorizeAdmin(c)) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  return c.json({ surfaces: getVisibility() });
});

apiKeys.post('/v1/admin/visibility', async (c) => {
  if (!authorizeAdmin(c)) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  let body: { checks?: unknown };
  try {
    body = await c.req.json<{ checks?: unknown }>();
  } catch {
    return c.json({ error: 'invalid_json' }, 400);
  }
  if (!Array.isArray(body.checks) || body.checks.length === 0) {
    return c.json(
      { error: 'invalid_body', message: 'Expected { checks: [{surface, state}] }' },
      400,
    );
  }
  let saved = 0;
  for (const raw of body.checks) {
    const c2 = raw as { surface?: unknown; state?: unknown; detail?: unknown; url?: unknown };
    if (typeof c2.surface !== 'string' || !isVisibilityState(c2.state)) continue;
    recordVisibility({
      surface: c2.surface,
      state: c2.state,
      detail: typeof c2.detail === 'string' ? c2.detail : null,
      url: typeof c2.url === 'string' ? c2.url : null,
    });
    saved += 1;
  }
  return c.json({ saved }, 201);
});

// ──────────────────────────────────────────────────────────────────────────────
// Mail the CRM cannot attach to anyone.
//
// The sync fetches threads for known addresses only, so a customer answering
// from an address other than the one his key is registered under disappears.
// These routes carry the set-aside messages to a place they will be seen; the
// attaching itself stays a human decision.
// ──────────────────────────────────────────────────────────────────────────────
apiKeys.get('/v1/admin/orphan-mail', (c) => {
  if (!authorizeAdmin(c)) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  const includeResolved = c.req.query('all') === '1';
  // `limit` (03/09/2026): the sync asks for every row it already sent, so it
  // translates only the new ones; the dashboard keeps the default.
  const rawLimit = Number(c.req.query('limit') ?? '');
  const limit =
    Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(Math.floor(rawLimit), 5000) : 40;
  return c.json({ orphans: getOrphans(includeResolved, limit), pending: countPendingOrphans() });
});

apiKeys.post('/v1/admin/orphan-mail', async (c) => {
  if (!authorizeAdmin(c)) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  let body: { messages?: unknown };
  try {
    body = await c.req.json<{ messages?: unknown }>();
  } catch {
    return c.json({ error: 'invalid_json' }, 400);
  }
  if (!Array.isArray(body.messages)) {
    return c.json(
      { error: 'invalid_body', message: 'Expected { messages: [{id, sender, msg_date, kind}] }' },
      400,
    );
  }
  let saved = 0;
  for (const raw of body.messages) {
    const m = raw as Record<string, unknown>;
    // Skipped rather than rejected: one malformed row in a nightly batch must
    // not cost the whole run, and the sync has no way to retry a 400.
    if (typeof m.id !== 'string' || typeof m.sender !== 'string') continue;
    if (typeof m.msg_date !== 'string' || !isOrphanKind(m.kind)) continue;
    recordOrphan({
      id: m.id,
      sender: m.sender,
      subject: typeof m.subject === 'string' ? m.subject : null,
      snippet: typeof m.snippet === 'string' ? m.snippet : null,
      msg_date: m.msg_date,
      kind: m.kind,
      body: typeof m.body === 'string' && m.body.trim() ? m.body : null,
      body_fr: typeof m.body_fr === 'string' && m.body_fr.trim() ? m.body_fr : null,
    });
    saved += 1;
  }
  return c.json({ saved, pending: countPendingOrphans() }, 201);
});

/**
 * Address aliases (lot B2): the "attach this mail to that customer" gesture.
 * The list is read by the VPS sync at each run to widen its known-address net
 * and merge alias threads into the canonical customer.
 */
apiKeys.get('/v1/admin/email-aliases', (c) => {
  if (!authorizeAdmin(c)) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  return c.json({ aliases: listAliases() });
});

apiKeys.post('/v1/admin/email-aliases', async (c) => {
  if (!authorizeAdmin(c)) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  let body: { alias?: unknown; canonical?: unknown };
  try {
    body = await c.req.json<{ alias?: unknown; canonical?: unknown }>();
  } catch {
    return c.json({ error: 'invalid_json' }, 400);
  }
  if (typeof body.alias !== 'string' || typeof body.canonical !== 'string') {
    return c.json({ error: 'invalid_body', message: 'Expected { alias, canonical }' }, 400);
  }
  const res = addAlias(body.alias, body.canonical);
  if (!res.ok) return c.json({ error: 'invalid_alias', message: res.reason }, 400);
  return c.json({ aliases: listAliases() });
});

/**
 * Undo an alias. Body: { alias }.
 *
 * The alias list had no way back, and the cost of a wrong entry was hidden:
 * the nightly re-ingest re-files the WHOLE mailbox through the alias map, so a
 * wrong « ils ne font qu'un » silently pulled months of a directory's build
 * notices into a prospect's thread — nobody reports that, its symptom is a
 * thread that looks talkative. Removing the alias gives the alias address its
 * inbound rows back (see removeAlias); an unknown alias answers 404, like
 * institutional-contacts/delete below.
 */
apiKeys.post('/v1/admin/email-aliases/delete', async (c) => {
  if (!authorizeAdmin(c)) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  let body: { alias?: unknown };
  try {
    body = await c.req.json<{ alias?: unknown }>();
  } catch {
    return c.json({ error: 'invalid_json' }, 400);
  }
  const alias = typeof body?.alias === 'string' ? body.alias.trim().toLowerCase() : '';
  if (!alias.includes('@')) {
    return c.json({ error: 'invalid_body', message: 'Expected { alias: "…@…" }' }, 400);
  }
  const res = removeAlias(alias);
  if (!res.ok) return c.json({ error: 'not_found', message: res.reason }, 404);
  return c.json({ deleted: 1, refiled: res.refiled, aliases: listAliases() });
});

/**
 * Institutional correspondents: the authorities, central banks, payment
 * networks and suppliers we write to for reuse permissions and regulatory
 * questions.
 *
 * They are neither customers nor prospects, so nothing in the CRM knew their
 * addresses, and their answers fell into orphan mail waiting for a human to
 * recognise the sender. This registry ends that: like the alias list two blocks
 * up, it is read by the VPS sync at each run to widen its net of known
 * addresses — same role, other population.
 *
 * Write-side only. The threads stay in email_messages, attached by lowercase
 * address, which is why the registry keys on the lowercase address too.
 */
apiKeys.get('/v1/admin/institutional-contacts', (c) => {
  if (!authorizeAdmin(c)) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  return c.json({ contacts: listInstitutionalContacts() });
});

apiKeys.post('/v1/admin/institutional-contacts', async (c) => {
  if (!authorizeAdmin(c)) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  let body: unknown;
  try {
    body = await c.req.json<unknown>();
  } catch {
    return c.json({ error: 'invalid_json' }, 400);
  }
  // `null` and `[]` are valid JSON: reading a field off them throws, and the
  // caller would get a 500 where the contract promises a 400.
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return c.json(
      {
        error: 'invalid_input',
        message: 'Corps attendu : un contact { email, org, category, ... }',
      },
      400,
    );
  }
  const res = upsertInstitutionalContact(body as InstitutionalContactInput);
  if (!res.ok) return c.json({ error: 'invalid_input', message: res.reason }, 400);
  return c.json({ contacts: listInstitutionalContacts() });
});

apiKeys.post('/v1/admin/institutional-contacts/delete', async (c) => {
  if (!authorizeAdmin(c)) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  let body: { email?: unknown };
  try {
    body = await c.req.json<{ email?: unknown }>();
  } catch {
    return c.json({ error: 'invalid_json' }, 400);
  }
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!email) return c.json({ error: 'invalid_input', message: 'email requis' }, 400);
  // Absence is the 404 above, so `deleted` can only ever be 1 here. It is kept
  // as a count to read like /v1/admin/email-messages/delete.
  if (!deleteInstitutionalContact(email)) return c.json({ error: 'not_found' }, 404);
  return c.json({ deleted: 1, contacts: listInstitutionalContacts() });
});

apiKeys.post('/v1/admin/orphan-mail/resolve', async (c) => {
  if (!authorizeAdmin(c)) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  let body: { id?: unknown; attached_to?: unknown };
  try {
    body = await c.req.json<{ id?: unknown; attached_to?: unknown }>();
  } catch {
    return c.json({ error: 'invalid_json' }, 400);
  }
  if (typeof body.id !== 'string') {
    return c.json({ error: 'invalid_body', message: 'Expected { id, attached_to? }' }, 400);
  }
  const ok = resolveOrphan(body.id, typeof body.attached_to === 'string' ? body.attached_to : null);
  if (!ok) return c.json({ error: 'not_found' }, 404);
  return c.json({ resolved: body.id, pending: countPendingOrphans() });
});

/**
 * Undo a resolution: the orphan waits again, its recorded attachment cleared.
 *
 * Dismissing and attaching were one-way. The dashboard now offers the way
 * back in the breath after the gesture and from the list of rows already
 * dealt with, and both land here. An id that is not resolved answers 404 —
 * whether unknown or still waiting, there is nothing to withdraw.
 */
apiKeys.post('/v1/admin/orphan-mail/reopen', async (c) => {
  if (!authorizeAdmin(c)) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  let body: { id?: unknown };
  try {
    body = await c.req.json<{ id?: unknown }>();
  } catch {
    return c.json({ error: 'invalid_json' }, 400);
  }
  if (typeof body?.id !== 'string' || !body.id) {
    return c.json({ error: 'invalid_body', message: 'Expected { id }' }, 400);
  }
  if (!reopenOrphan(body.id)) return c.json({ error: 'not_found' }, 404);
  return c.json({ reopened: body.id, pending: countPendingOrphans() });
});

/**
 * The French gist of one orphan, written by the dashboard after the VPS writer
 * answered. Idempotent: a second write for the same id is a no-op that still
 * answers 200, so a retried request never overwrites a gist already read.
 */
apiKeys.post('/v1/admin/orphan-mail/gist', async (c) => {
  if (!authorizeAdmin(c)) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  let body: { id?: unknown; gist_fr?: unknown };
  try {
    body = await c.req.json<{ id?: unknown; gist_fr?: unknown }>();
  } catch {
    return c.json({ error: 'invalid_json' }, 400);
  }
  const gist = (typeof body.gist_fr === 'string' ? stripEmDashes(body.gist_fr.trim()) : null) ?? '';
  if (typeof body.id !== 'string' || !gist || gist.length > 1200) {
    return c.json(
      { error: 'invalid_body', message: 'Expected { id, gist_fr } (1 to 1200 chars)' },
      400,
    );
  }
  const exists = getOrphans(true, 100000).some((o) => o.id === body.id);
  if (!exists) return c.json({ error: 'not_found' }, 404);
  const written = setOrphanGist(body.id, gist);
  return c.json({ id: body.id, written });
});

/**
 * The French translation of the full text, same contract and same
 * idempotency as the gist: first write wins, a retry answers 200 unchanged.
 * Longer ceiling: a translation is the size of the mail, not of a summary.
 */
apiKeys.post('/v1/admin/orphan-mail/translation', async (c) => {
  if (!authorizeAdmin(c)) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  let body: { id?: unknown; body_fr?: unknown };
  try {
    body = await c.req.json<{ id?: unknown; body_fr?: unknown }>();
  } catch {
    return c.json({ error: 'invalid_json' }, 400);
  }
  const text = (typeof body.body_fr === 'string' ? stripEmDashes(body.body_fr.trim()) : null) ?? '';
  if (typeof body.id !== 'string' || !text || text.length > 12000) {
    return c.json(
      { error: 'invalid_body', message: 'Expected { id, body_fr } (1 to 12000 chars)' },
      400,
    );
  }
  const exists = getOrphans(true, 100000).some((o) => o.id === body.id);
  if (!exists) return c.json({ error: 'not_found' }, 404);
  const written = setOrphanTranslation(body.id, text);
  return c.json({ id: body.id, written });
});

/**
 * The Monday digest's raw material: every WoW delta pre-computed in tested
 * TS (lib/weekly-facts.ts). The VPS writer copies these numbers verbatim
 * into French prose — one admin secret on the VPS covers the whole flow.
 */
apiKeys.get('/v1/admin/weekly-facts', (c) => {
  if (!authorizeAdmin(c)) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  return c.json(getWeeklyFacts());
});

/**
 * Digest storage. POST upserts by ISO week so the cron can re-run safely;
 * GET feeds the dashboard card, newest week first.
 */
apiKeys.post('/v1/admin/digest', async (c) => {
  if (!authorizeAdmin(c)) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  let body: { week?: unknown; body_fr?: unknown; facts_json?: unknown };
  try {
    body = await c.req.json<{ week?: unknown; body_fr?: unknown; facts_json?: unknown }>();
  } catch {
    return c.json({ error: 'invalid_json' }, 400);
  }
  const week = typeof body.week === 'string' ? body.week.trim() : '';
  const bodyFr = typeof body.body_fr === 'string' ? body.body_fr.trim() : '';
  if (!/^\d{4}-W\d{2}$/.test(week)) {
    return c.json({ error: 'invalid_week', message: 'week must look like 2026-W32' }, 400);
  }
  if (!bodyFr) {
    return c.json({ error: 'body_required', message: 'body_fr must be non-empty' }, 400);
  }
  const factsJson =
    typeof body.facts_json === 'string' ? body.facts_json : JSON.stringify(body.facts_json ?? null);
  saveWeeklyDigest(week, bodyFr, factsJson);
  return c.json({ saved: true, week }, 201);
});

/**
 * Cached French thread summaries ("où on en est"), one per counterpart
 * address. `key` fingerprints the thread state the summary was written
 * against; a mismatch is a miss, so the frontend regenerates exactly when a
 * message has arrived or left and never on a timer.
 */
apiKeys.get('/v1/admin/thread-summary', (c) => {
  if (!authorizeAdmin(c)) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  const email = (c.req.query('email') ?? '').trim().toLowerCase();
  const key = (c.req.query('key') ?? '').trim();
  if (!email || !key) {
    return c.json({ error: 'invalid_query', message: 'email and key are required' }, 400);
  }
  const row = getStatsDB()
    .prepare('SELECT thread_key, summary_fr, created_at FROM thread_summaries WHERE email = ?')
    .get(email) as { thread_key: string; summary_fr: string; created_at: string } | undefined;
  return c.json({ summary: row && row.thread_key === key ? row : null });
});

apiKeys.post('/v1/admin/thread-summary', async (c) => {
  if (!authorizeAdmin(c)) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  let body: { email?: unknown; thread_key?: unknown; summary_fr?: unknown };
  try {
    body = await c.req.json<{ email?: unknown; thread_key?: unknown; summary_fr?: unknown }>();
  } catch {
    return c.json({ error: 'invalid_json' }, 400);
  }
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const key = typeof body.thread_key === 'string' ? body.thread_key.trim() : '';
  const summary = typeof body.summary_fr === 'string' ? body.summary_fr.trim() : '';
  if (!email || !key || !summary) {
    return c.json(
      { error: 'invalid_body', message: 'email, thread_key and summary_fr are required' },
      400,
    );
  }
  getStatsDB()
    .prepare(
      `INSERT INTO thread_summaries (email, thread_key, summary_fr) VALUES (?, ?, ?)
       ON CONFLICT(email) DO UPDATE SET thread_key = excluded.thread_key, summary_fr = excluded.summary_fr, created_at = datetime('now')`,
    )
    .run(email, key, summary.slice(0, 2000));
  return c.json({ saved: true }, 201);
});

/**
 * The operator's working memory, one dated note at a time. Read back into
 * every AI draft brief: what the operator knows, the writer knows.
 */
apiKeys.get('/v1/admin/contact-notes', (c) => {
  if (!authorizeAdmin(c)) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  const email = (c.req.query('email') ?? '').trim().toLowerCase();
  if (!email) return c.json({ error: 'invalid_query', message: 'email is required' }, 400);
  const notes = getStatsDB()
    .prepare(
      'SELECT id, note, created_at FROM contact_notes WHERE email = ? ORDER BY id DESC LIMIT 50',
    )
    .all(email);
  return c.json({ notes });
});

apiKeys.post('/v1/admin/contact-notes', async (c) => {
  if (!authorizeAdmin(c)) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  let body: { email?: unknown; note?: unknown };
  try {
    body = await c.req.json<{ email?: unknown; note?: unknown }>();
  } catch {
    return c.json({ error: 'invalid_json' }, 400);
  }
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const note = typeof body.note === 'string' ? body.note.trim() : '';
  if (!email || !note) {
    return c.json(
      { error: 'invalid_body', message: 'email and a non-empty note are required' },
      400,
    );
  }
  const r = getStatsDB()
    .prepare('INSERT INTO contact_notes (email, note) VALUES (?, ?)')
    .run(email, note.slice(0, 1000));
  return c.json({ saved: true, id: Number(r.lastInsertRowid) }, 201);
});

apiKeys.delete('/v1/admin/contact-notes', (c) => {
  if (!authorizeAdmin(c)) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  const id = parseInt(c.req.query('id') ?? '', 10);
  if (Number.isNaN(id)) return c.json({ error: 'invalid_query', message: 'id is required' }, 400);
  const r = getStatsDB().prepare('DELETE FROM contact_notes WHERE id = ?').run(id);
  return c.json({ deleted: r.changes });
});

apiKeys.get('/v1/admin/digest', (c) => {
  if (!authorizeAdmin(c)) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  const limitParam = parseInt(c.req.query('limit') ?? '8', 10);
  const limit = Number.isNaN(limitParam) ? 8 : limitParam;
  return c.json({ digests: getWeeklyDigests(limit) });
});

/**
 * The other half of the audience: everyone who calls without a key. Crawlers,
 * MCP registries, x402 probes, agent directories and the odd human with curl.
 * Keyed by user agent, which is what survives an IP_HASH_SECRET rotation.
 */
apiKeys.get('/v1/admin/bot-profiles', async (c) => {
  if (!authorizeAdmin(c)) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  const daysParam = parseInt(c.req.query('days') ?? '90', 10);
  const days = Number.isNaN(daysParam) ? 90 : Math.max(1, Math.min(365, daysParam));
  const minParam = parseInt(c.req.query('min') ?? '5', 10);
  const min = Number.isNaN(minParam) ? 5 : Math.max(1, Math.min(1000, minParam));
  return c.json({
    period_days: days,
    min_requests: min,
    bots: await readStats('getBotProfiles', days, min),
  });
});

/**
 * Delivery check for a Stripe purchase. Without `?reveal=1` it is READ-ONLY: it
 * only SELECTs (never nulls raw_key_one_time_view), so calling it does not affect
 * the customer's success-page retrieval. `raw_key_still_available: true` means
 * the buyer never opened the success page → they may be stuck without their key.
 *
 * `?reveal=1` also returns the raw key (admin only) for a manual backfill, and
 * since 11/11/2026 (audit SEC-01#5, lot C10) it CONSUMES the one-time view, in
 * the same synchronous step that reads it: a key handed over by hand is a key
 * delivered, and the success page then answers 404 like after any retrieval. A
 * reveal used to leave the plaintext in the table, readable again by anyone
 * holding the admin secret, and still served to whoever held the session id.
 * Same response fields as before; after a reveal, `raw_key_still_available`
 * says what is now true: nothing is left to retrieve.
 */
apiKeys.get('/v1/admin/stripe/delivery/:session_id', (c) => {
  if (!authorizeAdmin(c)) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  const sessionId = c.req.param('session_id');
  const reveal = c.req.query('reveal') === '1';
  const db = getStatsDB();
  type DeliveryRow = {
    key_prefix: string;
    email: string;
    credits_total: number | null;
    credits_remaining: number | null;
    raw_key_one_time_view: string | null;
  };
  // Read, and for a reveal null the view, in ONE transaction: no retrieval by the
  // success page can slip between the two, and a second reveal finds nothing.
  const { row, revealed } = db.transaction((): { row?: DeliveryRow; revealed: string | null } => {
    const found = db
      .prepare(
        'SELECT key_prefix, email, credits_total, credits_remaining, raw_key_one_time_view FROM api_keys WHERE stripe_session_id = ?',
      )
      .get(sessionId) as DeliveryRow | undefined;
    if (!found || !reveal || found.raw_key_one_time_view === null) {
      return { row: found, revealed: null };
    }
    db.prepare(
      'UPDATE api_keys SET raw_key_one_time_view = NULL WHERE stripe_session_id = ? AND raw_key_one_time_view IS NOT NULL',
    ).run(sessionId);
    return { row: found, revealed: found.raw_key_one_time_view };
  })();
  if (!row) {
    return c.json({ found: false, session_id: sessionId });
  }
  const stillAvailable = row.raw_key_one_time_view !== null && revealed === null;
  return c.json({
    found: true,
    key_prefix: row.key_prefix,
    email: row.email,
    credits_total: row.credits_total,
    credits_remaining: row.credits_remaining,
    delivered_via_success_page: row.raw_key_one_time_view === null,
    raw_key_still_available: stillAvailable,
    ...(revealed !== null ? { raw_key: revealed } : {}),
  });
});

/**
 * Fire a test Telegram purchase alert — verifies the deployed notify wiring
 * (token/chat env + Telegram reachability) without needing a real Stripe event.
 *
 * `?key_prefix=ifk_xxxxxxxx` (10/11/2026) dresses the test as that key's alert:
 * the "Client" line and the record link are then the real ones, which is the
 * only way to see them before the next payment. Anything else falls back to
 * the placeholder prefix, whose link opens no record.
 */
apiKeys.post('/v1/admin/test-notify', async (c) => {
  if (!authorizeAdmin(c)) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  const wanted = c.req.query('key_prefix') ?? '';
  const keyPrefix = /^ifk_[a-f0-9]{8}$/.test(wanted) ? wanted : 'ifk_test0000';
  const clientLabel = ownerLabelForKeyPrefix(keyPrefix);
  const sent = await notifyPurchaseTelegram({
    amountUsd: 0,
    bundle: 'TEST',
    credits: 0,
    keyPrefix,
    clientLabel,
  });
  return c.json({ sent, key_prefix: keyPrefix, client_named: clientLabel !== null });
});

/**
 * The only domain a test mail may go to (audit SEC-01#5, lot C10, 11/11/2026).
 *
 * The test mail leaves from the product's own mailbox and carries the key-mail
 * template: open to any address, a leaked admin secret could send our own
 * branded "here is your key" mail to anyone, from the real sender. A wiring check
 * needs one of our own mailboxes and nothing else.
 */
export const TEST_EMAIL_DOMAIN = 'ibanforge.com';

/**
 * Send a test API-key email (verifies the deployed SMTP wiring once SMTP_* is
 * set on the server). Pass ?to=someone@ibanforge.com: any other domain answers
 * 400 (TEST_EMAIL_DOMAIN). No-ops + reports if unconfigured.
 */
apiKeys.post('/v1/admin/test-email', async (c) => {
  if (!authorizeAdmin(c)) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  const to = c.req.query('to');
  if (!to || !to.includes('@')) {
    return c.json({ error: 'missing_to', message: `pass ?to=name@${TEST_EMAIL_DOMAIN}` }, 400);
  }
  // The part after the LAST @, compared whole: name@ibanforge.com.elsewhere.example
  // and name@sub.ibanforge.com are refused alike.
  const domain = to.trim().toLowerCase().split('@').pop();
  if (domain !== TEST_EMAIL_DOMAIN || !isPlainEmail(to.trim())) {
    return c.json(
      {
        error: 'recipient_not_allowed',
        message: `A test mail only goes to an @${TEST_EMAIL_DOMAIN} address.`,
      },
      400,
    );
  }
  const sent = await sendApiKeyEmail({
    to,
    rawKey: 'ifk_test_0000000000000000',
    credits: 0,
    bundle: 'TEST',
  });
  return c.json({ sent, configured: isEmailConfigured() });
});

// ---------------------------------------------------------------------------
// Prospects — outbound list of NOT-yet-customers for the CRM "Prospects" tab.
// Identified by the prospecting campaign; each row carries a pre-written,
// personalized cold email (EN+FR) for review-before-send. Admin-only.
// ---------------------------------------------------------------------------

interface ProspectInput {
  id?: unknown;
  company?: unknown;
  segment?: unknown;
  website?: unknown;
  country?: unknown;
  what_they_do?: unknown;
  fit_reason?: unknown;
  buying_signal?: unknown;
  signal_source_url?: unknown;
  contact_name?: unknown;
  contact_role?: unknown;
  contact_email?: unknown;
  email_source_url?: unknown;
  personalization_hook?: unknown;
  confidence?: unknown;
  status?: unknown;
  mail_subject_en?: unknown;
  mail_body_en?: unknown;
  mail_subject_fr?: unknown;
  mail_body_fr?: unknown;
  recommended_lang?: unknown;
  source?: unknown;
}

/** Stable id from website domain + company, so re-running the campaign upserts. */
function prospectId(r: ProspectInput): string {
  const site = typeof r.website === 'string' ? r.website : '';
  const company = typeof r.company === 'string' ? r.company : '';
  const basis = `${site}|${company}`.toLowerCase().trim();
  return 'p_' + createHash('md5').update(basis).digest('hex').slice(0, 16);
}

/**
 * Em dashes are the most recognisable AI-writing tell, so outreach mail prose
 * is scrubbed on every seed: campaign agents can never reintroduce them into
 * a sendable mail. Context-aware: signature lines get a middot, clause
 * starters a period, everything else a comma. Internal notes are untouched.
 */
function stripEmDashes(text: string | null): string | null {
  if (!text || !text.includes('—')) return text;
  const cleaned = text
    .split('\n')
    .map((line) => {
      if (/ibanforge\.com/i.test(line) || line.trimStart().startsWith('Claude-Alain Martin')) {
        return line.replace(/\s*—\s*/g, ' · ');
      }
      return line
        .replace(/\s*—\s*\(/g, ' (')
        .replace(
          /\s*—\s*(that's|it's|this |these |here's|that is|it is|we |you )/gi,
          (_m, w: string) => `. ${w.charAt(0).toUpperCase()}${w.slice(1)}`,
        )
        .replace(/\s*—\s*/g, ', ');
    })
    .join('\n');
  return cleaned
    .replace(/,\s*,/g, ', ')
    .replace(/[ \t]+,/g, ', ')
    .replace(/,\s*([.;:!?])/g, '$1')
    .replace(/[ \t]{2,}/g, ' ');
}

apiKeys.get('/v1/admin/prospects', (c) => {
  if (!authorizeAdmin(c)) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  const db = getStatsDB();
  const rows = db
    .prepare(
      `SELECT id, company, segment, website, country, what_they_do, fit_reason,
              buying_signal, signal_source_url, contact_name, contact_role,
              contact_email, email_source_url, personalization_hook, confidence,
              status, mail_subject_en, mail_body_en, mail_subject_fr, mail_body_fr,
              recommended_lang, source, outcome, outcome_note, wake_up_at, outcome_at,
              created_at, updated_at
       FROM prospects
       ORDER BY
         CASE status WHEN 'a_mailer' THEN 0 WHEN 'a_enrichir' THEN 1 WHEN 'archive' THEN 2 ELSE 3 END,
         company COLLATE NOCASE`,
    )
    .all();
  return c.json({ prospects: rows });
});

/**
 * Upsert a batch of prospects (idempotent by id, derived from website+company
 * when not provided). Body: { prospects: [...] }. Seeds the list from the
 * prospecting campaign; preserves created_at on conflict, refreshes updated_at.
 */
apiKeys.post('/v1/admin/prospects', async (c) => {
  if (!authorizeAdmin(c)) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  let body: { prospects?: unknown };
  try {
    body = await c.req.json<{ prospects?: unknown }>();
  } catch {
    return c.json({ error: 'invalid_json', message: 'Request body must be valid JSON' }, 400);
  }
  if (!Array.isArray(body.prospects)) {
    return c.json({ error: 'invalid_body', message: 'Expected { prospects: [...] }' }, 400);
  }

  const db = getStatsDB();
  const clip = (v: unknown, n: number): string | null =>
    typeof v === 'string' && v.length ? v.slice(0, n) : null;
  const upsert = db.prepare(
    `INSERT INTO prospects (id, company, segment, website, country, what_they_do, fit_reason,
        buying_signal, signal_source_url, contact_name, contact_role, contact_email,
        email_source_url, personalization_hook, confidence, status,
        mail_subject_en, mail_body_en, mail_subject_fr, mail_body_fr, recommended_lang, source, updated_at)
     VALUES (@id, @company, @segment, @website, @country, @what_they_do, @fit_reason,
        @buying_signal, @signal_source_url, @contact_name, @contact_role, @contact_email,
        @email_source_url, @personalization_hook, @confidence, @status,
        @mail_subject_en, @mail_body_en, @mail_subject_fr, @mail_body_fr, @recommended_lang, @source, datetime('now'))
     ON CONFLICT(id) DO UPDATE SET
        company = excluded.company, segment = excluded.segment, website = excluded.website,
        country = excluded.country, what_they_do = excluded.what_they_do, fit_reason = excluded.fit_reason,
        buying_signal = excluded.buying_signal, signal_source_url = excluded.signal_source_url,
        contact_name = excluded.contact_name, contact_role = excluded.contact_role,
        contact_email = excluded.contact_email, email_source_url = excluded.email_source_url,
        personalization_hook = excluded.personalization_hook, confidence = excluded.confidence,
        status = excluded.status, mail_subject_en = excluded.mail_subject_en, mail_body_en = excluded.mail_body_en,
        mail_subject_fr = excluded.mail_subject_fr, mail_body_fr = excluded.mail_body_fr,
        recommended_lang = excluded.recommended_lang, source = excluded.source, updated_at = datetime('now')`,
  );
  const tx = db.transaction((rows: ProspectInput[]) => {
    let n = 0;
    for (const r of rows) {
      if (!r || typeof r.company !== 'string' || !r.company.trim()) continue;
      upsert.run({
        id: clip(r.id, 200) || prospectId(r),
        company: r.company.slice(0, 200),
        segment: clip(r.segment, 40),
        website: clip(r.website, 300),
        country: clip(r.country, 80),
        what_they_do: clip(r.what_they_do, 1000),
        fit_reason: clip(r.fit_reason, 1000),
        buying_signal: clip(r.buying_signal, 1000),
        signal_source_url: clip(r.signal_source_url, 500),
        contact_name: clip(r.contact_name, 120),
        contact_role: clip(r.contact_role, 120),
        contact_email: clip(r.contact_email, 200),
        email_source_url: clip(r.email_source_url, 500),
        personalization_hook: clip(r.personalization_hook, 1000),
        confidence: clip(r.confidence, 20),
        status: clip(r.status, 20) || 'a_enrichir',
        mail_subject_en: stripEmDashes(clip(r.mail_subject_en, 300)),
        mail_body_en: stripEmDashes(clip(r.mail_body_en, 6000)),
        mail_subject_fr: stripEmDashes(clip(r.mail_subject_fr, 300)),
        mail_body_fr: stripEmDashes(clip(r.mail_body_fr, 6000)),
        recommended_lang: clip(r.recommended_lang, 8),
        source: clip(r.source, 80),
      });
      n++;
    }
    return n;
  });
  const upserted = tx(body.prospects as ProspectInput[]);
  return c.json({ upserted });
});

/**
 * Update one prospect from the UI: its sourcing status, its outcome, or both.
 *
 * Two independent axes, and the endpoint keeps them independent. `status` says
 * where the sourcing got to (address found, mail ready, contacted, set aside,
 * rejected). `outcome` says where the RELATIONSHIP got to, which no value of
 * `status` can express. Sending one never disturbs the other.
 *
 * Body: { id, status? , outcome?, outcomeNote?, wakeUpAt? }. At least one of
 * status or outcome must be present. `outcome: null` clears the outcome, which
 * is how a judgement recorded by mistake is taken back.
 */
apiKeys.post('/v1/admin/prospects/update', async (c) => {
  if (!authorizeAdmin(c)) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  let body: {
    id?: unknown;
    status?: unknown;
    outcome?: unknown;
    outcomeNote?: unknown;
    wakeUpAt?: unknown;
  };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'invalid_json' }, 400);
  }
  if (typeof body.id !== 'string') {
    return c.json({ error: 'invalid_body', message: 'Expected { id, status? , outcome? }' }, 400);
  }

  const hasStatus = body.status !== undefined;
  const hasOutcome = body.outcome !== undefined;
  // A bare wakeUpAt is the list's quick-snooze gesture: "hide this until".
  // It deliberately records NO outcome — a snooze is a scheduling act, not a
  // judgement about the relationship, and reusing pas_maintenant for it would
  // teach the outcome data a lesson nobody meant.
  const hasBareWake = !hasOutcome && body.wakeUpAt !== undefined;
  if (!hasStatus && !hasOutcome && !hasBareWake) {
    return c.json(
      { error: 'invalid_body', message: 'Expected at least one of status, outcome, wakeUpAt' },
      400,
    );
  }

  const sets: string[] = [];
  const args: Array<string | null> = [];

  if (hasBareWake) {
    if (typeof body.wakeUpAt !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(body.wakeUpAt)) {
      return c.json({ error: 'invalid_wake_up_at', message: 'wakeUpAt must be YYYY-MM-DD' }, 400);
    }
    sets.push('wake_up_at = ?');
    args.push(body.wakeUpAt);
  }

  if (hasStatus) {
    const allowed = ['a_mailer', 'a_enrichir', 'archive', 'rejete'];
    if (typeof body.status !== 'string' || !allowed.includes(body.status)) {
      return c.json(
        { error: 'invalid_status', message: `status must be one of ${allowed.join(', ')}` },
        400,
      );
    }
    sets.push('status = ?');
    args.push(body.status);
  }

  if (hasOutcome) {
    const allowed = ['en_discussion', 'pas_maintenant', 'pas_interesse', 'mauvaise_personne'];
    if (
      body.outcome !== null &&
      (typeof body.outcome !== 'string' || !allowed.includes(body.outcome))
    ) {
      return c.json(
        {
          error: 'invalid_outcome',
          message: `outcome must be null or one of ${allowed.join(', ')}`,
        },
        400,
      );
    }
    const outcome = body.outcome as string | null;

    // A wake-up date only means something for "not now". Accepting one on any
    // other outcome would let a contact judged dead quietly resurface.
    let wakeUpAt: string | null = null;
    if (outcome === 'pas_maintenant') {
      if (typeof body.wakeUpAt !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(body.wakeUpAt)) {
        return c.json(
          {
            error: 'invalid_wake_up_at',
            message: 'pas_maintenant requires wakeUpAt as YYYY-MM-DD',
          },
          400,
        );
      }
      wakeUpAt = body.wakeUpAt;
    }

    const note =
      typeof body.outcomeNote === 'string' && body.outcomeNote.trim()
        ? body.outcomeNote.trim().slice(0, 500)
        : null;

    sets.push('outcome = ?', 'outcome_note = ?', 'wake_up_at = ?', 'outcome_at = ?');
    // Clearing the outcome clears everything that hangs off it, so no orphan
    // wake-up date survives to wake a contact nobody is waiting on any more.
    args.push(
      outcome,
      outcome === null ? null : note,
      wakeUpAt,
      outcome === null ? null : new Date().toISOString(),
    );
  }

  const db = getStatsDB();
  const r = db
    .prepare(`UPDATE prospects SET ${sets.join(', ')}, updated_at = datetime('now') WHERE id = ?`)
    .run(...args, body.id);
  return c.json({ updated: r.changes });
});

/**
 * Kick the prospect enrichment backfill NOW instead of waiting for its 6 h
 * cadence — fire-and-forget, same posture as POST /v1/admin/forum-scan. The
 * manual limits are wider than the cadence's: this is the catch-up gesture.
 */
apiKeys.post('/v1/admin/prospects/backfill', (c) => {
  if (!authorizeAdmin(c)) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  if (isProspectBackfillRunning()) {
    return c.json({ started: false, reason: 'already_running' });
  }
  void runProspectBackfill({ enrichLimit: 12, draftLimit: 12, clientLimit: 12 }).catch((err) =>
    console.error('[prospect-radar] manual run failed:', err instanceof Error ? err.message : err),
  );
  return c.json({ started: true });
});

apiKeys.get('/v1/admin/prospects/backfill', (c) => {
  if (!authorizeAdmin(c)) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  return c.json({ running: isProspectBackfillRunning(), ...lastProspectBackfillReport() });
});

/**
 * Signup cohort radar: run it now rather than waiting for the hourly tick, and
 * read what the last pass did. The scan only ever relabels and changes the quota
 * basis, both reversible via POST /v1/admin/keys/relabel with the saved mapping.
 */
apiKeys.post('/v1/admin/cohort-scan', (c) => {
  if (!authorizeAdmin(c)) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  if (isCohortScanRunning()) {
    return c.json({ started: false, reason: 'already_running' });
  }
  void runCohortScan().catch((err) =>
    console.error('[cohort-radar] manual run failed:', err instanceof Error ? err.message : err),
  );
  return c.json({ started: true });
});

apiKeys.get('/v1/admin/cohort-scan', (c) => {
  if (!authorizeAdmin(c)) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  return c.json({ running: isCohortScanRunning(), ...lastCohortReport() });
});

/**
 * The radar's undo trail: (key_prefix, old_email) for every key it regrouped.
 * To reverse a match, feed these back to POST /v1/admin/keys/relabel with the
 * old_email and no_recredit:false. Optional ?address= narrows to one cohort.
 */
apiKeys.get('/v1/admin/cohort-relabels', (c) => {
  if (!authorizeAdmin(c)) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  return c.json({ relabels: getCohortRelabels(c.req.query('address')) });
});

/**
 * The first-call machine, read side: what the daily pass sent, to whom, and
 * whether the relay took it.
 *
 * `ledger` is the durable one-nudge-per-address list; `report` is only the last
 * pass. A row with `delivered: 0` is an address whose single nudge was claimed
 * and then not delivered (relay down at that minute). Nothing retries it on its
 * own, on purpose: at-most-once is what keeps this channel credible. To offer
 * one a second chance, delete its row and the next pass picks it up again.
 *
 * ?limit= caps the ledger (default 200, hard ceiling 1000).
 */
apiKeys.get('/v1/admin/activation-nudges', (c) => {
  if (!authorizeAdmin(c)) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  const limit = Number.parseInt(c.req.query('limit') ?? '200', 10);
  const ledger = getNudgeLedger(Number.isFinite(limit) ? limit : 200);
  return c.json({
    running: isActivationPassRunning(),
    // Both must be true for anything to leave: the kill switch and a relay.
    nudges_enabled: !isNudgeDisabled(),
    mail_configured: isEmailConfigured(),
    kill_switch_env: 'ACTIVATION_NUDGE_DISABLED',
    sent_total: ledger.length,
    not_delivered: ledger.filter((r) => r.delivered === 0).length,
    ledger,
    ...lastActivationReport(),
  });
});

/**
 * Run the daily pass now instead of waiting for the tick. Same guarantees as
 * the scheduled run: at most one nudge per address ever, and a founder draft is
 * written but never sent.
 */
apiKeys.post('/v1/admin/activation-nudges/run', (c) => {
  if (!authorizeAdmin(c)) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  if (isActivationPassRunning()) {
    return c.json({ started: false, reason: 'already_running' });
  }
  void runActivationPass().catch((err) =>
    console.error(
      '[activation-nudge] manual run failed:',
      err instanceof Error ? err.message : err,
    ),
  );
  return c.json({ started: true });
});

/**
 * Customer activity profiles (who they are, what they do) — the enrichment
 * radar and the 19/08 audit write here; the Clients/Contacts dossiers read
 * it as the fallback behind prospect rows.
 */
apiKeys.get('/v1/admin/company-profiles', (c) => {
  if (!authorizeAdmin(c)) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  return c.json({ profiles: getCompanyProfiles() });
});

apiKeys.post('/v1/admin/company-profiles', async (c) => {
  if (!authorizeAdmin(c)) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  let body: { profiles?: unknown };
  try {
    body = await c.req.json<{ profiles?: unknown }>();
  } catch {
    return c.json({ error: 'invalid_json' }, 400);
  }
  if (!Array.isArray(body.profiles)) {
    return c.json({ error: 'invalid_body', message: 'Expected { profiles: [...] }' }, 400);
  }
  // A known source is kept as given. An absent or unknown one is NOT a person's
  // validation (11 November 2026): it was stored as `manual`, as if a person
  // had vouched for it. It is now stored as `unspecified`, to validate.
  const allowedSources: ProfileSource[] = ['site', 'ua', 'audit', 'manual', 'unresolvable'];
  let upserted = 0;
  let toValidate = 0;
  for (const raw of body.profiles as Array<Record<string, unknown>>) {
    const email = typeof raw.email === 'string' ? raw.email.trim().toLowerCase() : '';
    const source = allowedSources.includes(raw.source as ProfileSource)
      ? (raw.source as ProfileSource)
      : 'unspecified';
    if (!email || !email.includes('@')) continue;
    if (!VALIDATED_PROFILE_SOURCES.includes(source)) toValidate++;
    upsertCompanyProfile({
      email,
      company: typeof raw.company === 'string' ? raw.company : null,
      website: typeof raw.website === 'string' ? raw.website : null,
      country: typeof raw.country === 'string' ? raw.country : null,
      whatTheyDo: typeof raw.what_they_do === 'string' ? raw.what_they_do : null,
      source,
    });
    upserted++;
  }
  // `to_validate`, additive: how many of these rows are not validated (any
  // source other than `manual` or `audit`, `unspecified` included).
  return c.json({ upserted, to_validate: toValidate });
});

// ---------------------------------------------------------------------------
// Thread read-state — inbox-style unread markers per counterpart email.
// A thread is unread when it has an inbound message newer than last_read_at.
// ---------------------------------------------------------------------------

apiKeys.get('/v1/admin/thread-reads', (c) => {
  if (!authorizeAdmin(c)) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  const db = getStatsDB();
  const rows = db.prepare('SELECT email, last_read_at FROM thread_reads').all() as Array<{
    email: string;
    last_read_at: string | null;
  }>;
  const reads: Record<string, string> = {};
  for (const r of rows) if (r.last_read_at) reads[r.email] = r.last_read_at;
  return c.json({ reads });
});

apiKeys.post('/v1/admin/thread-read', async (c) => {
  if (!authorizeAdmin(c)) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  let body: { email?: unknown };
  try {
    body = await c.req.json<{ email?: unknown }>();
  } catch {
    return c.json({ error: 'invalid_json' }, 400);
  }
  if (typeof body.email !== 'string' || !body.email.includes('@')) {
    return c.json({ error: 'invalid_body', message: 'Expected { email }' }, 400);
  }
  const db = getStatsDB();
  db.prepare(
    `INSERT INTO thread_reads (email, last_read_at) VALUES (?, datetime('now'))
     ON CONFLICT(email) DO UPDATE SET last_read_at = datetime('now')`,
  ).run(body.email.trim().toLowerCase());
  return c.json({ ok: true });
});

// Le compte client par e-mail (lot C1, 24.09.2026) : six routes, montées ICI
// pour passer, comme `/v1/keys/generate`, avant le middleware des clés et le
// rail x402. Une fabrique qui reçoit ce dont elle a besoin de ce fichier, et
// non un import dans l'autre sens : voir l'en-tête de `./account.ts` pour la
// boucle d'import que cela évite. `usageBlock` passé tel quel est ce qui garantit
// les MÊMES chiffres sur la page du compte et sur `/v1/keys/usage`.
apiKeys.route(
  '/',
  createAccountRoutes({
    usageBlock,
    isBlockedEmail: (email) => BLOCKED_EMAIL_DOMAINS.test(email),
  }),
);

export { apiKeys };
