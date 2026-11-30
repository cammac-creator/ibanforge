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
