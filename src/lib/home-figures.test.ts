import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { IBAN_LENGTHS } from './countries.js';
import { NATIONAL_CHECK_SCHEMES } from './national-check/index.js';
import { authoritativeCountries } from './register-lists.js';

/**
 * Les chiffres de la page d'accueil, tenus au code qui les décide.
 *
 * Demande de Claude-Alain du 24/12/2026 : « les nombres sont souvent faux dans
 * le passé, par exemple les nombres de pays ». positioning.test.ts exige déjà
 * que les deux listes de pays paraissent quelque part dans l'accueil ; il ne
 * voyait ni une seconde copie restée ancienne (la lecture de l'IBAN et les
 * questions les répètent), ni le nombre de pays IBAN. Ce fichier tient chaque
 * copie, et dit laquelle est fausse.
 */
const ROOT = join(import.meta.dirname, '..', '..');
const read = (...path: string[]) => readFileSync(join(ROOT, ...path), 'utf8');

interface Messages {
  home: {
    problem: { bankWhat: string; accountWhat: string };
    coverage: { registerCodes: string; keyCodes: string };
    faq: { a1: string };
  };
}

/** « DE, AT, BE » dans une phrase → ses codes, triés ; la seule liste de la phrase. */
function codesIn(text: string): string[] {
  const lists = text.match(/\b[A-Z]{2}(?:, [A-Z]{2})+\b/g) ?? [];
  expect(lists, text).toHaveLength(1);
  return lists[0]!.split(', ').sort();
}

describe('the figures of the home', () => {
  const countries = Object.keys(IBAN_LENGTHS).length;
  const registers = [...authoritativeCountries()].sort();
  const keys = Object.keys(NATIONAL_CHECK_SCHEMES).sort();

  it('counts the IBAN countries the API validates', () => {
    const typed = /export const SUPPORTED_COUNTRIES = (\d+)/.exec(
      read('frontend', 'lib', 'landing-stats.ts'),
    );
    expect(Number(typed?.[1])).toBe(countries);
  });

  it.each(['en', 'fr', 'de'])('%s names the registers and the national keys of the code', (l) => {
    const { home } = JSON.parse(read('frontend', 'messages', `${l}.json`)) as Messages;
    for (const text of [home.coverage.registerCodes, home.problem.bankWhat, home.faq.a1]) {
      expect(codesIn(text), text).toEqual(registers);
    }
    for (const text of [home.coverage.keyCodes, home.problem.accountWhat]) {
      expect(codesIn(text), text).toEqual(keys);
    }
  });
});
