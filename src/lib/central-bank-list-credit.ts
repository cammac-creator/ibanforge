/**
 * Kazakhstan, Géorgie, Moldavie et Ukraine (30/11/2026) : le crédit que chaque réponse
 * tirée de la liste d'une banque centrale porte, et la réserve qui en fait un registre
 * partiel.
 *
 * Un module sans aucun import, comme src/lib/il-mn-credit.ts et dk-credit.ts :
 * `national-registers.ts` et `enrich.ts` le lisent tous deux.
 *
 * Les quatre sources sont servies au titre de la règle du 28/10/2026 (case 2 : aucune
 * condition de réutilisation lue, servies depuis le fichier privé, source citée, retirées
 * dans les 48 heures sur demande ; src/lib/restricted-family.ts). Citer la source n'est
 * donc pas la condition d'une licence lue, c'est la moitié de la règle : chaque réponse
 * nomme l'éditeur, la liste, et sa date.
 *
 * - Kazakhstan : la Banque nationale ne date pas sa page ; `as_of` est le jour où
 *   IBANforge l'a lue, et le crédit le dit comme tel, jamais « publié le ».
 * - Géorgie : le fichier que la Banque nationale lie depuis sa page porte la date de son
 *   édition dans son nom (« …-190625.xlsx ») ; `as_of` est cette date, dite « edition ».
 * - Moldavie : le PDF de la Banque nationale ne porte aucune date ; jour de lecture.
 * - Ukraine : l'API ouverte de la Banque nationale ne date pas son jeu ; jour de lecture.
 *   Une banque que la liste dit en liquidation est servie comme un code radié (table
 *   `national_bank_codes_retired`, la même que celle de l'Italie) et la réponse le dit.
 */

const SCOPE = {
  KZ: "the National Bank of Kazakhstan's directory lists the participants that hold a BIC and a bank code, not the allocation of the bank-code space, so an absence is not a non-allocation",
  GE: "the National Bank of Georgia's list maps the IBAN codes of the RTGS participants to their names and BICs, not the allocation of the bank-code space, so an absence is not a non-allocation",
  MD: "the National Bank of Moldova's list gives the IBAN identifier of each participant in its payment system (banks and other participants, no BIC), not the allocation of the identifier space, so an absence is not a non-allocation",
  UA: "the National Bank of Ukraine's open data set lists banks and their branches, and only the head offices are served (by their MFO code); it is not the allocation of the code space, so an absence is not a non-allocation",
} as const;

export type CentralBankListCountry = keyof typeof SCOPE;

export function isCentralBankList(cc: string): cc is CentralBankListCountry {
  return cc === 'KZ' || cc === 'GE' || cc === 'MD' || cc === 'UA';
}

/** Le nom du registre là où aucune ligne n'est lue (couverture par pays) : sans date. */
export const CENTRAL_BANK_LIST_REGISTER_NAME: Record<CentralBankListCountry, string> = {
  KZ: `National Bank of Kazakhstan, directory of BIC of the Republic of Kazakhstan (${SCOPE.KZ})`,
  GE: `National Bank of Georgia, IBAN bank codes (${SCOPE.GE})`,
  MD: `National Bank of Moldova, list of IBAN identifiers of the payment system participants (${SCOPE.MD})`,
  UA: `National Bank of Ukraine, open data set of banks and their branches (${SCOPE.UA})`,
};

/** Ce que `bic.source` imprime : « Source: », la ligne stockée et sa date, dite pour ce qu'elle est. */
export function centralBankListCredit(
  cc: CentralBankListCountry,
  source: string,
  asOf: string,
): string {
  return cc === 'GE'
    ? `Source: ${source}, edition ${asOf}`
    : `Source: ${source} (read by IBANforge on ${asOf})`;
}

/** Ce que `bank_code_check.register` imprime pour un code listé : le crédit daté, puis la réserve. */
export function centralBankListRegisterName(
  cc: CentralBankListCountry,
  source: string,
  asOf: string,
): string {
  return `${centralBankListCredit(cc, source, asOf)}. Partial register: ${SCOPE[cc]}`;
}

/**
 * Ce que `bank_code_check.register` imprime pour un code que la liste dit en liquidation
 * (Ukraine) : le crédit daté, le fait dit en toutes lettres avec la date que la liste
 * donne, puis la réserve. `retired: true` seul ne dit pas POURQUOI le code est radié.
 */
export function centralBankListRetiredRegisterName(
  cc: CentralBankListCountry,
  source: string,
  asOf: string,
  retiredOn: string,
): string {
  return `${centralBankListCredit(cc, source, asOf)}. The list gives this bank the status "in liquidation" (Ліквідація) since ${retiredOn}. Partial register: ${SCOPE[cc]}`;
}

/**
 * Un code listé sans BIC valide du pays répond `bic: null` plutôt que la clé de la carte
 * composite, comme le Danemark : pour le Kazakhstan, la Géorgie et la Moldavie, ces clés sont
 * une compilation copiée chez un concurrent (ibancalculator) que la liste officielle contredit
 * peut-être, et la clé nommerait alors une autre banque que `bank_code_check.institution`.
 * L'Ukraine n'en fait pas partie : ses quatorze clés publiques ont toutes été recoupées par le
 * nom avec la liste le 30/11/2026, et un code listé sans BIC (la liste n'en publie jamais) garde
 * la clé que la carte porte.
 */
export function listedCodeDropsCompositeBic(cc: string): boolean {
  return cc === 'KZ' || cc === 'GE' || cc === 'MD';
}
