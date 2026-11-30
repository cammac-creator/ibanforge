/**
 * La liste moldave : « Lista identificatorilor băncilor și ai altor participanți la SAPI,
 * utilizați la formarea codurilor IBAN », les identifiants des banques et des autres
 * participants au système de paiement, que la Banque nationale de Moldavie (BNM) publie en
 * PDF, lié depuis sa page « IBAN ».
 *
 *   SEED_FAMILY=restricted npx tsx scripts/seed-national.ts MD   # chaîne privée seulement
 *
 * ## Pourquoi par la surcouche privée (règle du 28/10/2026, case 2)
 *
 * Le site ne porte aucune condition de réutilisation lue le 30/11/2026 (son robots.txt
 * répond 404) : case 2 de la grille (docs/data-sources.md). Servie depuis le fichier privé
 * du serveur, source citée avec le jour de lecture, retirée dans les 48 heures sur demande
 * (`RESTRICTED_WITHDRAWN=bnm.md`). Aucune ligne n'entre dans ce dépôt : les tests n'utilisent
 * que des participants inventés.
 *
 * ## Le code, et pourquoi c'est celui de l'IBAN
 *
 * La colonne « Id » porte deux caractères : les positions 5 et 6 de l'IBAN moldave (format
 * SWIFT `2!c18!c`, vingt caractères). Le titre du document le dit : ces identifiants sont
 * « utilisés à la formation des codes IBAN ». Le chargeur refuse un identifiant qui n'a pas
 * deux caractères alphanumériques majuscules, et un identifiant donné à deux lignes.
 *
 * ## Pas de BIC
 *
 * La liste n'en publie aucun : `bic: null`. Une clé de la carte composite (copie
 * ibancalculator) n'est pas retenue pour un identifiant que la liste nomme (enrich.ts) :
 * elle pourrait nommer une autre banque que celle de `bank_code_check.institution`.
 *
 * ## Les participants non bancaires
 *
 * La liste comprend le Trésor, le dépositaire central, un fonds de garantie, des
 * prestataires de paiement : elle dit « autres participants ». Ils sont nommés tels quels :
 * le crédit servi dit que ce sont des participants, pas seulement des banques.
 *
 * ## Le texte
 *
 * `pdftotext -layout` (poppler), comme pour la Turquie et la Mongolie : aucune bibliothèque
 * PDF n'est ajoutée aux dépendances. Le lien du PDF est relu sur la page à chaque passage ;
 * l'adresse connue (MD_FALLBACK_URL) ne sert que si la PAGE ne répond pas (refus HTTP, réseau,
 * délai). La page et le PDF sont lus sous plafond et avec un délai (scripts/bounded-read.ts).
 *
 * ## La date
 *
 * Le PDF ne porte aucune date : `as_of` est le jour de lecture, et le crédit le dit comme tel
 * (« read by IBANforge on »), jamais « publié le ».
 *
 * ## Partiel
 *
 * La liste nomme les participants du système de paiement, pas l'attribution de l'espace des
 * identifiants : un identifiant absent garde la réponse d'avant, jamais `not_allocated`.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readCappedBody } from './bounded-read.js';
import { failureCause } from './seed-report.js';

/** La page « IBAN » de la BNM, version imprimable, qui porte le lien du PDF. */
export const MD_PAGE = 'https://bnm.md/ro/print/content/iban';
const MD_ORIGIN = 'https://bnm.md';

/** L'adresse connue du PDF (lue le 30/11/2026) : le repli si la page ne répond pas. */
export const MD_FALLBACK_URL = 'https://bnm.md/files/Lista%20iban%20SAPI%20-%20ro_6.pdf';

/** Le crédit stocké avec chaque ligne ; le jour de lecture est ajouté par centralBankListCredit. */
export const MD_SOURCE =
  'National Bank of Moldova (BNM), list of the identifiers of banks and other participants in the payment system used to form IBAN codes (Lista identificatorilor SAPI), https://bnm.md';

export const MAX_PAGE_BYTES = 2 * 1024 * 1024;
export const MAX_PDF_BYTES = 5 * 1024 * 1024;
const TIMEOUT_MS = 60_000;
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)';

export interface MoldovaEntry {
  /** L'identifiant tel que l'IBAN le porte : deux caractères. */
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

/** Le seul lien du PDF de la liste : un PDF de `bnm.md/files/` dont le nom porte « iban ». */
export function moldovaPdfUrl(html: string): string {
  const links = new Set<string>();
  for (const m of html.matchAll(/href="([^"]{1,500})"/g)) {
    let href = m[1].replace(/&amp;/g, '&');
    if (!/^https?:\/\/(www\.)?bnm\.md\/files\//i.test(href) && !href.startsWith('/files/'))
      continue;
    if (href.startsWith('/')) href = `${MD_ORIGIN}${href}`;
    let path: string;
    try {
      path = decodeURIComponent(new URL(href).pathname);
    } catch {
      continue;
    }
    if (!/\.pdf$/i.test(path) || !/iban/i.test(path)) continue;
    // L'adresse est reconstruite encodée : « Lista iban SAPI - ro_6.pdf » porte des espaces.
    links.add(new URL(href).href);
  }
  if (links.size !== 1)
    throw new Error(
      `MD: expected one IBAN identifiers PDF on the page, found ${links.size}; layout changed`,
    );
  return [...links][0];
}

/** Une ligne du tableau : numéro d'ordre, nom, identifiant (deux espaces au moins avant lui). */
const ROW = /^\s*(\d{1,3})\s+(\S.*?)\s{2,}([A-Z0-9]{2})\s*$/u;
/** L'en-tête des colonnes, qui peut se répéter sur une page suivante. */
const HEADER = /^\s*N\/O\s+Denumirea\s+participantului/u;
/** La plus longue ligne admise : une ligne du tableau tient dans la largeur d'une page A4. */
export const MAX_LINE_LENGTH = 300;
const MAX_ROWS = 400;

export interface MoldovaRow {
  n: number;
  name: string;
  /** L'identifiant, deux caractères, tel que publié. */
  code: string;
}

/**
 * Les lignes du tableau, depuis le texte de `pdftotext -layout`. Échoue plutôt que deviner :
 * ligne trop longue, en-tête absent, numéros d'ordre qui ne se suivent pas, identifiant en
 * double, nom vide, ligne du tableau d'une autre forme avant la fin.
 */
export function parseMoldovaText(text: string): MoldovaRow[] {
  const lines = text.split(/\r?\n|\f/);
  if (lines.some((l) => l.length > MAX_LINE_LENGTH))
    throw new Error(`MD: a line is longer than ${MAX_LINE_LENGTH} characters; layout changed`);
  const headerIndex = lines.findIndex((l) => HEADER.test(l));
  if (headerIndex < 0) throw new Error('MD: table header not found, layout changed');
  const rows: MoldovaRow[] = [];
  const codes = new Set<string>();
  let ended = false;
  for (const line of lines.slice(headerIndex + 1)) {
    if (line.trim() === '' || HEADER.test(line)) continue;
    const m = ROW.exec(line);
    if (!m) {
      // Le pied de page (l'adresse de la banque) clôt le tableau.
      if (rows.length === 0) throw new Error('MD: a line under the header is not a participant');
      ended = true;
      continue;
    }
    if (ended) throw new Error('MD: a participant row after the end of the table');
    const n = Number(m[1]);
    if (n !== rows.length + 1) throw new Error(`MD: row ${rows.length + 1} expected, read ${n}`);
    const code = m[3];
    if (codes.has(code)) throw new Error(`MD: identifier ${code} listed twice`);
    codes.add(code);
    const name = m[2].replace(/\s+/gu, ' ').trim();
    if (!name) throw new Error(`MD: identifier ${code} has no name`);
    rows.push({ n, name, code });
    if (rows.length > MAX_ROWS) throw new Error(`MD: more than ${MAX_ROWS} rows; layout changed`);
  }
  if (rows.length === 0) throw new Error('MD: no participant row under the header');
  return rows;
}

/** Les lignes servies : l'identifiant de l'IBAN, le nom tel que publié, jamais de BIC. */
export function buildMoldovaRegister(rows: MoldovaRow[], readOn: string): MoldovaEntry[] {
  const entries = rows.map((row): MoldovaEntry => ({
    code: row.code,
    name: row.name,
    bic: null,
    street: null,
    post_code: null,
    town: null,
    lei: null,
    source: MD_SOURCE,
    as_of: readOn,
  }));
  entries.sort((a, b) => a.code.localeCompare(b.code));
  return entries;
}

/** Le texte du PDF par `pdftotext -layout` (poppler). Échoue clairement si l'outil manque. */
export function pdfLayoutText(pdf: Buffer): string {
  const dir = mkdtempSync(join(tmpdir(), 'ibanforge-md-'));
  try {
    const file = join(dir, 'identifiers.pdf');
    writeFileSync(file, pdf);
    const run = spawnSync('pdftotext', ['-layout', '-enc', 'UTF-8', file, '-'], {
      encoding: 'utf8',
      maxBuffer: 8 * 1024 * 1024,
      timeout: TIMEOUT_MS,
    });
    if (run.error)
      throw new Error(`MD: pdftotext (poppler) is required to read the PDF (${run.error.message})`);
    if (run.status !== 0) throw new Error(`MD: pdftotext failed (code ${run.status})`);
    return run.stdout;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Une lecture plafonnée : l'adresse et le plafond d'octets ; lève `HTTP <statut>` sur un refus. */
export type MdFetch = (url: string, maxBytes: number) => Promise<Buffer>;

async function fetchCapped(url: string, maxBytes: number): Promise<Buffer> {
  const res = await fetch(url, {
    redirect: 'follow',
    headers: { 'User-Agent': UA },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`MD: ${url} -> HTTP ${res.status}`);
  return readCappedBody(res, maxBytes, `MD: ${url}`);
}

/** Un refus HTTP, une panne de réseau ou un délai : les seuls cas où la page n'a pas répondu. */
function pageDidNotAnswer(err: unknown): boolean {
  const cause = failureCause(err);
  return cause === 'timeout' || cause === 'network' || /^http_\d{3}$/.test(cause);
}

/** La liste lue en ligne : la page, son PDF, le texte, les lignes servies. */
export async function readMoldovaLive(
  get: MdFetch = fetchCapped,
  readOn: string = new Date().toISOString().slice(0, 10),
  toText: (pdf: Buffer) => string = pdfLayoutText,
): Promise<{ entries: MoldovaEntry[]; notes: string[]; url: string }> {
  const notes: string[] = [];
  let url: string;
  try {
    url = moldovaPdfUrl((await get(MD_PAGE, MAX_PAGE_BYTES)).toString('utf8'));
  } catch (e) {
    // La page seule ne répond pas : l'adresse connue. Une page qui répond sans le lien attendu
    // n'est pas une page muette : elle remonte, sans repli.
    if (!pageDidNotAnswer(e)) throw e;
    url = MD_FALLBACK_URL;
    notes.push(`page ${MD_PAGE} unreachable, read the known address`);
  }
  const pdf = await get(url, MAX_PDF_BYTES);
  if (pdf.subarray(0, 5).toString('latin1') !== '%PDF-')
    throw new Error('MD: the identifiers link did not serve a PDF');
  const entries = buildMoldovaRegister(parseMoldovaText(toText(pdf)), readOn);
  return { entries, notes, url };
}
