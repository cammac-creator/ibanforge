/**
 * Les cinq registres servis depuis un fichier privé du volume (Luxembourg, Grèce,
 * Estonie, Monténégro, Serbie) : dire leur âge, et en remplacer un.
 *
 * Avant ce module, une édition neuve se posait à la main par une session SSH sur
 * la production ; elle attendait donc des mois. Le remplacement passe maintenant
 * par une route d'administration (src/routes/admin-private-registers.ts), et un
 * relevé mensuel peut s'en servir seul.
 *
 * Ce que ce module garantit, dans cet ordre :
 *  1. il n'écrit que sur le chemin que la variable du pays nomme déjà, jamais un
 *     chemin reçu ; un pays non branché reste non branché ;
 *  2. le fichier reçu passe le MÊME schéma que celui que la réponse relit ;
 *  3. une édition plus ancienne que celle servie est refusée ;
 *  4. un code qui disparaît est refusé, sauf si l'appel dit exactement combien :
 *     une page tronquée ne se devine pas, elle se confirme ;
 *  5. l'ancien fichier reste à côté (`.previous`), et le neuf arrive par un
 *     renommage : aucune réponse ne lit un fichier à moitié écrit.
 *
 * Aucune ligne d'un registre ne sort d'ici : des comptes, des dates, une empreinte,
 * et les codes ajoutés ou perdus, que l'appelant détient déjà.
 */
import { createHash, randomUUID } from 'node:crypto';
import { copyFileSync, existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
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

/** Ce que les cinq fichiers ont en commun ; `published` manque où l'éditeur ne date pas. */
interface RegisterFile {
  published?: string;
  edition?: string;
  read_on?: string;
  entries: Array<{ code: string }>;
}

/** La date qui ordonne deux éditions : celle de l'éditeur, sinon le jour de lecture. */
function dateOf(file: RegisterFile): string {
  return file.published ?? file.read_on ?? '';
}

function digest(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

export interface PrivateRegisterStatus {
  configured: boolean;
  /** Vrai quand le fichier servi se lit et passe son schéma. */
  readable: boolean;
  date: string | null;
  edition: string | null;
  codes: number | null;
  sha256: string | null;
}

export function privateRegisterStatus(country: PrivateRegisterCountry): PrivateRegisterStatus {
  const { env, schema } = REGISTERS[country];
  const path = process.env[env];
  const nothing = { readable: false, date: null, edition: null, codes: null, sha256: null };
  if (!path) return { configured: false, ...nothing };
  try {
    const text = readFileSync(path, 'utf8');
    const file: RegisterFile = schema.parse(JSON.parse(text));
    return {
      configured: true,
      readable: true,
      date: dateOf(file),
      edition: file.edition ?? null,
      codes: file.entries.length,
      sha256: digest(text),
    };
  } catch {
    return { configured: true, ...nothing };
  }
}

export type ReplaceRefusal = 'not_configured' | 'invalid_register' | 'older_edition' | 'codes_lost';

export type ReplaceResult =
  | { ok: false; reason: ReplaceRefusal; lost?: string[]; served_date?: string }
  | {
      ok: true;
      changed: boolean;
      date: string;
      codes: number;
      added: string[];
      lost: string[];
      sha256: string;
    };

/**
 * Remplace le fichier servi. `acceptLoss` est le nombre EXACT de codes que
 * l'appelant sait disparus ; zéro par défaut.
 */
export function replacePrivateRegister(
  country: PrivateRegisterCountry,
  received: unknown,
  acceptLoss = 0,
): ReplaceResult {
  const { env, schema } = REGISTERS[country];
  const path = process.env[env];
  if (!path) return { ok: false, reason: 'not_configured' };

  const parsed = schema.safeParse(received);
  if (!parsed.success) return { ok: false, reason: 'invalid_register' };
  const next: RegisterFile = parsed.data;

  // Un fichier servi illisible n'a rien à protéger : le neuf le répare.
  let served: RegisterFile | null = null;
  try {
    served = schema.parse(JSON.parse(readFileSync(path, 'utf8')));
  } catch {
    served = null;
  }

  const servedCodes = new Set(served?.entries.map((e) => e.code));
  const nextCodes = new Set(next.entries.map((e) => e.code));
  const added = [...nextCodes].filter((code) => !servedCodes.has(code)).sort();
  const lost = [...servedCodes].filter((code) => !nextCodes.has(code)).sort();
  if (served && dateOf(next) < dateOf(served)) {
    return { ok: false, reason: 'older_edition', served_date: dateOf(served) };
  }
  if (lost.length !== acceptLoss) return { ok: false, reason: 'codes_lost', lost };

  const text = `${JSON.stringify(next, null, 2)}\n`;
  const done = { ok: true as const, date: dateOf(next), codes: nextCodes.size, added, lost };
  if (existsSync(path) && readFileSync(path, 'utf8') === text) {
    return { ...done, changed: false, sha256: digest(text) };
  }

  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    writeFileSync(temporary, text, { mode: 0o600 });
    // L'ancien reste à côté, sauf s'il était illisible : il écraserait le dernier bon.
    if (served) copyFileSync(path, `${path}.previous`);
    renameSync(temporary, path);
  } finally {
    rmSync(temporary, { force: true });
  }
  return { ...done, changed: true, sha256: digest(readFileSync(path, 'utf8')) };
}
