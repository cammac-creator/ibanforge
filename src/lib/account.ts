/**
 * Le compte client par e-mail : codes de connexion, sessions de lecture, vue
 * d'ensemble des clés d'une adresse (lot C1, 24.09.2026).
 *
 * Pourquoi il existe : jusqu'ici, un client ne voyait son solde et sa
 * consommation qu'en COLLANT sa clé dans la page du compte. Il se connecte
 * désormais avec son adresse et un code à six chiffres reçu par mail, et voit
 * toutes les clés actives de cette adresse. Le plan complet, avec sa relecture
 * de sécurité, est dans le dossier interne du chantier (SPEC-COMPTE).
 *
 * ── Les quatre règles qui portent la sûreté de ce module ───────────────────
 *
 *  1. ANTI-ÉNUMÉRATION PAR CONSTRUCTION. Ni l'émission ni la vérification d'un
 *     code ne lisent `api_keys` : le code part que l'adresse porte des clés ou
 *     non, et la session se crée de la même façon. Rien ne peut donc trahir
 *     l'existence d'un compte, ni par le statut, ni par le corps, ni par la
 *     durée. Seul le propriétaire de la boîte découvre la réponse, une fois
 *     connecté. `buildOverview`, `findOwnedKey`, `listOwnedPurchases` et
 *     `findOwnedPurchase` sont les SEULES fonctions d'ici qui lisent les clés
 *     (les deux dernières par une sous-requête), et elles exigent une session.
 *  2. UNE TABLE DE CODES À PART de `pending_verifications`, dont la clé
 *     primaire est l'adresse seule : un code de connexion ne peut ni créer ni
 *     réclamer une clé, et une demande de connexion n'écrase jamais un défi de
 *     création ou de réclamation. Le REGISTRE D'ENVOIS, lui, est partagé
 *     (`verification_sends`, côté route) : les plafonds anti-bombardement ne
 *     se doublent pas en passant par la connexion.
 *  3. LE JETON DE SESSION n'est stocké que haché. Il ne vit que dans un cookie
 *     `HttpOnly` posé par l'API ; il ne passe jamais dans un corps, une URL ou
 *     un journal. Il commence par `ifs_`, et aucun lecteur de clé ne l'accepte
 *     (`extractKey` et `presentedKey` n'acceptent que `ifk_`) : une session ne
 *     peut que LIRE (ses réglages d'alerte exceptés, voir la règle 4).
 *  4. LECTURE SEULE, à UNE exception écrite (27.11.2026). Rien ici n'écrit sur
 *     une clé, son usage, ses alertes envoyées : les réglages d'alerte (seuils,
 *     adresses ajoutées) vivent dans leurs trois tables à elles, que modifient
 *     les seules routes `/v1/account/alerts/*`, sous session ET propriété de la
 *     clé, jamais sur une clé collée. Rotation et révocation
 *     restent authentifiées par la clé collée : elles détruisent une clé en
 *     service, et une adresse ne prouve pas qui l'utilise.
 *
 * Cas limite accepté et écrit (relecture de sécurité, point 11) :
 * `normalizeEmail` retire l'étiquette « + » sur tous les domaines. Deux
 * personnes distinctes dont les adresses ne diffèrent que par une étiquette
 * verraient les clés l'une de l'autre : c'est le même arbitrage que la règle
 * « une personne, une clé gratuite » (`src/lib/email-norm.ts`).
 */
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { getStatsDB } from './db.js';
import {
  API_KEY_VALIDATION_COLUMNS,
  OEM_MONTHLY_LIMIT,
  ownAllowanceDefault,
  validationFromRow,
  type ApiKeyValidation,
  type ApiKeyValidationRow,
} from './api-keys.js';
import { normalizeEmail } from './email-norm.js';
import {
  VERIFICATION_MAX_ATTEMPTS,
  VERIFICATION_TTL_MINUTES,
  ceilingFromEnv,
} from './key-creation-guard.js';
import { opsFail, opsOk } from './ops-alert.js';
import { PRO_PORTAL_URL } from './payment-links.js';
import { CREDITS_NOTICE_LOCK_PREFIX } from './quota-notice.js';
import { FREE_TIER_MONTHLY_LIMIT } from './tiers.js';
import { currentPeriodFor, isAlertThreshold } from './quota-period.js';
import {
  MAX_ALERT_RECIPIENTS,
  listRecipients,
  purgeAlertCodeSends,
  purgeSettingsOfDeadKeys,
  purgeUnconfirmedRecipients,
  readThresholds,
} from './quota-alerts.js';

/** Le nom du cookie. Distinct de `ibanforge_session`, celui de l'administration du site. */
export const ACCOUNT_COOKIE = 'ibanforge_account';
/** Le préfixe du jeton : ce qui le distingue d'une clé (`ifk_`) au premier coup d'œil. */
export const ACCOUNT_TOKEN_PREFIX = 'ifs_';
/**
 * Durée ABSOLUE d'une session, en jours. Sept, comme la session d'administration
 * du site, et parce que Safari peut plafonner à sept jours un cookie posé par un
 * sous-domaine servi par une autre infrastructure.
 */
export const ACCOUNT_SESSION_DAYS = 7;
export const ACCOUNT_SESSION_SECONDS = ACCOUNT_SESSION_DAYS * 24 * 60 * 60;
/** Clés par page de la vue d'ensemble. */
export const OVERVIEW_PAGE_SIZE = 50;
/**
 * Jours au plus pour le rapport d'une clé demandé depuis le compte, contre 365
 * sur `/v1/keys/report`. Le rapport lit `request_log` de façon synchrone : sur
 * une clé très appelée, une fenêtre d'un an bloque le service le temps de la
 * lecture, et le compte ouvre ce rapport à qui tient l'adresse. Une demande
 * plus longue est PLAFONNÉE, pas refusée : c'est déjà ce que fait
 * `/v1/keys/report` hors de ses bornes, et `report.window_days` dit la fenêtre
 * réellement servie. La page du compte demande 30 jours.
 */
export const ACCOUNT_REPORT_MAX_DAYS = 90;

/**
 * Les clés de ferme regroupées par le radar de cohortes ont leur `email` réécrit
 * en `…@cohorte.invalid`, mais gardent leur `email_norm` d'origine : sans ce
 * filtre, l'adresse inventée par la ferme verrait les clés regroupées.
 */
const NOT_A_COHORT = "email NOT LIKE '%@cohorte.invalid'";

/**
 * Une clé n'appartient à l'adresse de la session que si son `email` COURANT se
 * normalise encore en `email_norm`. Deux chemins réécrivent `email` sans toucher
 * `email_norm` : le regroupement de cohortes, et le réétiquetage manuel
 * (`/v1/admin/keys/relabel`), qui accepte n'importe quelle adresse. Sans ce
 * filtre, une clé réétiquetée vers une autre adresse resterait visible pour
 * l'adresse d'origine. Il couvre aussi les cohortes ; `NOT_A_COHORT` reste, en
 * garde explicite et gratuite.
 *
 * La normalisation (points de Gmail) ne s'écrit pas en SQLite : c'est la MÊME
 * fonction JS que celle du rattrapage de `email_norm` et de tous les chemins de
 * frappe, exposée à SQL par connexion (idiome de `registerInternalEmailFn`).
 *
 * `email = email_norm OR …` : la plupart des clés portent déjà leur adresse
 * sous forme normalisée, et la fonction n'est alors pas appelée. L'équivalence
 * est exacte : chaque requête exige aussi `email_norm = ?`, une adresse déjà
 * normalisée, et `normalizeEmail` est idempotente.
 */
const STILL_THIS_ADDRESS = '(email = email_norm OR account_email_norm(email) = email_norm)';

const SQL_FNS_REGISTERED = new WeakSet<object>();

/** La base des statistiques, avec la fonction `account_email_norm` enregistrée. */
function accountDB(): ReturnType<typeof getStatsDB> {
  const db = getStatsDB();
  if (!SQL_FNS_REGISTERED.has(db)) {
    db.function('account_email_norm', { deterministic: true }, (email: unknown) =>
      typeof email === 'string' ? normalizeEmail(email) : null,
    );
    db.function('account_receipt_ref', { deterministic: true }, (paymentRef: unknown) =>
      typeof paymentRef === 'string' ? receiptRefOf(paymentRef) : null,
    );
    SQL_FNS_REGISTERED.add(db);
  }
  return db;
}

function sha256(s: string): string {
  return createHash('sha256').update(s).digest('hex');
}

/** '2026-09-01 08:00:00' (UTC, forme de SQLite) → '2026-09-01T08:00:00Z'. */
function toIso(sqliteUtc: string | null): string | null {
  if (!sqliteUtc) return null;
  const t = sqliteUtc.replace(' ', 'T');
  return t.endsWith('Z') ? t : `${t}Z`;
}

// ─── Les codes de connexion ──────────────────────────────────────────────────

/** Tire un code à six chiffres, sans rien écrire (voir `issueLoginCode`). */
export function drawLoginCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

/**
 * Enregistre (ou remplace) le code de connexion d'une adresse normalisée et le
 * rend en clair ; sans code fourni, en tire un. Seule son empreinte est gardée.
 *
 * Le remplacement remet `attempts` à zéro et invalide l'ancien code. C'est la
 * seule remise à zéro qui existe, et elle ne s'obtient qu'en passant les
 * plafonds d'envoi : la route inscrit l'envoi au registre AVANT de poster le
 * code, et n'appelle cette fonction qu'APRÈS un envoi réussi. Un envoi raté ne
 * remplace donc pas le code que la personne vient peut-être de recevoir, et ne
 * remet pas le compteur à zéro. Le tirage et la durée sont ceux du code de
 * vérification (`src/lib/key-creation-guard.ts`), constantes importées.
 */
export function issueLoginCode(emailNorm: string, code: string = drawLoginCode()): string {
  getStatsDB()
    .prepare(
      `INSERT INTO account_login_codes (email_norm, code_hash, attempts, created_at, expires_at)
         VALUES (?, ?, 0, datetime('now'), datetime('now', ?))
         ON CONFLICT(email_norm) DO UPDATE SET
           code_hash = excluded.code_hash, attempts = 0,
           created_at = excluded.created_at, expires_at = excluded.expires_at`,
    )
    .run(emailNorm, sha256(code), `+${VERIFICATION_TTL_MINUTES} minutes`);
  return code;
}

export type LoginCodeCheck =
  { ok: true } | { ok: false; reason: 'no_code' | 'expired' | 'too_many_attempts' | 'wrong_code' };

/**
 * Vérifie un code. Le consomme en cas de succès (usage unique) ; compte l'essai
 * en cas d'échec, pour que six chiffres ne se devinent pas dans les quinze
 * minutes.
 *
 * 🚨 Le plafond d'essais se lit AVANT la comparaison : le sixième essai échoue
 * même avec le bon code, et il faut en demander un nouveau.
 *
 * La comparaison est à temps constant (`timingSafeEqual` sur deux empreintes de
 * même longueur), comme `checkVerificationCode`. La consommation est un DELETE
 * qui redit ses conditions : si un second écrivain (un script d'administration)
 * a touché la ligne entre la lecture et l'écriture, un seul consommateur gagne.
 */
export function checkLoginCode(emailNorm: string, code: string): LoginCodeCheck {
  const db = getStatsDB();
  const row = db
    .prepare(
      `SELECT code_hash, attempts, (expires_at <= datetime('now')) AS gone
         FROM account_login_codes WHERE email_norm = ?`,
    )
    .get(emailNorm) as { code_hash: string; attempts: number; gone: number } | undefined;
  if (!row) return { ok: false, reason: 'no_code' };
  if (row.gone) {
    db.prepare('DELETE FROM account_login_codes WHERE email_norm = ?').run(emailNorm);
    return { ok: false, reason: 'expired' };
  }
  if (row.attempts >= VERIFICATION_MAX_ATTEMPTS) return { ok: false, reason: 'too_many_attempts' };

  const got = Buffer.from(sha256(code.trim()));
  const want = Buffer.from(row.code_hash);
  const match = got.length === want.length && timingSafeEqual(got, want);
  if (!match) {
    db.prepare('UPDATE account_login_codes SET attempts = attempts + 1 WHERE email_norm = ?').run(
      emailNorm,
    );
    return { ok: false, reason: 'wrong_code' };
  }
  const consumed = db
    .prepare(
      `DELETE FROM account_login_codes
        WHERE email_norm = ? AND code_hash = ? AND attempts < ? AND expires_at > datetime('now')`,
    )
    .run(emailNorm, row.code_hash, VERIFICATION_MAX_ATTEMPTS).changes;
  return consumed === 1 ? { ok: true } : { ok: false, reason: 'no_code' };
}

/** Oublie le code en cours d'une adresse (révocation par l'administration). */
export function forgetLoginCode(emailNorm: string): void {
  getStatsDB().prepare('DELETE FROM account_login_codes WHERE email_norm = ?').run(emailNorm);
}

// ─── Le plafond global des codes de connexion ────────────────────────────────

/**
 * Codes de vérification au plus sur l'heure glissante, toutes portes
 * confondues, au-delà desquels la connexion au compte n'envoie plus de code.
 *
 * Pourquoi : `POST /v1/account/code` n'exige aucune clé, et tous les mails
 * transactionnels partent de la MÊME boîte d'envoi, celle qui livre aussi les
 * clés payées. Les plafonds par adresse, par domaine et par réseau ne bornent
 * pas un envoi réparti sur beaucoup d'adresses et de réseaux. Le quota du
 * fournisseur est déjà un plafond global, partagé avec l'argent : mieux vaut
 * choisir que ce soit la connexion qui cède. Au-delà, la route répond 503, et
 * le repli « coller une clé » reste.
 *
 * 🚨 Compté sur le registre d'envois PARTAGÉ (`verification_sends`), qui ne
 * dit pas quelle porte a posté le code : les codes de création, de réclamation
 * et d'approbation par appareil entrent donc dans ce compte. C'est voulu (la
 * boîte est une), et seule la connexion est refusée ici : les autres portes
 * gardent leurs propres plafonds.
 */
export const ACCOUNT_CODES_GLOBAL_PER_HOUR = 30;

/** La clé de l'alerte d'exploitation du plafond, distincte de celle du relais. */
export const ACCOUNT_CODE_CEILING_ALERT = 'mail:account-code-ceiling';

const HOUR_MS = 60 * 60 * 1000;
const DAY_SECONDS = 24 * 60 * 60;

/**
 * Vrai si le registre d'envois a encore de la place dans l'heure glissante.
 * Le registre est purgé au-delà de deux jours à chaque envoi : le parcours
 * reste court.
 */
export function accountCodeBudgetLeft(): boolean {
  const row = getStatsDB()
    .prepare(
      "SELECT COUNT(*) AS n FROM verification_sends WHERE door IS NULL AND created_at >= datetime('now', '-1 hour')",
    )
    .get() as { n: number };
  return row.n < ACCOUNT_CODES_GLOBAL_PER_HOUR;
}

// ─── Le plafond journalier PROPRE des codes de connexion (C14, 11.11.2026) ───

/**
 * Codes de CONNEXION au plus sur 24 heures glissantes, comptés sur leur propre
 * registre (`account_code_sends`, ci-dessous), au-delà desquels la connexion
 * n'envoie plus de code jusqu'à ce que le plus ancien sorte de la fenêtre.
 *
 * Pourquoi : le plafond de l'heure borne une rafale, pas la journée. Tenus à son
 * rythme vingt-quatre heures durant, les codes de connexion dépassaient à eux
 * seuls la limite que le fournisseur compte à la boîte d'envoi sur 24 heures
 * glissantes, celle qui livre aussi les clés payées. Ils entrent dans les deux
 * plafonds communs des mails sans compte (`src/lib/key-creation-guard.ts`), mais
 * aucun des deux ne les retenait.
 *
 * 🚨 Pourquoi un plafond PROPRE, et non `unauthenticatedMailAllowed` : le
 * plafond commun de la journée se remplit par toutes les portes sans compte (clé
 * gratuite, création, réclamation, appareil, rappel d'activation). Y brancher la
 * connexion laisserait un inconnu fermer la page du compte à tous les clients,
 * payants compris, en épuisant ce budget par une autre porte. Ici, seuls des
 * codes de connexion comptent : une autre porte ne peut pas le remplir. Il n'est
 * pas plus difficile à épuiser pour autant, il est même plus bas que le budget
 * commun (voir ci-dessous ce qu'il ne protège pas). Ils restent inscrits à `verification_sends` en
 * plus : les plafonds par adresse, par domaine et par réseau, le plafond de
 * l'heure et les deux plafonds communs les voient toujours, et ce sont les
 * autres portes qui leur cèdent la place, jamais l'inverse.
 *
 * Le défaut se lit entre deux bornes, qu'un test tient :
 *  - au-dessus du plafond de l'heure (`ACCOUNT_CODES_GLOBAL_PER_HOUR`) : une
 *    heure de rafale au plafond ne ferme pas la journée, il en faut au moins deux ;
 *  - sous le niveau où part l'alerte du plafond commun de la journée (la moitié
 *    de `UNAUTHENTICATED_MAILS_GLOBAL_PER_DAY`) : à eux seuls, les codes de
 *    connexion n'éveillent jamais cette alerte et ne ferment jamais les autres
 *    portes.
 * Deux fois le plafond de l'heure tient entre les deux. Comme aucun plafond
 * commun ne retient la connexion, le pire cas des mails sans compte sur
 * 24 heures devient le plafond commun de la journée PLUS celui-ci : le relever
 * n'a de sens qu'après avoir vérifié que cette somme reste sous la limite réelle
 * de la boîte, avec la marge des clés payées et du courrier de l'exploitant.
 *
 * 🚨 Ce qu'il ne protège pas (11.11.2026) : avec le plafond par réseau des codes
 * qui existe déjà (`VERIFICATION_SENDS_PER_SOURCE_DAY`, toutes portes
 * confondues), quelques réseaux suffisent à remplir ce plafond. Il ferme alors
 * l'envoi des codes de connexion à TOUT LE MONDE, pour 24 heures au plus (le
 * temps que le plus ancien code compté sorte de la fenêtre). Pendant ce temps,
 * les sessions ouvertes et la clé collée continuent de marcher, et une alerte
 * part au premier refus (`noteAccountCodeDayRefused`). Une part bornée par
 * réseau dans ce plafond a été écartée : sous le plafond par réseau existant,
 * elle aurait refusé plus tôt une équipe derrière une même sortie, sans rendre
 * la journée nettement plus dure à remplir.
 *
 * Une place est prise AVANT l'envoi, et jamais rendue : un relais en panne ou
 * une adresse non livrable consomment leur place comme un code parti (le même
 * choix que `verification_sends`, qui compte la tentative). Une série d'échecs
 * du relais remplit donc ce plafond aussi vite que des envois réussis.
 *
 * Ce que voit un client quand il est atteint : un 503 `code_unavailable` avec
 * `Retry-After`, le même pour toute adresse. Rien d'autre ne se ferme : une
 * session ouverte (sept jours) ne demande aucun code, un code déjà reçu ouvre
 * toujours sa session, et la page lit une clé collée. Aucune exception pour les
 * adresses qui portent une clé payée : elle obligerait la route à lire
 * `api_keys`, et sa réponse dirait à un inconnu si une adresse est cliente
 * (règle 1, en tête de ce fichier).
 */
export const ACCOUNT_CODES_PER_DAY = 60;

/** La variable qui remplace le défaut, lue à chaque appel ; même règle que les plafonds communs. */
export const ACCOUNT_CODES_PER_DAY_ENV = 'ACCOUNT_CODES_PER_DAY';

/** L'alerte de ce plafond : la sienne, pour que son texte dise sa propre attente. */
export const ACCOUNT_CODE_DAILY_CEILING_ALERT = 'mail:account-code-ceiling:day';

/** Le plafond de la journée en vigueur. */
export function accountCodesPerDay(): number {
  return ceilingFromEnv(ACCOUNT_CODES_PER_DAY_ENV, ACCOUNT_CODES_PER_DAY);
}

/**
 * Le registre des codes de connexion : une date, rien d'autre (un compte global
 * n'a besoin ni de l'adresse ni du réseau). Une table à part parce que
 * `verification_sends` ne dit pas quelle porte a posté un code. Créée ici au
 * premier usage (idiome de `free_key_mail_sends`), purgée au-delà de deux
 * jours, jamais avant 24 heures : une ligne retirée plus tôt sortirait du
 * plafond avant son heure. Elle ne compte dans AUCUN plafond commun, qui voit
 * déjà ces codes par `verification_sends`.
 */
const ACCOUNT_CODE_SENDS_READY = new WeakSet<object>();

function accountCodeSendsDB(): ReturnType<typeof getStatsDB> {
  const db = getStatsDB();
  if (!ACCOUNT_CODE_SENDS_READY.has(db)) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS account_code_sends (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_account_code_sends_created ON account_code_sends(created_at);
    `);
    ACCOUNT_CODE_SENDS_READY.add(db);
  }
  return db;
}

/** Les codes de connexion inscrits sur les 24 dernières heures glissantes. */
export function accountCodesLastDay(): number {
  const row = accountCodeSendsDB()
    .prepare(
      "SELECT COUNT(*) AS n FROM account_code_sends WHERE created_at >= datetime('now', '-24 hours')",
    )
    .get() as { n: number };
  return row.n;
}

export type AccountCodeDayCheck = { ok: true } | { ok: false; retryAfterSeconds: number };

/**
 * Un code de connexion de plus sous le plafond de la journée ? Contrôle ET
 * inscription d'un seul geste synchrone, comme `takeFreeKeyMailSlot`.
 *
 * Refusé, l'attente rendue est le temps jusqu'à ce que la plus ancienne ligne
 * qui dépasse encore le plafond ait 24 heures, bornée à [1 s, 24 h].
 *
 * 🚨 Sa place dans la route : après les plafonds par adresse, par domaine et
 * par réseau et après celui de l'heure, AVANT `recordVerificationSend` et sans
 * `await` entre les deux : un refus n'entre à aucun registre, et une place
 * prise est inscrite aux deux.
 */
export function takeAccountCodeDaySlot(): AccountCodeDayCheck {
  const db = accountCodeSendsDB();
  const limit = accountCodesPerDay();
  const count = accountCodesLastDay();
  if (count >= limit) {
    const row = db
      .prepare(
        `SELECT (julianday(created_at) + 1 - julianday('now')) * 86400 AS wait
           FROM account_code_sends
          WHERE created_at >= datetime('now', '-24 hours')
          ORDER BY created_at
          LIMIT 1 OFFSET ?`,
      )
      .get(count - limit) as { wait: number } | undefined;
    const wait = Math.ceil(row?.wait ?? 1);
    return { ok: false, retryAfterSeconds: Math.min(DAY_SECONDS, Math.max(1, wait)) };
  }
  db.prepare('INSERT INTO account_code_sends DEFAULT VALUES').run();
  db.prepare("DELETE FROM account_code_sends WHERE created_at < datetime('now', '-2 days')").run();
  return { ok: true };
}

// ─── Les alertes des deux plafonds de la connexion ───────────────────────────

/**
 * L'état de l'alerte d'UN plafond, tenu en mémoire : un `opsFail` au PREMIER
 * refus d'une heure, jamais un par requête ; un `opsOk` au premier code parti
 * après une heure sans refus de ce plafond. Chacun sa clé : l'un ouvert
 * n'étouffe jamais l'autre, et le texte resté affiché dit la bonne attente.
 *
 * `open` vaut vrai au démarrage : l'état persisté par `ops-alert` survit à un
 * redéploiement, pas cette mémoire, et une alerte laissée ouverte sans `opsOk`
 * resterait muette au dépassement suivant (le piège que décrit
 * `reportKeyDelivered`, `src/lib/email.ts`). Le premier code parti après le
 * démarrage la referme donc, ce qui ne coûte qu'une lecture quand rien n'est
 * ouvert.
 */
interface RefusalEpisode {
  key: string;
  failedAt: number;
  lastRefusalAt: number;
  open: boolean;
}

function freshEpisode(key: string): RefusalEpisode {
  return { key, failedAt: 0, lastRefusalAt: 0, open: true };
}

let hourEpisode = freshEpisode(ACCOUNT_CODE_CEILING_ALERT);
let dayEpisode = freshEpisode(ACCOUNT_CODE_DAILY_CEILING_ALERT);

function noteRefusal(episode: RefusalEpisode, now: number, detail: string): void {
  episode.lastRefusalAt = now;
  if (now - episode.failedAt < HOUR_MS) return;
  episode.failedAt = now;
  episode.open = true;
  void opsFail(episode.key, detail, 1);
}

/** Un code refusé au plafond de l'heure. */
export function noteAccountCodeRefused(now = Date.now()): void {
  noteRefusal(
    hourEpisode,
    now,
    `Account sign-in codes are paused: the shared verification mailbox reached ${ACCOUNT_CODES_GLOBAL_PER_HOUR} codes within the last hour, so the account sign-in answers 503 until the hour clears. Key deliveries are not held by this ceiling.`,
  );
}

/** Un code refusé au plafond propre de la journée. */
export function noteAccountCodeDayRefused(now = Date.now()): void {
  noteRefusal(
    dayEpisode,
    now,
    `Account sign-in codes are paused: ${accountCodesPerDay()} sign-in codes were sent within the last 24 hours, so the account sign-in answers 503 with Retry-After until the oldest of them is 24 hours old. ` +
      'Each code takes its slot before it is sent and never gives it back, so codes the relay failed to send or that went to an undeliverable address count too. ' +
      `Open sessions, codes already received and pasted keys keep working; paid key deliveries are never held. If this is real demand, raise ${ACCOUNT_CODES_PER_DAY_ENV}, ` +
      "keeping it plus the 24-hour ceiling of mail sent without an account under the mailbox's own 24-hour sending limit.",
  );
}

/** Un code de connexion parti : chaque alerte se ferme après une heure sans refus du sien. */
export function noteAccountCodeSent(now = Date.now()): void {
  for (const episode of [hourEpisode, dayEpisode]) {
    if (!episode.open || now - episode.lastRefusalAt < HOUR_MS) continue;
    episode.open = false;
    void opsOk(episode.key, 'Account sign-in codes are leaving again.');
  }
}

/** Pour les tests : l'état d'un processus qui vient de démarrer. */
export function resetAccountCodeCeilingAlert(): void {
  hourEpisode = freshEpisode(ACCOUNT_CODE_CEILING_ALERT);
  dayEpisode = freshEpisode(ACCOUNT_CODE_DAILY_CEILING_ALERT);
}

// ─── Les sessions ────────────────────────────────────────────────────────────

export interface AccountSession {
  tokenHash: string;
  emailNorm: string;
  /** L'adresse saisie à la connexion, en minuscules : ce que l'écran affiche. */
  emailDisplay: string;
  /** ISO 8601, UTC. */
  expiresAt: string;
}

/**
 * Crée une session et rend le jeton en clair, UNE fois : la route le pose dans
 * le cookie et ne le garde nulle part.
 *
 * 256 bits d'aléa, tirés à chaque connexion : un jeton ne vient jamais de la
 * requête, donc aucune fixation de session n'est possible. La durée est
 * ABSOLUE (sept jours après la création), jamais prolongée par l'usage.
 */
export function createSession(
  emailNorm: string,
  emailDisplay: string,
): { token: string; expiresAt: string } {
  const token = ACCOUNT_TOKEN_PREFIX + randomBytes(32).toString('hex');
  const row = getStatsDB()
    .prepare(
      `INSERT INTO account_sessions (token_hash, email_norm, email_display, created_at, expires_at)
         VALUES (?, ?, ?, datetime('now'), datetime('now', ?))
       RETURNING expires_at`,
    )
    .get(sha256(token), emailNorm, emailDisplay, `+${ACCOUNT_SESSION_DAYS} days`) as {
    expires_at: string;
  };
  return { token, expiresAt: toIso(row.expires_at) as string };
}

/**
 * La session que porte ce jeton, ou null : absent, mal formé, inconnu, révoqué
 * ou expiré rendent tous null, sans distinction.
 *
 * `last_seen_at` est mis à jour au plus une fois par heure, et la décision se
 * prend dans la lecture elle-même : pas d'écriture à chaque ouverture de page.
 */
export function readSession(token: string | null | undefined): AccountSession | null {
  // Un jeton fait `ifs_` + 64 caractères hexadécimaux. La borne de longueur
  // évite de hacher un cookie de plusieurs kilo-octets pour rien.
  if (!token || !token.startsWith(ACCOUNT_TOKEN_PREFIX) || token.length > 128) return null;
  const tokenHash = sha256(token);
  const db = getStatsDB();
  const row = db
    .prepare(
      `SELECT email_norm, email_display, expires_at,
              (last_seen_at IS NULL OR last_seen_at < datetime('now', '-1 hour')) AS stale
         FROM account_sessions
        WHERE token_hash = ? AND revoked_at IS NULL AND expires_at > datetime('now')`,
    )
    .get(tokenHash) as
    { email_norm: string; email_display: string; expires_at: string; stale: number } | undefined;
  if (!row) return null;
  if (row.stale) {
    db.prepare(
      "UPDATE account_sessions SET last_seen_at = datetime('now') WHERE token_hash = ?",
    ).run(tokenHash);
  }
  return {
    tokenHash,
    emailNorm: row.email_norm,
    emailDisplay: row.email_display,
    expiresAt: toIso(row.expires_at) as string,
  };
}

/** Révoque la session de ce jeton. Vrai si une session vivante a été révoquée. */
export function revokeSession(token: string | null | undefined): boolean {
  if (!token || !token.startsWith(ACCOUNT_TOKEN_PREFIX) || token.length > 128) return false;
  return (
    getStatsDB()
      .prepare(
        "UPDATE account_sessions SET revoked_at = datetime('now') WHERE token_hash = ? AND revoked_at IS NULL",
      )
      .run(sha256(token)).changes > 0
  );
}

/**
 * Révoque toutes les sessions VIVANTES d'une adresse normalisée (« se
 * déconnecter partout », et la révocation par l'administration). Rend leur
 * nombre : une session déjà expirée n'est pas comptée, elle ne donnait plus
 * rien.
 */
export function revokeAllSessions(emailNorm: string): number {
  return getStatsDB()
    .prepare(
      `UPDATE account_sessions SET revoked_at = datetime('now')
        WHERE email_norm = ? AND revoked_at IS NULL AND expires_at > datetime('now')`,
    )
    .run(emailNorm).changes;
}

/**
 * La rétention des trois tables : codes expirés, sessions expirées ou révoquées
 * depuis plus d'un jour, registre des codes de connexion au-delà de deux jours
 * (jamais avant 24 heures, voir `account_code_sends`). Appelée au démarrage puis
 * chaque jour (`src/index.ts`). Rend le nombre de lignes retirées.
 */
export function purgeAccountTables(): number {
  const db = getStatsDB();
  const codes = db
    .prepare("DELETE FROM account_login_codes WHERE expires_at <= datetime('now')")
    .run().changes;
  const sessions = db
    .prepare(
      `DELETE FROM account_sessions
        WHERE expires_at < datetime('now', '-1 day')
           OR (revoked_at IS NOT NULL AND revoked_at < datetime('now', '-1 day'))`,
    )
    .run().changes;
  const sends = accountCodeSendsDB()
    .prepare("DELETE FROM account_code_sends WHERE created_at < datetime('now', '-2 days')")
    .run().changes;
  // Les adresses ajoutées aux alertes qui n'ont jamais saisi leur code.
  const recipients = purgeUnconfirmedRecipients();
  // Et, pour une clé révoquée ou supprimée depuis plus de 30 jours, ses réglages
  // d'alerte et ses adresses ajoutées ; le journal des envois de codes (deux jours).
  const dead = purgeSettingsOfDeadKeys();
  purgeAlertCodeSends();
  return codes + sessions + sends + recipients + dead;
}

// ─── La vue d'ensemble ───────────────────────────────────────────────────────

type AllowancePlan = 'free' | 'custom' | 'pro' | 'editor';

/**
 * La formule d'une clé. Une clé mixte (allocation ET crédits, lot B1) porte les
 * deux parties, `free+pack` par exemple, que la page lit partie par partie.
 * `none` (relecture de la PR 264, D5) : ni allocation ni crédits, une clé née
 * d'un abonnement terminé ; elle répond 402 avec les liens qui la rechargent.
 */
export type AccountPlan = AllowancePlan | 'pack' | 'none' | `${AllowancePlan}+pack`;

export interface OverviewKey {
  key_prefix: string;
  created_at: string | null;
  plan: AccountPlan;
  allowance: { basis: unknown; limit: unknown; used: unknown; remaining: unknown } | null;
  credits: { remaining: number; purchased_total: number } | null;
  subscription: { plan: 'pro' | 'editor'; status: 'active'; manage_url: string } | null;
  calls_this_month: number;
  last_call_at: string | null;
  alerts: Array<{
    kind: 'quota_50' | 'quota_80' | 'quota_90' | 'quota_100' | 'credits_low';
    sent_at: string | null;
  }>;
  /**
   * Quand le compteur de cette clé repart à zéro (ISO 8601 UTC), pour une clé
   * dont le plafond se mesure au mois ; null pour une clé à crédits seuls ou
   * mesurée sur sa vie, dont rien ne repart à une date (27.11.2026).
   */
  resets_at: string | null;
  /**
   * Depuis quand ce compteur compte (ISO 8601 UTC) : le début de la période en
   * cours, déjà servi par `GET /v1/keys/usage`. Sert à la page du compte pour
   * dire le rythme moyen de la période (aucune donnée neuve : la même valeur
   * que `resets_at`, de la même fonction de période) ; null quand rien ne repart.
   */
  period_start: string | null;
  /**
   * Sur quoi repose cette date : « subscription » (le jour anniversaire de
   * l'abonnement), « calendar » (le 1er du mois, UTC) ; null quand rien ne repart.
   */
  resets_basis: 'subscription' | 'calendar' | null;
  /** Le jour de cette remise à zéro, « AAAA-MM-JJ » (jour de Zurich pour un abonnement ancré) ; null quand rien ne repart. */
  resets_on: string | null;
  /** Le quantième d'ancrage de l'abonnement (1 à 31), pour dire « le 31 de chaque mois » même en février ; null hors abonnement ancré. */
  renewal_day: number | null;
  /** Les alertes de quota de cette clé : seuils choisis et adresses ajoutées ; null pour une clé à crédits seuls. */
  alert_settings: {
    thresholds: number[];
    recipients: Array<{ email: string; status: 'pending' | 'confirmed' }>;
    max_recipients: number;
    /**
     * Faux pour une clé sans allocation mensuelle qui garde pourtant des
     * adresses ajoutées (abonnement terminé) : la page ne propose alors que de
     * les RETIRER.
     */
    configurable: boolean;
  } | null;
  /**
   * L'adresse de cette clé a-t-elle été PROUVÉE par un code (création avec
   * code, réclamation, signature d'agent, geste admin) ? Relecture de sécurité
   * du lot C1, point I1 : une clé peut porter l'adresse d'un tiers (première
   * clé d'un réseau créée sans code, adresse saisie chez Stripe ou dans un
   * achat USDC). La page n'offre alors la recharge qu'avec un avertissement,
   * pour qu'on ne recharge pas la clé d'un autre en croyant recharger la sienne.
   */
  address_proven: boolean;
  actions: {
    /** Les liens qui rechargent CETTE clé (lot B1). */
    topup: Record<'1k' | '5k' | '25k', string> | null;
    subscribe_pro: string | null;
    manage_subscription: string | null;
  };
}

export interface AccountOverview {
  email: string;
  session_expires_at: string;
  month: string;
  page: number;
  pages: number;
  keys: OverviewKey[];
  inactive_keys: number;
}

/** Le bloc d'usage d'une clé, tel que `/v1/keys/usage` le sert (`usageBlock`). */
export type UsageBuilder = (v: ApiKeyValidation) => Record<string, unknown>;

type KeyRow = ApiKeyValidationRow & {
  key_hash: string;
  key_prefix: string;
  created_at: string | null;
  stripe_subscription_id: string | null;
  /** La fin de l'abonnement (lot B2) : la clé reste active et garde l'identifiant. */
  subscription_ended_at?: string | null;
  claimed_at?: string | null;
  claim_method?: string | null;
};

/** Les preuves d'une boîte : un code vérifié, une signature d'agent, un geste admin. */
const MAILBOX_PROOFS = new Set(['email_code', 'agent_signature', 'admin']);

type OverviewRow = KeyRow & { last_call_at: string | null };

/**
 * La formule d'une clé, lue sur ses colonnes. Une clé à crédits est un pack ;
 * un abonnement est Pro, ou éditeur à partir du plafond OEM ; sinon, une
 * allocation propre au plus égale au palier gratuit est gratuite, et une
 * allocation relevée sans abonnement est « sur mesure ».
 *
 * Seule lecture de la formule : la page du compte et `GET /v1/admin/keys` (que
 * lit le relevé quotidien des clients) passent toutes deux par ici, pour qu'un
 * abonné Pro ne se lise jamais « gratuit » d'un côté et « Pro » de l'autre.
 */
export function planOf(
  row: Pick<
    KeyRow,
    | 'monthly_limit'
    | 'tier'
    | 'credits_remaining'
    | 'stripe_subscription_id'
    | 'subscription_ended_at'
  >,
): AccountPlan {
  const allowance = row.monthly_limit ?? ownAllowanceDefault(row.tier);
  const hasCredits = row.credits_remaining !== null;
  // Une clé à crédits sans allocation propre est un pack, et seulement cela.
  if (hasCredits && allowance <= 0) return 'pack';
  // Ni allocation ni crédits (une clé née d'un abonnement terminé) : jamais
  // « free », qui ferait lire une allocation gratuite à une clé qui répond 402
  // (relecture de la PR 264, D5).
  if (!hasCredits && allowance <= 0) return 'none';
  // Un abonnement VIVANT (lot B2) : une clé dont l'abonnement est terminé garde
  // l'identifiant mais a retrouvé son allocation d'avant.
  const base: AllowancePlan =
    row.stripe_subscription_id && !row.subscription_ended_at
      ? allowance >= OEM_MONTHLY_LIMIT
        ? 'editor'
        : 'pro'
      : allowance <= FREE_TIER_MONTHLY_LIMIT
        ? 'free'
        : 'custom';
  return hasCredits ? `${base}+pack` : base;
}

/**
 * Les réglages d'alerte d'une clé pour la vue d'ensemble. Une clé avec une
 * allocation mensuelle les a toujours ; une clé SANS allocation mensuelle n'a
 * rien à régler (null), sauf si elle garde des adresses ajoutées (abonnement
 * terminé, avant la purge quotidienne) : le titulaire les voit et peut les
 * retirer, rien de plus.
 */
function alertSettingsOf(row: KeyRow): OverviewKey['alert_settings'] {
  const monthly = (row.monthly_limit ?? ownAllowanceDefault(row.tier)) > 0;
  const recipients = listRecipients(row.key_hash);
  if (!monthly && recipients.length === 0) return null;
  return {
    thresholds: monthly ? readThresholds(row.key_hash) : [],
    recipients,
    max_recipients: MAX_ALERT_RECIPIENTS,
    configurable: monthly,
  };
}

/**
 * Tout ce que la page du compte montre pour une session : les clés ACTIVES de
 * l'adresse normalisée, hors clés regroupées en cohorte ou réétiquetées vers
 * une autre adresse (`STILL_THIS_ADDRESS`), cinquante par page, le dernier
 * appel d'abord. Les deux comptes (pages, clés désactivées) suivent le même
 * filtre.
 *
 * `usageOf` est le constructeur du bloc d'usage de `/v1/keys/usage`, passé par
 * la route plutôt qu'importé : il vit dans `src/routes/api-keys.ts`, et un
 * module de `lib/` n'importe pas une route. `allowance` en reprend quatre champs
 * sur une validation construite par `validationFromRow` : un chiffre ne peut
 * donc pas différer entre la clé collée et la clé vue depuis le compte.
 *
 * 🚨 `request_log` n'est lu qu'UNE fois par page, dans la requête des clés
 * elle-même : le dernier appel de chaque clé est une sous-requête qui descend
 * l'index `idx_request_log_key_prefix` par la fin (`ORDER BY id DESC LIMIT 1`,
 * l'identifiant croît avec l'heure d'écriture). Une adresse d'éditeur qui porte
 * des dizaines de clés coûte ainsi une recherche d'index par clé, jamais un
 * parcours de ses millions de lignes. Le rapport détaillé d'une clé, lui, se
 * charge à la demande (`findOwnedKey` puis `getKeyReport`).
 *
 * Le `+` de `+active = 1` est voulu : il interdit à SQLite de prendre l'index
 * `idx_api_keys_active` pour ce terme. Mesuré sur une base sans statistiques
 * ANALYZE (le service n'en lance jamais) : sans lui, le planificateur choisissait
 * cet index, presque toutes les clés étant actives, et parcourait donc toute la
 * table à chaque ouverture de la page ; avec lui, il descend
 * `idx_api_keys_email_norm`, quelques lignes par adresse.
 *
 * Jamais servis : la clé brute, `key_hash`, `lineage_hash`, les empreintes
 * d'adresse IP, `no_recredit`, `shield_episode`, `issued_by_us`, et aucune clé
 * d'une autre adresse normalisée. La requête ne sélectionne que ce qu'elle
 * rend, plus `key_hash`, qui ne sert qu'aux jointures et ne sort pas d'ici.
 */
export function buildOverview(
  session: AccountSession,
  page: number,
  usageOf: UsageBuilder,
): AccountOverview {
  const db = accountDB();
  const counts = db
    .prepare(
      `SELECT COALESCE(SUM(CASE WHEN active = 1 THEN 1 ELSE 0 END), 0) AS live,
              COALESCE(SUM(CASE WHEN active = 0 THEN 1 ELSE 0 END), 0) AS dead
         FROM api_keys WHERE email_norm = ? AND ${NOT_A_COHORT} AND ${STILL_THIS_ADDRESS}`,
    )
    .get(session.emailNorm) as { live: number; dead: number };
  const pages = Math.max(1, Math.ceil(counts.live / OVERVIEW_PAGE_SIZE));
  const period = currentPeriodFor('');
  const month = period.month;

  const rows = db
    .prepare(
      `SELECT key_hash, key_prefix, created_at, stripe_subscription_id, subscription_ended_at,
              claimed_at, claim_method,
              ${API_KEY_VALIDATION_COLUMNS},
              (SELECT r.created_at FROM request_log r
                WHERE r.key_prefix = api_keys.key_prefix
                ORDER BY r.id DESC LIMIT 1) AS last_call_at
         FROM api_keys
        WHERE email_norm = ? AND +active = 1 AND ${NOT_A_COHORT} AND ${STILL_THIS_ADDRESS}
        ORDER BY last_call_at IS NULL, last_call_at DESC, created_at DESC, id DESC
        LIMIT ? OFFSET ?`,
    )
    .all(session.emailNorm, OVERVIEW_PAGE_SIZE, (page - 1) * OVERVIEW_PAGE_SIZE) as OverviewRow[];

  const hashes = rows.map((r) => r.key_hash);
  const monthCalls = new Map<string, number>();
  const alerts = new Map<string, OverviewKey['alerts']>();
  if (hashes.length > 0) {
    const marks = hashes.map(() => '?').join(',');
    for (const u of db
      .prepare(`SELECT key_hash, count FROM api_usage WHERE month = ? AND key_hash IN (${marks})`)
      .all(month, ...hashes) as Array<{ key_hash: string; count: number }>) {
      monthCalls.set(u.key_hash, u.count);
    }
    // Deux familles de lignes dans `quota_notices` : un mois « AAAA-MM » est
    // l'alerte des 80 % d'une allocation mensuelle ; `credits-<total>` est
    // celle des 10 % restants d'un pack. Toute autre forme n'est pas montrée.
    for (const n of db
      .prepare(
        `SELECT key_hash, month, sent_at FROM quota_notices
          WHERE key_hash IN (${marks}) ORDER BY sent_at DESC`,
      )
      .all(...hashes) as Array<{ key_hash: string; month: string; sent_at: string | null }>) {
      const kind = /^\d{4}-\d{2}$/.test(n.month)
        ? 'quota_80'
        : n.month.startsWith(CREDITS_NOTICE_LOCK_PREFIX)
          ? 'credits_low'
          : null;
      if (!kind) continue;
      const list = alerts.get(n.key_hash) ?? [];
      list.push({ kind, sent_at: toIso(n.sent_at) });
      alerts.set(n.key_hash, list);
    }
    // Les alertes des autres seuils (50, 90, 100 %) : une table à part,
    // `quota_threshold_notices`. Les lignes `ops-…` sont les messages de
    // l'exploitant, jamais montrées au client.
    for (const n of db
      .prepare(
        `SELECT key_hash, period, threshold, sent_at FROM quota_threshold_notices
          WHERE key_hash IN (${marks}) ORDER BY sent_at DESC`,
      )
      .all(...hashes) as Array<{
      key_hash: string;
      period: string;
      threshold: number;
      sent_at: string | null;
    }>) {
      // « AAAA-MM » (mois civil) ou « AAAA-MM-JJ » (période d'un abonnement ancré).
      if (!/^\d{4}-\d{2}(-\d{2})?$/.test(n.period) || !isAlertThreshold(n.threshold)) continue;
      const list = alerts.get(n.key_hash) ?? [];
      list.push({
        kind: `quota_${n.threshold}` as OverviewKey['alerts'][number]['kind'],
        sent_at: toIso(n.sent_at),
      });
      alerts.set(n.key_hash, list);
    }
    // Du plus récent au plus ancien, toutes sources mêlées.
    for (const list of alerts.values()) {
      list.sort((a, b) => (b.sent_at ?? '').localeCompare(a.sent_at ?? ''));
    }
  }

  const keys = rows.map((row): OverviewKey => {
    const plan = planOf(row);
    const block = usageOf(validationFromRow(row.key_hash, row));
    const hasCredits = row.credits_remaining !== null;
    // Une clé à crédits SANS allocation propre : son `limit` n'est opposé à
    // rien. Une clé mixte (lot B1) montre les deux blocs.
    const isCreditKey = hasCredits && (row.monthly_limit ?? ownAllowanceDefault(row.tier)) <= 0;
    const topupBlock = block.topup as {
      by_card?: Record<'1k' | '5k' | '25k', string>;
      pro?: string;
    } | null;
    const topup = topupBlock?.by_card;
    const subscription =
      plan === 'pro' || plan === 'editor'
        ? { plan, status: 'active' as const, manage_url: PRO_PORTAL_URL }
        : null;
    return {
      key_prefix: row.key_prefix,
      created_at: toIso(row.created_at),
      plan,
      // Une clé à crédits n'a pas d'allocation propre : son `limit` n'est
      // opposé à rien (basis « credits »), et le montrer ferait lire un plafond
      // qui n'existe pas. Son solde est dans `credits`.
      allowance: isCreditKey
        ? null
        : {
            basis: block.basis,
            limit: block.limit,
            used: block.used,
            remaining: block.remaining,
          },
      credits: hasCredits
        ? { remaining: row.credits_remaining as number, purchased_total: row.credits_total ?? 0 }
        : null,
      subscription,
      calls_this_month: monthCalls.get(row.key_hash) ?? 0,
      last_call_at: toIso(row.last_call_at),
      alerts: alerts.get(row.key_hash) ?? [],
      resets_at: typeof block.resets_at === 'string' ? block.resets_at : null,
      period_start: typeof block.period_start === 'string' ? block.period_start : null,
      resets_on: typeof block.resets_on === 'string' ? block.resets_on : null,
      renewal_day: typeof block.renewal_day === 'number' ? block.renewal_day : null,
      resets_basis:
        block.period_basis === 'subscription' || block.period_basis === 'calendar'
          ? block.period_basis
          : null,
      // Les seuils n'ont de sens que pour une allocation mensuelle : une clé à
      // crédits seuls n'a rien à régler (son alerte est celle des 10 % du pack).
      alert_settings: alertSettingsOf(row),
      address_proven:
        !!row.claimed_at && !!row.claim_method && MAILBOX_PROOFS.has(row.claim_method),
      // `topup` depuis le lot B1 : les liens portent la référence de la clé.
      // `subscribe_pro` depuis le lot B2 : le lien Pro porteur de la même
      // référence pose l'abonnement sur CETTE clé ; absent quand elle en porte
      // déjà un vivant (le bloc `topup` ne le donne alors pas). Même mise en
      // garde qu'une recharge quand l'adresse n'est pas prouvée (I1). Le
      // portail Stripe est une page de connexion par e-mail, sans secret.
      actions: {
        topup: topup ?? null,
        subscribe_pro: topupBlock?.pro ?? null,
        manage_subscription: subscription ? PRO_PORTAL_URL : null,
      },
    };
  });

  return {
    email: session.emailDisplay,
    session_expires_at: session.expiresAt,
    month,
    page,
    pages,
    keys,
    inactive_keys: counts.dead,
  };
}

/**
 * La clé ACTIVE de ce préfixe, si elle appartient à l'adresse de la session ;
 * null sinon, que le préfixe soit inconnu, désactivé, regroupé en cohorte,
 * réétiqueté ou à une autre adresse. Une seule requête dans tous les cas : la
 * route rend le même 404, dans le même temps, pour un préfixe inconnu et pour
 * celui d'un autre.
 */
export function findOwnedKey(
  emailNorm: string,
  keyPrefix: string,
): { keyPrefix: string; validation: ApiKeyValidation } | null {
  const row = accountDB()
    .prepare(
      `SELECT key_hash, key_prefix, ${API_KEY_VALIDATION_COLUMNS}
         FROM api_keys
        WHERE key_prefix = ? AND email_norm = ? AND active = 1 AND ${NOT_A_COHORT}
          AND ${STILL_THIS_ADDRESS}
        LIMIT 1`,
    )
    .get(keyPrefix, emailNorm) as
    (ApiKeyValidationRow & { key_hash: string; key_prefix: string }) | undefined;
  if (!row) return null;
  return { keyPrefix: row.key_prefix, validation: validationFromRow(row.key_hash, row) };
}

// ─── Les achats de l'adresse, pour ses reçus (28.09.2026) ────────────────────

/** Achats au plus dans la liste des reçus, les plus récents d'abord. */
export const RECEIPTS_LIMIT = 100;

/**
 * Les issues d'un achat dont l'argent est passé, remboursés et disputés
 * compris : le reçu d'un paiement existe dès l'encaissement, et Stripe le tient
 * à jour d'un remboursement. `pending` et `failed` n'ont rien encaissé.
 */
const RECEIPT_OUTCOMES_SQL =
  "('credited', 'minted', 'minted_fallback', 'attached', 'reinstated', 'refunded', 'disputed')";

/**
 * La référence d'un achat servie à la page : `rcpt_` et 24 caractères
 * hexadécimaux, tirés de l'empreinte de sa référence de paiement.
 *
 * Pourquoi pas l'identifiant de la ligne : c'est le compteur global des achats,
 * et deux achats d'un même client à un mois d'écart lui donneraient le nombre
 * de ventes entre les deux (relecture de sécurité du 28.09.2026, M5). La
 * référence de paiement (`stripe:<session>` ou `x402:<référence>`) n'est jamais
 * servie : une session Stripe ouvre la vue unique d'une clé brute. Son empreinte
 * ne se remonte pas, et une référence ne donne rien à qui ne possède pas l'achat.
 */
export const RECEIPT_REF_PATTERN = /^rcpt_[0-9a-f]{24}$/;

export function receiptRefOf(paymentRef: string): string {
  return 'rcpt_' + sha256(`ibanforge-receipt\n${paymentRef}`).slice(0, 24);
}

/**
 * QUI VOIT QUEL ACHAT, en un seul fragment SQL (deux paramètres : l'adresse
 * normalisée de la session, deux fois). Éprouvé par la relecture de sécurité du
 * 28.09.2026 (I1, M1, M2), sur base jetable, avant d'être repris ici tel quel.
 *
 *  - Un achat PAR CARTE qui porte l'adresse du PAYEUR (`payer_email`, celle que
 *    Checkout a recueillie) appartient à cette adresse, et à elle seule. C'est
 *    l'adresse à laquelle Stripe adresse son reçu : la personne qui prouve
 *    qu'elle lit cette boîte voit ce que Stripe lui aurait envoyé. Le
 *    propriétaire d'une clé rechargée par un tiers ne voit donc pas le reçu du
 *    tiers.
 *  - Un achat par carte SANS payeur n'appartient à l'adresse de sa clé que s'il
 *    a été rattrapé (`backfilled`, écrit avant le registre). Une ligne carte
 *    écrite par le webhook porte toujours l'adresse de Checkout : sans elle,
 *    c'est un payeur effacé par l'outil d'oubli (`scripts/forget-customer.cjs`
 *    met l'adresse à NULL) ou une anomalie, et la ligne n'est à personne. Sans
 *    cette garde, l'effacement d'un payeur tiers donnait son reçu au
 *    propriétaire de la clé (I1).
 *  - Un achat USDC appartient à l'adresse de sa clé, jamais à l'adresse libre
 *    de son corps, que personne n'a vérifiée (relecture de la PR 259, D6 ; M2).
 *    Une clé frappée par un achat USDC porte d'ailleurs cette adresse.
 *  - « L'adresse de sa clé » : celle de la clé SERVIE à l'achat (`p.key_hash`),
 *    active ou non, jamais celle d'une autre clé de la lignée (M1 : après une
 *    rotation puis le réétiquetage de la clé active, l'ancienne adresse voyait
 *    les achats de la nouvelle). Avec les filtres de la vue d'ensemble, écrits
 *    ici sur l'alias `k` : ni cohorte, ni clé réétiquetée vers une autre
 *    adresse. `key_hash` existe dans les deux tables : toujours qualifié.
 *
 * Un pack que nous avons offert (`issued_by_us`) n'a rien encaissé : jamais
 * listé comme un achat.
 *
 * Coût (M4) : la table des achats est parcourue en entier (le `CASE` et la
 * normalisation en JS empêchent tout index), une lecture synchrone de l'ordre
 * de 5 ms à 10 000 lignes et 50 ms à 100 000, mesurée sur base jetable. Au-delà
 * de 10 000 lignes, écrire une colonne
 * `payer_email_norm` indexée et réunir deux lectures indexées.
 */
const OWNED_PURCHASE_SQL = `p.outcome IN ${RECEIPT_OUTCOMES_SQL}
   AND p.issued_by_us = 0
   AND (CASE WHEN p.rail = 'card' AND NULLIF(TRIM(p.payer_email), '') IS NOT NULL
             THEN account_email_norm(p.payer_email) = ?
             ELSE (p.rail <> 'card' OR p.backfilled = 1)
                  AND EXISTS (SELECT 1 FROM api_keys k
                               WHERE k.key_hash = p.key_hash AND k.email_norm = ?
                                 AND k.email NOT LIKE '%@cohorte.invalid'
                                 AND (k.email = k.email_norm OR account_email_norm(k.email) = k.email_norm))
        END)`;

export interface OwnedPurchase {
  id: number;
  /** La référence servie à la page (`receiptRefOf`), jamais l'identifiant de la ligne. */
  ref: string;
  rail: 'card' | 'usdc';
  kind: 'pack' | 'subscription';
  outcome: string;
  key_prefix: string;
  credits: number | null;
  /** `bundle` de la ligne : la taille d'un pack, la formule d'un abonnement (`pro`, `oem`). */
  bundle: string | null;
  amount_minor: number | null;
  currency: string | null;
  /** ISO 8601, UTC : le règlement quand il est connu, sinon l'écriture de la ligne. */
  paid_at: string | null;
  stripe_session_id: string | null;
}

type OwnedPurchaseRow = Omit<OwnedPurchase, 'paid_at'> & {
  created_at: string | null;
  settled_at: string | null;
};

const OWNED_PURCHASE_COLUMNS = `p.id, account_receipt_ref(p.payment_ref) AS ref, p.rail, p.kind,
       p.outcome, p.key_prefix, p.credits, p.bundle, p.amount_minor, p.currency, p.created_at,
       p.settled_at, p.stripe_session_id`;

function toOwnedPurchase(row: OwnedPurchaseRow): OwnedPurchase {
  const { created_at, settled_at, ...rest } = row;
  return { ...rest, paid_at: toIso(settled_at ?? created_at) };
}

/**
 * Les achats de l'adresse de la session, les plus récents d'abord,
 * `RECEIPTS_LIMIT` au plus. Ne sélectionne ni le payeur, ni la lignée, ni la
 * référence de recharge, ni l'adresse d'un portefeuille.
 */
export function listOwnedPurchases(emailNorm: string): OwnedPurchase[] {
  const rows = accountDB()
    .prepare(
      `SELECT ${OWNED_PURCHASE_COLUMNS}
         FROM key_purchases p
        WHERE ${OWNED_PURCHASE_SQL}
        ORDER BY COALESCE(p.settled_at, p.created_at) DESC, p.id DESC
        LIMIT ?`,
    )
    .all(emailNorm, emailNorm, RECEIPTS_LIMIT) as OwnedPurchaseRow[];
  return rows.map(toOwnedPurchase);
}

/**
 * L'achat de cette référence (`receiptRefOf`), s'il appartient à l'adresse de
 * la session ; null sinon, qu'il n'existe pas, qu'il soit à une autre adresse ou
 * qu'il n'ait rien encaissé. Une seule requête dans tous les cas, comme
 * `findOwnedKey` : le même parcours, donc le même temps, pour une référence
 * inconnue et pour celle d'un autre.
 */
export function findOwnedPurchase(emailNorm: string, ref: string): OwnedPurchase | null {
  if (!RECEIPT_REF_PATTERN.test(ref)) return null;
  const row = accountDB()
    .prepare(
      `SELECT ${OWNED_PURCHASE_COLUMNS}
         FROM key_purchases p
        WHERE account_receipt_ref(p.payment_ref) = ? AND ${OWNED_PURCHASE_SQL}
        LIMIT 1`,
    )
    .get(ref, emailNorm, emailNorm) as OwnedPurchaseRow | undefined;
  return row ? toOwnedPurchase(row) : null;
}
