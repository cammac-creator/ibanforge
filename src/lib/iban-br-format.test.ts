/**
 * Format de l'IBAN brésilien du registre SWIFT d'août 2026 : `BR2!n8!c5!n10!n1!c1!c`.
 * Les IBAN ci-dessous sont inventés ; leur clé mod 97 est calculée ici.
 */
import { describe, expect, it } from 'vitest';
import { BBAN_SPECS, checkBBANStructure, getBBANFieldSpec } from './countries.js';
import { validateIBAN } from './iban.js';
import { lookupByCountryBank } from './bic-lookup.js';

/** Un IBAN de `country` sur `bban`, clé de contrôle (mod 97) calculée. */
function ibanOver(country: string, bban: string): string {
  const digits = `${bban}${country}00`.replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  const check = 98n - (BigInt(digits) % 97n);
  return `${country}${check.toString().padStart(2, '0')}${bban}`;
}

// ISPB (8) + agence (5) + compte (10) + type de compte (1) + titulaire (1)
const ANCIEN = ibanOver('BR', '12345678' + '00001' + '0000012345' + 'C' + '1');
const ISPB_ALPHANUMERIQUE = ibanOver('BR', 'AB12CD34' + '00001' + '0000012345' + 'C' + '1');
const TYPE_CHIFFRE = ibanOver('BR', '12345678' + '00001' + '0000012345' + '2' + '1');
const PARTIE_NUMERIQUE_FAUSSE = ibanOver('BR', '12345678' + '00A01' + '0000012345' + 'C' + '1');
const CARACTERE_INTERDIT = ANCIEN.slice(0, 10) + '_' + ANCIEN.slice(11);

describe('IBAN du Brésil, format du registre SWIFT d’août 2026', () => {
  it('accepte l’ancien format (type de compte en lettre)', () => {
    const r = validateIBAN(ANCIEN);
    expect(r.valid).toBe(true);
    expect(r.bban).toEqual({
      bank_code: '12345678',
      branch_code: '00001',
      account_number: '0000012345',
    });
  });

  it('accepte un identifiant de banque alphanumérique', () => {
    const r = validateIBAN(ISPB_ALPHANUMERIQUE);
    expect(r.valid).toBe(true);
    expect(r.country).toEqual({ code: 'BR', name: 'Brazil' });
    expect(r.check_digits).toBe(ISPB_ALPHANUMERIQUE.slice(2, 4));
    expect(r.bban?.bank_code).toBe('AB12CD34');
    expect(r.formatted).toBe(ISPB_ALPHANUMERIQUE.replace(/(.{4})/g, '$1 ').trim());
    expect(r.sepa).toEqual({ member: false, schemes: [], vop_required: false });
  });

  it('accepte un type de compte chiffre', () => {
    const r = validateIBAN(TYPE_CHIFFRE);
    expect(r.valid).toBe(true);
    expect(r.bban?.account_number).toBe('0000012345');
  });

  it('refuse toujours une lettre dans la partie numérique, avec le format en vigueur', () => {
    const r = validateIBAN(PARTIE_NUMERIQUE_FAUSSE);
    expect(r.valid).toBe(false);
    expect(r.error).toBe('invalid_bban_structure');
    expect(r.error_detail).toContain('8!c5!n10!n1!c1!c');
    expect(r.error_detail).not.toContain('1!a1!c');
  });

  it('refuse un caractère interdit', () => {
    expect(validateIBAN(CARACTERE_INTERDIT).valid).toBe(false);
  });

  it('refuse une clé mod 97 fausse même au nouveau format', () => {
    const bad = ISPB_ALPHANUMERIQUE.slice(0, 2) + '99' + ISPB_ALPHANUMERIQUE.slice(4);
    expect(validateIBAN(bad).valid).toBe(false);
  });

  it('laisse les autres pays comme avant', () => {
    expect(validateIBAN('DE89370400440532013000').valid).toBe(true);
    const nl = ibanOver('NL', 'ABNA' + '01234567A9');
    expect(validateIBAN(nl).error).toBe('invalid_bban_structure');
  });

  it('décrit le nouveau format partout où la structure est dite', () => {
    expect(BBAN_SPECS.BR).toBe('8!c5!n10!n1!c1!c');
    expect(BBAN_SPECS.DE).toBe('8!n10!n');
    expect(getBBANFieldSpec('BR', 0, 8)).toBe('8!c');
    expect(getBBANFieldSpec('BR', 8, 5)).toBe('5!n');
    expect(getBBANFieldSpec('BR', 13, 10)).toBe('10!n');
    expect(getBBANFieldSpec('DE', 0, 8)).toBe('8!n');
    expect(checkBBANStructure('BR', 'AB12CD34' + '00001' + '0000012345' + '21').ok).toBe(true);
    expect(checkBBANStructure('BR', '12345678' + '0000X' + '0000012345' + 'C1').ok).toBe(false);
  });

  it('dit le détail avec les classes du nouveau format, même avec un ISPB alphanumérique', () => {
    // ISPB alphanumérique, puis une lettre dans l'agence : « 8 chiffres » serait faux pour la banque.
    const r = validateIBAN(ibanOver('BR', 'AB12CD34' + '0000X' + '0000012345' + 'C1'));
    expect(r.valid).toBe(false);
    expect(r.error_detail).toContain('branch code must be 5 digits');
    expect(r.error_detail).toContain("found 'X' at BBAN position 13");
    expect(r.error_detail).toContain('8!c5!n10!n1!c1!c');
    expect(r.error_detail).not.toMatch(/bank code must be 8 digits/);
    expect(checkBBANStructure('BR', 'AB12CD34' + '00001' + '00000X2345' + 'C1')).toEqual({
      ok: false,
      detail: expect.stringContaining('account number must be 10 digits'),
    });
  });

  it('range les champs du BBAN dans le même ordre que la bibliothèque', () => {
    const lib = validateIBAN('DE89370400440532013000');
    expect(Object.keys(lib.bban ?? {})).toEqual(['bank_code', 'account_number']);
    const br = validateIBAN(ISPB_ALPHANUMERIQUE);
    expect(Object.keys(br.bban ?? {})).toEqual(['bank_code', 'account_number', 'branch_code']);
  });

  it('ne cherche jamais un ISPB comme préfixe de BIC', () => {
    // Un ISPB alphanumérique inventé qui est aussi le début d'un BIC existant ne reçoit aucun BIC.
    expect(lookupByCountryBank('BR', 'ITAUBRSP')).toBeNull();
    expect(lookupByCountryBank('BR', 'AB12CD34')).toBeNull();
  });
});
