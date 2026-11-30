/**
 * La liste géorgienne : « IBAN Bank Codes », les participants du système de règlement brut
 * en temps réel (RTGS) avec leur code IBAN à deux lettres, que la Banque nationale de
 * Géorgie (NBG) publie sur sa page des systèmes de paiement.
 *
 *   SEED_FAMILY=restricted npx tsx scripts/seed-national.ts GE   # chaîne privée seulement
 *
 * ## Pourquoi par la surcouche privée (règle du 28/10/2026, case 2)
 *
 * La page ne porte aucune condition de réutilisation lue le 30/11/2026, et son robots.txt
 * autorise tout sauf `/generate-structure-pdf/` : case 2 de la grille (docs/data-sources.md).
 * Servie depuis le fichier privé du serveur, source citée avec la date de l'édition, retirée
 * dans les 48 heures sur demande (`RESTRICTED_WITHDRAWN=nbg.gov.ge`). Aucune ligne n'entre
 * dans ce dépôt : les tests n'utilisent que des participants inventés.
 *
 * ## Le code, et pourquoi c'est celui de l'IBAN
 *
 * La colonne « IBAN Code » porte deux lettres : les positions 5 et 6 de l'IBAN géorgien
 * (format SWIFT `2!a16!n`). Le chargeur refuse un code qui n'est pas fait de deux lettres,
 * et un code donné à deux lignes.
 *
 * ## La source lue : le tableau de la page
 *
 * La page (Next.js) porte son tableau dans le JSON de `__NEXT_DATA__` (`dataset`) et le nom
 * du fichier XLSX d'où il vient (`file`, « …-190625.xlsx »). Le tableau de la page est lu ;
 * le fichier connu (GE_FALLBACK_URL) ne sert que si la PAGE ne répond pas (refus HTTP,
 * réseau, délai), comme pour le Danemark.
 *
 * ## La date
 *
 * Le nom du fichier porte la date de son édition, jour, mois et année sur deux chiffres
 * (« 190625 », le 19/06/2025) : c'est `as_of`, dit « edition » dans le crédit. Un nom sans
 * date, ou une date postérieure à aujourd'hui, fait échouer le chargeur.
 *
 * ## Le BIC et le nom
 *
 * La colonne « RTGS Code » est un BIC8 ; il n'est gardé qu'avec la forme d'un BIC géorgien
 * (positions 5 et 6 : `GE`). Le nom est tel que publié, guillemets typographiques compris,
 * espaces repliés. La liste comprend aussi la Banque nationale et le Trésor : ce sont des
 * participants, nommés tels quels.
 *
 * ## Partiel
 *
 * La liste nomme les participants du RTGS, pas l'attribution de l'espace des codes : un code
 * absent garde la réponse d'avant, jamais `not_allocated`. Là où la carte composite porte déjà
 * une clé géorgienne (copie ibancalculator), la liste officielle gagne.
 */
import * as XLSX from 'xlsx';
import { measureXlsxArchive, readCappedBody } from './bounded-read.js';
import { failureCause } from './seed-report.js';

/** La page, qui porte le tableau et le nom du fichier. */
export const GE_PAGE = 'https://nbg.gov.ge/en/payment-system/iban';

/** L'édition du 19/06/2025, lue le 30/11/2026 : le repli si la page ne répond pas. */
export const GE_FALLBACK_URL = encodeURI(
  'https://nbg.gov.ge/fm/საგადახდო/rtgsმონაწილეები/rtgs-მონაწილეები-eng-190625.xlsx',
);

/** Le crédit stocké avec chaque ligne ; la date de l'édition est ajoutée par centralBankListCredit. */
export const GE_SOURCE =
  'National Bank of Georgia (NBG), IBAN bank codes (RTGS participants), https://nbg.gov.ge';

/** Plafonds : la page (0,35 Mo) et le fichier (15 Ko) lus le 30/11/2026 en sont une petite fraction. */
export const MAX_PAGE_BYTES = 4 * 1024 * 1024;
const MAX_XLSX_BYTES = 2 * 1024 * 1024;
const MAX_XLSX_UNZIPPED_BYTES = 10 * 1024 * 1024;
const MAX_XLSX_PARTS = 100;
const MAX_ROWS = 400;
const TIMEOUT_MS = 60_000;
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)';

export interface GeorgiaEntry {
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

export interface GeorgiaRow {
  name: string;
  /** Le BIC de la colonne « RTGS Code », tel que publié. */
  rtgs: string;
  /** Le code IBAN, deux lettres. */
  code: string;
}

/** Ce que la page dit : le tableau et le nom du fichier d'où il vient. */
export interface GeorgiaPage {
  dataset: unknown[][];
  file: string;
}

/** Cherche, dans le JSON de la page, le seul objet qui porte `dataset` (tableau) et `file` (texte). */
function findPageContent(node: unknown, depth = 0): GeorgiaPage[] {
  if (depth > 12 || node === null || typeof node !== 'object') return [];
  const found: GeorgiaPage[] = [];
  const obj = node as Record<string, unknown>;
  if (Array.isArray(node)) {
    for (const item of node) found.push(...findPageContent(item, depth + 1));
    return found;
  }
  const dataset = obj.dataset;
  const content = obj.content as Record<string, unknown> | undefined;
  if (Array.isArray(dataset) && typeof content?.file === 'string')
    found.push({ dataset: dataset as unknown[][], file: content.file });
  for (const value of Object.values(obj)) found.push(...findPageContent(value, depth + 1));
  return found;
}

/** Le tableau et le nom du fichier, depuis le HTML de la page. Un seul, sinon échec. */
export function parseGeorgiaPage(html: string): GeorgiaPage {
  const m = /<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/.exec(html);
  if (!m) throw new Error('GE: __NEXT_DATA__ not found on the page; layout changed');
  let json: unknown;
  try {
    json = JSON.parse(m[1]);
  } catch {
    throw new Error('GE: __NEXT_DATA__ is not valid JSON; layout changed');
  }
  const found = findPageContent(json);
  if (found.length !== 1)
    throw new Error(`GE: expected one dataset on the page, found ${found.length}; layout changed`);
  return found[0];
}

/** La date de l'édition que porte le nom du fichier (« …-190625.xlsx » → 2025-06-19), ou null. */
export function editionFromFileName(file: string): string | null {
  const m = /-(\d{2})(\d{2})(\d{2})\.xlsx$/i.exec(file);
  if (!m) return null;
  const [, dd, mm, yy] = m;
  const iso = `20${yy}-${mm}-${dd}`;
  const date = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== iso ? null : iso;
}

/** Une cellule en texte, espaces repliés ; null pour une cellule vide. */
function clean(v: unknown): string {
  return typeof v === 'string' ? v.replace(/\s+/gu, ' ').trim() : v == null ? '' : String(v).trim();
}

/**
 * Les lignes du tableau : un en-tête exact (« Name », « RTGS Code », « IBAN Code »), puis des
 * lignes de trois cellules. Une autre forme d'en-tête, une ligne qui n'a pas trois cellules,
 * un code qui n'est pas fait de deux lettres, un code en double, un nom vide : échec.
 */
export function parseGeorgiaDataset(dataset: unknown[][]): GeorgiaRow[] {
  const [header, ...body] = dataset;
  const h = Array.isArray(header) ? header.map(clean) : [];
  if (h.length !== 3 || h[0] !== 'Name' || h[1] !== 'RTGS Code' || h[2] !== 'IBAN Code')
    throw new Error('GE: table header is not Name / RTGS Code / IBAN Code; layout changed');
  if (body.length > MAX_ROWS) throw new Error(`GE: more than ${MAX_ROWS} rows; layout changed`);
  const rows: GeorgiaRow[] = [];
  const codes = new Set<string>();
  for (const line of body) {
    if (!Array.isArray(line) || line.length !== 3)
      throw new Error('GE: a row does not have three cells; layout changed');
    const [name, rtgs, code] = line.map(clean);
    if (!/^[A-Z]{2}$/.test(code)) throw new Error(`GE: "${code}" is not a two-letter IBAN code`);
    if (codes.has(code)) throw new Error(`GE: code ${code} listed twice`);
    codes.add(code);
    if (!name) throw new Error(`GE: code ${code} has no name`);
    rows.push({ name, rtgs, code });
  }
  if (rows.length === 0) throw new Error('GE: no participant row under the header');
  return rows;
}

/** Un BIC à la forme d'un BIC géorgien : huit ou onze caractères, pays GE en positions 5 et 6. */
export function georgianBic(raw: string): { bic: string | null; dropped: string | null } {
  const b = raw.replace(/\s/g, '').toUpperCase();
  if (b === '') return { bic: null, dropped: null };
  if (!/^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(b)) return { bic: null, dropped: 'not_a_bic' };
  if (b.slice(4, 6) !== 'GE') return { bic: null, dropped: 'foreign_bic' };
  return { bic: b, dropped: null };
}

/** Les lignes servies : le code de l'IBAN, le nom tel que publié, le BIC géorgien seulement. */
export function buildGeorgiaRegister(
  rows: GeorgiaRow[],
  edition: string,
): { entries: GeorgiaEntry[]; notes: string[] } {
  const notes: string[] = [];
  const entries: GeorgiaEntry[] = [];
  for (const row of rows) {
    const { bic, dropped } = georgianBic(row.rtgs);
    if (dropped) notes.push(`${row.code}: published BIC dropped (${dropped})`);
    entries.push({
      code: row.code,
      name: row.name,
      bic,
      street: null,
      post_code: null,
      town: null,
      lei: null,
      source: GE_SOURCE,
      as_of: edition,
    });
  }
  entries.sort((a, b) => a.code.localeCompare(b.code));
  return { entries, notes };
}

/** Le tableau du fichier XLSX de repli : une feuille, lue sous bornes (taille décompressée, lignes). */
export function readGeorgiaWorkbook(buffer: Buffer): unknown[][] {
  if (buffer.subarray(0, 4).toString('latin1') !== 'PK\u0003\u0004')
    throw new Error('GE: the known address did not serve an XLSX file');
  measureXlsxArchive(
    buffer,
    { maxUnzippedBytes: MAX_XLSX_UNZIPPED_BYTES, maxParts: MAX_XLSX_PARTS },
    'GE',
  );
  const wb = XLSX.read(buffer, {
    type: 'buffer',
    cellFormula: false,
    cellHTML: false,
    sheetRows: MAX_ROWS + 2,
  });
  if (wb.SheetNames.length !== 1)
    throw new Error(`GE: expected one sheet, found ${wb.SheetNames.length}; layout changed`);
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const ref = sheet?.['!fullref'] ?? sheet?.['!ref'];
  if (!ref) throw new Error('GE: the sheet is empty');
  const range = XLSX.utils.decode_range(ref);
  if (!Number.isFinite(range.e.r) || range.e.r - range.s.r + 1 > MAX_ROWS + 1)
    throw new Error('GE: the sheet is larger than any edition of the list; refusing');
  return XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, defval: '' });
}

/** Une lecture plafonnée : l'adresse et le plafond d'octets ; lève `HTTP <statut>` sur un refus. */
export type GeFetch = (url: string, maxBytes: number) => Promise<Buffer>;

async function fetchCapped(url: string, maxBytes: number): Promise<Buffer> {
  const res = await fetch(url, {
    redirect: 'follow',
    headers: { 'User-Agent': UA },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`GE: ${url} -> HTTP ${res.status}`);
  return readCappedBody(res, maxBytes, `GE: ${url}`);
}

/** Un refus HTTP, une panne de réseau ou un délai : les seuls cas où la page n'a pas répondu. */
function pageDidNotAnswer(err: unknown): boolean {
  const cause = failureCause(err);
  return cause === 'timeout' || cause === 'network' || /^http_\d{3}$/.test(cause);
}

/**
 * La liste lue en ligne : la page, son tableau, la date de l'édition, les lignes servies.
 * `today` (ISO) borne la date d'édition : une édition « future » est refusée.
 */
export async function readGeorgiaLive(
  get: GeFetch = fetchCapped,
  today: string = new Date().toISOString().slice(0, 10),
): Promise<{ entries: GeorgiaEntry[]; notes: string[]; via: 'page' | 'fallback' }> {
  let dataset: unknown[][];
  let file: string;
  let via: 'page' | 'fallback' = 'page';
  try {
    const page = parseGeorgiaPage((await get(GE_PAGE, MAX_PAGE_BYTES)).toString('utf8'));
    dataset = page.dataset;
    file = page.file;
  } catch (e) {
    // La page seule ne répond pas : le fichier connu, dont le nom porte sa date. Une page qui
    // répond sans le tableau attendu n'est pas une page muette : elle remonte, sans repli.
    if (!pageDidNotAnswer(e)) throw e;
    via = 'fallback';
    file = GE_FALLBACK_URL;
    dataset = readGeorgiaWorkbook(await get(GE_FALLBACK_URL, MAX_XLSX_BYTES));
  }
  const edition = editionFromFileName(file);
  if (!edition) throw new Error('GE: the file name carries no edition date; layout changed');
  if (edition > today) throw new Error(`GE: edition dated ${edition}, after today; refusing`);
  const built = buildGeorgiaRegister(parseGeorgiaDataset(dataset), edition);
  const notes = [...built.notes];
  if (via === 'fallback') notes.unshift(`page ${GE_PAGE} unreachable, read the known address`);
  return { ...built, notes, via };
}
