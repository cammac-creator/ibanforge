/**
 * Les cinq registres servis depuis un fichier privé du volume (Luxembourg, Grèce,
 * Estonie, Monténégro, Serbie) : dire leur âge, en remplacer un, revenir en arrière.
 *
 * Avant ce module, une édition neuve se posait à la main par une session SSH sur
 * la production ; elle attendait donc des mois. Le remplacement passe maintenant
 * par une route d'administration (src/routes/admin-private-registers.ts).
 *
 * Ce que ce module garantit :
 *  1. il n'écrit qu'à côté du chemin que la variable du pays nomme déjà, jamais sur
 *     un chemin reçu ; un pays non branché reste non branché ;
 *  2. le fichier reçu passe le MÊME schéma que celui que la réponse relit ;
 *  3. AUCUNE des dates qu'un fichier porte ne recule (publication, édition, pages,
 *     jour de lecture), et aucune n'est dans le futur : une date future bloquerait
 *     toutes les vraies éditions suivantes ;
 *  4. un code qui disparaît est refusé, sauf si l'appel dit exactement combien :
 *     une page tronquée ne se devine pas, elle se confirme ;
 *  5. un fichier servi illisible ne lève AUCUNE de ces protections : le remplacer
 *     demande `repair`, la comparaison se fait alors avec la copie précédente, et la
 *     réponse dit avec quoi elle a comparé ;
 *  6. le neuf arrive par un renommage après `fsync`, l'ancien reste en `.previous`,
 *     écrit de la même façon : aucune réponse ne lit un fichier à moitié écrit.
 *
 * Jamais un nom ni un BIC ne sort d'ici. Les codes, oui (ajoutés, perdus, modifiés) :
 * un fichier reçu très court ferait rendre presque toute la liste des codes servis.
 * Ne jamais imprimer ces réponses dans un journal public.
 *
 * Un retrait demandé par le propriétaire d'un registre efface aussi `.previous` et
 * `.rejected` (docs/consignes/surcouche.md).
 */
import { createHash, randomUUID } from 'node:crypto';
import {
  closeSync,
  existsSync,
  fsyncSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join } from 'node:path';
import type { z } from 'zod';
import { eeRegisterSchema } from './ee-register.js';
import { grRegisterSchema } from './gr-register.js';
import { luRegisterSchema } from './lu-register.js';
import { meRegisterSchema } from './me-register.js';
import { rsRegisterSchema } from './rs-register.js';

const REGISTERS = {
  lu: { env: 'LU_REGISTER_PATH', schema: luRegisterSchema },
  gr: { env: 'GR_REGISTER_PATH', schema: grRegisterSchema },
  ee: { env: 'EE_REGISTER_PATH', schema: eeRegisterSchema },
  me: { env: 'ME_REGISTER_PATH', schema: meRegisterSchema },
  rs: { env: 'RS_REGISTER_PATH', schema: rsRegisterSchema },
} as const satisfies Record<string, { env: string; schema: z.ZodType }>;

export type PrivateRegisterCountry = keyof typeof REGISTERS;
export const PRIVATE_REGISTER_COUNTRIES = Object.keys(REGISTERS) as PrivateRegisterCountry[];

export function isPrivateRegisterCountry(value: string): value is PrivateRegisterCountry {
  return Object.hasOwn(REGISTERS, value);
}

/** La borne des cinq lecteurs (`src/lib/*-register.ts`) : au-delà, ils refusent le fichier. */
const MAX_BYTES = 1_000_000;

/** Ce que les cinq fichiers ont en commun ; chacun porte une partie de ces dates. */
interface RegisterFile {
  published?: string;
  edition?: string;
  read_on?: string;
  pages?: Record<string, { edited: string }>;
  entries: Array<{ code: string }>;
}

/** Toutes les dates d'un fichier, par nom. Elles se trient telles quelles (« 2026-12-15 », « 2026 Q3 »). */
function datesOf(file: RegisterFile): Record<string, string> {
  const dates: Record<string, string> = {};
  if (file.published) dates.published = file.published;
  if (file.edition) dates.edition = file.edition;
  if (file.read_on) dates.read_on = file.read_on;
  for (const [page, { edited }] of Object.entries(file.pages ?? {})) dates[`page:${page}`] = edited;
  return dates;
}

/** La date à montrer : celle de l'éditeur, sinon le jour de lecture. */
function mainDate(file: RegisterFile): string {
  return file.published ?? file.read_on ?? '';
}

const digest = (text: string): string => createHash('sha256').update(text).digest('hex');
const serialize = (file: RegisterFile): string => `${JSON.stringify(file, null, 2)}\n`;
const pathOf = (country: PrivateRegisterCountry): string | undefined =>
  process.env[REGISTERS[country].env] || undefined;

/** Le fichier validé ; `missing` s'il n'existe pas, `unreadable` pour toute autre raison. */
function readRegister(
  country: PrivateRegisterCountry,
  path: string,
): RegisterFile | 'missing' | 'unreadable' {
  if (!existsSync(path)) return 'missing';
  try {
    return REGISTERS[country].schema.parse(JSON.parse(readFileSync(path, 'utf8')));
  } catch {
    return 'unreadable';
  }
}

/** Écrit un voisin, le pousse sur le disque, puis le renomme. */
function writeAtomically(path: string, text: string): void {
  const neighbour = `${path}.${randomUUID()}.tmp`;
  try {
    const fd = openSync(neighbour, 'wx', 0o600);
    try {
      writeFileSync(fd, text);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(neighbour, path);
  } finally {
    rmSync(neighbour, { force: true });
  }
}

/** Les voisins qu'un arrêt au milieu d'une écriture aurait laissés. */
function removeOrphans(path: string): void {
  const prefix = `${basename(path)}.`;
  for (const name of readdirSync(dirname(path))) {
    if (name.startsWith(prefix) && name.endsWith('.tmp')) {
      rmSync(join(dirname(path), name), { force: true });
    }
  }
}

export interface PrivateRegisterStatus {
  configured: boolean;
  /** Vrai quand le fichier servi se lit et passe son schéma. */
  readable: boolean;
  date: string | null;
  edition: string | null;
  codes: number | null;
  /** L'empreinte du fichier sur le volume, tel que ce module l'écrit. */
  sha256: string | null;
}

export function privateRegisterStatus(country: PrivateRegisterCountry): PrivateRegisterStatus {
  const path = pathOf(country);
  const file = path ? readRegister(country, path) : 'missing';
  if (!path || typeof file === 'string') {
    return {
      configured: Boolean(path),
      readable: false,
      date: null,
      edition: null,
      codes: null,
      sha256: null,
    };
  }
  return {
    configured: true,
    readable: true,
    date: mainDate(file),
    edition: file.edition ?? null,
    codes: file.entries.length,
    sha256: digest(readFileSync(path, 'utf8')),
  };
}

export type ReplaceRefusal =
  | 'not_configured'
  | 'invalid_register'
  | 'future_date'
  | 'served_unreadable'
  | 'older_edition'
  | 'codes_lost'
  | 'no_previous';

export interface ReplaceDone {
  ok: true;
  changed: boolean;
  /** Avec quoi les dates et les codes ont été comparés. */
  compared_with: 'served' | 'previous' | 'nothing';
  date: string;
  codes: number;
  added: string[];
  lost: string[];
  /** Même code, mais un nom, une adresse ou un BIC différent. */
  modified: string[];
  sha256: string;
}
export type ReplaceResult =
  { ok: false; reason: ReplaceRefusal; lost?: string[]; older?: string[] } | ReplaceDone;

export interface ReplaceOptions {
  /** Le nombre EXACT de codes que l'appelant sait disparus ; zéro par défaut. */
  acceptLoss?: number;
  /** Remplacer un fichier servi illisible ; sans effet quand il se lit. */
  repair?: boolean;
  /** Le jour, pour les essais. */
  today?: string;
}

function difference(
  before: RegisterFile | null,
  next: RegisterFile,
): Pick<ReplaceDone, 'added' | 'lost' | 'modified'> {
  const rows = (file: RegisterFile | null): Map<string, string> =>
    new Map(file?.entries.map((entry) => [entry.code, JSON.stringify(entry)]));
  const old = rows(before);
  const now = rows(next);
  return {
    added: [...now.keys()].filter((code) => !old.has(code)).sort(),
    lost: [...old.keys()].filter((code) => !now.has(code)).sort(),
    modified: [...now.keys()].filter((c) => old.has(c) && old.get(c) !== now.get(c)).sort(),
  };
}

export function replacePrivateRegister(
  country: PrivateRegisterCountry,
  received: unknown,
  {
    acceptLoss = 0,
    repair = false,
    today = new Date().toISOString().slice(0, 10),
  }: ReplaceOptions = {},
): ReplaceResult {
  const path = pathOf(country);
  if (!path) return { ok: false, reason: 'not_configured' };

  const parsed = REGISTERS[country].schema.safeParse(received);
  if (!parsed.success) return { ok: false, reason: 'invalid_register' };
  const next: RegisterFile = parsed.data;
  const text = serialize(next);
  if (Buffer.byteLength(text) > MAX_BYTES) return { ok: false, reason: 'invalid_register' };

  const dates = datesOf(next);
  if (Object.values(dates).some((date) => date.slice(0, 10) > today && !date.includes(' '))) {
    return { ok: false, reason: 'future_date' };
  }

  const served = readRegister(country, path);
  if (served === 'unreadable' && !repair) return { ok: false, reason: 'served_unreadable' };
  // Un fichier servi illisible se juge sur la copie précédente, si elle se lit.
  const previous = typeof served === 'string' ? readRegister(country, `${path}.previous`) : served;
  const before = typeof previous === 'string' ? null : previous;

  const beforeDates = before ? datesOf(before) : {};
  const older = Object.keys(beforeDates).filter((k) => dates[k] && dates[k] < beforeDates[k]);
  if (older.length > 0) return { ok: false, reason: 'older_edition', older };
  const changes = difference(before, next);
  if (changes.lost.length !== acceptLoss) {
    return { ok: false, reason: 'codes_lost', lost: changes.lost };
  }

  const done = {
    ok: true as const,
    compared_with: typeof served !== 'string' ? 'served' : before ? 'previous' : 'nothing',
    date: mainDate(next),
    codes: next.entries.length,
    ...changes,
  } satisfies Partial<ReplaceDone>;
  if (typeof served !== 'string' && serialize(served) === text) {
    return { ...done, changed: false, sha256: digest(readFileSync(path, 'utf8')) };
  }

  removeOrphans(path);
  if (typeof served !== 'string') writeAtomically(`${path}.previous`, serialize(served));
  else if (served === 'unreadable') {
    writeAtomically(`${path}.rejected`, readFileSync(path, 'utf8'));
  }
  writeAtomically(path, text);
  return { ...done, changed: true, sha256: digest(text) };
}

/** Le retour en arrière : la copie précédente redevient la servie, et l'inverse. */
export function restorePreviousRegister(country: PrivateRegisterCountry): ReplaceResult {
  const path = pathOf(country);
  if (!path) return { ok: false, reason: 'not_configured' };
  const previous = readRegister(country, `${path}.previous`);
  if (typeof previous === 'string') return { ok: false, reason: 'no_previous' };
  const served = readRegister(country, path);
  const before = typeof served === 'string' ? null : served;
  const text = serialize(previous);
  removeOrphans(path);
  writeAtomically(path, text);
  if (before) writeAtomically(`${path}.previous`, serialize(before));
  return {
    ok: true,
    changed: true,
    compared_with: before ? 'served' : 'nothing',
    date: mainDate(previous),
    codes: previous.entries.length,
    ...difference(before, previous),
    sha256: digest(text),
  };
}
