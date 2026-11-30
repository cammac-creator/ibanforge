/**
 * IBANforge — Post-validation enrichment (BIC, issuer, SEPA, risk)
 *
 * Centralizes the enrichment logic used by routes, batch, and MCP.
 */

import {
  lookupByCountryBank,
  countryHasReferenceData,
  curatedKeysMissing,
  getReferenceAsOf,
  lookup,
  registeredAddress,
  bic8CountForPrefix,
  nonEmpty,
  type BankLookupHit,
} from './bic-lookup.js';
import { listedInCurrentSource } from './bic-trace.js';
import { classifyIssuer } from './issuers.js';
import { fiRegisterAsOf, lookupFiInstitution } from './fi-register.js';
import {
  lookupNationalCode,
  lookupRetiredNationalCode,
  nationalRegisterAvailable,
  nationalRegisterEdition,
  withRegisterClock,
} from './national-registers.js';
import { SM_CREDIT, SM_REGISTER_NAME, smCredit, smRegisterName } from './sm-credit.js';
import { IL_MN_REGISTER_NAME, ilMnCredit, ilMnRegisterName, isIlMn } from './il-mn-credit.js';
import { DK_REGISTER_NAME, dkCredit, dkRegisterName, isDkList } from './dk-credit.js';
import {
  CENTRAL_BANK_LIST_REGISTER_NAME,
  centralBankListCredit,
  centralBankListRegisterName,
  centralBankListRetiredRegisterName,
  isCentralBankList,
  listNameMatchesBank,
  listedCodeDropsCompositeBic,
} from './central-bank-list-credit.js';
import { TR_LIST_NAME, trRegisterName } from './tr-credit.js';
import { RU_REGISTER_NAME, ruCredit, ruRegisterName } from './ru-credit.js';
import { lookupNlPsp } from './nl-psp.js';
import { lookupLuCode, luRegisterConfigured } from './lu-register.js';
import { lookupGrCode } from './gr-register.js';
import { lookupEeCode } from './ee-register.js';
import { lookupMeCode } from './me-register.js';
import { lookupRsCode } from './rs-register.js';
import { lookupListedHolder } from './listed-holders.js';
import { getCountryRisk, getSepaInfo, SEPA_MEMBERS_EXTRA } from './countries.js';
import { lookupClearingByBankCode, lookupClearingSeatByBic } from './ch-clearing.js';
import { toIso20022PostalAddress, type Iso20022PostalAddress } from './postal-address.js';
import { blzRegisterAvailable, lookupBlz } from './de-blz.js';
import { bgBaeRegisterAvailable, getBgAsOf, lookupBgBankCode } from './bg-bae.js';
import { checkReachability, checkVop } from './compliance.js';
import { recordDemandGap } from './demand-gaps.js';
import { isTextbookIban } from './textbook-ibans.js';
import { checkUkModulus } from './uk-modulus.js';
import { praAuthorisationByLei } from './pra-banks.js';
import { polishSettlementCheckDigit } from './pl-settlement-number.js';
import { officialIdentityByNationalCode } from './official-identity.js';
import { psdRegistrationByBankCode, type PsdEntityType } from './psd-register.js';
import type {
  BankCodeCheck,
  BicBasis,
  IBANValidationResult,
  ReachabilityCheck,
  RegisterInstitution,
} from '../types.js';
import type { SepaScheme } from './countries.js';
import { nextSteps } from './next-steps.js';
import { buildChecks, type BankCodeHolder } from './checks.js';
import { checkNationalKey } from './national-check/index.js';

/**
 * The `bic` block of a validation result, widened with the ISO 20022 postal
 * address. Declared here, beside its only usage, rather than in src/types.ts —
 * see the note at the assignment site.
 */
type BicBlockWithPostalAddress = NonNullable<IBANValidationResult['bic']> & {
  postal_address?: Iso20022PostalAddress;
};

/**
 * Where `sepa.schemes` came from — the field DATA-02 (01/09/2026) says was
 * missing.
 *
 * `epc_register`: the resolved institution's own rows in the EPC scheme
 * registers we ship. `country_default`: the country-grain literal, served
 * because no institution was resolved or because the one we resolved is not in
 * the register (which is not evidence it is absent from the scheme — same
 * doctrine as `bank_code_check.authoritative`).
 *
 * Declared here as a local intersection rather than on the shared
 * IBANValidationResult, the same way `postal_address` above is: a shared type
 * file is the worst place to take a lock for one optional field. The OpenAPI
 * contract wording that needs to follow is in the report for 01/09/2026.
 */
export type SepaSchemesBasis = 'country_default' | 'epc_register';

type SepaBlockWithBasis = NonNullable<IBANValidationResult['sepa']> & {
  basis?: SepaSchemesBasis;
};

/**
 * What the EPC registers say about one institution, or null when the database
 * cannot be read — the same failure discipline as the register blocks above.
 *
 * `screened: false` when the registers are not loaded on this deployment: not
 * consulted, which the caller must never read as "not listed".
 */
function epcReachability(bic8: string): ReachabilityCheck | null {
  try {
    return checkReachability(bic8);
  } catch {
    return null;
  }
}

/**
 * The schemes the EPC registers list for one institution, in the same order
 * the country-grain literal uses.
 *
 * Empty when the BIC8 has no row at all: absence from the register is not
 * evidence the bank is out of the scheme, so the caller keeps the country
 * answer rather than being told "no schemes". Empty likewise when the registers
 * were not consulted.
 */
function epcSchemes(reach: ReachabilityCheck | null): SepaScheme[] {
  if (!reach?.screened) return [];
  const schemes: SepaScheme[] = [];
  if (reach.sct) schemes.push('SCT');
  if (reach.sdd) schemes.push('SDD');
  if (reach.sepa_instant) schemes.push('SCT_INST');
  return schemes;
}

/**
 * `bank_code_holder` et `checks` juste après `valid` (25/09/2026) : un agent ou
 * un humain qui lit la réponse de haut en bas rencontre ce que vaut la banque
 * avant de s'arrêter sur « valid: true ». L'ordre des clés n'est pas
 * contractuel ; l'objet reste le même (mutation en place).
 */
const TRUTH_FIRST = ['bank_code_holder', 'checks'];

function putTruthAfterValid(result: IBANValidationResult): void {
  const r = result as unknown as Record<string, unknown>;
  const rest = Object.keys(r).filter((k) => !TRUTH_FIRST.includes(k));
  const at = rest.indexOf('valid') + 1;
  if (at === 0) return;
  const order = [...rest.slice(0, at), ...TRUTH_FIRST.filter((k) => k in r), ...rest.slice(at)];
  const copy = { ...r };
  for (const k of Object.keys(r)) delete r[k];
  for (const k of order) r[k] = copy[k];
}

/**
 * A BIC is a test/internal institution if the second character of the
 * location code is "0" (ISO 9362 §5.3). The location code occupies
 * positions 7-8 (0-indexed) of the BIC.
 */
export function isTestBic(bicCode: string | null | undefined): boolean {
  return !!bicCode && bicCode.length >= 8 && bicCode[7] === '0';
}

/**
 * The Bulgarian register, named as the licence requires it to be named.
 *
 * Written out rather than abbreviated on purpose: "BNB" already means the
 * Banque nationale de Belgique everywhere else in this codebase, and two
 * central banks behind one abbreviation is how a Belgian answer ends up wearing
 * a Bulgarian credit.
 */
const BG_REGISTER_NAME = 'Bulgarian National Bank, BAE register';

/**
 * Countries whose bank code we check against the national register itself
 * rather than against a composite map, and where an absence is therefore
 * evidence that the code is not allocated.
 *
 * SIX BankMaster is the Swiss register of IIDs (BC-Nummern); it is downloaded
 * and reseeded monthly by the same workflow that refreshes the BIC set, and it
 * covers Liechtenstein alongside Switzerland. Nothing else we hold is a national
 * register: `source='bundesbank'` is 143 rows, `nbp` 21, `eba_step2` 189 — those
 * are supplementary, not exhaustive, so promoting them would be an overclaim.
 *
 * Adding a country here is a claim that a miss means non-existence. It requires
 * ingesting that country's register, not merely improving coverage.
 */
const NATIONAL_REGISTERS: Record<string, string> = {
  CH: 'SIX BankMaster (Swiss IID / BC-Nummer register)',
  LI: 'SIX BankMaster (Swiss IID / BC-Nummer register)',
  DE: 'Deutsche Bundesbank Bankleitzahlendatei',
  AT: 'Oesterreichische Nationalbank SEPA-Zahlungsverkehrs-Verzeichnis',
  // The free-of-charge sentence travels with the name, as "Zdroj: ČNB" does for
  // Czechia below: the National Bank of Belgium answered in writing on
  // 01/10/2026 that its Copyright and Reuse Policy applies in full, and that
  // policy asks that recipients be told beforehand that the information can
  // also be consulted free of charge on its website. This string is carried by
  // every answer the Belgian register decides.
  BE: 'Banque nationale de Belgique, bank identification codes (Protocol Secretariat); also available free of charge on the website of the National Bank of Belgium (www.nbb.be)',
  // Slovakia. The NBS allocates the "kód platobného styku" to the providers of
  // the domestic payment system and publishes the whole prevodník, versioned
  // and dated — the AT/BE claim exactly, with nothing to qualify. Named in both
  // languages because the Slovak word is what the register is called at home
  // and the English one is what the page a reader will open says.
  SK: 'Národná banka Slovenska, prevodník of identification codes for the domestic payment system',
  // Czechia. The one register here whose exhaustiveness is written in law:
  // vyhláška č. 169/2011 Sb., § 4 c), makes IBAN positions 5-8 the payment code
  // of § 6, and § 6 (2) has the ČNB publish every code it has allocated in this
  // číselník. A code absent from the edition in force is allocated to nobody.
  // "Zdroj: ČNB" sits in the name itself: the ČNB site terms make it a
  // condition of every reuse ("ČNB musí být vždy uvedena jako zdroj
  // informací"), and this string is what `bank_code_check.register` carries on
  // EVERY answer the register decides — a refusal, and the codes the ČNB
  // publishes without a BIC, have no `bic` block to carry the edition's own
  // credit.
  CZ: 'Česká národní banka, Číselník kódů platebního styku v České republice (directory of payment-system codes; Zdroj: ČNB)',
  // Bulgaria says what the claim covers, like Finland does. A BAE code is the
  // NOTE: the bare name lives in BG_REGISTER_NAME below — the caveat qualifies
  // the VERDICT, and repeating it beside a BIC would attach it to a field it
  // says nothing about.
  // bank code AND the branch digits (IBAN positions 5-12); the register
  // allocates the four-letter bank-code space exhaustively, but 28 of its 36
  // banks publish a single branch code while one publishes 63, so only the bank
  // code is verified. Spelled out in full: "BNB" already means the Banque
  // nationale de Belgique one line above.
  BG: `${BG_REGISTER_NAME} (bank code, IBAN positions 5-8; branch digits are not separately verified)`,
};

/**
 * Registers that name the holder of a code they carry, and say nothing about a
 * code they do not.
 *
 * 🚨 These are deliberately NOT in NATIONAL_REGISTERS above, and the reason is
 * written in that map's own docstring: "Adding a country here is a claim that a
 * miss means non-existence." San Marino makes no such claim, so putting it
 * there would be wrong twice over. Once in the obvious way — a miss would
 * become `not_allocated`, telling a payment engine to stop over a code the BCSM
 * simply never listed. And once in a subtler way that a first draft of this
 * shipped: `decideBankCode`'s composite fallback reads `const registerDown =
 * !!national`, so merely being in that map would have made every San Marino
 * miss report `national_register_unavailable` — "we could not consult the
 * register" — about a register that was consulted and answered. A different
 * lie, describing us as broken instead of the beneficiary as dead.
 *
 * So the lookup lives on its own path: a HIT is a verified answer carrying the
 * institution the supervisor names, a MISS falls through untouched to whatever
 * the country received before the register existed.
 *
 * The string says what the register is a list OF, because that is the caveat:
 * banks only, in a country that also licenses non-bank payment institutions.
 */
const NON_EXHAUSTIVE_REGISTERS: Record<string, string> = {
  // Finland moved here from NATIONAL_REGISTERS on 16/09/2026 (decision of
  // Claude-Alain on the audit of that day). The Finance Finland list is a hand
  // transcription dated 15.10.2025 that nothing refreshes: a miss on an
  // eleven-month-old list is not a denial a caller should stop a payment on.
  // A hit still names the banking group and its BIC and carries the list's
  // own date. Back to NATIONAL_REGISTERS once the list is re-read against a
  // current publication. Finland allocates prefixes to banking GROUPS, not
  // institutions, so even a hit confirms the group rather than a bank.
  // Depuis l'étape du retrait (25/09/2026), la liste est servie par la
  // surcouche privée (membre `register_fi`, src/lib/fi-register.ts) : sans elle,
  // aucun code finlandais n'est lu et la réponse dit « non consulté ».
  // 26/09/2026 : la liste servie est relue contre l'édition du 16.03.2026 (deux
  // codes ajoutés, aucun retiré) ; toujours rechargée à la main. Le retour parmi
  // les registres qui refusent reste une décision de Claude-Alain.
  FI: 'Finance Finland monetary institution codes (allocated to banking groups, not individual institutions; transcribed list, a miss is not a denial)',
  // Saint-Marin : le nom seul, sans date ici (aucune ligne n'est lue) ; un code
  // de la liste porte le crédit que la BCSM a accepté par écrit le 16/10/2026,
  // avec le jour de lecture (smRegisterName, plus bas).
  SM: SM_REGISTER_NAME,
  // L'Italie (25/09/2026, décision de Claude-Alain du 24/09, point 5). Les
  // registres de la Banca d'Italia listent les banques, les établissements de
  // paiement et de monnaie électronique qu'elle inscrit ; Poste Italiane
  // (07601), la Banca d'Italia elle-même (01000) et les succursales
  // d'établissements de paiement européens (Qonto, 36092) émettent de vrais IBAN
  // italiens hors de ces registres : une absence ne dit rien.
  //
  // Le nom porte le crédit que la licence CC BY 4.0 exige (l'auteur, le jeu, la
  // licence et son URI, la mention des modifications), parce que c'est le seul
  // champ présent sur CHAQUE réponse qui lit ce registre : un code radié n'a
  // aucun bloc `bic` pour le porter à sa place. Même choix que « Zdroj: ČNB »
  // dans le nom tchèque. L'édition voyage dans `as_of`.
  IT: "Banca d'Italia, registers of banks, payment institutions and e-money institutions (Albi ed elenchi di vigilanza, https://infostat.bancaditalia.it/GIAVAInquiry-public/ng/#/area-download, CC BY 4.0, https://creativecommons.org/licenses/by/4.0/, normalised and joined by IBANforge; Poste Italiane and branches of EU payment institutions hold ABI codes outside these registers, so an absence is not a non-allocation)",
  // Israël et Mongolie (28/10/2026, règle des données du 28.10, case 2) : la Banque
  // d'Israël sur data.gov.il et le registre des participants de la Mongolbank,
  // servis depuis la surcouche privée (membres `register_il`, `register_mn`). Le nom
  // seul ici ; un code listé porte le crédit daté de sa ligne (ilMnRegisterName).
  // Sans la surcouche, aucun code n'est lu et la réponse dit « non consulté »
  // (privateRegisterNotLoaded).
  IL: IL_MN_REGISTER_NAME.IL,
  MN: IL_MN_REGISTER_NAME.MN,
  // Russie (28/10/2026, décision « Nommer seulement ») : le répertoire des BIK de la
  // Banque de Russie, servi depuis la surcouche privée (membre `register_ru`), même
  // règle : le nom seul ici, un code listé porte le crédit daté de sa ligne.
  RU: RU_REGISTER_NAME,
  // Danemark, îles Féroé et Groenland (18/11/2026) : la liste IBAN d'e-nettet, servie
  // depuis la surcouche privée (membres `register_dk`, `register_fo`, `register_gl`).
  // Le même nom pour les trois pays : une seule source. Un code listé porte le crédit
  // daté de l'édition (dkRegisterName).
  //
  // 🚨 À la différence d'Israël, de la Mongolie et de la Russie, ces trois pays ne sont
  // PAS dans privateRegisterNotLoaded : avant la liste, la carte composite y répondait
  // déjà (des clés DK, FO et GL publiques). Sans la surcouche, la liste n'est pas lue
  // et la carte composite répond, jamais « non consulté » (les clés qu'elle contredisait
  // ont quitté la carte le 18/11/2026).
  DK: DK_REGISTER_NAME,
  FO: DK_REGISTER_NAME,
  GL: DK_REGISTER_NAME,
  // Kazakhstan, Géorgie, Moldavie et Ukraine (30/11/2026) : les listes de leurs banques
  // centrales, servies depuis la surcouche privée (membres `register_kz`, `register_ge`,
  // `register_md`, `register_ua`, `register_ua_retired`). Le nom seul ici ; un code listé porte
  // le crédit daté de sa ligne (centralBankListRegisterName).
  //
  // 🚨 Comme le Danemark, et à la différence d'Israël, de la Mongolie et de la Russie, ces
  // quatre pays ne sont PAS dans privateRegisterNotLoaded : avant la liste, la carte composite
  // y répondait déjà (les clés ibancalculator de KZ, GE et MD de la surcouche, les quatorze
  // clés publiques de l'Ukraine). Sans la surcouche, la liste n'est pas lue et la réponse reste
  // celle d'avant, jamais « non consulté ».
  KZ: CENTRAL_BANK_LIST_REGISTER_NAME.KZ,
  GE: CENTRAL_BANK_LIST_REGISTER_NAME.GE,
  MD: CENTRAL_BANK_LIST_REGISTER_NAME.MD,
  UA: CENTRAL_BANK_LIST_REGISTER_NAME.UA,
};

/**
 * What a country's register is worth, for a surface that has to say so per
 * country rather than per answer.
 *
 * Three states, never a boolean. "No register at all" and "a register that
 * cannot settle a negative" are different pieces of news for someone about to
 * pay: the first means our silence says nothing, the second means a hit names
 * the holder while a miss still says nothing. Collapsing them is the same
 * mistake `bank_code_check.reason` exists to avoid.
 *
 * An ACCESSOR, and the two maps stay private. Handing them out is how a caller
 * ends up merging them, and `decideBankCode` reads `const registerDown =
 * !!national` — a country in the wrong map reports "we could not consult the
 * register" about a register that answered. That trap is documented above and
 * has been fallen into once already.
 *
 * Static by design: this answers "does a register that settles a negative
 * exist for this country", not "did it answer just now". The per-answer state
 * is `bank_code_check`, which carries `reason` for a register that was down.
 */
export type RegisterBasis = 'authoritative' | 'partial' | 'none';

export interface RegisterCoverage {
  basis: RegisterBasis;
  /**
   * The register's name, exactly as `bank_code_check.register` prints it. Une
   * exception : pour un code de la liste saint-marinaise, la réponse ajoute le
   * jour de lecture au crédit (smRegisterName) ; ce nom-ci, qui ne lit aucune
   * ligne, n'a pas de date à donner.
   */
  register: string | null;
}

export function registerCoverage(countryCode: string): RegisterCoverage {
  const cc = countryCode.toUpperCase();
  const national = NATIONAL_REGISTERS[cc];
  if (national) return { basis: 'authoritative', register: national };
  const partial = NON_EXHAUSTIVE_REGISTERS[cc];
  if (partial) return { basis: 'partial', register: partial };
  return { basis: 'none', register: null };
}

/**
 * La couverture d'un pays telle qu'une réponse servie MAINTENANT la lit : celle que
 * l'audit de fichier écrit à côté de chaque ligne (18/11/2026, relecture de la PR 638).
 *
 * `registerCoverage` reste statique, exprès : les textes publics qui le lisent
 * (positioning.ts, register-lists.ts, l'export des pages pays) décrivent la
 * production, et tournent sans la surcouche en CI comme dans le robot mensuel. Une
 * ligne d'audit, elle, ne nomme une liste que si cette liste a pu répondre.
 *
 * Le Danemark, les îles Féroé et le Groenland sont les seuls pays où les deux
 * diffèrent : sans la surcouche, la liste d'e-nettet n'est pas lue, la carte composite
 * répond comme pour un pays sans registre, et la ligne dit `none` plutôt que de nommer
 * une liste qui n'a pas été consultée. Israël, la Mongolie, la Russie et Saint-Marin
 * gardent leur nom : sans la surcouche, leur réponse dit déjà « non consulté »
 * (privateRegisterNotLoaded), et la ligne d'audit le signale (`bank_not_consulted`).
 */
export function servedRegisterCoverage(countryCode: string): RegisterCoverage {
  const cc = countryCode.toUpperCase();
  if ((isDkList(cc) || isCentralBankList(cc)) && !nationalRegisterAvailable(cc))
    return { basis: 'none', register: null };
  return registerCoverage(cc);
}

/**
 * EBA PSD2 register types that map onto an issuer type, and the ones that
 * deliberately do not.
 *
 * `aisp` is absent because an account information service provider reads
 * accounts and issues none. `exempted_emi` and `exempted_payment_institution`
 * are absent because they are waivers from authorisation, granted to operators
 * below a volume threshold — the opposite of a licence to issue, and 2,758 of
 * the register's 4,416 authorised entities are exempted Polish ones. Reading
 * either as an issuer type would be the overclaim `classification` exists to
 * prevent.
 */
const PSD_TYPE_TO_ISSUER: Partial<Record<PsdEntityType, 'emi' | 'payment_institution'>> = {
  emi: 'emi',
  payment_institution: 'payment_institution',
};

/**
 * Ask the right register for a country. Each returns whether the code is
 * allocated and, when the register says so, that it is being retired and what
 * takes over.
 */
function askNationalRegister(
  cc: string,
  bankCode: string,
): {
  allocated: boolean;
  retired?: true;
  successor?: string;
  /** The code actually checked, when it is not the positional slice. */
  value?: string;
  /** The register defines this space but names no holder: decline, do not deny. */
  inconclusive?: true;
  /** What the register publishes about the allocated institution. */
  institution?: RegisterInstitution;
  /**
   * Year-month the REGISTER itself states, when it publishes one of its own.
   *
   * Most registers are re-read on our monthly cycle and the database refresh
   * date is the honest answer for them. The Bulgarian one is republished on
   * request rather than on a calendar and carries its own effective date, so
   * dating it with our refresh month would claim a freshness its publisher
   * never stated — and that date is half of the attribution its terms require.
   */
  as_of?: string;
} | null {
  if (cc === 'CH' || cc === 'LI') {
    const hit = lookupClearingByBankCode(bankCode);
    if (!hit) return { allocated: false };
    return {
      allocated: true,
      institution: {
        name: hit.name,
        // SIX splits street and house number; GLEIF and the OeNB publish one
        // line. Serve the one-line shape everywhere.
        street: [hit.address.street, hit.address.building_number].filter(Boolean).join(' ') || null,
        post_code: hit.address.post_code,
        town: hit.address.town,
        country: hit.address.country || cc,
      },
    };
  }
  if (cc === 'AT' || cc === 'BE' || cc === 'SK' || cc === 'CZ') {
    // Same safe failure as Germany: no table means no ground truth, so decline
    // authority rather than reading every code as unallocated.
    if (!nationalRegisterAvailable(cc)) return null;
    // Dated from the register where the register states a date, on the NEGATIVE
    // branch too: a denial a caller will act on has to say how current the list
    // behind it is. Slovakia and Czechia store one — the NBS and the ČNB publish
    // versioned editions with an effective date (for Czechia, the edition IN
    // FORCE today, not the one announced), while the OeNB and the NBB publish a
    // rolling file whose honest date is our own refresh month. `null` here
    // falls through to getReferenceAsOf() in the caller, which is exactly what
    // AT and BE were doing before this branch learned about editions.
    const registerDate = nationalRegisterEdition(cc).as_of?.slice(0, 7);
    const hit = lookupNationalCode(cc, bankCode);
    if (!hit) return { allocated: false, ...(registerDate ? { as_of: registerDate } : {}) };
    return {
      allocated: true,
      institution: {
        name: hit.name,
        // OeNB: full seat address. BNB, NBS and ČNB: names only — nulls are
        // the honest shape of what Belgium, Slovakia and Czechia publish, not
        // missing data on our side, and inventing an address would be the
        // distortion the NBS and ČNB terms forbid.
        street: hit.street,
        post_code: hit.post_code,
        town: hit.town,
        country: cc,
        ...(hit.lei ? { lei: hit.lei } : {}),
      },
      ...(registerDate ? { as_of: registerDate } : {}),
    };
  }
  if (cc === 'BG') {
    // Same safe failure as Germany: no table means no ground truth, so decline
    // authority rather than reading every Bulgarian code as unallocated.
    if (!bgBaeRegisterAvailable()) return null;
    // The four-letter bank code only. The IBAN's branch digits are NOT passed:
    // the register allocates the bank-code space exhaustively, but does not
    // enumerate every bank's branches to the same standard, so denying on the
    // branch would be a denial off a coverage gap. See lib/bg-bae.ts.
    // Dated from the register on the negative branch too: a denial a caller
    // will act on has to say how current the list behind it is, and the
    // database refresh month would overstate that.
    const registerDate = getBgAsOf()?.slice(0, 7);
    const hit = lookupBgBankCode(bankCode);
    if (!hit) return { allocated: false, as_of: registerDate };
    return {
      allocated: true,
      institution: {
        name: hit.name,
        // Names only, as the register publishes them — the same honest shape as
        // Belgium. Nulls here are what Bulgaria publishes, not missing data on
        // our side, and inventing an address would be the distortion the
        // Bulgarian National Bank's terms forbid.
        street: null,
        post_code: null,
        town: null,
        country: 'BG',
      },
      as_of: hit.as_of.slice(0, 7),
    };
  }
  if (cc === 'DE') {
    // A database built before the seeder existed has no table. Declining
    // authority is the safe failure: Germany degrades to the composite map it
    // used before rather than claiming every code is unallocated.
    if (!blzRegisterAvailable()) return null;
    const hit = lookupBlz(bankCode);
    if (!hit) return { allocated: false };
    return {
      allocated: true,
      institution: {
        name: hit.name,
        // The Bankleitzahlendatei has no street column at all — PLZ and Ort
        // are the whole address the register publishes.
        street: null,
        post_code: hit.post_code,
        town: hit.town,
        country: 'DE',
      },
      ...(hit.retired ? { retired: true as const } : {}),
      ...(hit.successor ? { successor: hit.successor } : {}),
    };
  }
  return null;
}

/**
 * Named for what it is, not for what fed it.
 *
 * This string used to list the contributing sources, Bundesbank among them. A
 * customer asking whether we check German bank codes against the Bundesbank
 * register would read that as yes, while `authoritative: false` on the same
 * object says no — the two fields contradicting each other on the exact point at
 * issue. The provenance belongs in the documentation, where it cannot be mistaken
 * for a claim of exhaustiveness. `source='bundesbank'` is 144 rows.
 */
export const COMPOSITE_REGISTER =
  'IBANforge composite bank-code map (assembled from BIC directories, not a national bank-code register)';

/**
 * Countries whose own authority PUBLISHES that the IBAN's bank-code positions
 * are the first four characters of the institution's BIC.
 *
 * This is not a register and it is not our own inference — it is a documented
 * structural rule, which is a strictly better provenance than "assembled from
 * BIC directories" for the pairing it explains. Latvijas Banka publishes it for
 * the Latvian IBAN (positions 5-8), and the Gibraltar Financial Services
 * Commission publishes the same rule in Guidance Note 07.
 *
 * ## Why `authoritative` stays false
 *
 * The rule tells you how to READ the IBAN. It does not tell you the BIC it
 * points at was ever allocated, and it does not make our directory exhaustive.
 * Setting `authoritative: true` here would license a `not_in_register` verdict
 * — "this code is not allocated, do not send" — off a coverage gap. That is the
 * exact overclaim NATIONAL_REGISTERS above is documented to require real
 * ingestion for, and no amount of published structure substitutes for it.
 *
 * ## Why it only relabels a pairing we already made
 *
 * Both countries already resolve through the curated map and did so before this
 * rule was named: LV `HABA` → HABALV22, GI `TNOV` → TNOVGIGI. Nothing in the
 * verdict changes. What changes is that the answer stops crediting our own
 * assembly for a pairing a central bank published, and starts saying how many
 * institutions the rule alone actually singles out.
 */
const STRUCTURAL_BIC_PREFIX_RULE: Record<string, string> = {
  LV: 'structural rule published by Latvijas Banka (IBAN positions 5-8 are the first four characters of the BIC)',
  GI: 'structural rule published by the Gibraltar Financial Services Commission (Guidance Note 07: IBAN positions 5-8 are the first four characters of the BIC)',
};

/**
 * The countries whose authority publishes the structural rule above, for the
 * surfaces that say what we check country by country (`src/lib/positioning.ts`).
 * An accessor, like `registerCoverage`, so the map itself stays private.
 */
export function structuralRuleCountries(): string[] {
  return Object.keys(STRUCTURAL_BIC_PREFIX_RULE);
}

/**
 * Does the published structural rule explain this pairing?
 *
 * Requires all three: the country publishes the rule, the bank code is the four
 * letters the rule speaks about, and the BIC we actually resolved really does
 * begin with it. The third condition is what keeps this honest — crediting a
 * rule for a pairing the rule does not produce would be a worse citation than
 * the vague one it replaces.
 */
function structuralPrefixRule(
  cc: string,
  bankCode: string,
  resolvedBic: string | null | undefined,
): { register: string; candidates: number } | null {
  const register = STRUCTURAL_BIC_PREFIX_RULE[cc];
  if (!register || !resolvedBic) return null;
  if (!/^[A-Z]{4}$/.test(bankCode)) return null;
  if (!resolvedBic.toUpperCase().startsWith(bankCode)) return null;
  return { register, candidates: bic8CountForPrefix(cc, bankCode) };
}

/**
 * Le verdict et le détenteur du code banque, sortis ENSEMBLE de la branche qui
 * les décide (25/09/2026).
 *
 * `bank_code_holder` n'est jamais redéduit des chaînes de `bank_code_check`
 * (le nom d'un registre peut changer, une branche en ajouter un) : chaque sortie
 * de decideBankCode sait ce qu'elle vaut et le dit ici. Usage interne ;
 * `checks.test.ts` tient la cohérence des deux champs.
 */
interface BankCodeVerdict {
  check: BankCodeCheck;
  holder: BankCodeHolder;
}

function withHolder(holder: BankCodeHolder, check: BankCodeCheck): BankCodeVerdict {
  return { check, holder };
}

/**
 * Decide the bank-code verdict, and be explicit about how much it is worth.
 *
 * For CH and LI the register answers on its own: an allocated IID identifies a
 * real institution whether or not we also hold a BIC for it, so existence and
 * BIC availability are answered separately instead of being collapsed the way
 * `bic: null` collapsed them.
 *
 * Every path out of here is a VERDICT. The guard that stands between this
 * function and the response is `checkBankCode` below — read its note before
 * adding a reference lookup anywhere in this file.
 */
function decideBankCode(
  cc: string,
  bankCode: string,
  // `code` joined the shape for the LV/GI structural rule: crediting a
  // published rule for a pairing requires checking the rule actually produces
  // it, and that check is `resolvedBic.startsWith(bankCode)`.
  hit: { match: 'register' | 'prefix'; candidates?: number; code: string; checked?: string } | null,
  bban: string | undefined,
  /**
   * A reference lookup this verdict would have read already failed. Consulted
   * ONLY in the composite fallback at the bottom: a national register that
   * answered on its own is a better answer than the composite map ever was, and
   * discarding it because a second source was unreadable would throw away the
   * only authoritative verdict in the response.
   */
  lookupFailed: boolean,
): BankCodeVerdict {
  const as_of = getReferenceAsOf();
  const national = NATIONAL_REGISTERS[cc];

  const verdict = national ? askNationalRegister(cc, bankCode) : null;
  if (national && verdict?.inconclusive) {
    // The register defines this code space but publishes no holder for it.
    // Silence is not a denial, so this reports unavailable and drops the
    // authority claim rather than telling a caller to stop a payment.
    return withHolder('unknown', {
      value: verdict.value ?? bankCode,
      status: 'unavailable',
      reason: 'register_names_no_holder',
      match: null,
      register: national,
      authoritative: false,
      as_of: verdict.as_of ?? as_of,
    });
  }
  if (national && verdict) {
    // Un code retiré ou redirigé a été attribué : le registre nomme bien son
    // détenteur.
    return withHolder(verdict.allocated ? 'confirmed' : 'not_allocated', {
      value: verdict.value ?? bankCode,
      status: verdict.allocated ? 'verified' : 'not_in_register',
      ...(verdict.allocated ? {} : { reason: 'not_allocated' as const }),
      match: verdict.allocated ? 'register' : null,
      register: national,
      authoritative: true,
      ...(verdict.retired ? { retired: true as const } : {}),
      ...(verdict.successor ? { superseded_by: verdict.successor } : {}),
      ...(verdict.institution ? { institution: verdict.institution } : {}),
      // The register's own date where it publishes one, our refresh month
      // otherwise. See the `as_of` note on the verdict shape above.
      as_of: verdict.as_of ?? as_of,
    });
  }

  // A register that names holders without covering the space. Consulted BEFORE
  // the composite map, because the supervisor naming the bank behind a code
  // beats a BIC directory agreeing with it — and consulted on its own path,
  // because a miss here must fall through to exactly what this country answered
  // before, `registerDown` untouched. See NON_EXHAUSTIVE_REGISTERS.
  // Le registre privé LU confirme un titulaire ; une absence n'autorise aucun rejet.
  const lu = cc === 'LU' ? lookupLuCode(bankCode) : null;
  if (lu) {
    // Registre partiel : un résultat trouvé nomme le détenteur.
    return withHolder('confirmed', {
      value: bankCode,
      status: 'verified',
      match: 'register',
      register: lu.source,
      authoritative: false,
      as_of: lu.published.slice(0, 7),
      institution: { name: lu.name, street: null, post_code: null, town: null, country: 'LU' },
    });
  }
  // Grèce (07/10/2026) : l'index HEBIC de la Hellenic Bank Association, servi
  // depuis un fichier PRIVÉ comme le luxembourgeois (src/lib/gr-register.ts) :
  // la permission de la HBA porte sur les réponses de l'API, pas sur une copie
  // dans ce dépôt. Registre PARTIEL, jamais dans NATIONAL_REGISTERS : HEBIC ne
  // liste que les établissements de crédit, alors que des établissements de
  // paiement émettent aussi des IBAN grecs. Un code présent nomme son titulaire,
  // avec le crédit exact et l'Important Note de la HBA en entier dans
  // `register` ; un code absent retombe sur la réponse d'avant (carte
  // composite), jamais `not_allocated`. Sans GR_REGISTER_PATH, rien ne change.
  const gr = cc === 'GR' ? lookupGrCode(bankCode) : null;
  if (gr) {
    return withHolder('confirmed', {
      value: bankCode,
      status: 'verified',
      match: 'register',
      register: gr.register,
      authoritative: false,
      // Le mois où IBANforge a lu l'édition : la HBA ne date pas ses fichiers.
      as_of: gr.read_on.slice(0, 7),
      institution: {
        name: gr.name,
        street: gr.street,
        post_code: gr.post_code,
        town: gr.town,
        country: 'GR',
      },
    });
  }
  // Estonie et Monténégro (08/10/2026), puis Serbie (10/10/2026) : des listes d'autorité,
  // servies depuis un fichier PRIVÉ comme la Grèce (EE_REGISTER_PATH, ME_REGISTER_PATH ;
  // src/lib/ee-register.ts, src/lib/me-register.ts) : la permission porte sur les
  // réponses de l'API, pas sur une copie des tables dans ce dépôt. Registres
  // PARTIELS, jamais dans NATIONAL_REGISTERS ni NON_EXHAUSTIVE_REGISTERS : un code
  // listé nomme son titulaire, avec la source, la date de dernière modification de
  // la page (Estonie) et le jour de lecture dans `register` ; un code absent
  // retombe sur la réponse d'avant, jamais `not_allocated` ni
  // `national_register_unavailable`. Sans la variable, rien ne change. Une erreur
  // de lecture d'un fichier configuré remonte à checkBankCode et devient
  // `unavailable` / `lookup_failed`.
  const ee = cc === 'EE' ? lookupEeCode(bankCode) : null;
  if (ee) {
    return withHolder('confirmed', {
      value: bankCode,
      status: 'verified',
      match: 'register',
      register: ee.register,
      authoritative: false,
      as_of: ee.read_on.slice(0, 7),
      institution: { name: ee.name, street: null, post_code: null, town: null, country: 'EE' },
    });
  }
  const me = cc === 'ME' ? lookupMeCode(bankCode) : null;
  if (me) {
    return withHolder('confirmed', {
      value: bankCode,
      status: 'verified',
      match: 'register',
      register: me.register,
      authoritative: false,
      as_of: me.read_on.slice(0, 7),
      // Verbatim : la CBCG publie le nom, jamais une adresse.
      institution: { name: me.name, street: null, post_code: null, town: null, country: 'ME' },
    });
  }
  // Serbie (10/10/2026) : la liste PDF des participants aux systèmes RTGS et de
  // compensation de la Banque nationale de Serbie, servie depuis un fichier PRIVÉ
  // (RS_REGISTER_PATH, src/lib/rs-register.ts) comme l'Estonie et le Monténégro.
  // Partielle : un code listé nomme sa banque, avec le crédit « Source: National
  // Bank of Serbia », la date du document et le jour de lecture dans `register` ; un
  // code absent retombe sur la réponse d'avant. Le matični broj du fichier n'est pas
  // servi : le bloc `institution` n'a pas de champ pour lui.
  const rs = cc === 'RS' ? lookupRsCode(bankCode) : null;
  if (rs) {
    return withHolder('confirmed', {
      value: bankCode,
      status: 'verified',
      match: 'register',
      register: rs.register,
      authoritative: false,
      // Le mois de la date que le document porte : la moitié datée du crédit.
      as_of: rs.published.slice(0, 7),
      institution: { name: rs.name, street: null, post_code: null, town: null, country: 'RS' },
    });
  }
  // Finland (16/09/2026): the transcribed Finance Finland list confirms what it
  // knows and says nothing about the rest. It needs the whole BBAN, not the
  // 3-digit slice: institution codes run 1 to 4 characters and only the longest
  // allocated prefix is the real one — asking about the slice would read a
  // one-digit allocation as a three-digit one. A hit is served with the list's
  // own date (a reader acting on it must know how old the list is); a code the
  // list does not carry, or its unpopulated 72-78 band, falls through to the
  // composite answer this country got before the list existed — never
  // `not_allocated`.
  if (cc === 'FI' && bban) {
    const fi = lookupFiInstitution(bban);
    // La date de la liste servie : toujours là quand la liste l'est (colonne NOT NULL).
    const listAsOf = fiRegisterAsOf();
    if (fi?.status === 'allocated' && fi.code && listAsOf) {
      // La liste nomme le groupe détenteur : `confirmed`, même si cette liste
      // transcrite n'entre pas dans les traces courantes (bic-trace.ts).
      return withHolder('confirmed', {
        value: fi.code,
        status: 'verified',
        match: 'register',
        register: NON_EXHAUSTIVE_REGISTERS.FI,
        authoritative: false,
        as_of: listAsOf.slice(0, 7),
        ...(fi.institution
          ? {
              institution: {
                name: fi.institution,
                street: null,
                post_code: null,
                town: null,
                country: 'FI',
              },
            }
          : {}),
      });
    }
  }

  const partial = NON_EXHAUSTIVE_REGISTERS[cc];
  if (partial && nationalRegisterAvailable(cc)) {
    // Unguarded, like the authoritative registers: a read failure escapes to
    // checkBankCode and becomes `unavailable` / `lookup_failed`. The stakes are
    // lower here — a failure costs an enrichment, not a denial — but a country
    // that cannot read its register should still say so rather than quietly
    // answer as though it had no register at all.
    const reg = lookupNationalCode(cc, bankCode);
    // L'édition n'est lue que sur un résultat : une absence à Saint-Marin ne
    // coûte pas une requête de plus qu'avant.
    const editionMonth = () => nationalRegisterEdition(cc).as_of?.slice(0, 7);
    if (reg) {
      const asOf = editionMonth();
      return withHolder('confirmed', {
        value: bankCode,
        status: 'verified',
        match: 'register',
        // Saint-Marin (16/10/2026) : la BCSM a accepté par écrit l'attribution
        // « Source: Central Bank of the Republic of San Marino, Operating
        // Banks » avec la date de consultation ; c'est donc ici le jour de
        // lecture complet de la ligne, pas le mois de `as_of`. Une ligne sans
        // date (base antérieure à la colonne) garde le nom sans date.
        //
        // Israël et Mongolie (28/10/2026) : de même, le crédit daté de la ligne
        // (le jeu de data.gov.il et sa mise à jour, le registre mongol et le jour
        // de lecture), puis la réserve du registre partiel.
        register:
          cc === 'SM' && reg.as_of
            ? smRegisterName(reg.as_of)
            : isIlMn(cc) && reg.source && reg.as_of
              ? ilMnRegisterName(cc, reg.source, reg.as_of)
              : cc === 'RU' && reg.source && reg.as_of
                ? ruRegisterName(reg.source, reg.as_of)
                : isDkList(cc) && reg.source && reg.as_of
                  ? dkRegisterName(reg.source, reg.as_of)
                  : isCentralBankList(cc) && reg.source && reg.as_of
                    ? centralBankListRegisterName(cc, reg.source, reg.as_of)
                    : partial,
        // The point of this whole branch. The register named this institution,
        // which is worth serving; it still does not license reading a MISS as a
        // denial, and `authoritative` is the field that says so.
        authoritative: false,
        institution: {
          name: reg.name,
          street: reg.street,
          post_code: reg.post_code,
          town: reg.town,
          country: cc,
          ...(reg.lei ? { lei: reg.lei } : {}),
        },
        // Israël : le mois du jeu qui a nommé CE code (les deux jeux de data.gov.il ont
        // chacun leur date), la même que celle que `register` imprime.
        // La Russie de même : le mois du jour ouvrable du répertoire lu. Le Danemark, les
        // îles Féroé et le Groenland : le mois de l'édition de la liste d'e-nettet.
        as_of:
          (isIlMn(cc) || cc === 'RU' || isDkList(cc) || isCentralBankList(cc)
            ? reg.as_of?.slice(0, 7)
            : undefined) ??
          asOf ??
          as_of,
      });
    }
    // Le troisième cas (25/09/2026) : le registre a CONNU ce code et l'a radié,
    // à telle date, successeur légal tel code. C'est un fait positif du
    // registre, pas une absence, et il l'emporte sur la carte curée, qui servait
    // pour ces codes le nom d'une banque disparue (03111, UBI Banca absorbée par
    // Intesa Sanpaolo en 2021, répondait « Banca Carige »). La clé curée elle-même
    // est élaguée au chargement (bic-lookup.ts) : `bic` est null, faute d'un BIC
    // que quiconque tienne aujourd'hui pour ce code.
    //
    // 🚨 Ce cas ne devient JAMAIS un refus. Ni `not_in_register`, ni
    // `not_allocated`, et `authoritative` reste false : la durée pendant laquelle
    // un ancien IBAN reste joignable après une fusion italienne n'est pas connue,
    // et un code peut être réattribué (le chargeur ne range ici que les codes
    // sans titulaire en vigueur). `verified` avec `retired`, comme l'Allemagne
    // sert ses codes retirés : un code radié A ÉTÉ attribué.
    //
    // Le détenteur est `inferred`, et c'est l'asymétrie avec l'Allemagne, voulue :
    // un code que la Bundesbank retire figure encore dans son fichier en vigueur
    // (`confirmed`), alors que celui-ci n'existe plus que dans l'historique de la
    // Banca d'Italia. Personne ne le tient aujourd'hui d'après le registre, donc
    // `checks.bank_code` ne peut pas dire `pass` ; le registre nomme seulement
    // son dernier titulaire, dans `institution`.
    //
    // `superseded_by` est le successeur LÉGAL (fusion ou incorporation), suivi
    // jusqu'à une entité en vigueur : pas forcément la banque qui tient le compte
    // (UBI avait cédé des guichets à BPER avant d'être absorbée par Intesa).
    const retired = lookupRetiredNationalCode(cc, bankCode);
    if (retired) {
      return withHolder('inferred', {
        value: bankCode,
        status: 'verified',
        match: 'register',
        // Ukraine (30/11/2026) : une banque que la liste de la Banque nationale dit en
        // liquidation. `retired: true` seul ne dit pas pourquoi : le texte le dit, avec la date
        // que la liste donne, sous le crédit daté de la ligne.
        register:
          isCentralBankList(cc) && retired.source && retired.as_of
            ? centralBankListRetiredRegisterName(
                cc,
                retired.source,
                retired.as_of,
                retired.retired_on,
              )
            : partial,
        authoritative: false,
        retired: true as const,
        retired_on: retired.retired_on,
        ...(retired.successor_code ? { superseded_by: retired.successor_code } : {}),
        institution: {
          name: retired.name,
          street: null,
          post_code: null,
          town: null,
          country: cc,
        },
        as_of:
          (isCentralBankList(cc) ? retired.as_of?.slice(0, 7) : undefined) ??
          editionMonth() ??
          as_of,
      });
    }
    // No return: fall through. A San Marino code the page does not list gets
    // the composite answer it has always got, with `absent_from_reference_data`
    // as its reason — never `not_allocated`, never
    // `national_register_unavailable`. Same for an Italian code the Banca
    // d'Italia never listed (Poste Italiane, the Treasury, EU branches).
  }

  if (hit) {
    // LV and GI: credit the authority that published the rule, not our own
    // assembly. See STRUCTURAL_BIC_PREFIX_RULE — the verdict is unchanged,
    // `authoritative` stays false, and `candidates` says how many institutions
    // the rule alone leaves standing.
    const structural = structuralPrefixRule(cc, bankCode, hit.code);
    if (structural) {
      // Une règle publiée dit comment LIRE l'IBAN, pas que le BIC visé a été
      // attribué : le détenteur reste déduit.
      return withHolder('inferred', {
        value: bankCode,
        status: 'verified',
        match: hit.match,
        register: structural.register,
        authoritative: false,
        ...(structural.candidates > 1 ? { candidates: structural.candidates } : {}),
        as_of,
      });
    }

    // La carte composite ou le repli par préfixe, y compris pour un pays dont
    // le registre n'a pas pu être lu : un détenteur nommé, jamais confirmé.
    return withHolder('inferred', {
      // The code the lookup really consulted: normally the positional slice,
      // but Iceland answers at the two-digit bank grain of its four-digit
      // field, and the verdict must name what it is about — the same honesty
      // `value` already has for Finland one branch up.
      value: hit.checked ?? bankCode,
      status: 'verified',
      match: hit.match,
      register: COMPOSITE_REGISTER,
      authoritative: false,
      ...(hit.match === 'prefix' ? { candidates: hit.candidates ?? 1 } : {}),
      as_of,
    });
  }

  // Turquie (18/11/2026, rang 5 du classement « données fraîches ») : la liste des
  // participants des systèmes de paiement de la TCMB (membre `register_tr` de la surcouche
  // privée, scripts/seed-national-tr.ts ; crédit et réserve dans src/lib/tr-credit.ts).
  // APRÈS la carte composite, exprès : un code que les clés de la TBB (`map_tr`) portent
  // garde leur réponse, même là où la TCMB écrit un autre nom (un changement de nom que la
  // compilation n'a pas encore suivi) ; la liste ne répond que là où la carte s'est tue.
  // Ni NATIONAL_REGISTERS ni NON_EXHAUSTIVE_REGISTERS : un code absent continue plus bas et
  // garde la réponse d'avant, jamais `not_allocated`, et `registerCoverage('TR')`, que lisent
  // les textes publics, ne change pas. Aucun BIC : la TCMB n'en publie pas, et aucun n'est
  // déduit du nom (`bic` reste null, la carte n'ayant rien trouvé).
  //
  // Quand la lecture de la carte a échoué (`lookupFailed`), la liste ne répond pas : une
  // clé de la TBB, qui passe avant elle, aurait peut-être répondu, et la réponse reste
  // `lookup_failed` (à la différence de listed-holders.ts, dont les codes n'ont aucune clé
  // dans la carte publique). Une lecture de la liste qui échoue remonte à checkBankCode.
  const tcmb = cc === 'TR' && !lookupFailed ? lookupNationalCode('TR', bankCode) : null;
  if (tcmb) {
    return withHolder('confirmed', {
      value: bankCode,
      status: 'verified',
      match: 'register',
      register: tcmb.source && tcmb.as_of ? trRegisterName(tcmb.source, tcmb.as_of) : TR_LIST_NAME,
      authoritative: false,
      // Le nom tel que la TCMB l'écrit, sans adresse : la liste n'en publie pas.
      institution: { name: tcmb.name, street: null, post_code: null, town: null, country: 'TR' },
      as_of: tcmb.as_of?.slice(0, 7) ?? as_of,
    });
  }

  // Croatie et Suède (18/11/2026) : un code que la liste nationale publique dont
  // viennent les clés du pays nomme SANS BIC (src/lib/listed-holders.ts). Seulement
  // là où la carte n'a rien répondu, donc aucune réponse qui nommait une banque ne
  // change ; `bic` reste null, aucun BIC n'est déduit du nom. Une table en mémoire,
  // qui ne peut pas échouer : elle répond même quand une autre lecture a échoué.
  // Un code absent de la liste continue plus bas, jamais `not_allocated`.
  const listed = lookupListedHolder(cc, bankCode);
  if (listed) {
    return withHolder('confirmed', {
      value: bankCode,
      status: 'verified',
      match: 'register',
      register: listed.register,
      authoritative: false,
      institution: { name: listed.name, street: null, post_code: null, town: null, country: cc },
      as_of: listed.as_of.slice(0, 7),
    });
  }

  // Nothing resolved. Two very different things can produce that, and only one
  // of them is an answer: the composite map really has no such code, or the
  // lookup that would have found it could not run. Asking
  // countryHasReferenceData() here would answer the first question with the
  // second one's evidence and publish `not_in_register` off an outage.
  if (lookupFailed) {
    return withHolder('unknown', {
      value: bankCode,
      status: 'unavailable',
      reason: 'lookup_failed',
      match: null,
      register: null,
      authoritative: false,
      as_of,
    });
  }

  // A country whose register we normally decide against, reaching this line,
  // reached it because that register could not be consulted — `national` is
  // set and `askNationalRegister` returned nothing. The status below is
  // unchanged (a composite miss is a composite miss, and it already carries
  // `authoritative: false`), but the reason must not say "absent from our
  // reference data" when the reference data that decides this country was
  // never read.
  //
  // Même chose, depuis l'étape du retrait (25/09/2026), pour un registre PRIVÉ
  // qui n'est pas chargé : Saint-Marin (surcouche privée) et le Luxembourg
  // (fichier privé). Seulement quand il n'est PAS chargé : un registre partiel
  // chargé qui ne porte pas le code n'a rien de « non consulté », il tombe comme
  // avant jusqu'ici avec `absent_from_reference_data` (le piège documenté sur
  // NON_EXHAUSTIVE_REGISTERS). Et le statut devient `unavailable` : la seule
  // donnée qui tranche ce pays n'a pas été lue, la carte composite ne peut pas
  // parler à sa place d'un code qu'elle ne porte pas.
  const privateDown = privateRegisterNotLoaded(cc);
  const registerDown = !!national || privateDown;
  // Les clés de la carte composite que la surcouche apporte (PL, FI, LU), non
  // chargées : la carte n'a pas été consultée pour ce pays, une absence n'y prouve
  // rien. Le Luxembourg garde son registre de l'ABBL (fichier privé), mais un code
  // qu'il ne porte pas tombait ici sur les clés de la carte : sans elles, la
  // réponse est « non consultée » (`unavailable`), jamais « absent de nos données ».
  const hasData = !privateDown && !curatedKeysMissing(cc) && countryHasReferenceData(cc);
  // Absent de la carte, pas de données pour le pays, registre non consulté :
  // aucune conclusion sur le détenteur.
  return withHolder('unknown', {
    value: bankCode,
    status: hasData ? 'not_in_register' : 'unavailable',
    reason: registerDown
      ? 'national_register_unavailable'
      : hasData
        ? 'absent_from_reference_data'
        : 'no_reference_data_for_country',
    match: null,
    register: hasData ? COMPOSITE_REGISTER : null,
    authoritative: false,
    as_of,
  });
}

/**
 * Un registre servi depuis un fichier PRIVÉ, absent de ce déploiement : la
 * liste saint-marinaise de la surcouche (src/lib/restricted-family.ts) ou le
 * registre luxembourgeois (src/lib/lu-register.ts). Les registres autrichien et
 * belge, eux aussi privés, sont dans NATIONAL_REGISTERS : leur absence est déjà
 * « non consulté » par `registerDown`.
 */
function privateRegisterNotLoaded(cc: string): boolean {
  if (cc === 'SM') return !nationalRegisterAvailable('SM');
  // Israël et Mongolie, puis la Russie (28/10/2026) : même surcouche, même règle.
  if (isIlMn(cc) || cc === 'RU') return !nationalRegisterAvailable(cc);
  if (cc === 'LU') return !luRegisterConfigured();
  // Le Danemark, les îles Féroé et le Groenland (18/11/2026) ne sont PAS ici, exprès :
  // la carte composite y répondait avant la liste d'e-nettet. Sans la surcouche, la
  // réponse est celle d'avant ; les ajouter ferait dire « registre non consulté » à
  // chaque code que la carte ne porte pas (src/lib/dk-enrich.test.ts).
  return false;
}

/**
 * The verdict, with a failure of ours barred from ever wearing its clothes.
 *
 * ## The failure this exists to stop
 *
 * `not_in_register` is the one answer in this API a caller may act on as
 * non-existence: on an authoritative country it means "no institution holds
 * this account, do not send". Every path that produces it reads a database. So
 * a database that cannot be read — a corrupt file, a table missing after a bad
 * deploy, a statement that raises mid-query — must not be allowed to arrive at
 * the caller as anything a payment engine could mistake for a refusal.
 *
 * Before this guard the two outcomes of an unreadable reference set were a 500
 * (the whole request, and in `/v1/iban/batch` the whole batch of 100, lost over
 * one row) or, worse, silence: a lookup that returns nothing instead of raising
 * lands on `not_in_register` and reads exactly like a denial.
 *
 * `unavailable` is the state the field already carries for "we hold no opinion
 * here", and it is what a caller is already documented to treat as "let the
 * downstream name check decide". Mapping our own failure onto it says the true
 * thing with vocabulary the integrator has already implemented.
 *
 * ## Why this is not a silent catch
 *
 * Nothing is swallowed: the failure becomes an explicit, machine-readable state
 * in the payload rather than an exception the caller cannot see. The house rule
 * this respects is the one against a catch that produces a WRONG answer — and
 * the wrong answer here would be a refusal we invented.
 *
 * `as_of` falls back to the empty string, which is what `getReferenceAsOf()`
 * already returns when it cannot date the reference set. A failure that cannot
 * read the data cannot date it either, and inventing a month would be the same
 * class of lie one field over.
 */
function checkBankCode(
  cc: string,
  bankCode: string,
  hit: { match: 'register' | 'prefix'; candidates?: number; code: string; checked?: string } | null,
  bban: string | undefined,
  /** A reference lookup feeding this verdict already failed; see enrichResult. */
  lookupFailed: boolean,
): BankCodeVerdict {
  try {
    const verdict = decideBankCode(cc, bankCode, hit, bban, lookupFailed);
    // Poland: the settlement number's own check digit is a fact the composite
    // map cannot give (lib/pl-settlement-number.ts). It rides beside the
    // verdict; it never changes `status`, because a structural impossibility
    // and a register's silence are two different answers.
    if (cc === 'PL') {
      const checkDigit = polishSettlementCheckDigit(bankCode);
      if (checkDigit) return { ...verdict, check: { ...verdict.check, check_digit: checkDigit } };
    }
    return verdict;
  } catch {
    return withHolder('unknown', {
      value: bankCode,
      status: 'unavailable',
      reason: 'lookup_failed',
      match: null,
      register: null,
      authoritative: false,
      as_of: safeReferenceAsOf(),
    });
  }
}

/** The reference date, or none — dating the answer must not be what breaks it. */
function safeReferenceAsOf(): string {
  try {
    return getReferenceAsOf();
  } catch {
    return '';
  }
}

/**
 * Which kinds of source license storing a BIC and settling against it.
 *
 * ONE table, and `authoritative` is read out of it rather than written beside
 * the basis at each call site. The class of defect this forecloses is already
 * documented one screen up, on COMPOSITE_REGISTER: a field naming a real
 * register while the flag next to it said the answer was not authoritative —
 * two halves of the same object contradicting each other on the exact point at
 * issue. A derived boolean cannot do that.
 *
 * Only the national register is true today — served for DE, AT, BE, BG, SK and CZ —
 * and the flat answer "advisory outside a register" is worth more than a field
 * that flatters the other two. Adding a country here means its register
 * publishes the BIC per bank code AND that we read it — not that our pairing
 * happens to agree with one.
 *
 * Danemark, îles Féroé et Groenland (18/11/2026, relecture de la PR 638) : la liste
 * d'e-nettet passe ce critère. Elle imprime le BIC à côté de chaque plage de numéros
 * de registre, pour convertir un compte en IBAN ; l'appariement est le sien, lu tel
 * quel, jamais le nôtre. `bic.authoritative` y vaut donc `true` alors que
 * `bank_code_check.authoritative` vaut `false`, la même séparation qu'à Saint-Marin,
 * en Israël, en Mongolie et en Russie : la liste ne publie pas l'attribution des
 * codes. `curated_map` dirait faussement que l'appariement est le nôtre.
 */
const BIC_BASIS_IS_AUTHORITATIVE: Record<BicBasis, boolean> = {
  national_register: true,
  curated_map: false,
  directory_prefix: false,
};

function bicProvenance(
  basis: BicBasis,
  opts?: { retired?: boolean },
): { basis: BicBasis; authoritative: boolean } {
  // A code the register itself marks as retired is the one carve-out from the
  // table: the provenance stays true — the pairing IS the register's — but the
  // register is telling you not to use this code any more, so the settlement
  // licence is withdrawn. The details live one block over, in
  // bank_code_check.retired and superseded_by. Found by the 29/08/2026
  // adversarial review: 74 retired German BLZ answered "safe to settle
  // against" with the successor row sometimes carrying a different BIC.
  return { basis, authoritative: opts?.retired ? false : BIC_BASIS_IS_AUTHORITATIVE[basis] };
}

/**
 * What `resolveBank` settles, and what a batch can therefore reuse.
 *
 * `lookupFailed` is carried but never cached — see the call site.
 */
interface BankResolution {
  hit: BankLookupHit | null;
  lookupFailed: boolean;
  bic: BicBlockWithPostalAddress | null;
}

/**
 * A memo of the bank resolutions already computed, for the length of ONE batch
 * or ONE request and no longer.
 *
 * Deliberately handed in by the caller rather than kept in module scope: the
 * reference data behind a resolution is reloaded monthly and a process-lifetime
 * cache would serve a stale bank name until the next deploy. A caller that
 * passes nothing gets exactly the behaviour this file had before (PERF-05,
 * 01/09/2026).
 */
export interface EnrichCache {
  bank: Map<string, BankResolution>;
  /**
   * The instant the register editions are read at, for every answer of the
   * batch: a batch straddling midnight in Prague answers from ONE Czech
   * edition, as the memoised bank resolutions above already assume.
   */
  now?: Date;
}

export function createEnrichCache(): EnrichCache {
  return { bank: new Map(), now: new Date() };
}

/**
 * Everything about the holding institution that (country, bank code) alone
 * decides: the directory hit, the `bic` block that gets served, and whether a
 * reference lookup failed on the way.
 *
 * Extracted from enrichResult so a batch can compute it ONCE per distinct bank
 * (PERF-05, performance audit of 01/09/2026: a batch of 100 ran 100 independent
 * passes, and enrichResult is ~99% of the CPU of the two paid routes). Nothing
 * inside depends on the account number or on the rest of the IBAN, which is
 * exactly what makes the memoisation safe; everything that does — the bank-code
 * verdict on the whole BBAN, the UK modulus, the demand ledger — deliberately
 * stayed behind in enrichResult.
 */
function resolveBank(cc: string, bankCode: string): BankResolution {
  // Declared without an initialiser: the first statement that touches it is the
  // unconditional assignment below, and eslint's no-useless-assignment is right
  // that a `null` here would only be written to be overwritten.
  let bic: BicBlockWithPostalAddress | null;

  // BIC lookup.
  //
  // Guarded, and the guard is the point: this call and the German register read
  // below are the two reference lookups the bank-code verdict is built on. When
  // one of them cannot run, `lookupFailed` carries that fact to checkBankCode,
  // which turns it into `unavailable` instead of letting a missing table arrive
  // as `not_in_register` — a sentence a payment engine reads as "do not send".
  // `bic: null` beside it is the answer this block already gives for a code it
  // cannot resolve, and the one the docs already tell callers not to read as a
  // denial.
  let lookupFailed = false;
  let hit: BankLookupHit | null = null;
  try {
    hit = lookupByCountryBank(cc, bankCode);
  } catch {
    lookupFailed = true;
  }
  bic = hit
    ? {
        code: hit.code,
        bank_name: hit.bank_name,
        city: hit.city,
        source: hit.source,
        as_of: hit.as_of,
        // The second date, when the first one lies: a directory row whose
        // upstream froze years ago is stamped with the month it was cloned.
        ...(hit.source_as_of ? { source_as_of: hit.source_as_of } : {}),
        // `source` names the dataset; `basis` says what KIND of source it is,
        // which is the half a payment engine can branch on. The prefix fallback
        // and an exact curated key are both advisory, and they are advisory for
        // different reasons — one may have matched several institutions, the
        // other is our own assembly — so they stay separate values.
        ...bicProvenance(hit.match === 'prefix' ? 'directory_prefix' : 'curated_map'),
      }
    : null;

  // Germany: the Bundesbank register carries the exact 11-character BIC per
  // BLZ, so serve it over the composite BIC8 fallback. The fallback resolves
  // the first eight characters, and for Sparkassen and cooperative banks those
  // eight name the shared clearing institution — the Landesbank — not the bank
  // holding the account. A German integrator measured the failure precisely
  // (BLZ 55350010 is a Sparkasse with BIC MALADE51WOR, while MALADE51 alone is
  // the Landesbank) and dropped the API over it. Register truth first; the
  // composite stays as the fallback for the 2 of 3,506 BLZ without a BIC.
  if (cc === 'DE') {
    try {
      const reg = lookupBlz(bankCode);
      if (reg?.bic) {
        // Provenance follows the answer: this BIC comes from the national
        // register, not from the directory the fallback would have read.
        bic = {
          code: reg.bic,
          bank_name: nonEmpty(reg.name),
          city: nonEmpty(reg.town),
          source: NATIONAL_REGISTERS.DE,
          as_of: getReferenceAsOf() || null,
          // The one basis that licenses settling against the BIC: the
          // Bankleitzahlendatei publishes it per BLZ, so this pairing is the
          // register's, not ours. Unless the register marks the BLZ retired —
          // then the licence goes with it; see bicProvenance.
          ...bicProvenance('national_register', { retired: reg.retired }),
        };
      }
    } catch {
      // The register the German verdict is decided against is unreadable. Flag
      // it here rather than letting checkBankCode meet the same failure and
      // fall back to the composite map: a Germany that cannot consult the
      // Bundesbank has no opinion, and must not manufacture one.
      lookupFailed = true;
    }
  }

  // Switzerland and Liechtenstein: the SIX BankMaster carries the exact
  // 11-character BIC per IID, so serve it over the curated map for the same
  // reason Germany serves the Bundesbank's. The reason is sharper here.
  //
  // In the Swiss cooperative networks the three branch characters name a
  // DIFFERENT legal entity from the eight before them, and the eight name that
  // entity's clearing institution. IID 30020 is Crédit Mutuel de la Vallée SA,
  // BIC RBABCH22180, while RBABCH22 alone is Entris Banking AG — two banks, two
  // LEIs, and truncating to eight served the central institution under the local
  // bank's name. That is the failure a German integrator already measured one
  // country over on Sparkassen BIC8s, and it is why this block exists.
  //
  // It also settles the IIDs SIX redirects (`concatenation = 1`): 04835, the
  // former Credit Suisse, points at UBS's 00230, and `bank_code_check` already
  // answered "UBS Switzerland AG" while the `bic` beside it still read CRESCHZZ
  // — one response naming two banks for one account. `redirected_from` keeps the
  // IID the caller asked about visible rather than swapping the answer in
  // silence.
  //
  // NOT marked retired, deliberately: SIX redirects the CLEARING, it does not
  // withdraw the IBANs. The accounts are live and payable, so the settlement
  // licence stands — unlike a Bundesbank BLZ the register is withdrawing.
  //
  // The curated map stays as the fallback for the IIDs BankMaster publishes
  // without a BIC, exactly as it does for the German BLZ without one.
  if (cc === 'CH' || cc === 'LI') {
    try {
      const reg = lookupClearingByBankCode(bankCode);
      if (reg?.bic) {
        bic = {
          code: reg.bic,
          bank_name: nonEmpty(reg.name),
          city: nonEmpty(reg.address.town),
          source: NATIONAL_REGISTERS[cc],
          as_of: getReferenceAsOf() || null,
          // The one basis that licenses settling against the BIC: BankMaster
          // publishes it per IID, so this pairing is the register's, not ours.
          ...bicProvenance('national_register'),
          ...(reg.redirected_from ? { redirected_from: reg.redirected_from } : {}),
        };
      }
    } catch {
      // Same failure discipline as the register blocks around this one: a
      // Switzerland that cannot read BankMaster has no opinion and must not
      // manufacture one out of the composite map.
      lookupFailed = true;
    }
  }

  // Austria, Belgium, Slovakia and Czechia: the same rule as Germany, one
  // register over. All four tables carry a BIC per bank code (Czechia's joined
  // on 25/09/2026, with codes the ČNB publishes without one — those keep the
  // composite map's BIC, if it has one). For AT and BE it was read only
  // for the bank-code verdict until 29/08/2026, while the served BIC still came
  // from the composite map; measured against the registers, that split kept
  // three retired pairings in circulation (two Belgian, one Austrian) and
  // resolved a dozen Belgian EMIs to nothing while their BIC sat in our own
  // database. Register truth first; the composite stays as the fallback for the
  // rows the register publishes without a BIC — four of them in Slovakia.
  //
  // San Marino rides the same block, and it is the mirror image of Switzerland.
  // There, the SIX register settles the bank CODE while the BIC beside it comes
  // from our curated map; here, the BCSM does not settle the code space at all
  // (`bank_code_check.authoritative: false`) yet the BIC it prints beside a code
  // it does list is its own pairing, not ours. The two flags are about two
  // different claims, and San Marino is where they part in the other direction.
  if (cc === 'LU') {
    try {
      const reg = lookupLuCode(bankCode);
      if (reg) {
        bic = {
          code: reg.bic,
          bank_name: nonEmpty(reg.name),
          city: null,
          source: reg.source,
          as_of: reg.published.slice(0, 7),
          ...bicProvenance('national_register'),
        };
      }
    } catch {
      lookupFailed = true;
    }
  }
  // Israël et Mongolie (28/10/2026) prennent le même bloc que Saint-Marin : registres
  // partiels, mais le BIC imprimé à côté d'un code listé est celui de l'autorité (la
  // Banque d'Israël publie le sien, épuré au chargement des BIC qui ne sont pas
  // israéliens ; la Mongolbank sa colonne SWIFT, seule lue). Un code listé sans BIC
  // garde la réponse d'avant, comme à Saint-Marin : la carte composite s'il y a une
  // clé (aucune aujourd'hui pour ces codes), sinon `bic: null`. Le chargeur ne prête
  // jamais à un code le BIC d'une autre banque de son groupe.
  // La Russie (28/10/2026) aussi : le BIC SWIFT que la Banque de Russie marque par
  // défaut pour ce BIK, jamais celui du siège prêté à une succursale.
  //
  // Le Danemark, les îles Féroé et le Groenland (18/11/2026), avec une différence
  // voulue : la liste d'e-nettet gagne PARTOUT où elle répond, comme les listes
  // d'autorité estonienne et serbe. Les clés DK, FO et GL de la carte composite sont
  // un assemblage à nous (avril 2026), que la liste contredit sur la plupart des codes
  // qu'elles portent ; un code listé dont la ligne n'a pas de BIC valide répond donc
  // `bic: null` plutôt que la clé composite, qui nommerait une autre banque que celle
  // de `bank_code_check.institution`. Un code absent de la liste garde la carte.
  //
  // Le Kazakhstan, la Géorgie, la Moldavie et l'Ukraine (30/11/2026) : la liste de la banque
  // centrale gagne de même. Kazakhstan et Géorgie publient un BIC à côté du code (retenu
  // seulement s'il a la forme d'un BIC du pays) ; la Moldavie n'en publie pas. Pour un code
  // listé sans BIC du pays, la clé de la carte (copie ibancalculator) n'est gardée que si son
  // établissement concorde avec le nom de la liste (listNameMatchesBank), sinon `bic: null`.
  // L'Ukraine n'en publie pas non plus, mais un code listé garde la clé publique de la carte :
  // elle a été recoupée par le nom (listedCodeDropsCompositeBic).
  if (
    cc === 'AT' ||
    cc === 'BE' ||
    cc === 'SK' ||
    cc === 'CZ' ||
    cc === 'SM' ||
    cc === 'IL' ||
    cc === 'MN' ||
    cc === 'RU' ||
    isDkList(cc) ||
    isCentralBankList(cc)
  ) {
    try {
      const reg = nationalRegisterAvailable(cc) ? lookupNationalCode(cc, bankCode) : null;
      if (reg && !reg.bic && isDkList(cc)) bic = null;
      // Kazakhstan, Géorgie, Moldavie (révision du 30/11/2026) : la clé de la carte est gardée, donc
      // criblée, quand son établissement concorde avec le nom de la liste ; sinon `bic: null`.
      if (
        reg &&
        !reg.bic &&
        listedCodeDropsCompositeBic(cc) &&
        !(bic && listNameMatchesBank(reg.name, bic.bank_name))
      )
        bic = null;
      if (reg?.bic) {
        bic = {
          code: reg.bic,
          // Verbatim, diacritics and all. The NBS and ČNB terms forbid altering
          // the file or the facts, so a Slovak or Czech name is served exactly
          // as published — the same rule that keeps Bulgarian names in
          // Cyrillic below.
          bank_name: nonEmpty(reg.name),
          // The OeNB publishes the seat; the NBB and the NBS publish names
          // only — so Belgium and Slovakia take the city from the directory row
          // for the BIC the register named, the same division of labour the
          // Bulgarian block below documents: one source decides WHICH
          // institution holds the code, the directory only supplies details.
          //
          // The BIC is appended with XXX only when the register published 8
          // characters. Austria publishes 11 (branch code included, and often
          // not XXX), so concatenating unconditionally built a 14-character
          // string that matches nothing — a lookup guaranteed to miss rather
          // than one that resolves the branch's own directory row.
          //
          // `""` devient null (25/09/2026) : la ligne d'annuaire peut venir de
          // la liste STEP2, qui laisse la ville vide.
          city: nonEmpty(
            reg.town ?? lookup(reg.bic.length === 8 ? `${reg.bic}XXX` : reg.bic)?.city ?? null,
          ),
          // The register's own credit where it stores one — Slovakia and
          // Czechia, whose terms make naming the source a condition of reuse
          // (the Czech one reads "Zdroj: ČNB, …, verze N"). Both are read from
          // the row and never written here. Austria and Belgium store none and
          // take the register's name.
          //
          // Saint-Marin est l'exception, depuis le 16/10/2026 : la BCSM a
          // accepté par écrit une formule précise, avec la date de consultation
          // (SM_CREDIT, src/lib/sm-credit.ts). La formule est donc écrite
          // ici et seule la date vient de la ligne, dont le libellé stocké
          // (« operating banks ») date d'avant la réponse.
          source:
            cc === 'SM'
              ? reg.as_of
                ? smCredit(reg.as_of)
                : SM_CREDIT
              : isIlMn(cc) && reg.source && reg.as_of
                ? ilMnCredit(cc, reg.source, reg.as_of)
                : cc === 'RU' && reg.source && reg.as_of
                  ? ruCredit(reg.source, reg.as_of)
                  : isDkList(cc) && reg.source && reg.as_of
                    ? dkCredit(reg.source, reg.as_of)
                    : isCentralBankList(cc) && reg.source && reg.as_of
                      ? centralBankListCredit(cc, reg.source, reg.as_of)
                      : (reg.source ?? NATIONAL_REGISTERS[cc] ?? NON_EXHAUSTIVE_REGISTERS[cc]),
          // Year-month, as this field is documented. Slovakia and Czechia
          // state an effective date of their own and San Marino carries the
          // day we read its page; AT and BE are dated by the reference set,
          // which for a file re-read on our cycle is the honest answer.
          as_of: reg.as_of?.slice(0, 7) ?? (getReferenceAsOf() || null),
          // Same licence as the German block above: the register publishes
          // this BIC per bank code, so the pairing is the register's, not ours.
          ...bicProvenance('national_register'),
        };
      }
    } catch {
      lookupFailed = true;
    }
  }

  // Estonia (08/10/2026): the Finantsinspektsioon names the holder of the code,
  // and Eesti Pangaliit's list supplies the BIC. The pairing is joined by code
  // and identical name at import (scripts/seed-ee-register.ts) and is OURS, not
  // the authority's: `curated_map`, advisory, never `national_register`. A listed
  // code without a BIC keeps `bic: null`; nothing is derived from a name. Since
  // 28/10/2026 the composite map may hold an Estonian key again (restored from
  // the private overlay, see UNLICENSED_MAP_COUNTRIES): the official list wins
  // wherever it lists the code, so a listed code without a BIC drops that key
  // rather than show a compiled BIC beside the holder the authority names.
  if (cc === 'EE') {
    try {
      const reg = lookupEeCode(bankCode);
      if (reg && !reg.bic) bic = null;
      if (reg?.bic) {
        bic = {
          code: reg.bic,
          bank_name: nonEmpty(reg.name),
          // The lists publish no town: taken from the directory row of the BIC
          // they name, as the Bulgarian and Slovak blocks do.
          city: nonEmpty(lookup(`${reg.bic}XXX`)?.city),
          source: reg.bic_source,
          as_of: reg.read_on.slice(0, 7),
          ...bicProvenance('curated_map'),
        };
      }
    } catch {
      lookupFailed = true;
    }
  }

  // Montenegro (08/10/2026): the Central Bank of Montenegro publishes the BIC
  // beside the code, so the pairing is the register's own and wins over a key of
  // the composite map that would disagree (same rule as Germany and Slovakia).
  if (cc === 'ME') {
    try {
      const reg = lookupMeCode(bankCode);
      if (reg) {
        bic = {
          code: reg.bic,
          // Verbatim, as the central bank writes it.
          bank_name: nonEmpty(reg.name),
          city: nonEmpty(lookup(`${reg.bic}XXX`)?.city),
          source: reg.credit,
          as_of: reg.read_on.slice(0, 7),
          ...bicProvenance('national_register'),
        };
      }
    } catch {
      lookupFailed = true;
    }
  }

  // Serbia (10/10/2026): the National Bank of Serbia's list publishes the BIC
  // beside the code, so the pairing is the register's own and wins over any key of
  // the composite map (restored from the private overlay since 28/10/2026, where
  // the list does not answer).
  if (cc === 'RS') {
    try {
      const reg = lookupRsCode(bankCode);
      if (reg) {
        bic = {
          code: reg.bic,
          // Verbatim, as the NBS writes it.
          bank_name: nonEmpty(reg.name),
          city: nonEmpty(lookup(reg.bic.length === 8 ? `${reg.bic}XXX` : reg.bic)?.city),
          source: reg.credit,
          as_of: reg.published.slice(0, 7),
          ...bicProvenance('national_register'),
        };
      }
    } catch {
      lookupFailed = true;
    }
  }

  // Bulgaria: the register publishes the head-office BIC beside the BAE code,
  // so serve it over the composite fallback for the same reason Germany does.
  //
  // The fallback here is not merely less precise, it is a coin flip: a Bulgarian
  // bank code is four letters, so `bic8 LIKE 'BNBG%'` matches every BIC8 opening
  // on them — three of them for the central bank alone — and the pick is decided
  // by an ORDER BY rather than by anything about the account. The register names
  // one, and it is the institution the code is allocated to.
  //
  // Dated and credited from the loaded rows: the Bulgarian National Bank's terms
  // require the source to be cited, and a provenance written by hand beside a
  // value read from the database is how the two drift apart.
  if (cc === 'BG') {
    try {
      const reg = lookupBgBankCode(bankCode);
      if (reg?.bic) {
        bic = {
          code: reg.bic,
          // Verbatim, in Cyrillic, as the register writes it. Transliterating
          // would be the alteration its terms forbid.
          bank_name: nonEmpty(reg.name),
          // The register publishes no town. Taken from the directory row for the
          // BIC the register named — same division of labour the curated map
          // documents: one source decides WHICH institution holds the code, the
          // directory only supplies its details.
          city: nonEmpty(lookup(`${reg.bic}XXX`)?.city),
          // The bare register name: the caveat NATIONAL_REGISTERS.BG carries is
          // about the bank-code verdict, not about this BIC.
          source: BG_REGISTER_NAME,
          // Year-month, as this field is documented. The full effective date the
          // licence attribution needs lives in bgAttribution().
          as_of: reg.as_of.slice(0, 7),
          // The BAE register publishes the head-office BIC per bank code, the
          // same licence the German and Austrian/Belgian blocks read out of
          // BIC_BASIS_IS_AUTHORITATIVE. Written here rather than in the block
          // that shipped it because the two branches landed in parallel.
          ...bicProvenance('national_register'),
        };
      }
    } catch {
      // Same failure discipline as the register blocks above: a Bulgaria that
      // cannot consult the BAE table has no opinion, and must not let the
      // verdict below manufacture one out of the composite map.
      lookupFailed = true;
    }
  }

  // The directory row behind the resolved BIC, for the fields this block used
  // to drop on the floor.
  //
  // Until now `validate` answered code / bank_name / city and stopped, while
  // `/v1/bic/:code` served the LEI and the registered address off the very same
  // row — so a caller who validated an IBAN paid a second lookup for data
  // already fetched. Nothing new is downloaded here: `bic_entries` has carried
  // `lei`, `lei_status`, `street`, `post_code`, `region` and `address_en` since
  // the first GLEIF seed.
  //
  // The lookup is by BIC11, so a branch code resolves the branch's own row.
  // No branch guard is needed at this layer — it runs at seed time — and adding
  // one here would risk disagreeing with it.
  if (bic?.code) {
    const code = bic.code;
    // `lookup`, not `lookupByBic11`: for an 11-character argument the two are
    // the same query, but lookup() memoises it. Cheap either way (0.019 ms
    // measured), and there is no reason for the hot path to skip a cache that
    // already exists.
    const row = lookup(code.length === 8 ? `${code}XXX` : code);
    if (row) {
      bic.lei = row.lei ?? null;
      bic.lei_status = row.lei_status ?? null;
      // Dated and sourced by the shared builder. An address that arrives beside
      // a monthly-refreshed bank name reads as equally current; it usually is
      // not, and `as_of` is what stops that reading.
      bic.address = registeredAddress(row);

      // The same seat in ISO 20022 `PostalAddress` vocabulary, for the November
      // 2026 structured-address rules. Strictly additive — `address` above is
      // untouched — and built by the one shared constructor, so /v1/bic/:code
      // and this path cannot serve a different shape for the same row.
      //
      // Declared as a local intersection rather than on the shared
      // IBANValidationResult: same reasoning as `shared_bic8` and
      // `official_identity` in routes/bic-lookup.ts — a shared type file is the
      // worst place to take a lock for one optional field.
      const postalAddress = toIso20022PostalAddress(row, lookupClearingSeatByBic(row.bic11));
      if (postalAddress) {
        bic.postal_address = postalAddress;
      }
    }
  }

  // The institution's eight characters, beside whatever `code` ended up being.
  //
  // One assignment for every country, deliberately: `code` is now 8 or 11
  // depending on what the consulted source publishes, and a caller comparing a
  // BIC it was given by a beneficiary needs ONE field whose length never moves.
  // The three branch characters are informative and must not be compared blind —
  // in a cooperative network they name the local bank while the first eight name
  // its clearing institution, so an equality test on the full code turns a
  // correct BIC into a mismatch and a mismatch into a false match.
  if (bic?.code) {
    bic.bic8 = bic.code.slice(0, 8);
    // Le BIC8 figure-t-il encore dans une liste rafraîchie ce cycle (GLEIF, un
    // registre national, les registres EPC, la liste STEP2) ? Sur tout bloc,
    // quelle que soit sa base : c'est la seule date d'une carte composite
    // qu'aucune source ne contresigne plus. `null` quand une source de trace
    // n'a pas pu être lue, jamais `false` par défaut (src/lib/bic-trace.ts).
    // Ne prouve pas que la banque existe encore sous ce nom.
    bic.listed_in_current_source = listedInCurrentSource(bic.bic8);
  }

  return { hit, lookupFailed, bic };
}

/**
 * Enrich a valid IBAN result with BIC lookup, issuer classification,
 * and risk indicators. Mutates the result object in place.
 *
 * `cache` is optional and scoped to one batch or one request: pass the Map from
 * createEnrichCache() and the bank resolution is computed once per distinct
 * (country, bank code) instead of once per IBAN. It changes no answer — the
 * cached half depends on nothing else — it only stops a hundred IBANs of the
 * same bank from asking the same question a hundred times.
 */
export function enrichResult(result: IBANValidationResult, cache?: EnrichCache): void {
  // One instant for every register read of this answer (or of the whole batch
  // when the caller passes its cache): see withRegisterClock.
  withRegisterClock(() => enrichResultAt(result, cache), cache?.now);
}

function enrichResultAt(result: IBANValidationResult, cache?: EnrichCache): void {
  // The five SEPA members the library's frozen set does not carry (DATA-03,
  // 01/09/2026). `sepa` is filled by the library's own validate() before we get
  // here, so the correction has to be applied to the built block, and it is
  // applied BEFORE the guard below: membership is a country fact and does not
  // depend on a bank code being present. See SEPA_MEMBERS_EXTRA in countries.ts
  // for the register counts behind it.
  if (result.valid && result.country && result.sepa && SEPA_MEMBERS_EXTRA[result.country.code]) {
    result.sepa = { ...result.sepa, ...getSepaInfo(result.country.code) };
  }

  // Make the invariant local and explicit instead of relying on a non-null
  // assertion on result.country (a valid IBAN always carries country + bban,
  // but the guard documents and enforces it here).
  if (!result.valid || !result.country || !result.bban?.bank_code) return;

  const cc = result.country.code;
  const bankCode = result.bban.bank_code;

  // The bank behind the code, computed once per (country, bank code) when the
  // caller supplies a cache. `bic` is handed out as a shallow copy so one
  // result in a batch can never write into another's answer, and a resolution
  // whose reference lookup FAILED is never cached: freezing a transient
  // database error would turn one unreadable read into `unavailable` for every
  // remaining IBAN of that bank in the batch.
  const cacheKey = `${cc}\u0000${bankCode}`;
  const cached = cache?.bank.get(cacheKey);
  const resolved = cached ?? resolveBank(cc, bankCode);
  if (cache && !cached && !resolved.lookupFailed) cache.bank.set(cacheKey, resolved);

  const { hit, lookupFailed } = resolved;
  result.bic = resolved.bic ? { ...resolved.bic } : null;

  // Issuer classification — BIC8 exact match, then institution-name fallback
  if (result.bic) {
    // 'bank' is the fallback for every BIC8 the curated set does not name, which
    // is 42,195 of 43,199 (97.7%, recounted 29/07/2026 against bic_entries; the
    // count drifts at every monthly refresh, so re-measure before quoting it).
    // Mostly right, and still
    // an assumption dressed as a determination — the same defect as defaulting
    // issuer_type on an unresolved bank code, one layer down. Saying which of
    // the two it is costs one field and lets a caller sizing virtual-IBAN
    // exposure count only the identifications.
    const known = classifyIssuer(result.bic.code, result.bic.bank_name ?? undefined);
    result.issuer = known
      ? { ...known, classification: 'curated' }
      : { type: 'bank', name: result.bic.bank_name ?? 'Unknown', classification: 'default' };

    // Does the country's own list of IBAN-issuing providers name this holder?
    //
    // Only the Netherlands publishes one today, and it exists because the Dutch
    // bank code is an identifier handed to a provider BECAUSE it issues IBANs.
    // Holding a Dutch BIC is a different fact: measured 29/07/2026, only 90 of
    // our 815 Dutch keys are on that list, and a fabricated IBAN carrying SHEL
    // was served as a bank named SHELL ASSET MANAGEMENT COMPANY B.V.
    //
    // 'not_listed' drops the type to null rather than denying the code. The
    // list is not exhaustive, so absence is not proof of non-issuance; but
    // 'bank' was an assertion we could not support, which is the same defect
    // this file already fixed one layer down for unresolved bank codes.
    if (cc === 'NL') {
      const listed = lookupNlPsp(bankCode);
      result.issuer.iban_issuer = listed ? 'confirmed' : 'not_listed';
      if (!listed && result.issuer.classification === 'default') result.issuer.type = null;
    }
  }

  // Europe: does the EBA's PSD2 register name the holder of this bank code as
  // an authorised payment or e-money institution?
  //
  // Joined on country + national reference code, because there is nothing else
  // to join on: measured over the whole 217 MB golden copy, the file carries no
  // BIC and no LEI for any entity. And in 29 of its 30 countries that reference
  // code is a company or tax number from an unrelated space — a Polish NIP, a
  // French SIREN, a Dutch DNB reference — so joining it to a bank code would
  // hand a real institution's authorisation to whatever bank shared the digits.
  // Only countries where the code was MEASURED to be the one the IBAN carries
  // are served; today that is Spain alone. See lib/psd-register.ts.
  //
  // Silent on a miss. The register's own disclaimer says an institution
  // omitted from it is authorised all the same, so an absence is not a finding.
  const psd = psdRegistrationByBankCode(cc, bankCode);
  if (psd) {
    result.psd_registration = psd;

    // The issuer type is FILLED, never overridden. A curated classification is
    // a hand-verified BIC8 pairing and stays exactly as it was — which is what
    // makes this incapable of regressing an existing identification. Only the
    // 'bank' fallback gives way, and it is an assumption rather than a finding.
    //
    // Two of the five register types map to an issuer type, and they map to
    // themselves rather than upward: an e-money institution is 'emi', a payment
    // institution is 'payment_institution'. The other three deliberately do
    // not. An AISP only reads accounts and issues nothing; the two exempted
    // types are waivers FROM authorisation granted to small operators, and
    // reading a waiver as a licence would be the overclaim this whole file
    // guards against.
    const issuerType = PSD_TYPE_TO_ISSUER[psd.entity_type];
    if (issuerType) {
      if (!result.issuer) {
        // Spain's payment institutions hold numeric bank codes, and no Spanish
        // BIC8 begins with digits — so 110 of the 112 resolve no BIC at all and
        // would otherwise be described by nothing. The register is a better
        // source for "who holds this code" than the silence it replaces: it
        // names the institution, dates the answer and says which authority
        // granted it. `psd_registration` beside it carries that provenance.
        result.issuer = { type: issuerType, name: psd.name, classification: 'register' };
      } else if (result.issuer.classification === 'default') {
        result.issuer.type = issuerType;
        result.issuer.classification = 'register';
        // 'Unknown' is what the fallback writes when the directory row carried
        // no institution name. The register has one; anything else it already
        // had is left alone.
        if (result.issuer.name === 'Unknown') result.issuer.name = psd.name;
      }
    }
  }

  // VoP readiness at the BANK level: is the resolved institution listed as
  // "ready" in the EPC Verification of Payee scheme register? Country-level
  // duty already lives in sepa.vop_required; this answers the other half a
  // payer needs since the IPR deadlines (euro-area PSPs answer VoP since
  // 2025-10-09, payer-side real-time checks since 2026-04). Null when no
  // institution was resolved — same rule as issuer.type: no substantiated
  // subject, no claim about it.
  // Nul aussi quand le registre VoP n'est pas chargé (25/09/2026) : `false`
  // dirait alors « absente du registre » d'un registre que personne n'a
  // consulté. Sauf hors de la zone SEPA, où le pays répond (`false`), registre
  // ou non : même règle que la conformité (checkVop reçoit le pays de l'IBAN).
  //
  // Le try est celui d'epcSchemesForBic8 ci-dessus, pour la même raison : une
  // table VoP présente mais illisible (schéma inattendu) faisait tomber en 500
  // la validation, le lot et l'outil MCP validate_iban. Ici, elle répond
  // « non consulté ». Le try reste chez l'appelant, jamais dans checkVop :
  // la conformité a besoin que checkVop lève pour répondre
  // `compliance_data_unavailable`.
  // Gardés pour le grain de la banque, calculé plus bas une fois le détenteur
  // du code connu.
  let vop: ReturnType<typeof checkVop> | null = null;
  let reach: ReachabilityCheck | null = null;
  if (result.sepa) {
    if (result.bic?.code) {
      try {
        vop = checkVop(result.bic.code.slice(0, 8), cc);
      } catch {
        vop = null;
      }
    }
    result.sepa.vop_participant = vop?.screened ? vop.participant : null;

    // `schemes` at the grain the published contract promises it at (DATA-02,
    // 01/09/2026). The OpenAPI description says "SEPA schemes the INSTITUTION
    // supports"; the library answers a literal per group of countries and never
    // reads the EPC registers — so /v1/iban/validate announced "SDD available"
    // on DE57100505000123456789 while /v1/iban/compliance, reading the register
    // shipped in the same product, answered `sdd: false`. One IBAN, two
    // endpoints, two answers.
    //
    // The register wins when it has something to say about the institution we
    // resolved, and `basis` says which of the two answered, the way
    // `risk_indicators.sepa_reachable_scope` already does for its neighbour.
    //
    // Two deliberate limits. A BIC8 with no row keeps the country answer: the
    // register lists participants, so an absence is not a withdrawal from the
    // scheme. And a non-member country is never given schemes off a resolved
    // BIC — a foreign branch's BIC would otherwise make `member: false` sit
    // beside a non-empty `schemes`.
    const sepa = result.sepa as SepaBlockWithBasis;
    if (sepa.member && result.bic?.code) reach = epcReachability(result.bic.code.slice(0, 8));
    const registered = epcSchemes(reach);
    if (registered.length > 0) {
      sepa.schemes = registered;
      sepa.basis = 'epc_register';
    } else {
      sepa.basis = 'country_default';
    }
  }

  result.risk_indicators = {
    // Null, not 'bank'. The old default typed an institution we had not found,
    // which is exactly the assertion a payee pre-flight must not be handed.
    issuer_type: result.issuer?.type ?? null,
    country_risk: getCountryRisk(cc),
    test_bic: isTestBic(result.bic?.code),
    sepa_reachable: result.sepa?.member ?? false,
    // The value was never wrong; the name invited an account-level reading of a
    // country-level fact. Germany is SEPA-reachable whether or not this
    // particular bank code exists.
    sepa_reachable_scope: 'country',
    vop_coverage: result.sepa?.vop_required ?? false,
  };

  // The BBAN, taken from the normalised IBAN rather than reassembled from the
  // parsed parts: Finland resolves on the whole string, and a country whose
  // bank_code slice is not a prefix of the BBAN would silently reassemble wrong.
  const verdict = checkBankCode(cc, bankCode, hit, result.iban.slice(4), lookupFailed);
  result.bank_code_check = verdict.check;
  // Qui détient le code, décidé par la branche même qui a rendu le verdict
  // (voir BankCodeVerdict), jamais relu dans ses chaînes.
  result.bank_code_holder = verdict.holder;

  // SEPA au grain de la BANQUE, jamais emprunté au pays (25/09/2026). `schemes`
  // et `basis` restent ce qu'ils étaient : un intégrateur qui ne lit qu'eux voit
  // encore trois schémas pour un code que personne ne détient ; ces trois champs
  // AJOUTÉS disent ce que le registre sait de la banque elle-même. Absents hors
  // SEPA, même garde que `schemes` ci-dessus : la succursale étrangère d'une
  // banque inscrite ne doit pas répondre `listed` à côté de `member: false`.
  if (result.sepa?.member) {
    const sepa = result.sepa;
    if (verdict.holder === 'not_allocated') {
      sepa.bank_reachability = 'bank_code_not_allocated';
      sepa.bank_schemes = [];
    } else if (!result.bic?.code) {
      // Aucune banque résolue. Quand le verdict du code est lui-même
      // `unavailable` (le registre qui la nommerait n'a pas été consulté, ou le
      // pays n'a plus de données : étape du retrait, 25/09/2026), la joignabilité
      // n'est pas « pas de banque » mais « non consultée » : null.
      sepa.bank_reachability = verdict.check.status === 'unavailable' ? null : 'no_bank';
      sepa.bank_schemes = null;
    } else if (!reach?.screened) {
      // Registres EPC non chargés ou illisibles : non consulté, jamais
      // `not_listed` (même règle que `vop_participant` depuis le 25/09/2026).
      sepa.bank_reachability = null;
      sepa.bank_schemes = null;
    } else {
      const schemes = epcSchemes(reach);
      sepa.bank_reachability = schemes.length > 0 ? 'listed' : 'not_listed';
      sepa.bank_schemes = schemes.length > 0 ? schemes : null;
    }
    // Le statut du BIC8 dans le registre VoP, au bon nom : `active` est
    // l'actuel `vop_participant: true`. Nul sans banque ou sans registre lu.
    sepa.vop_register_status =
      result.bic?.code && vop?.screened
        ? vop.status === 'not_found'
          ? 'not_listed'
          : vop.status
        : null;
    // La mention que demandent les conditions de l'EPC, et le jour d'extraction,
    // dès que ses registres ont été lus pour cette banque (règle du 28/10/2026).
    // Absente quand le pays a répondu seul : rien n'y vient de l'EPC.
    const read = reach?.source ? reach : vop?.source ? vop : null;
    if (read) {
      sepa.register_source = read.source;
      sepa.register_as_of = read.as_of ?? null;
    }
  }

  // The demand ledger: a checksum-valid IBAN whose bank code we could not
  // verify is the traffic telling us which data to plug in next. Recorded on
  // the CHECKED value (the code the verdict is about — Iceland's bank grain,
  // Finland's whole string), never on invalid IBANs, whose slices are noise,
  // and never on the textbook IBANs everybody pastes first (the registry's
  // own examples, our docs and sample file): they measure curiosity, not
  // demand, and CH93 0076… alone topped the ledger for two days.
  if (
    result.valid &&
    result.bank_code_check.status !== 'verified' &&
    !isTextbookIban(result.iban)
  ) {
    const check = result.bank_code_check;
    recordDemandGap(
      'bank_code',
      cc,
      check.value,
      check.reason ? `${check.status}:${check.reason}` : check.status,
    );
  }

  // Swiss clearing enrichment (CH and LI IBANs)
  if ((cc === 'CH' || cc === 'LI') && result.bban?.bank_code) {
    const clearing = lookupClearingByBankCode(result.bban.bank_code);
    if (clearing) {
      result.clearing = {
        iid: clearing.iid,
        name: clearing.name,
        type: clearing.institution_type,
        town: clearing.address.town,
        sic: clearing.payment_services.sic,
        instant_payments_chf: clearing.payment_services.instant_payments_chf,
        eurosic: clearing.payment_services.eurosic,
        qr_iid: clearing.qr_iid,
        // An ordinary Swiss IBAN used to answer `qr_iid: null` unconditionally,
        // because SIX only publishes the pairing on the QR row. The reverse
        // index in ch-clearing.ts resolves it; `qr_iid_source` distinguishes the
        // pairing SIX publishes from the one inherited from a head office.
        qr_iid_source: clearing.qr_iid_source,
        ...(clearing.qr_iids ? { qr_iids: clearing.qr_iids } : {}),
        // QR-IBAN: the BBAN carries a QR-IID (30000–31999); iid above is the
        // institution's standard IID, qr_iid the one from the IBAN.
        ...(clearing.is_qr_iid ? { is_qr_iid: true } : {}),
      };
    } else {
      result.clearing = null;
    }
  }

  // United Kingdom: a GB IBAN carries the sorting code and the account number
  // whole, so the national checksum over the pair can be run on what we already
  // parsed — no extra input, no extra call. mod97 proved the string was
  // transcribed correctly; this proves the pair is one the owning institution
  // could have issued, which is a different and stronger claim.
  //
  // The sorting code lives in branch_code, not bank_code: a GB BBAN is
  // 4!a6!n8!n, so bank_code holds the four-letter institution mnemonic.
  //
  // Silent when the reference table is not loaded, rather than reporting a check
  // that did not happen.
  if (cc === 'GB' && result.bban.branch_code) {
    const modulus = checkUkModulus(result.bban.branch_code, result.bban.account_number);
    if (modulus) result.modulus_check = modulus;
  }

  // La clé de contrôle nationale du BBAN (FR, MC, BE, IT, SM, ES, et DE depuis le
  // 06.10.2026, par la méthode que la Bundesbank attribue au code banque), même
  // idée que le contrôle britannique ci-dessus : un second contrôle, indépendant
  // du modulo 97, lu dans l'IBAN seul, sans appel ni base (pour DE, une table
  // lue une fois par processus, national-check/de/table.ts). Strictement additif (décision du
  // 24/09/2026) : ni `valid`, ni `bank_code_holder`, ni le score, ni `next_steps`
  // ne le lisent ; `checks.national_check_digits` reprend son statut (checks.ts).
  // Le module découpe lui-même le BBAN brut : les champs `bban.*` d'iban-core
  // rangent la clé dans le numéro de compte (FR, MC, ES) ou sautent le CIN (IT,
  // SM). Aucun bloc pour un pays sans algorithme ici (`null`).
  const national = checkNationalKey(result.iban);
  if (national) result.national_check_digits = national;

  // United Kingdom, second answer: is the institution behind this IBAN one the
  // PRA authorises to accept deposits?
  //
  // Joined on the LEI the directory row already carries — never on the firm
  // name, which is how "Alpha Bank Example Plc" ends up wearing the licence of
  // "Alpha Bank Example (Europe) SA". `cc` is passed as the jurisdiction of the
  // claim: for a GB IBAN it is GB by construction, and the same guard inside
  // praAuthorisationByLei is what stops the branch section's head-office LEI
  // from authorising the parent's own foreign BICs.
  //
  // Silent on a miss. The list is one permission out of many and says so in its
  // own preamble; an absence is not a finding.
  if (cc === 'GB' && result.bic?.lei) {
    const pra = praAuthorisationByLei(result.bic.lei, cc);
    if (pra) result.pra_authorisation = pra;
  }

  // France and Spain: who does the central bank say holds this bank code?
  //
  // Placed AFTER checkBankCode on purpose, and reading nothing it wrote. This
  // block is additive identity, not a verdict: `valid` and `bank_code_check`
  // must come out byte-identical whether or not a list is loaded. Routing
  // either source through NATIONAL_REGISTERS above would have set
  // `authoritative: true` and turned an absence into `not_in_register` — a
  // claim neither publisher supports, and one the Banco de España's terms
  // explicitly forbid.
  //
  // Silent on a miss, like pra_authorisation: neither list allocates the code
  // space, so absence from it is not evidence the code is unallocated.
  const identity = officialIdentityByNationalCode(cc, bankCode);
  if (identity) result.official_identity = identity;

  // Ce qui a été vérifié et ce qui ne l'a pas été, contrôle par contrôle : après
  // tous les blocs qu'il lit (modulus_check et national_check_digits compris),
  // avant next_steps.
  result.checks = buildChecks(result);
  putTruthAfterValid(result);

  // Last, so every field it reasons about is already populated.
  result.next_steps = nextSteps(result);
}
