/**
 * Format de l'IBAN brésilien depuis le registre IBAN de SWIFT d'août 2026.
 *
 * Le registre donne désormais `BR2!n8!c5!n10!n1!c1!c` : l'identifiant de banque (l'ISPB) peut
 * être alphanumérique sur 8 caractères, et le type de compte est une lettre OU un chiffre. La
 * longueur (29) ne change pas, l'ancien format `8!n5!n10!n1!a1!c` est un sous-ensemble du nouveau.
 *
 * La bibliothèque `iban-core` (paquet `ibanforge@2.1.0`) porte encore l'ancien format et refuse
 * donc en `invalid_bban_structure` un IBAN brésilien au nouveau format. Comme pour
 * `SEPA_MEMBERS_EXTRA` (`countries.ts`), l'API garde l'écart ici, dans la plus petite enveloppe :
 * `validateIBAN` (`iban.ts`) rattrape ce seul refus, et la façade `countries.ts` décrit le
 * nouveau format. À supprimer le jour où la bibliothèque publiée suit le registre.
 */

/** Ancien format du BBAN brésilien, tel que la bibliothèque le décrit encore. */
export const BR_BBAN_SPEC_LEGACY = '8!n5!n10!n1!a1!c';

/** Format du BBAN brésilien au registre SWIFT d'août 2026. */
export const BR_BBAN_SPEC = '8!c5!n10!n1!c1!c';

/** Classes de caractères du nouveau format, position par position (n, a ou c). */
const BR_CLASSES = 'cccccccc' + 'nnnnn' + 'nnnnnnnnnn' + 'c' + 'c';

const BR_BBAN_RE = /^[A-Z0-9]{8}[0-9]{15}[A-Z0-9]{2}$/;

/** Vrai si le BBAN (25 caractères, majuscules) suit le format brésilien en vigueur. */
export function isBrBban(bban: string): boolean {
  return BR_BBAN_RE.test(bban);
}

/** Notation SWIFT d'un champ du BBAN brésilien (ex. `8!c` pour le code de banque). */
export function brFieldSpec(start: number, length: number): string {
  const classes = BR_CLASSES.slice(start, start + length);
  let out = '';
  let i = 0;
  while (i < classes.length) {
    let j = i;
    while (j < classes.length && classes[j] === classes[i]) j++;
    out += `${j - i}!${classes[i]}`;
    i = j;
  }
  return out;
}

const BR_FIELDS: ReadonlyArray<readonly [string, number, number]> = [
  ['bank code', 0, 8],
  ['branch code', 8, 5],
  ['account number', 13, 10],
];

const CLASS_RE: Record<string, RegExp> = { n: /[0-9]/, a: /[A-Z]/, c: /[A-Z0-9]/ };
const CLASS_NAME: Record<string, [string, string]> = {
  n: ['a digit', 'digits'],
  a: ['an uppercase letter', 'uppercase letters'],
  c: ['an alphanumeric character', 'alphanumeric characters'],
};

/**
 * Détail d'un refus de structure pour un BBAN brésilien, au format en vigueur : même forme de
 * phrase que la bibliothèque, mais avec les classes du registre d'août 2026 (le code de banque
 * est alphanumérique, jamais « 8 chiffres »).
 */
export function brStructureDetail(bban: string): string {
  const suffix = ` Expected BBAN format for BR: ${BR_BBAN_SPEC} (n=digits, a=uppercase letters, c=alphanumeric).`;
  let bad = -1;
  for (let i = 0; i < bban.length && i < BR_CLASSES.length; i++) {
    if (!CLASS_RE[BR_CLASSES[i]!]!.test(bban[i]!)) {
      bad = i;
      break;
    }
  }
  if (bad === -1) return `BBAN structure mismatch for BR.${suffix}`;
  const field = BR_FIELDS.find(([, start, len]) => bad >= start && bad < start + len);
  const expectation = field
    ? `${field[0]} must be ${field[2]} ${CLASS_NAME[BR_CLASSES[field[1]]!]![1]}`
    : `BBAN position ${bad + 1} must be ${CLASS_NAME[BR_CLASSES[bad]!]![0]}`;
  return `BBAN structure mismatch for BR: ${expectation} (found '${bban[bad]}' at BBAN position ${bad + 1}).${suffix}`;
}
