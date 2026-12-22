import { afterAll, describe, it, expect, vi } from 'vitest';
import { enrichResult } from './enrich.js';
import { validateIBAN } from './iban.js';
import { nextSteps } from './next-steps.js';

/**
 * Une copie de la base, avec un code marqué pour suppression inventé : aucune
 * Bankleitzahl allemande ne commence par 9. L'essai ne dépend d'aucun code que
 * la Bundesbank peut retirer d'une édition à l'autre (le robot hebdomadaire
 * rejoue la suite avant de commiter).
 */
const fixture = vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const fs = require('node:fs') as typeof import('node:fs');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const os = require('node:os') as typeof import('node:os');
  const dir = fs.mkdtempSync(`${os.tmpdir()}/de-blz-`);
  fs.copyFileSync('data/bic.sqlite', `${dir}/bic.sqlite`);
  const before = process.env.BIC_DB_PATH;
  process.env.BIC_DB_PATH = `${dir}/bic.sqlite`;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Database = require('better-sqlite3') as typeof import('better-sqlite3');
  const db = new Database(`${dir}/bic.sqlite`);
  db.exec(`INSERT INTO de_blz (blz, name, retired, successor_blz, updated_at)
    VALUES ('90000001', 'Bank Alpha', 1, '37040044', '2026-12-01')`);
  db.close();
  return {
    restore: () => {
      if (before === undefined) delete process.env.BIC_DB_PATH;
      else process.env.BIC_DB_PATH = before;
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
});

afterAll(() => fixture.restore());

/** IBAN allemand sous le code inventé, chiffres de contrôle ISO 13616 justes. */
const RETIRED_IBAN = (() => {
  const bban = '900000010532013000';
  const check = 98n - (BigInt(`${bban}131400`) % 97n);
  return `DE${String(check).padStart(2, '0')}${bban}`;
})();

function check(iban: string) {
  const r = validateIBAN(iban);
  enrichResult(r);
  return r;
}

describe('Germany answers from the Bundesbank register', () => {
  it('confirms a real Bankleitzahl authoritatively', () => {
    const r = check('DE89370400440532013000'); // Commerzbank
    expect(r.bank_code_check!.status).toBe('verified');
    expect(r.bank_code_check!.authoritative).toBe(true);
    expect(r.bank_code_check!.register).toMatch(/Bundesbank/i);
  });

  it('now says a fabricated Bankleitzahl does not exist', () => {
    // The gap this closes. Until the register was ingested this answered
    // not_in_register with authoritative false, meaning "absent from our data",
    // which a payment engine can only treat as UNAVAILABLE. It is now a fact.
    const r = check('DE44999999990532013000');
    expect(r.valid).toBe(true);
    expect(r.bank_code_check!.status).toBe('not_in_register');
    expect(r.bank_code_check!.authoritative).toBe(true);
  });

  it('answers the merged-bank case instead of hiding it', () => {
    // A merged bank: the code carries a deletion mark and names its successor.
    // A retired code was really allocated, so not_in_register would be a worse
    // answer than verified: it exists and is being retired, and the successor is
    // what the caller needs.
    const r = check(RETIRED_IBAN);
    expect(r.bank_code_check!.status).toBe('verified');
    expect(r.bank_code_check!.authoritative).toBe(true);
    expect(r.bank_code_check!.retired).toBe(true);
    expect(r.bank_code_check!.superseded_by).toBe('37040044');
  });

  it('tells an agent to re-paper the beneficiary on a retired code', () => {
    const steps = nextSteps(check(RETIRED_IBAN));
    const hit = steps.find((s) => s.code === 'bank_code_retired');
    expect(hit).toBeDefined();
    expect(hit!.do).toMatch(/37040044/);
  });

  it('says nothing about retirement on a live code', () => {
    const r = check('DE89370400440532013000');
    expect(r.bank_code_check!.retired).toBeUndefined();
    expect(nextSteps(r).map((s) => s.code)).not.toContain('bank_code_retired');
  });

  it('stops resolving a bank code the register does not list', () => {
    // 10030200 is one of 52 German codes our composite map claimed and the
    // Bundesbank does not list. Serving a BIC for it was the same defect as the
    // four stale Swiss codes pruned in July, and the register is what settles it.
    const r = check('DE89100302000532013000');
    expect(r.bank_code_check!.status).toBe('not_in_register');
    expect(r.bic).toBeNull();
    expect(r.risk_indicators!.issuer_type).toBeNull();
  });

  it('leaves the rest of Europe exactly where it was', () => {
    // Promoting one country must not promote its neighbours: France is still a
    // composite map and an absence there still proves nothing.
    const fr = check('FR1499999000010123456789A42');
    expect(fr.bank_code_check!.authoritative).toBe(false);
    expect(fr.bank_code_check!.register).toMatch(/not a national/i);
  });
});
