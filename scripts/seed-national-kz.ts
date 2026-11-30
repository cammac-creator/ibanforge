/**
 * La liste kazakhe : « Справочник БИК РК », le répertoire des BIC de la République du
 * Kazakhstan que la Banque nationale (NBRK) publie sur sa page des systèmes de paiement.
 *
 *   SEED_FAMILY=restricted npx tsx scripts/seed-national.ts KZ   # chaîne privée seulement
 *
 * ## Pourquoi par la surcouche privée (règle du 28/10/2026, case 2)
 *
 * La page ne porte aucune condition de réutilisation (lue le 30/11/2026) et son robots.txt
 * n'interdit pas cette adresse : case 2 de la grille (docs/data-sources.md). Servie depuis
 * le fichier privé du serveur, source citée avec le jour de lecture, retirée dans les 48
 * heures sur demande (`RESTRICTED_WITHDRAWN=nationalbank.kz`). Aucune ligne n'entre dans ce
 * dépôt : les tests n'utilisent que des participants inventés.
 *
 * ## Le code, et pourquoi c'est celui de l'IBAN
 *
 * La colonne « Код банка » porte trois chiffres : les positions 5 à 7 de l'IBAN kazakh
 * (format SWIFT `3!n13!c`). Le chargeur refuse un code qui n'a pas trois chiffres, et un code
 * donné à deux lignes.
 *
 * ## Le BIC
 *
 * Un BIC n'est gardé que s'il a la forme d'un BIC kazakh (positions 5 et 6 : `KZ`). La liste
 * porte aussi des participants étrangers (par exemple un établissement interétatique de
 * Moscou, BIC `…RUMM`) : leur nom est servi, jamais leur BIC (`bic: null`).
 *
 * ## Le nom
 *
 * En russe, tel que publié (entités HTML décodées, espaces repliés) : aucune translittération
 * n'est inventée ici, comme pour les noms bulgares et mongols.
 *
 * ## La date
 *
 * La page n'affiche aucune édition : `as_of` est le jour de lecture, et le crédit le dit
 * comme tel (« read by IBANforge on »), jamais « publié le ».
 *
 * ## Partiel
 *
 * La liste nomme les participants qui ont un BIC, pas l'attribution de l'espace des codes :
 * un code absent garde la réponse d'avant, jamais `not_allocated` (NON_EXHAUSTIVE_REGISTERS,
 * enrich.ts). Là où la carte composite porte déjà une clé kazakhe (copie ibancalculator), la
 * liste officielle gagne.
 */
import { readCappedBody } from './bounded-read.js';

/** La page, qui porte le tableau. */
export const KZ_PAGE = 'https://nationalbank.kz/ru/page/spravochnik-bik-rk-ps';

/** Le crédit stocké avec chaque ligne ; le jour de lecture est ajouté par centralBankListCredit. */
export const KZ_SOURCE =
  'National Bank of Kazakhstan (NBRK), directory of BIC of the Republic of Kazakhstan (Справочник БИК РК), https://nationalbank.kz';

/** Plafond : la page lue le 30/11/2026 pèse 0,7 Mo. */
export const MAX_PAGE_BYTES = 4 * 1024 * 1024;
const TIMEOUT_MS = 60_000;
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)';

export interface KazakhstanEntry {
  code: string;
  name: string;
  bic: string | null;
  street: null;
  post_code: null;
  town: null;
  lei: null;
  source: string;
  as_of: string;
}

/** Les entités HTML que la page emploie dans un nom, décodées ; une autre entité est refusée. */
export function decodeEntities(text: string): string {
  return text.replace(/&(#\d{1,6}|#x[0-9a-f]{1,6}|[a-z]{2,8});/gi, (all, body: string) => {
    const named: Record<string, string> = {
      quot: '"',
      amp: '&',
      lt: '<',
      gt: '>',
      apos: "'",
      nbsp: ' ',
      laquo: '«',
      raquo: '»',
    };
    if (body.startsWith('#x')) return String.fromCodePoint(parseInt(body.slice(2), 16));
    if (body.startsWith('#')) return String.fromCodePoint(parseInt(body.slice(1), 10));
    const value = named[body.toLowerCase()];
    if (value === undefined) throw new Error(`KZ: unknown HTML entity ${all}; layout changed`);
    return value;
  });
}

/** Le texte d'une cellule : balises ôtées, entités décodées, espaces repliés. */
function cellText(html: string): string {
  return decodeEntities(html.replace(/<[^>]*>/g, ' '))
    .replace(/\s+/gu, ' ')
    .trim();
}

export interface KazakhstanRow {
  n: number;
  bic: string;
  /** Le code de banque, trois chiffres, tel que publié. */
  code: string;
  name: string;
}

/** Un BIC à la forme d'un BIC kazakh : huit ou onze caractères, pays KZ en positions 5 et 6. */
export function kazakhBic(raw: string): { bic: string | null; dropped: string | null } {
  const b = raw.replace(/\s/g, '').toUpperCase();
  if (b === '') return { bic: null, dropped: null };
  if (!/^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(b)) return { bic: null, dropped: 'not_a_bic' };
  if (b.slice(4, 6) !== 'KZ') return { bic: null, dropped: 'foreign_bic' };
  return { bic: b, dropped: null };
}

/** La plus grande page admise ; au-delà, le texte n'a plus la forme attendue. */
const MAX_ROWS = 400;

/**
 * Les lignes du tableau de la page. Un seul tableau attendu, avec l'en-tête « Код банка » :
 * plusieurs, aucun, une ligne sans quatre cellules, des numéros d'ordre qui ne se suivent
 * pas, un code qui n'a pas trois chiffres, un code ou un BIC en double, un nom vide : échec.
 */
export function parseKazakhstanPage(html: string): KazakhstanRow[] {
  const tables = [...html.matchAll(/<table\b[\s\S]*?<\/table>/gi)].map((m) => m[0]);
  const candidates = tables.filter((t) => /Код\s+банка/u.test(t));
  if (candidates.length !== 1)
    throw new Error(
      `KZ: expected one table with a « Код банка » column, found ${candidates.length}`,
    );
  const rows: KazakhstanRow[] = [];
  const codes = new Set<string>();
  const bics = new Set<string>();
  let headerSeen = false;
  for (const tr of candidates[0].matchAll(/<tr\b[\s\S]*?<\/tr>/gi)) {
    const cells = [...tr[0].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((m) =>
      cellText(m[1]),
    );
    if (cells.length === 0) continue;
    if (/Код\s+банка/u.test(cells.join(' '))) {
      headerSeen = true;
      continue;
    }
    // La ligne de numérotation des colonnes (« 1 2 3 4 ») qui suit l'en-tête.
    if (cells.length === 4 && cells.join(' ') === '1 2 3 4') continue;
    if (!headerSeen) throw new Error('KZ: a row before the table header; layout changed');
    if (cells.length !== 4) throw new Error(`KZ: a row has ${cells.length} cells instead of 4`);
    const [n, bic, code, name] = cells;
    if (!/^\d{1,3}$/.test(n) || Number(n) !== rows.length + 1)
      throw new Error(`KZ: row ${rows.length + 1} expected, read "${n}"`);
    if (!/^\d{3}$/.test(code)) throw new Error(`KZ: row ${n} has a code that is not 3 digits`);
    if (codes.has(code)) throw new Error(`KZ: code ${code} listed twice`);
    codes.add(code);
    if (bic) {
      if (bics.has(bic)) throw new Error(`KZ: BIC ${bic} listed twice`);
      bics.add(bic);
    }
    if (!name) throw new Error(`KZ: code ${code} has no name`);
    rows.push({ n: Number(n), bic, code, name });
    if (rows.length > MAX_ROWS) throw new Error(`KZ: more than ${MAX_ROWS} rows; layout changed`);
  }
  if (!headerSeen) throw new Error('KZ: table header not found, layout changed');
  if (rows.length === 0) throw new Error('KZ: no participant row under the header');
  return rows;
}

/** Les lignes servies : le code de l'IBAN, le nom tel que publié, le BIC kazakh seulement. */
export function buildKazakhstanRegister(
  rows: KazakhstanRow[],
  readOn: string,
): { entries: KazakhstanEntry[]; notes: string[] } {
  const notes: string[] = [];
  const entries: KazakhstanEntry[] = [];
  for (const row of rows) {
    const { bic, dropped } = kazakhBic(row.bic);
    if (dropped) notes.push(`${row.code}: published BIC dropped (${dropped})`);
    entries.push({
      code: row.code,
      name: row.name,
      bic,
      street: null,
      post_code: null,
      town: null,
      lei: null,
      source: KZ_SOURCE,
      as_of: readOn,
    });
  }
  entries.sort((a, b) => a.code.localeCompare(b.code));
  return { entries, notes };
}

/** Une lecture plafonnée : l'adresse et le plafond d'octets ; lève `HTTP <statut>` sur un refus. */
export type KzFetch = (url: string, maxBytes: number) => Promise<Buffer>;

async function fetchCapped(url: string, maxBytes: number): Promise<Buffer> {
  const res = await fetch(url, {
    redirect: 'follow',
    headers: { 'User-Agent': UA },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`KZ: ${url} -> HTTP ${res.status}`);
  return readCappedBody(res, maxBytes, `KZ: ${url}`);
}

/** La liste lue en ligne : la page, son tableau, les lignes servies. */
export async function readKazakhstanLive(
  get: KzFetch = fetchCapped,
  readOn: string = new Date().toISOString().slice(0, 10),
): Promise<{ entries: KazakhstanEntry[]; notes: string[] }> {
  const page = (await get(KZ_PAGE, MAX_PAGE_BYTES)).toString('utf8');
  return buildKazakhstanRegister(parseKazakhstanPage(page), readOn);
}
