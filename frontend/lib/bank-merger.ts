import { ibanChecksumPasses, normaliseIban } from './iban-bank-finder';

/**
 * "The bank merged: is this old IBAN's bank code retired, and who took over?"
 * Read in the browser, never sent (23/12/2026).
 *
 * Three registers say what became of a bank code that is gone, and only those
 * three are read here: the Banca d'Italia (history of the ABI codes, with the
 * date and the legal successor), the Bundesbank (codes it announces as leaving,
 * with the successor it names) and SIX (numbers redirected to another one).
 *
 * What a verdict says, and what it never says: a new IBAN that carries the
 * successor's code makes a supplier's story plausible. It does not name the
 * account holder, and a code that is retired does not mean the old IBAN is
 * dead, because no register publishes how long a bank forwards payments.
 *
 * Pure on purpose, and safe in a client component: no `fs`, no fetch, no
 * `Intl`. The page passes in the compact lists it read on the server.
 */

export type MergerCountry = 'DE' | 'CH' | 'LI' | 'IT';

export interface MergerRegisters {
  /** Italian codes struck off, 18 characters each: code (5), legal successor (5, `00000` when none), date (8). */
  itRetired: string;
  /** Italian codes in force, five digits each, joined. */
  itInForce: string;
  /** Every Bankleitzahl of the Bundesbank file, eight digits each, joined. */
  deCodes: string;
  /** The codes the Bundesbank marks as leaving, with the successor it names (or null). */
  deRetired: Record<string, string | null>;
  /** Every IID of the SIX BankMaster, ten characters each: number (5), the number that stands for its bank (5). */
  chCodes: string;
  /** The numbers SIX redirects, with their target. */
  chRedirected: Record<string, string>;
}

/** Total length, and where the bank code sits. */
export const MERGER_LAYOUT: Record<MergerCountry, { length: number; codeStart: number; codeLength: number }> = {
  DE: { length: 22, codeStart: 4, codeLength: 8 },
  CH: { length: 21, codeStart: 4, codeLength: 5 },
  LI: { length: 21, codeStart: 4, codeLength: 5 },
  IT: { length: 27, codeStart: 5, codeLength: 5 },
};

export interface BankCodeReading {
  country: MergerCountry;
  code: string;
  state: 'retired' | 'in-force' | 'not-listed';
  /** The code the register names as taking over; null when it names none. */
  successor: string | null;
  /** `2026-12-06`; Italy alone publishes the day. */
  retiredOn: string | null;
  checksum: 'pass' | 'fail' | 'incomplete';
}

export type ReadError = 'empty' | 'characters' | 'country' | 'short' | 'long';

const RECORD_IT = 18;

function readItaly(code: string, r: MergerRegisters): Pick<BankCodeReading, 'state' | 'successor' | 'retiredOn'> {
  for (let i = 0; i < r.itRetired.length; i += RECORD_IT) {
    if (r.itRetired.slice(i, i + 5) !== code) continue;
    const successor = r.itRetired.slice(i + 5, i + 10);
    const day = r.itRetired.slice(i + 10, i + 18);
    return {
      state: 'retired',
      successor: successor === '00000' ? null : successor,
      retiredOn: `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6, 8)}`,
    };
  }
  for (let i = 0; i < r.itInForce.length; i += 5) {
    if (r.itInForce.slice(i, i + 5) === code) return { state: 'in-force', successor: null, retiredOn: null };
  }
  return { state: 'not-listed', successor: null, retiredOn: null };
}

function readGermany(code: string, r: MergerRegisters): Pick<BankCodeReading, 'state' | 'successor' | 'retiredOn'> {
  if (code in r.deRetired) return { state: 'retired', successor: r.deRetired[code] ?? null, retiredOn: null };
  for (let i = 0; i < r.deCodes.length; i += 8) {
    if (r.deCodes.slice(i, i + 8) === code) return { state: 'in-force', successor: null, retiredOn: null };
  }
  return { state: 'not-listed', successor: null, retiredOn: null };
}

function readSwitzerland(code: string, r: MergerRegisters): Pick<BankCodeReading, 'state' | 'successor' | 'retiredOn'> {
  if (code in r.chRedirected) return { state: 'retired', successor: r.chRedirected[code], retiredOn: null };
  return { state: swissBankOf(code, r) ? 'in-force' : 'not-listed', successor: null, retiredOn: null };
}

/** The number that stands for the bank of a Swiss IID; null when SIX does not list it. */
export function swissBankOf(iid: string, r: MergerRegisters): string | null {
  for (let i = 0; i < r.chCodes.length; i += 10) {
    if (r.chCodes.slice(i, i + 5) === iid) return r.chCodes.slice(i + 5, i + 10);
  }
  return null;
}

/** Read the bank code of an IBAN, complete or cut after its bank code. */
export function readCode(input: string, r: MergerRegisters): BankCodeReading | { error: ReadError; country?: string } {
  // Copied with its label: "IBAN DE89 …".
  const iban = normaliseIban(input).replace(/^IBAN:?/, '');
  // One letter so far: nothing to say yet.
  if (iban === '' || /^[A-Z]$/.test(iban)) return { error: 'empty' };
  if (!/^[A-Z0-9]+$/.test(iban)) return { error: 'characters' };
  if (!/^[A-Z]{2}/.test(iban)) return { error: 'country' };
  const country = iban.slice(0, 2);
  if (!(country in MERGER_LAYOUT)) return { error: 'country', country };
  const cc = country as MergerCountry;
  const { length, codeStart, codeLength } = MERGER_LAYOUT[cc];
  if (iban.length > length) return { error: 'long', country };
  if (iban.length < codeStart + codeLength) return { error: 'short', country };
  const code = iban.slice(codeStart, codeStart + codeLength);
  if (!/^\d+$/.test(code) || !/^\d{2}$/.test(iban.slice(2, 4))) return { error: 'characters', country };
  // Italy has a letter before its bank code: without it, the code would be read one digit off.
  if (cc === 'IT' && !/^[A-Z]$/.test(iban[4])) return { error: 'characters', country };
  const found = cc === 'IT' ? readItaly(code, r) : cc === 'DE' ? readGermany(code, r) : readSwitzerland(code, r);
  const checksum = iban.length < length ? 'incomplete' : ibanChecksumPasses(iban) ? 'pass' : 'fail';
  return { country: cc, code, ...found, checksum };
}

export type MergerVerdict =
  /** The new IBAN carries a code, in force, of the bank the register names as taking over. */
  | 'match'
  /** The old code is retired, the new IBAN carries another bank's code than the one named. */
  | 'other-code'
  /** Nobody holds the new code: the German and Swiss registers are complete. */
  | 'new-not-listed'
  /** The new code is not in the Italian register, which is partial: nothing is settled. */
  | 'new-unknown'
  /** The new code is itself on its way out. */
  | 'new-retired'
  /** The same bank code on both sides: a merger explains nothing here. */
  | 'same-code'
  /** The old code is retired and the register names no successor. */
  | 'no-successor'
  /** The register still lists the old code: it shows no takeover. */
  | 'old-in-force'
  /** The register does not list the old code at all. */
  | 'old-not-listed'
  /** The two IBANs are in different countries. */
  | 'other-country'
  /** One of the two fails its own checksum: a typing error, before any question of merger. */
  | 'checksum';

const isSwiss = (c: MergerCountry) => c === 'CH' || c === 'LI';

/**
 * Does the new IBAN fit the story "our bank was taken over"?
 *
 * 🚨 People read this before they pay: every doubt about the NEW code comes before anything
 * reassuring about the old one, and `match` asks for a code in force of the very bank the
 * register names. Two Raiffeisen banks share one headquarters number and are two banks.
 */
export function compareAfterMerger(before: BankCodeReading, after: BankCodeReading, r: MergerRegisters): MergerVerdict {
  if (before.checksum === 'fail' || after.checksum === 'fail') return 'checksum';
  if (before.country !== after.country && !(isSwiss(before.country) && isSwiss(after.country))) return 'other-country';
  if (after.state === 'not-listed') return after.country === 'IT' ? 'new-unknown' : 'new-not-listed';
  if (before.code === after.code) return 'same-code';
  if (after.state === 'retired') return 'new-retired';
  if (before.state === 'in-force') return 'old-in-force';
  if (before.state === 'not-listed') return 'old-not-listed';
  if (!before.successor) return 'no-successor';
  if (before.successor === after.code) return 'match';
  // A Swiss bank can hold many numbers, QR-IIDs included: the page groups them on the server.
  if (isSwiss(before.country)) {
    const named = swissBankOf(before.successor, r);
    if (named !== null && named === swissBankOf(after.code, r)) return 'match';
  }
  return 'other-code';
}

/** The page of a code on this site, without locale; null when the register does not list it. */
export function codePath(reading: { country: MergerCountry; code: string; state?: BankCodeReading['state'] }): string | null {
  if (reading.state === 'not-listed') return null;
  if (reading.country === 'IT') return `/it/${reading.code}`;
  if (reading.country === 'DE') return `/blz/${reading.code}`;
  return `/iid/${reading.code}`;
}

/**
 * The name a register prints, shortened for a table: the Banca d'Italia writes every
 * abbreviation inside the name ("BANCA IFIS S.P.A. (OVVERO IFIS BANCA S.P.A. O IN …)").
 */
export function shortBankName(name: string): string {
  return name
    .replace(/\s*\(.*$/, '')
    .replace(/,?\s+(?:E,?\s+)?(?:O\s+)?IN\s+(?:FORMA\s+ABBREVIATA|BREVE|SIGLA)\b.*$/i, '')
    .replace(/\s*-\s*SOCIET[AÀ]'?\s+COOPERATIVA$/i, '')
    .replace(/\s+-\s+(?=S\.?P\.?A\.?$)/i, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}
