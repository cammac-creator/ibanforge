import { describe, expect, it } from 'vitest';
import { codePath, compareAfterMerger, headquartersOf, readCode, shortBankName, type BankCodeReading, type MergerRegisters } from './bank-merger';

/** Invented codes, shaped like the three registers. */
const REG: MergerRegisters = {
  itRetired: '03111' + '03069' + '20210411' + '09999' + '00000' + '19991231',
  itInForce: '0306905387',
  deCodes: '100500001306107813061088',
  deRetired: { '13061088': '13061078', '10099999': null },
  chCodes: '00230' + '00230' + '00240' + '00230' + '08999' + '08999',
  chRedirected: { '04835': '00230' },
};
const read = (iban: string) => readCode(iban, REG) as BankCodeReading;

describe('reading a bank code', () => {
  it('says what each register says, with the successor and, in Italy, the day', () => {
    expect(read('IT60 X031 1101 6000')).toMatchObject({ country: 'IT', code: '03111', state: 'retired', successor: '03069', retiredOn: '2021-04-11', checksum: 'incomplete' });
    expect(read('IT60X09999')).toMatchObject({ state: 'retired', successor: null });
    expect(read('IT60X03069')).toMatchObject({ state: 'in-force', successor: null });
    expect(read('DE1213061088')).toMatchObject({ code: '13061088', state: 'retired', successor: '13061078', retiredOn: null });
    expect(read('DE1299999999')).toMatchObject({ state: 'not-listed' });
    expect(read('CH8304835')).toMatchObject({ state: 'retired', successor: '00230' });
    expect(read('LI1208999')).toMatchObject({ country: 'LI', state: 'in-force' });
  });

  it('refuses what it cannot read, without a guess', () => {
    expect(readCode('', REG)).toEqual({ error: 'empty' });
    expect(readCode('FR7630006000011234567890189', REG)).toEqual({ error: 'country', country: 'FR' });
    expect(readCode('IT60X031', REG)).toEqual({ error: 'short', country: 'IT' });
    expect(readCode('CH56 0483 5012 3456 7800 99', REG)).toEqual({ error: 'long', country: 'CH' });
    expect(readCode('DE12!', REG)).toEqual({ error: 'characters' });
    expect(readCode('12345678', REG)).toEqual({ error: 'country' });
  });

  it('checks the digits of a complete IBAN only', () => {
    expect(read('CH5604835012345678009').checksum).toBe('pass');
    expect(read('CH5704835012345678009').checksum).toBe('fail');
  });
});

describe('does the new IBAN fit the story', () => {
  const verdict = (a: string, b: string) => compareAfterMerger(read(a), read(b), REG);

  it('answers each case', () => {
    expect(verdict('IT60X03111', 'IT60X03069')).toBe('match');
    expect(verdict('IT60X03111', 'IT60X05387')).toBe('other-code');
    expect(verdict('IT60X09999', 'IT60X03069')).toBe('no-successor');
    expect(verdict('IT60X03069', 'IT60X05387')).toBe('old-in-force');
    expect(verdict('DE1299999999', 'DE1213061078')).toBe('old-not-listed');
    expect(verdict('DE1213061088', 'IT60X03069')).toBe('other-country');
    expect(verdict('CH5704835012345678009', 'CH8300230')).toBe('checksum');
  });

  it('counts any number of the same Swiss bank, through its headquarters', () => {
    expect(headquartersOf('00240', REG)).toBe('00230');
    expect(verdict('CH8304835', 'CH8300240')).toBe('match');
    expect(verdict('CH8304835', 'CH8308999')).toBe('other-code');
  });
});

describe('small things', () => {
  it('links to the page of a listed code only', () => {
    expect(codePath({ country: 'IT', code: '03111', state: 'retired' })).toBe('/it/03111');
    expect(codePath({ country: 'LI', code: '08999', state: 'in-force' })).toBe('/iid/08999');
    expect(codePath({ country: 'DE', code: '99999999', state: 'not-listed' })).toBeNull();
  });

  it('shortens a name as registers write it, and leaves a plain one alone', () => {
    expect(shortBankName('BANCA IFIS S.P.A. (OVVERO IFIS BANCA S.P.A. O IN FORMA ABBREVIATA IFIS S.P.A.)')).toBe('BANCA IFIS S.P.A.');
    expect(shortBankName('FININT PRIVATE BANK S.P.A. O IN BREVE ANCHE FPB S.P.A.')).toBe('FININT PRIVATE BANK S.P.A.');
    expect(shortBankName('BANCA SELLA - S.P.A.')).toBe('BANCA SELLA S.P.A.');
    expect(shortBankName('Raiffeisenbank Wismar -alt-')).toBe('Raiffeisenbank Wismar');
    expect(shortBankName('Union Bancaire Privée, UBP SA')).toBe('Union Bancaire Privée, UBP SA');
  });
});
