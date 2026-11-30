import { validate } from 'iban-core';
import type { IBANValidationResult } from '../types.js';
import { getSepaInfo } from './countries.js';
import { BR_BBAN_SPEC, BR_BBAN_SPEC_LEGACY, isBrBban } from './iban-br-format.js';

/**
 * Adapter over the open-source library (t23).
 *
 * The library is free, so it prices nothing and appends an `enrich` hint
 * telling the caller where to buy what it cannot compute. Inside the paid API
 * both are wrong: the call has a price, and the caller is already here — so we
 * restore cost_usdc and drop the hint.
 *
 * Keeping this thin adapter, rather than calling validate() everywhere, is
 * what lets the existing tests pass untouched.
 *
 * `iban-core` is an npm alias for the `ibanforge` package (see package.json).
 * The alias is not cosmetic: this repo's own package is *also* named
 * "ibanforge" and declares "exports", so a bare `from 'ibanforge'` would
 * self-resolve to dist/index.js — the product importing itself — instead of
 * node_modules. Verified with import.meta.resolve.
 */
export function validateIBAN(input: string): IBANValidationResult {
  const result: IBANValidationResult = { ...adaptBrazil(validate(input)), cost_usdc: 0.005 };
  delete (result as { enrich?: unknown }).enrich;
  return result;
}

/**
 * Format brésilien du registre SWIFT d'août 2026 (`iban-br-format.ts`) : la bibliothèque refuse
 * encore un ISPB alphanumérique ou un type de compte chiffre. Le refus de structure vient après
 * le contrôle mod 97 : un IBAN brésilien qui le porte a donc déjà une clé juste, et il est
 * accepté si son BBAN suit le nouveau format. Tout autre refus, et tout autre pays, passent
 * tels quels ; un refus brésilien garde son texte, avec le format en vigueur.
 */
function adaptBrazil<T extends ReturnType<typeof validate>>(result: T): T {
  if (result.valid || result.error !== 'invalid_bban_structure') return result;
  if (!result.iban.startsWith('BR')) return result;
  const bban = result.iban.slice(4);
  if (isBrBban(bban)) {
    return {
      iban: result.iban,
      valid: true,
      country: { code: 'BR', name: 'Brazil' },
      check_digits: result.iban.slice(2, 4),
      bban: {
        bank_code: bban.slice(0, 8),
        branch_code: bban.slice(8, 13),
        account_number: bban.slice(13, 23),
      },
      sepa: getSepaInfo('BR'),
      formatted: result.iban.replace(/(.{4})/g, '$1 ').trim(),
    } as unknown as T;
  }
  return {
    ...result,
    error_detail: result.error_detail?.replace(BR_BBAN_SPEC_LEGACY, BR_BBAN_SPEC),
  };
}
