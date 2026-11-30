/**
 * La liste ukrainienne : le jeu ouvert « get_data_branch » de la Banque nationale d'Ukraine
 * (NBU), les banques et leurs agences, avec le MFO de chacune.
 *
 *   SEED_FAMILY=restricted npx tsx scripts/seed-national.ts UA   # chaîne privée seulement
 *
 * ## Pourquoi par la surcouche privée (règle du 28/10/2026, case 2)
 *
 * Le jeu ne porte aucune condition de réutilisation lue le 30/11/2026 (la page du portail
 * ouvert n'en dit rien, son robots.txt n'interdit rien) : case 2 de la grille
 * (docs/data-sources.md). Servi depuis le fichier privé du serveur, source citée avec le jour
 * de lecture, retiré dans les 48 heures sur demande (`RESTRICTED_WITHDRAWN=bank.gov.ua`).
 * Aucune ligne n'entre dans ce dépôt : les tests n'utilisent que des banques inventées.
 *
 * ## Le code, et pourquoi c'est celui de l'IBAN
 *
 * Le code de banque de l'IBAN ukrainien est le MFO à six chiffres (positions 5 à 10,
 * format SWIFT `6!n19!c`) : `GLMFO` dans le jeu, le MFO de la banque tête. Seules les
 * banques TÊTES (`TYP` = 0) sont servies : les directions régionales, les représentations et
 * les agences portent le `GLMFO` de leur banque, jamais un MFO d'IBAN qui leur serait propre.
 * Le chargeur refuse un MFO qui n'a pas six chiffres, et un MFO donné à deux têtes.
 *
 * ## Le statut : en activité, ou en liquidation
 *
 * `N_STAN` dit « Нормальний » (en activité) ou « Ліквідація » (en liquidation) pour les
 * têtes ; `D_STAN` est la date depuis laquelle la banque est dans cet état.
 * - Une tête en activité va dans `national_bank_codes` : elle est nommée.
 * - Une tête en liquidation va dans la table des codes radiés (RETIRED_TABLE,
 *   `national_bank_codes_retired`, la même que celle de l'Italie) : `retired_on` est la date
 *   que le jeu donne, la réponse dit « retired » et le texte dit que la liste la donne en
 *   liquidation. Elle n'est jamais servie comme une banque vivante, et jamais écartée en silence.
 * - Un autre statut sur une tête, une date de statut absente ou illisible pour une tête en
 *   liquidation : échec. Le jeu a un troisième statut (« Тимчасово призупинено діяльність »),
 *   qui ne porte, dans l'édition lue, que des agences ; une tête qui l'aurait ferait échouer le
 *   chargeur plutôt que d'être servie sans qu'on sache ce qu'elle est.
 *
 * ## Le nom
 *
 * `SHORTNAME`, en ukrainien, tel que publié (espaces repliés), sinon `NAME_E`. Aucune
 * translittération n'est inventée ici.
 *
 * ## Pas de BIC
 *
 * Le jeu n'en publie aucun : `bic: null`. Un code listé garde la clé de la carte composite
 * quand elle en porte une (quatorze clés publiques ukrainiennes, enrich.ts).
 *
 * ## La date
 *
 * Le jeu n'affiche aucune édition : `as_of` est le jour de lecture, et le crédit le dit comme
 * tel (« read by IBANforge on »). La date d'un statut (`D_STAN`) est celle de la banque, pas celle
 * de l'édition.
 *
 * ## Partiel
 *
 * La liste nomme des banques, pas l'attribution de l'espace des MFO : un code absent garde la
 * réponse d'avant, jamais `not_allocated`.
 */
import { readCappedBody } from './bounded-read.js';

/** L'API ouverte de la Banque nationale d'Ukraine. */
export const UA_URL = 'https://bank.gov.ua/NBU_BankInfo/get_data_branch?json';

/** Le crédit stocké avec chaque ligne ; le jour de lecture est ajouté par centralBankListCredit. */
export const UA_SOURCE =
  'National Bank of Ukraine (NBU), open data set of banks and their branches (get_data_branch), https://bank.gov.ua';

/** Plafond : le jeu lu le 30/11/2026 pèse 6,2 Mo ; ses 5 662 lignes sont presque toutes des agences. */
export const MAX_BYTES = 25 * 1024 * 1024;
/** Le plus grand nombre de lignes admis, têtes et agences ; au-delà, le jeu n'a plus la forme attendue. */
export const MAX_ROWS = 60_000;
const TIMEOUT_MS = 120_000;
const UA_HEADER = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)';

export interface UkraineEntry {
  code: string;
  name: string;
  bic: null;
  street: null;
  post_code: null;
  town: null;
  lei: null;
  source: string;
  as_of: string;
}

/** Une banque tête que le jeu dit en liquidation, au format de `national_bank_codes_retired`. */
export interface UkraineRetired {
  code: string;
  name: string;
  /** 'AAAA-MM-JJ' : la date de statut que le jeu donne. */
  retired_on: string;
  successor_code: null;
  successor_name: null;
  source: string;
  as_of: string;
}

const STATUS_ACTIVE = 'Нормальний';
const STATUS_LIQUIDATION = 'Ліквідація';

/** « 25.02.2022 » → « 2022-02-25 », ou null si ce n'est pas une date du calendrier. */
export function ukrainianDate(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(raw.trim());
  if (!m) return null;
  const iso = `${m[3]}-${m[2]}-${m[1]}`;
  const d = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== iso ? null : iso;
}

/** Un nom : espaces repliés ; vide si la valeur n'est pas un texte. */
function clean(v: unknown): string {
  return typeof v === 'string' ? v.replace(/\s+/gu, ' ').trim() : '';
}

/**
 * Les banques têtes du jeu, servies ou radiées. Échoue plutôt que deviner : le jeu n'est pas un
 * tableau de lignes, une tête a un MFO qui n'a pas six chiffres, un MFO est donné à deux têtes,
 * un statut inconnu, une tête en liquidation sans date, un nom absent.
 */
export function buildUkraineRegister(
  rows: unknown,
  readOn: string,
): { entries: UkraineEntry[]; retired: UkraineRetired[]; notes: string[] } {
  if (!Array.isArray(rows)) throw new Error('UA: the data set is not an array; layout changed');
  if (rows.length > MAX_ROWS) throw new Error(`UA: more than ${MAX_ROWS} rows; layout changed`);
  const entries: UkraineEntry[] = [];
  const retired: UkraineRetired[] = [];
  const codes = new Set<string>();
  let heads = 0;
  for (const row of rows as Array<Record<string, unknown>>) {
    if (row === null || typeof row !== 'object')
      throw new Error('UA: a row is not an object; layout changed');
    if (row.TYP !== 0) continue;
    heads += 1;
    const code = String(row.GLMFO ?? '').trim();
    if (!/^\d{6}$/.test(code)) throw new Error(`UA: a head office has a MFO that is not 6 digits`);
    if (codes.has(code)) throw new Error(`UA: MFO ${code} listed twice`);
    codes.add(code);
    const name = clean(row.SHORTNAME) || clean(row.NAME_E);
    if (!name) throw new Error(`UA: MFO ${code} has no name`);
    const status = clean(row.N_STAN);
    if (status === STATUS_ACTIVE) {
      entries.push({
        code,
        name,
        bic: null,
        street: null,
        post_code: null,
        town: null,
        lei: null,
        source: UA_SOURCE,
        as_of: readOn,
      });
    } else if (status === STATUS_LIQUIDATION) {
      const retiredOn = ukrainianDate(row.D_STAN);
      if (!retiredOn) throw new Error(`UA: MFO ${code} is in liquidation without a valid date`);
      retired.push({
        code,
        name,
        retired_on: retiredOn,
        successor_code: null,
        successor_name: null,
        source: UA_SOURCE,
        as_of: readOn,
      });
    } else {
      throw new Error(`UA: MFO ${code} has a status that is neither active nor in liquidation`);
    }
  }
  if (heads === 0) throw new Error('UA: no head office in the data set; layout changed');
  entries.sort((a, b) => a.code.localeCompare(b.code));
  retired.sort((a, b) => a.code.localeCompare(b.code));
  return {
    entries,
    retired,
    notes: [
      `${heads} head offices: ${entries.length} in operation, ${retired.length} in liquidation`,
    ],
  };
}

/** Une lecture plafonnée : l'adresse et le plafond d'octets ; lève `HTTP <statut>` sur un refus. */
export type UaFetch = (url: string, maxBytes: number) => Promise<Buffer>;

async function fetchCapped(url: string, maxBytes: number): Promise<Buffer> {
  const res = await fetch(url, {
    redirect: 'follow',
    headers: { 'User-Agent': UA_HEADER },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`UA: ${url} -> HTTP ${res.status}`);
  return readCappedBody(res, maxBytes, `UA: ${url}`);
}

/** La liste lue en ligne : le jeu, ses banques têtes, en activité et en liquidation. */
export async function readUkraineLive(
  get: UaFetch = fetchCapped,
  readOn: string = new Date().toISOString().slice(0, 10),
): Promise<{ entries: UkraineEntry[]; retired: UkraineRetired[]; notes: string[] }> {
  const body = (await get(UA_URL, MAX_BYTES)).toString('utf8');
  let rows: unknown;
  try {
    rows = JSON.parse(body);
  } catch {
    throw new Error('UA: the data set is not valid JSON; layout changed');
  }
  return buildUkraineRegister(rows, readOn);
}
