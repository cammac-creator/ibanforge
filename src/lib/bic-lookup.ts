import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getBicDB } from './db.js';
import { LRUCache } from './cache.js';
import type Database from 'better-sqlite3';
import { hasNonLatinScript } from './gleif-address.js';
import { luRegisterConfigured } from './lu-register.js';
import {
  allocatedCodes,
  lookupNationalCode,
  lookupRetiredNationalCode,
  nationalRegisterAvailable,
  normaliseCode,
  retiredNationalCodes,
} from './national-registers.js';
import { nlPspEntries } from './nl-psp.js';
import { bgBaeRegisterAvailable, lookupBgBankCode } from './bg-bae.js';
import { sourceVintage } from './source-vintage.js';
import { listedInCurrentSource, resetTraceIndex } from './bic-trace.js';
import {
  RESTRICTED_FAMILY,
  curatedMapCountries,
  restoredMapCountries,
} from './restricted-family.js';
import { fiRegisterLoaded, lookupFiInstitution, resetFiRegister } from './fi-register.js';
import { getCountryName } from './countries.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

// ---------------------------------------------------------------------------
// bic_data.json — static bank_code → BIC mapping. Recounted 23/08/2026:
// 24,069 entries across 75 countries, not the "6907 entries, 40+ countries"
// this line claimed — stale by a factor of three, and the kind of number that
// gets quoted outward. scripts/audit/curated-map-consistency.test.ts now pins
// a floor so the prose cannot drift that far from the file again.
// 07/09/2026: GL:6471 (Grønlandsbanken) added by hand — the one Greenlandic
// registration number the Danish FSA's register and Greenlandic institutions'
// published account details agree on; see docs/data-sources.md.
// 25/09/2026 : 18 467 clés dans 70 pays, après le retrait des clés AT, BE, LU,
// PL et FI (famille sous conditions, NOTICE groupe C).
// 29/09/2026: 17,909 keys in 62 countries, after the withdrawal of the keys no
// publisher granted us (see UNLICENSED_MAP_COUNTRIES below; Italian and
// Romanian keys rebuilt from the Banca d'Italia and GLEIF by
// scripts/derive-map-keys.ts).
// 28/10/2026: those withdrawn keys come back from the private overlay only, as
// a code-by-code supplement (Claude-Alain's rule of 28/10/2026, `supplement`
// members in restricted-family.ts); this file is unchanged.
// Format: { "COUNTRY:bank_code": { bic, bank_name?, city? } }
// ---------------------------------------------------------------------------

interface BicDataEntry {
  bic: string;
  bank_name?: string;
  city?: string;
  /**
   * Only on a key the private overlay restored (28/10/2026): the compilation
   * and the origin it compiled, served in `bic.source`, and the date of that
   * compilation. A key of this file carries neither.
   */
  source?: string;
  as_of?: string | null;
}

let bicDataCache: Record<string, BicDataEntry> | null = null;

/**
 * Swiss bank codes the curated map claims but the authoritative source no
 * longer lists are dropped at load time.
 *
 * ## What was happening
 *
 * bic_data.json is a curated bank-code-to-BIC map; ch_clearing is the SIX
 * BankMaster, the official Swiss register, re-read weekly by workflow. The
 * first is hand-maintained, the second is authoritative, and nothing compared
 * them. Audited 28/07/2026, four CH codes were asserting a live institution
 * that the register does not contain:
 *
 *   00762 -> "UBS Switzerland AG"
 *   31100 -> "radicant bank ag"
 *   83015 -> "++MBaer Merchant Bank AG in Liquidation"
 *   83036 -> "radicant bank ag"
 *
 * 00762 is the bank code of the canonical Swiss example IBAN
 * (CH93 0076 2011 6238 5295 7, the one in every documentation). It is not an
 * allocated IID: a fixture that leaked into production data and was handed a
 * real bank's name. The others are institutions wound up or absorbed, plus a
 * literal `++` parsing artifact served to customers inside a bank_name field.
 *
 * ## Why a load-time filter rather than editing the JSON
 *
 * An edit fixes today's four. The filter fixes every future one: the next
 * monthly BankMaster refresh removes another bank and the map goes stale again
 * on its own. This makes the authoritative source authoritative.
 *
 * Dropping a key means the lookup falls through to the strategy-2 prefix
 * search, which cannot resurrect it: no CH bic8 begins with a digit, so a
 * numeric Swiss bank code matches nothing there. The customer gets `bic: null`,
 * which is the honest answer for a bank code that is not allocated.
 */
function pruneStaleSwissCodes(data: Record<string, BicDataEntry>): Record<string, BicDataEntry> {
  let known: Set<string>;
  try {
    const rows = getBicDB().prepare('SELECT iid FROM ch_clearing').all() as Array<{ iid: string }>;
    known = new Set(rows.map((r) => r.iid));
  } catch {
    // No clearing table means no ground truth to prune against. Leaving the map
    // untouched is the safe failure: it degrades to the old behaviour rather
    // than emptying every Swiss lookup.
    return data;
  }
  if (known.size === 0) return data;

  for (const key of Object.keys(data)) {
    if (!key.startsWith('CH:')) continue;
    const raw = key.slice(3);
    if (!/^\d{1,5}$/.test(raw)) continue;
    // The map holds both padded and unpadded forms of the same IID (100 and
    // 00100); the register holds the padded one only.
    if (!known.has(raw.padStart(5, '0'))) delete data[key];
  }
  return data;
}

/**
 * German bank codes the curated map claims and the Bundesbank register does not
 * list are dropped at load time.
 *
 * Exactly the Swiss story one country over. bic_data.json is hand-assembled from
 * BIC directories; de_blz is the Bundesbank Bankleitzahlendatei, reseeded monthly
 * by the same workflow. Nothing compared them until Germany was promoted to an
 * authoritative answer, and measured 29/07/2026, 52 of our 3,552 German keys
 * asserted an institution the register does not carry, including several
 * Landesbanken and Volksbanken absorbed years ago.
 *
 * A load-time filter rather than an edit to the JSON, for the same reason as the
 * Swiss one: an edit fixes today's 52, the filter fixes every future one. It also
 * keeps the two answers consistent, since it would otherwise be possible to
 * resolve a BIC for a code that bank_code_check calls not_in_register in the same
 * response.
 *
 * Dropping a key means the lookup falls through to the prefix search, which
 * cannot resurrect it: a German bank code is eight digits and no BIC8 begins with
 * one, so the customer gets `bic: null`, which is the honest answer.
 */
function pruneStaleGermanCodes(data: Record<string, BicDataEntry>): Record<string, BicDataEntry> {
  let known: Set<string>;
  try {
    const rows = getBicDB().prepare('SELECT blz FROM de_blz').all() as Array<{ blz: string }>;
    known = new Set(rows.map((r) => r.blz));
  } catch {
    // No register means no ground truth to prune against. Leaving the map alone
    // is the safe failure: it degrades to the old behaviour rather than emptying
    // every German lookup.
    return data;
  }
  if (known.size === 0) return data;

  for (const key of Object.keys(data)) {
    if (!key.startsWith('DE:')) continue;
    const raw = key.slice(3);
    if (!/^\d{8}$/.test(raw)) continue;
    if (!known.has(raw)) delete data[key];
  }
  return data;
}

/**
 * Les pays dont les clés de la carte composite ont quitté ce dépôt (étape du
 * retrait, 25/09/2026, décision de Claude-Alain du 24/09/2026 « tout ce qui n'est
 * pas redistribuable sort »).
 *
 * Toutes les clés AT, BE, LU, PL et FI de bic_data.json venaient d'un registre
 * dont les conditions ne permettent pas la redistribution : l'OeNB, la BNB et
 * l'ABBL par la compilation de sigalor/iban-to-bic, la NBP et Finance Finland par
 * celle de schwifty. Elles sont retirées du fichier. Les clés PL, FI et LU
 * reviennent par la surcouche privée quand elle les porte (membres `map_pl`,
 * `map_fi`, `map_lu`, table `curated_bank_codes`, ajoutées au chargement par
 * `addCuratedRows`), avec la liste finlandaise (src/lib/fi-register.ts). Les clés
 * AT et BE, non : les registres autrichien et belge de la surcouche répondent
 * pour ces pays, et le registre luxembourgeois privé (src/lib/lu-register.ts)
 * pour le sien. Sans surcouche, la Pologne et la Finlande n'ont aucune donnée de
 * code bancaire.
 *
 * Pourquoi un ensemble et pas une déduction : un code bancaire de ces pays est
 * NUMÉRIQUE, et la recherche par préfixe dans l'annuaire (stratégie 2 de
 * `lookupByCountryBank`) ne peut rien y trouver, aucun BIC8 ne commençant par un
 * chiffre. Les lignes d'annuaire de ces pays ne sont donc pas une donnée de
 * référence pour leurs codes, et `countryHasReferenceData` ne doit plus les
 * compter : sans cela, chaque IBAN polonais ou finlandais répondrait
 * « absent de nos données » d'un code que nous n'avons plus aucun moyen de
 * consulter, au lieu de « non consulté ».
 */
export const WITHDRAWN_BANK_CODE_COUNTRIES: ReadonlySet<string> = new Set([
  'AT',
  'BE',
  'LU',
  'PL',
  'FI',
]);

/**
 * Countries whose every map key came from a source that grants no right to
 * reuse it, withdrawn from the repository AND from the service on 29/09/2026
 * (decision of Claude-Alain on the licence inventory of the map).
 *
 * The keys had been imported from a third-party compilation. For these eight
 * countries its national files were in fact scraped from a commercial IBAN
 * site (by sending it invented IBANs), or copied from a banking association
 * that reserves any commercial use for its written permission (TR). No open
 * source rebuilds them.
 *
 * Since 28/10/2026 (rule « agir d'abord, corriger si on nous le demande »,
 * option B) they are served again, from the private overlay ONLY: members
 * `map_ae` … `map_tr` (`supplement`, restricted-family.ts), never from this
 * repository, withdrawn within 48 hours if an owner asks (RESTRICTED_WITHDRAWN).
 * The set still says where the keys live, and keeps two guards:
 *  - `lookupByCountryBank` answers from the map only, never through the prefix
 *    search. Georgian and Moldovan bank codes are two letters, and
 *    `bic8 LIKE code%` would name a bank for a code the map does not carry: a
 *    guess, and for Georgia one the country's scheme does not support (a
 *    Georgian bank code is not, as a rule, the start of that bank's BIC).
 *  - Without the overlay keys (no overlay, member absent or withdrawn),
 *    `countryHasReferenceData` says we hold nothing for them. Their BIC
 *    directory rows are not a reference for their bank codes, and without this
 *    every code would come back `not_in_register` / `absent_from_reference_data`,
 *    an answer that sounds checked. The honest one is `unavailable` /
 *    `no_reference_data_for_country`, with `bic: null`. With them, a code the
 *    keys do not carry answers as in any country of the map.
 *
 * Spain, Italy and Romania lost part of their keys for the same reason and kept
 * the rest; the overlay adds the withdrawn ones back where the public file
 * carries no key for the code. Estonia and Serbia also have an official partial
 * list (ee-register.ts, rs-register.ts), which wins wherever it answers.
 */
export const UNLICENSED_MAP_COUNTRIES: ReadonlySet<string> = new Set([
  'AE',
  'BA',
  'EE',
  'GE',
  'KZ',
  'MD',
  'RS',
  'TR',
]);

/**
 * Austrian, Belgian, Slovak and Czech codes the curated map claims and the
 * national register does not allocate are dropped at load time.
 *
 * Measured 29/07/2026, 8 of our 870 Austrian keys and 23 of our 781 Belgian ones
 * asserted an institution the register does not carry.
 *
 * Belgium is the interesting half. The NBB publishes all 1000 three-digit slots
 * and writes 'VRIJ' in the BIC column for the 210 it has not allocated, so those
 * 23 keys are not merely absent from the register: the register is explicitly
 * saying nobody holds them. Serving a bank there contradicted the source in the
 * strongest terms available.
 *
 * Slovakia joined on 06/09/2026 and is the sharpest case yet, because the map
 * was nearly the same SIZE as the register and still disagreed with it in both
 * directions: 6 of our 37 Slovak keys named a bank the prevodník no longer
 * lists, and 7 of its 38 codes were missing from the map entirely (four of them
 * hold no BIC at all, which no BIC-derived map could ever have carried). A
 * curated map that is the right length is not a register; only reading the
 * allocation tells the two apart.
 *
 * Czechia joined on 25/09/2026 with the same two-way disagreement: two of our
 * keys named institutions the číselník no longer lists (4000, removed in April
 * 2025 on a bank merger, and 8280, removed in December 2024), while twelve of
 * its codes were absent from the map — building societies and non-bank
 * providers mostly, answered "not in register" like a code that does not
 * exist. The two keys are also gone from bic_data.json; this prune is what
 * keeps a rebuild of that file from bringing them back. Czech editions switch
 * on a date, though, and this runs only when the map is built (the first
 * lookup of a process, then after each reload of the private overlay, see
 * resetStatements), never on a date: the guard at the top of
 * lookupByCountryBank is what follows the switch without a restart.
 */
function pruneStaleNationalCodes(data: Record<string, BicDataEntry>): Record<string, BicDataEntry> {
  for (const cc of ['AT', 'BE', 'SK', 'CZ'] as const) {
    if (!nationalRegisterAvailable(cc)) continue;
    const known = allocatedCodes(cc);
    if (known.size === 0) continue;
    for (const key of Object.keys(data)) {
      if (!key.startsWith(`${cc}:`)) continue;
      const code = normaliseCode(cc, key.slice(3));
      // A key we cannot normalise is not a bank code of that country's shape;
      // leave it alone rather than guess.
      if (code && !known.has(code)) delete data[key];
    }
  }
  return data;
}

/**
 * Les clés italiennes que la Banca d'Italia déclare RADIÉES, élaguées au
 * chargement (25/09/2026).
 *
 * Pas les clés absentes du registre : il n'est pas exhaustif (Poste Italiane, le
 * Trésor et les succursales d'établissements de paiement européens émettent des
 * IBAN hors de lui), et une absence ne prouve rien. Seulement une contradiction
 * POSITIVE : le registre a connu ce code, l'a radié, et aucun titulaire ne le
 * tient aujourd'hui. Mesuré le 25/09/2026, un bon tiers des clés italiennes de la
 * carte étaient dans ce cas, et servaient `verified` avec le nom d'une banque
 * disparue (03111, UBI Banca absorbée par Intesa Sanpaolo en 2021, répondait même
 * « Banca Carige », elle-même absorbée par BPER en 2022).
 *
 * Les clés sont aussi retirées de bic_data.json ; cet élagage est ce qui empêche
 * une reconstruction du fichier de les ramener. Il tourne à chaque construction
 * de la carte (au premier usage du processus, puis après chaque rechargement de
 * la surcouche privée, voir resetStatements), ce qui suffit : les tables
 * italiennes ne changent qu'avec la base publique, donc qu'à un déploiement. Une
 * clé élaguée retombe sur la recherche par préfixe, qui ne peut rien rendre pour
 * un code numérique : `bic` est null, et le verdict dit la radiation, la date et
 * le successeur légal (enrich.ts).
 */
function pruneRetiredItalianCodes(
  data: Record<string, BicDataEntry>,
): Record<string, BicDataEntry> {
  // L'Ukraine (30/11/2026) : les banques que la liste de la Banque nationale dit en
  // liquidation, rangées dans la même table par la surcouche privée. Même raison, même geste :
  // une clé publique qui nommerait une banque en liquidation ne survit pas à l'affirmation du
  // registre, le verdict dit la liquidation.
  for (const cc of ['IT', 'UA'] as const) {
    const retired = retiredNationalCodes(cc);
    if (retired.size === 0) continue;
    for (const key of Object.keys(data)) {
      if (!key.startsWith(`${cc}:`)) continue;
      const code = normaliseCode(cc, key.slice(3));
      if (code && retired.has(code)) delete data[key];
    }
  }
  return data;
}

/**
 * Les codes d'une banque dont l'autorité de surveillance a retiré la licence par une
 * décision publiée : quelle que soit la source qui le porterait, la carte ne nomme
 * plus personne. Un registre partiel qui cesse de lister une banque ne dit pas
 * pourquoi, et la carte prenait alors le relais en confirmant le code.
 *
 * Élaguer, et rien de plus : la réponse devient celle d'un code que la carte ne
 * connaît pas (jamais « non attribué »), avec `bank_code_unverified` à la conformité. Dire « licence retirée, depuis tel
 * jour » demanderait un sens neuf de `retired` dans le contrat, la conformité et les
 * réponses des assistants (relecture du 23/12/2026) : à part, si le besoin vient.
 *
 * Une entrée se fonde sur le communiqué de l'autorité elle-même, ouvert et lu.
 */
const REVOKED_BANK_CODES: readonly string[] = [
  // « NBS delicenses ALTA banka a.d. Beograd », lu le 23/12/2026 :
  // https://nbs.rs/sr_RS/scripts/showcontent/index.html?id=21850
  'RS:190',
];

function pruneRevokedBanks(data: Record<string, BicDataEntry>): Record<string, BicDataEntry> {
  for (const key of REVOKED_BANK_CODES) delete data[key];
  return data;
}

/**
 * Add the Dutch providers the curated map does not carry.
 *
 * The other direction of the same finding: our Dutch keys are derived from the
 * BIC directory, so a provider we hold no BIC for is simply missing. Measured
 * 29/07/2026 on production, HLGT and PYNL are on Betaalvereniging's published
 * list and came back not_in_register with no BIC. We were turning away two real
 * Dutch banks.
 *
 * Existing entries win: the list is a supplement here, and 90 of the 90 codes
 * the two sources share already agree on the BIC, so there is nothing to
 * arbitrate.
 */
function addListedDutchProviders(data: Record<string, BicDataEntry>): Record<string, BicDataEntry> {
  for (const [code, provider] of nlPspEntries()) {
    const key = `NL:${code}`;
    if (!data[key]) data[key] = { bic: provider.bic, bank_name: provider.name };
  }
  return data;
}

/**
 * Les clés de la carte composite que la surcouche privée peut apporter (PL, FI,
 * LU ; membres `map_pl`, `map_fi`, `map_lu`, table `curated_bank_codes`,
 * src/lib/restricted-family.ts), ajoutées au fichier public au chargement.
 *
 * Depuis la règle du 28/10/2026, la même table porte aussi les clés retirées le
 * 29/09/2026 (membres `supplement`) : celles-là s'ajoutent CODE PAR CODE, là où
 * le fichier public n'a aucune clé pour le code, avec leur crédit et leur date
 * (servis dans `bic.source` et `bic.as_of`). Une clé publique ou reconstruite
 * depuis une source officielle (IT, RO) garde toujours la réponse ; les
 * élagages qui suivent (radiations italiennes) s'appliquent aussi aux clés
 * rétablies.
 *
 * La règle de fraîcheur de la fusion (src/lib/restricted-overlay.ts, cas (a) à
 * (d)), appliquée pays par pays. Les clés du fichier public ne sont pas datées :
 * tant qu'il porte au moins une clé d'un pays, c'est lui qui répond pour ce pays
 * (d), et la surcouche n'y ajoute ni n'y remplace rien. Elle ne sert un pays que
 * quand le fichier n'en porte plus aucune clé (a), ce que fait l'étape du
 * retrait. Jamais les deux côtés mêlés dans un même pays : la fusion ne mêle
 * jamais les lignes d'un membre. Sans la table (base publique seule, ou
 * surcouche qui ne porte pas ces membres), rien n'est ajouté, et ces pays, que le
 * fichier ne porte plus depuis l'étape du retrait (25/09/2026), répondent « non
 * consulté » (`curatedKeysMissing`, `WITHDRAWN_BANK_CODE_COUNTRIES`).
 */
function addCuratedRows(data: Record<string, BicDataEntry>): Record<string, BicDataEntry> {
  const countries = curatedMapCountries();
  const restored = restoredMapCountries();
  const carried = new Set<string>();
  for (const key of Object.keys(data)) {
    const cc = key.slice(0, key.indexOf(':'));
    if (countries.has(cc)) carried.add(cc);
  }
  let rows: Array<{
    country: string;
    code: string;
    bic: string;
    source: string;
    as_of: string | null;
  }>;
  try {
    rows = getBicDB()
      .prepare(
        'SELECT country, code, bic, source, as_of FROM curated_bank_codes ORDER BY country, code',
      )
      .all() as typeof rows;
  } catch {
    // Pas de table : la base publique seule, ou une surcouche qui ne la porte pas.
    return data;
  }
  for (const row of rows) {
    const key = `${row.country}:${row.code}`;
    if (countries.has(row.country)) {
      if (!carried.has(row.country)) data[key] = { bic: row.bic };
    } else if (restored.has(row.country) && !data[key]) {
      data[key] = { bic: row.bic, source: row.source, as_of: row.as_of };
    }
  }
  return data;
}

/**
 * La surcouche a-t-elle apporté des clés pour ce pays (membre `supplement`
 * servi) ? Lu dans la carte construite : un membre absent ou retiré
 * (`RESTRICTED_WITHDRAWN`) n'en apporte aucune.
 */
export function restoredMapKeysLoaded(countryCode: string): boolean {
  const cc = countryCode.toUpperCase();
  if (!restoredMapCountries().has(cc)) return false;
  const cached = restoredLoadedCache.get(cc);
  if (cached !== undefined) return cached;
  const prefix = `${cc}:`;
  const data = getBicData();
  const loaded = Object.keys(data).some((k) => k.startsWith(prefix) && data[k]!.source);
  restoredLoadedCache.set(cc, loaded);
  return loaded;
}

/** Mémo par pays de `restoredMapKeysLoaded` : vidé avec la base (resetStatements). */
const restoredLoadedCache = new Map<string, boolean>();

/**
 * Finnish prefixes the curated map claims and Finance Finland allocates to
 * nobody are dropped at load time.
 *
 * The Swiss and German story a third time, with one twist: Finland allocates
 * variable-length codes, so a curated 3-digit key must be resolved the same way
 * a real BBAN is, by longest allocated prefix. Measured 29/07/2026, some of our
 * Finnish keys asserted an institution the published list does not carry,
 * led by two banks that left Finnish retail banking.
 *
 * Without this the same response could resolve a BIC for a code its own
 * bank_code_check called not_in_register. Depuis l'étape du retrait
 * (25/09/2026), la liste vient de la surcouche privée : sans elle, rien n'est
 * élagué (les clés finlandaises n'y sont pas non plus).
 */
function pruneStaleFinnishCodes(data: Record<string, BicDataEntry>): Record<string, BicDataEntry> {
  if (!fiRegisterLoaded()) return data;
  for (const key of Object.keys(data)) {
    if (!key.startsWith('FI:')) continue;
    const raw = key.slice(3);
    if (!/^\d{3}$/.test(raw)) continue;
    // Pad to a BBAN-shaped string: the resolver reads a prefix, and the tail
    // never participates in the decision.
    const hit = lookupFiInstitution(raw.padEnd(14, '0'));
    if (hit?.status === 'not_allocated') delete data[key];
  }
  return data;
}

/** Mémo par pays de `curatedKeysMissing` : vidé avec la base (resetStatements). */
const curatedMissingCache = new Map<string, boolean>();

/**
 * Un pays dont les clés de la carte composite viennent de la surcouche (PL, FI,
 * LU), sans aucune clé chargée : la surcouche manque ou ne porte pas ce membre.
 * Une absence dans la carte ne dit alors rien du code (« non consulté »).
 */
export function curatedKeysMissing(countryCode: string): boolean {
  const cc = countryCode.toUpperCase();
  if (!curatedMapCountries().has(cc)) return false;
  const cached = curatedMissingCache.get(cc);
  if (cached !== undefined) return cached;
  const prefix = `${cc}:`;
  const missing = !Object.keys(getBicData()).some((k) => k.startsWith(prefix));
  curatedMissingCache.set(cc, missing);
  return missing;
}

function getBicData(): Record<string, BicDataEntry> {
  if (!bicDataCache) {
    const require = createRequire(import.meta.url);
    const raw = require(resolve(__dirname, '../db/bic_data.json')) as Record<string, BicDataEntry>;
    bicDataCache = addListedDutchProviders(
      pruneRetiredItalianCodes(
        pruneStaleNationalCodes(
          pruneStaleFinnishCodes(
            pruneStaleGermanCodes(
              pruneStaleSwissCodes(pruneRevokedBanks(addCuratedRows({ ...raw }))),
            ),
          ),
        ),
      ),
    );
  }
  return bicDataCache;
}

export interface BICRow {
  bic8: string;
  bic11: string;
  institution: string | null;
  country_code: string;
  country_name: string | null;
  city: string | null;
  branch_code: string | null;
  branch_info: string | null;
  lei: string | null;
  lei_status: string | null;
  is_test_bic: number;
  source: string;
  street: string | null;
  post_code: string | null;
  region: string | null;
  address_en: string | null;
  address_source: string | null;
  address_lang: string | null;
  address_as_of: string | null;
}

/**
 * A resolved bank code, carrying how it was resolved.
 *
 * The provenance is not decoration. Strategy 1 is an exact key; strategy 2 is a
 * prefix search that can only fire where a bank code may open on a letter, and
 * that may match several institutions at once.
 */
export interface BankLookupHit {
  code: string;
  bank_name: string | null;
  city: string | null;
  match: 'register' | 'prefix';
  candidates?: number;
  /**
   * The code actually consulted, when it is not the caller's positional slice.
   * Iceland is the one case today: the curated key is the two-digit bank grain
   * of the four-digit bank+branch field, and the verdict must name the code it
   * is really about.
   */
  checked?: string;
  /** Human name of the dataset the row naming this institution came from. */
  source: string | null;
  /** Year-month that dataset was last refreshed. */
  as_of: string | null;
  /**
   * Year-month the dataset's CONTENT is from, when that differs from `as_of`.
   * Present only for a source whose refresh re-imports a frozen file — today
   * the redistributed SWIFT directory, whose upstream stopped publishing in
   * 2019. Absent means nobody has established a gap, never "it is current".
   */
  source_as_of?: string;
}

/**
 * Human names for the `source` column of bic_entries.
 *
 * The BIC block was the only served field with no provenance at all, while
 * `bank_code_check` carries `register` / `authoritative` / `as_of` and
 * `modulus_check` carries `source` / `table_fetched_on`. That mattered because
 * the sources are not equivalent: measured 20/08/2026, 67.4 % of rows come from
 * a redistributed SWIFT directory scrape and 32.3 % from GLEIF, and telling
 * those apart is exactly what an auditor or an agent weighing an answer wants.
 *
 * Names, not codes: `swiftcodes` means nothing to a caller, and shortening it
 * to "SWIFT" would claim a direct feed from SWIFT that we do not have.
 */
const SOURCE_NAMES: Record<string, string> = {
  gleif: 'GLEIF LEI-to-BIC mapping',
  swiftcodes: 'Redistributed SWIFT BIC directory (PeterNotenboom/SwiftCodes, MIT)',
  bundesbank: 'Deutsche Bundesbank Bankleitzahlendatei',
  six_group: 'SIX BankMaster (Swiss IID register)',
  nbp: 'Narodowy Bank Polski',
  eba_step2: 'EBA Clearing STEP2 SCT participant list',
  // Ajouté le 25/09/2026 (relecture de la PR 254, R9) : `source_name` promet un
  // nom lisible pour chaque source de l'annuaire.
  oenb: 'Oesterreichische Nationalbank SEPA directory',
};

/** The curated map is our own assembly, and says so rather than borrowing a registry's name. */
const CURATED_MAP_SOURCE = 'IBANforge curated bank-code map';

/**
 * The credit a national publisher asks for, on every answer served from the
 * map keys taken from its file (29/09/2026, NOTICE group A). Every key of these
 * five countries comes from the publisher named here, through
 * mdomke/schwifty. Carried in `bic.source`, the field each such answer already
 * has, the way the Czech register's name carries "Zdroj: ČNB".
 *
 * Banka Slovenije also asks that whoever sells its information tell the buyer,
 * on each access, that it is free on its own website: that sentence travels
 * with the credit.
 */
const CURATED_MAP_CREDIT: Readonly<Record<string, string>> = {
  SI: 'Vir: Banka Slovenije. This information is available free of charge on the Banka Slovenije website (www.bsi.si).',
  LT: 'Source: Lietuvos bankas',
  HU: 'Forrás: Magyar Nemzeti Bank',
  HR: 'Izvor: HNB',
  // 01/10/2026 : Finance Sweden, for Bankinfrastruktur i Sverige AB, answered
  // in writing on 30/09/2026 that the list is public, with its disclaimer.
  SE: 'Source: Bankinfrastruktur i Sverige AB, which does not guarantee that the published information is accurate; report any inaccuracy to Bankinfrastruktur i Sverige AB.',
};

/** `bic.source` for a pairing the curated map made, with the publisher's credit where one is due. */
export function curatedMapSource(countryCode: string): string {
  const credit = CURATED_MAP_CREDIT[countryCode];
  return credit ? `${CURATED_MAP_SOURCE}; ${credit}` : CURATED_MAP_SOURCE;
}

export function sourceName(source: string | null | undefined): string | null {
  if (!source) return null;
  return SOURCE_NAMES[source] ?? source;
}

/**
 * Une chaîne vide n'est pas une valeur : elle devient `null`.
 *
 * La liste STEP2 d'EBA Clearing laisse la ville vide, et son import écrivait
 * `""` dans la colonne ; servi tel quel, un nom ou une ville `""` se lit comme
 * une donnée alors que c'est une absence (25/09/2026). Appliqué à l'assemblage
 * de chaque bloc `bic` et de chaque fiche BIC, jamais à la base.
 */
export function nonEmpty(value: string | null | undefined): string | null {
  return value == null || value.trim() === '' ? null : value;
}

/**
 * La ligne de l'annuaire, seulement si elle nomme une institution.
 *
 * Une fiche BIC est complète ou introuvable : une ligne sans nom répondait
 * `found: true` avec une institution nulle, c'est-à-dire une fiche qui ne dit
 * pas de qui elle parle. Aucune ligne n'est dans ce cas aujourd'hui ; la règle
 * empêche qu'un import futur en crée.
 */
export function namedRow<T extends Pick<BICRow, 'institution'>>(row: T | null): T | null {
  return row && nonEmpty(row.institution) ? row : null;
}

/**
 * Le nom du pays d'un BIC : celui de la ligne, sinon la liste ISO, sinon le
 * code. Un BIC introuvable répondait le code (`"IT"`) sous le nom `name`.
 */
export function bicCountryName(
  row: Pick<BICRow, 'country_name'> | null,
  countryCode: string,
): string {
  return nonEmpty(row?.country_name) ?? getCountryName(countryCode) ?? countryCode;
}

/**
 * Ce qu'une fiche BIC dit de sa source, partagé par `GET /v1/bic/:code` et
 * l'outil MCP `lookup_bic` des deux transports.
 *
 * - `source_name` : le nom lisible du jeu de données de la ligne ;
 * - `source_as_of` : présent seulement quand ce jeu est une copie figée
 *   (src/lib/source-vintage.ts), avec le mois de son contenu ;
 * - `listed_in_current_source` : le BIC8 demandé figure-t-il dans une liste
 *   rafraîchie ce cycle (src/lib/bic-trace.ts) ? Calculé trouvé ou non : un
 *   BIC absent de l'annuaire peut figurer dans un registre EPC, et le dire est
 *   une information. Ne prouve pas que la banque existe encore sous ce nom.
 */
export function bicSourceFields(
  row: Pick<BICRow, 'source'> | null,
  bic8: string,
): { source_name: string | null; source_as_of?: string; listed_in_current_source: boolean | null } {
  const vintage = sourceVintage(row?.source);
  return {
    source_name: sourceName(row?.source),
    ...(vintage ? { source_as_of: vintage.as_of } : {}),
    listed_in_current_source: listedInCurrentSource(bic8),
  };
}

const bicCache = new LRUCache<BICRow | null>(2000);

let stmtByBic11: Database.Statement | null = null;
let stmtByBic8: Database.Statement | null = null;

export function lookupByBic11(bic11: string): BICRow | null {
  if (!stmtByBic11) {
    stmtByBic11 = getBicDB().prepare('SELECT * FROM bic_entries WHERE bic11 = ? LIMIT 1');
  }
  return (stmtByBic11.get(bic11) as BICRow) ?? null;
}

export function lookupByBic8(bic8: string): BICRow[] {
  if (!stmtByBic8) {
    stmtByBic8 = getBicDB().prepare('SELECT * FROM bic_entries WHERE bic8 = ?');
  }
  return stmtByBic8.all(bic8) as BICRow[];
}

/**
 * What we hold under a BIC8 when no single institution can be named for it.
 *
 * ## Why this exists
 *
 * `GET /v1/bic/:code` normalises a BIC8 to `bic8 + 'XXX'` and looks that up.
 * When the head-office row is absent the answer was `found: false` plus
 * "coverage may be partial" — while the directory held the code perfectly well.
 * Measured 21/08/2026: 352 BIC8 are in that position, covering 11,422 rows.
 * `GENODEF1` alone holds 1,018 rows for 777 distinct German cooperative banks.
 *
 * Telling a caller we know nothing about a code we hold a thousand rows for is
 * the same shape of defect as answering "clean" for a bank we never screened:
 * information we have, reported as information we lack.
 *
 * ## Why it returns counts and never a name
 *
 * A shared BIC8 identifies the clearing institution, not the account holder —
 * that finesse lives in the branch code. Picking any one row would name a bank
 * chosen by row order, which is a coin flip dressed as an answer. So the
 * aggregate says HOW MANY and stops there; naming requires the 11-character
 * BIC. This holds even when the group has a single institution: one uniform
 * contract beats a special case that sometimes names and sometimes does not.
 */
export interface SharedBic8Stats {
  /** Distinct institution names under this BIC8, compared case- and space-insensitively. */
  institutions: number;
  /** Rows held under this BIC8, branches included. */
  entries: number;
}

let stmtBic8Stats: Database.Statement | null = null;

export function sharedBic8Stats(bic8: string): SharedBic8Stats | null {
  if (!stmtBic8Stats) {
    stmtBic8Stats = getBicDB().prepare(
      `SELECT COUNT(*) AS entries,
              COUNT(DISTINCT UPPER(TRIM(COALESCE(institution, '')))) AS institutions
       FROM bic_entries WHERE bic8 = ?`,
    );
  }
  const row = stmtBic8Stats.get(bic8) as { entries: number; institutions: number } | undefined;
  if (!row || row.entries === 0) return null;
  return { institutions: row.institutions, entries: row.entries };
}

let stmtPrefixCount: Database.Statement | null = null;

/**
 * How many distinct BIC8 in this country begin with `prefix`.
 *
 * Only used where a national authority PUBLISHES that the IBAN's bank-code
 * positions are the BIC's first four characters (LV, GI — see
 * STRUCTURAL_BIC_PREFIX_RULE in enrich.ts). The rule says how to read the IBAN;
 * it does not promise the reading lands on exactly one institution. `RBOS` in
 * Gibraltar matches both RBOSGI21 and RBOSGIGI, so a caller told "this is the
 * bank" deserves to know the rule alone did not single it out.
 */
export function bic8CountForPrefix(countryCode: string, prefix: string): number {
  if (!stmtPrefixCount) {
    stmtPrefixCount = getBicDB().prepare(
      'SELECT COUNT(DISTINCT bic8) AS cnt FROM bic_entries WHERE country_code = ? AND bic8 LIKE ?',
    );
  }
  return (stmtPrefixCount.get(countryCode, prefix + '%') as { cnt: number }).cnt;
}

export function lookup(bic: string): BICRow | null {
  const cached = bicCache.get(bic);
  if (cached !== undefined) return cached;

  let result: BICRow | null = null;
  if (bic.length === 11) {
    result = lookupByBic11(bic);
  } else if (bic.length === 8) {
    // Try XXX branch first (head office), then any match
    const hq = lookupByBic11(bic + 'XXX');
    if (hq) {
      result = hq;
    } else {
      const rows = lookupByBic8(bic);
      result = rows[0] ?? null;
    }
  }

  bicCache.set(bic, result);
  return result;
}

export function getEntryCount(): number {
  return (getBicDB().prepare('SELECT COUNT(*) as cnt FROM bic_entries').get() as { cnt: number })
    .cnt;
}

/**
 * Number of Swiss clearing (BC-Nummer / IID) entries currently loaded.
 * Lives here rather than in ch-clearing.ts because it reads the same
 * bic.sqlite database and is only used for truthful self-description
 * surfaces (llms.txt, discovery) — not for lookups.
 */
export function getChClearingCount(): number {
  return (getBicDB().prepare('SELECT COUNT(*) as cnt FROM ch_clearing').get() as { cnt: number })
    .cnt;
}

/**
 * Every distinct BIC8 in the directory, for counting what the issuer
 * classifier actually covers.
 *
 * Self-description only, never a lookup path: it returns ~48k rows and is read
 * once at module load by datasetFacts().
 */
export function allBic8(): Array<{ bic8: string; institution: string | null }> {
  return getBicDB().prepare('SELECT DISTINCT bic8, institution FROM bic_entries').all() as Array<{
    bic8: string;
    institution: string | null;
  }>;
}

/** Number of BIC entries carrying an LEI (GLEIF-enriched). Same self-description purpose. */
export function getLeiEnrichedCount(): number {
  return (
    getBicDB()
      .prepare("SELECT COUNT(*) as cnt FROM bic_entries WHERE lei IS NOT NULL AND lei != ''")
      .get() as {
      cnt: number;
    }
  ).cnt;
}

/**
 * Cached because the query behind it is a full table scan and the answer
 * changes once a month.
 *
 * `MAX(updated_at)` has no index to walk — the only indexes on bic_entries are
 * bic8, bic11, lei and country_code — so SQLite reads all ~121k rows. Measured
 * 23/08/2026: **12.6 ms per call**, and enrichResult() called it TWICE per
 * validation, so 25 of the 28 ms an enrichment cost were spent re-deriving the
 * string "2026-08". It is the single most expensive thing in the hot path, and
 * it is a constant.
 *
 * ⚠️ Safe only because bic.sqlite is READ-ONLY at runtime (see CLAUDE.md): the
 * monthly refresh ships a new database and a new deployment. If that ever
 * changes to an in-place refresh, this cache goes stale silently — which is why
 * resetStatements() clears it alongside the prepared statements.
 *
 * `undefined` means "not read yet"; `null` is a real answer (empty table), and
 * conflating the two would make an empty database re-scan on every call.
 */
let lastUpdatedCache: string | null | undefined;

export function getLastUpdated(): string | null {
  if (lastUpdatedCache === undefined) {
    const row = getBicDB()
      .prepare('SELECT MAX(updated_at) as last_updated FROM bic_entries')
      .get() as { last_updated: string | null };
    lastUpdatedCache = row.last_updated;
  }
  return lastUpdatedCache;
}

export interface SourceFreshness {
  source: string;
  entries: number;
  /** When the row was IMPORTED. Not the same question as `source_as_of`. */
  last_updated: string | null;
  /**
   * When the upstream DATA is from, where that differs from the import date.
   * Null means nobody has established a gap — an absence of evidence, not a
   * certificate of freshness. See ./source-vintage.ts.
   */
  source_as_of: string | null;
  /**
   * True when what this source SERVES is out of date — whether because the
   * refresh stopped running, or because the refresh keeps re-importing a file
   * the publisher froze years ago. Both leave a customer holding 2018 data;
   * `stale_reason` is what tells the two apart.
   */
  stale: boolean;
  stale_reason: 'import_overdue' | 'source_frozen' | null;
}

/**
 * Days a source's newest row may age before /health calls it stale. The
 * refresh is monthly (1st of the month, ~03:15 UTC); 40 days is one cadence
 * plus enough slack that a long month with a late run never false-alarms.
 */
const SOURCE_STALE_DAYS = 40;

/**
 * ⚠️ Same safety argument as lastUpdatedCache directly above — read-only
 * database, monthly refresh ships a new file and a new process — and the same
 * reset discharges it.
 */
let sourceFreshnessCache: SourceFreshness[] | undefined;

/**
 * Per-source freshness, for /health's living-tool block.
 *
 * The global MAX(updated_at) above answers "did the refresh run"; it cannot
 * answer "did every source survive it". The monthly workflow rebuilds nine
 * registers with individual sanity floors, and a source whose fetch step was
 * skipped or emptied would rot invisibly behind a green global date — the
 * newest GLEIF row would keep the headline fresh while, say, the Austrian
 * register aged out. One GROUP BY over the source column, memoised for the
 * life of the process (one ~120k-row scan at first ask, then a constant),
 * makes each register answer for its own age.
 *
 * `stale` is computed at READ time from the cached date, not cached itself:
 * a process that lives past the threshold must start saying so, and a cached
 * boolean would keep saying what was true at boot.
 */
export function getSourceFreshness(): SourceFreshness[] {
  if (sourceFreshnessCache === undefined) {
    sourceFreshnessCache = getBicDB()
      .prepare(
        `SELECT COALESCE(source, 'unknown') AS source, COUNT(*) AS entries, MAX(updated_at) AS last_updated
         FROM bic_entries GROUP BY COALESCE(source, 'unknown') ORDER BY entries DESC`,
      )
      .all()
      .map((r) => {
        const row = r as { source: string; entries: number; last_updated: string | null };
        const vintage = sourceVintage(row.source);
        return {
          source: row.source,
          entries: row.entries,
          last_updated: row.last_updated,
          source_as_of: vintage?.as_of ?? null,
          // 🚨 `vintage.note` — the paragraph saying what was read at the
          // publisher and when — deliberately does NOT travel here. /health is
          // polled by Railway every 30 s and by the public site; adding prose
          // to it pushed the payload past `compress()`'s 1 024-byte threshold
          // and started gzipping a healthcheck (caught by
          // middleware/compress-threshold.test.ts on 22/09/2026). The reason
          // fits in `stale_reason`; the evidence lives in lib/source-vintage.ts
          // and docs/data-sources.md, where someone can act on it.
          stale: false,
          stale_reason: null,
        };
      });
  }
  const cutoff = Date.now() - SOURCE_STALE_DAYS * 86_400_000;
  const vintageCutoff = new Date(Date.now() - SOURCE_STALE_DAYS * 86_400_000)
    .toISOString()
    .slice(0, 7);
  return sourceFreshnessCache.map((s) => {
    // A source with no readable date cannot prove freshness: stale, not benefit
    // of the doubt — the flag exists to be seen, and "unknown" ages too.
    const importOverdue =
      s.last_updated === null || new Date(s.last_updated + 'Z').getTime() < cutoff;
    // 🚨 And a refresh that RAN does not make the data current. `swiftcodes`
    // re-clones a repository frozen in 2019 every month, so its import date
    // marched forward while two thirds of the directory stayed in 2018 —
    // /health answered stale:false about data eight years old. A flag that
    // reports the machinery instead of the goods is worse than none: it is the
    // one an alert trusts.
    const sourceFrozen = s.source_as_of !== null && s.source_as_of < vintageCutoff;
    return {
      ...s,
      stale: importOverdue || sourceFrozen,
      // The import failing is the one a human has to fix; a frozen upstream is
      // a property of the source and no amount of re-running changes it. Named
      // separately so an alert can act on the first and a reader can weigh the
      // second.
      stale_reason: importOverdue ? 'import_overdue' : sourceFrozen ? 'source_frozen' : null,
    };
  });
}

/**
 * Look up a BIC by country code and BBAN bank code.
 *
 * Strategy:
 * 1. Direct key lookup in bic_data.json using "COUNTRY:bank_code" (O(1), most accurate)
 * 2. Fallback: SQLite query on bic_entries WHERE bic8 LIKE bank_code% (covers GLEIF-only entries)
 *
 * Returns a simplified object suitable for IBAN validation enrichment, or null.
 */
export function lookupByCountryBank(countryCode: string, bankCode: string): BankLookupHit | null {
  // Bulgaria: a bank code the BAE register allocates to nobody resolves to
  // nothing, whichever strategy would have answered.
  //
  // Guarded here rather than pruned at load time like CH, DE, FI, AT and BE,
  // because a Bulgarian bank code is four LETTERS. Dropping a curated key would
  // not settle it: `bic8 LIKE 'RZBB%'` resurrects the same institution through
  // strategy 2, which is exactly why the numeric-code countries could be fixed
  // with a filter and this one cannot. One guard covers both strategies.
  //
  // What it prevents is a single response contradicting itself — bank_code_check
  // saying the register allocates this code to nobody while the `bic` block
  // beside it names a bank. RZBB is that case today: Raiffeisenbank left
  // Bulgaria, the curated map still carries it, the register does not.
  if (countryCode === 'BG' && bgBaeRegisterAvailable() && !lookupBgBankCode(bankCode)) return null;

  // Czechia: the same guard, for a different reason. Its codes are numeric, so
  // the load-time prune in getBicData() would be enough — except that the prune
  // runs only when the map is built (first use, then after each reload of the
  // private overlay), and the ČNB switches editions on a DATE (see
  // PENDING_TABLE in national-registers.ts). A code the new edition removes
  // must stop resolving to its old bank on that day, not at the next deploy;
  // otherwise the same answer would carry `not_allocated` in bank_code_check
  // and the removed bank's name in `bic`. Unguarded like lookupNationalCode:
  // a failure here reaches resolveBank's catch and becomes `lookup_failed`.
  if (
    countryCode === 'CZ' &&
    nationalRegisterAvailable('CZ') &&
    !lookupNationalCode('CZ', bankCode)
  ) {
    return null;
  }

  // Italie (25/09/2026) : un code que la Banca d'Italia déclare RADIÉ ne résout
  // plus rien, par aucune des deux stratégies. La clé curée est déjà élaguée au
  // chargement (pruneRetiredItalianCodes) ; ce garde ajoute deux choses. Il suit
  // la base sans attendre un redémarrage, comme le garde tchèque ci-dessus. Et
  // il épargne la recherche par préfixe, structurellement vide pour un code
  // numérique (aucun BIC8 ne commence par un chiffre) mais qui parcourt toutes
  // les lignes italiennes de l'annuaire : mesuré le 25/09/2026, près de 2 ms par
  // IBAN contre quelques microsecondes pour cette requête par clé primaire.
  // Sans garde, comme le tchèque : une base illisible remonte en `lookup_failed`.
  if (countryCode === 'IT' && lookupRetiredNationalCode('IT', bankCode)) return null;

  // Strategy 1: exact key lookup in bic_data.json
  const data = getBicData();
  const key = `${countryCode}:${bankCode}`;
  let entry = data[key];

  // Iceland allocates the two LEADING digits of the four-digit bank code to
  // the institution and the trailing two to the branch, and the curated map
  // keys its four commercial banks at that two-digit grain. Without the
  // truncation no Icelandic key is reachable from any IBAN at all — measured
  // at 0% over the entire code space on 29/08/2026, while the four banks sat
  // correctly named in the map. Exact key first, so a future branch-grain key
  // wins over the bank-grain one. Strategy 2 cannot rescue Iceland either:
  // a bic8 never opens on a digit, so the prefix search is structurally empty
  // for every numeric-code country.
  let checkedCode: string | undefined;
  if (!entry && countryCode === 'IS') {
    const bankGrain = bankCode.slice(0, 2);
    entry = data[`IS:${bankGrain}`];
    if (entry) checkedCode = bankGrain;
  }

  if (entry) {
    // The key is served as it is written, branch code and all.
    //
    // It used to be truncated to eight characters ("normalize BIC to 8 chars"),
    // and the three characters that were thrown away are the ones that name the
    // bank. In a cooperative network they identify a DIFFERENT legal entity from
    // the eight before them, which identify its clearing institution: ES 2045 is
    // written CECAESMM045, Caja de Ahorros de Ontinyent, and CECAESMM alone is
    // Cecabank; IT 08716 is CCRTIT2TBCL, Banca Centro Lazio, and CCRTIT2T alone
    // is Cassa Centrale Banca. Truncating answered the central institution under
    // the local bank's name — the failure a German integrator measured on
    // Sparkassen BIC8s before the Bundesbank register was read for the BIC.
    //
    // 22,681 of the 24,083 curated keys carry an 11-character BIC (18,273 of
    // them the head-office form ending XXX), so this restores the branch code on
    // every country the map serves, not only the two named above. Callers
    // comparing a supplied BIC must compare on `bic.bic8`; the served `code` is
    // now 8 or 11 characters depending on what the key holds.
    const bic = entry.bic;
    let bankName = nonEmpty(entry.bank_name);
    let cityName = nonEmpty(entry.city);

    // The row is now read unconditionally rather than only to fill a missing
    // name or city, because it is also where the provenance comes from. The
    // lookup is LRU-cached, so the extra reads collapse onto the hot BIC8s.
    //
    // The BIC11 row first, so a branch key is described by the branch's own row
    // rather than by its clearing institution's; the BIC8 row stays as the
    // fallback for the keys the directory carries only at institution grain.
    const dbRow = (bic.length === 11 ? lookup(bic) : null) ?? lookup(bic.substring(0, 8));
    if (dbRow) {
      bankName = bankName || nonEmpty(dbRow.institution);
      cityName = cityName || nonEmpty(dbRow.city);
    }
    // La ligne de description vient d'une copie figée : `as_of` ci-dessous date
    // la carte et l'annuaire de ce mois, pas le contenu de cette ligne. Le mois
    // de son contenu l'accompagne, comme sur le repli par préfixe plus bas
    // (25/09/2026). Lu dans source-vintage.ts, jamais écrit ici. La date de
    // l'appariement fait par la carte elle-même reste inconnue.
    const vintage = sourceVintage(dbRow?.source);

    return {
      code: bic,
      bank_name: bankName,
      city: cityName,
      ...(checkedCode ? { checked: checkedCode } : {}),
      match: 'register',
      // The curated map decided WHICH institution this bank code belongs to; a
      // directory row only supplied its details. Crediting GLEIF for a pairing
      // the map made would overstate what the registry actually says. A key the
      // private overlay restored (28/10/2026) names its compilation and the
      // origin it compiled, dated by that compilation.
      source: entry.source
        ? `${CURATED_MAP_SOURCE}; ${entry.source}`
        : curatedMapSource(countryCode),
      as_of: entry.source ? (entry.as_of ?? '').slice(0, 7) || null : getReferenceAsOf() || null,
      ...(vintage ? { source_as_of: vintage.as_of } : {}),
    };
  }

  // The countries whose map keys no publisher granted (29/09/2026), now served
  // from the private overlay only: the prefix search must not answer in the
  // map's place, overlay or not. See UNLICENSED_MAP_COUNTRIES.
  if (UNLICENSED_MAP_COUNTRIES.has(countryCode)) return null;

  // Brésil : le code de banque est l'ISPB, un identifiant de la Banque centrale (huit caractères,
  // lettres possibles depuis le registre SWIFT d'août 2026), jamais un préfixe de BIC. Sans clé
  // dans la carte, la réponse est « absent de nos données », pas un BIC trouvé par préfixe.
  if (countryCode === 'BR') return null;

  // Strategy 2: SQLite fallback — bic8 starts with bank code (works for some countries)
  const db = getBicDB();
  const row = db
    .prepare(
      // ORDER BY is load-bearing, not tidiness. Without it SQLite is free to
      // return any matching row, and 1,858 (country, prefix) pairs in this
      // table match more than one BIC8. GLEIF first because it is the
      // registry-grade source (39k rows, LEI-backed) against the bulk
      // swiftcodes import; then bic8 so the answer is fully determined.
      // Measured 28/07/2026 over the 308 prefixes actually reachable through
      // this fallback: gleif-first changes zero answers versus today, so this
      // pins current behaviour rather than altering it.
      "SELECT bic8, institution, city, source, updated_at FROM bic_entries WHERE country_code = ? AND bic8 LIKE ? ORDER BY (source = 'gleif') DESC, bic8 LIMIT 1",
    )
    .get(countryCode, bankCode + '%') as
    | {
        bic8: string;
        institution: string | null;
        city: string | null;
        source: string | null;
        updated_at: string | null;
      }
    | undefined;

  if (!row) return null;

  // How many institutions does this prefix actually match? The ORDER BY above
  // makes the pick deterministic, not correct: 1,858 (country, prefix) pairs in
  // this table match more than one BIC8, and in 65 British and 24 Dutch cases
  // those BIC8 belong to different institutions (measured 29/07/2026). Returning
  // the count lets a caller running a payment pre-flight downgrade the answer
  // instead of trusting a coin flip.
  const { n } = db
    .prepare(
      'SELECT COUNT(DISTINCT bic8) AS n FROM bic_entries WHERE country_code = ? AND bic8 LIKE ?',
    )
    .get(countryCode, bankCode + '%') as { n: number };

  return {
    code: row.bic8,
    bank_name: nonEmpty(row.institution),
    city: nonEmpty(row.city),
    match: 'prefix',
    candidates: n,
    // Here the directory really is the source: the prefix search read this row
    // out of it, with no curated pairing involved.
    source: sourceName(row.source),
    as_of: (row.updated_at ?? '').slice(0, 7) || null,
    // And here the import date can lie. A `swiftcodes` row is stamped with the
    // month it was cloned, not the month its content describes; a caller
    // weighing this BIC deserves the second date beside the first.
    ...(sourceVintage(row.source) ? { source_as_of: sourceVintage(row.source)!.as_of } : {}),
  };
}

/**
 * Whether we hold any reference data at all for a country.
 *
 * This is what separates `not_in_register` from `unavailable`: the first says we
 * looked and did not find, the second says we have nothing to look in. Collapsing
 * them is the same mistake as collapsing everything into `bic: null`.
 */
const referenceDataCache = new Map<string, boolean>();

let restrictedDirectoryCache: boolean | undefined;

/**
 * La partie PRIVÉE de l'annuaire est-elle servie ? Depuis l'étape du retrait
 * (25/09/2026), les lignes STEP2, NBP et OeNB de `bic_entries` ne viennent plus
 * que de la surcouche privée (src/lib/restricted-family.ts). Sans elle, un BIC
 * que seules ces listes portent répond `found: false` : la réponse doit dire que
 * cette partie n'a pas été consultée, jamais laisser croire à une absence.
 *
 * Vrai quand chaque membre de `bic_entries` qui doit porter des lignes (plancher
 * non nul : STEP2 et NBP ; l'OeNB peut être vide légitimement) en porte au moins
 * une dans la base servie. Mémorisé par connexion, vidé avec les requêtes
 * préparées (resetStatements), donc à chaque rechargement de la surcouche.
 */
/** La phrase qui le dit, la même sur GET /v1/bic/:code et la conformité par BIC. */
export const RESTRICTED_DIRECTORY_NOTE =
  'The part of our directory served from a private file (EBA STEP2, NBP and OeNB records) is not loaded on this deployment and was not consulted.';

export function restrictedDirectoryLoaded(): boolean {
  if (restrictedDirectoryCache !== undefined) return restrictedDirectoryCache;
  const db = getBicDB();
  restrictedDirectoryCache = RESTRICTED_FAMILY.filter(
    (m) => m.kind === 'bic' && m.table === 'bic_entries' && m.where && m.minRows > 0,
  ).every(
    (m) =>
      !!db.prepare('SELECT 1 AS hit FROM bic_entries WHERE source = ? LIMIT 1').get(m.where!.value),
  );
  return restrictedDirectoryCache;
}

export function countryHasReferenceData(countryCode: string): boolean {
  const cached = referenceDataCache.get(countryCode);
  if (cached !== undefined) return cached;

  // Withdrawn on 29/09/2026, back from the private overlay only since
  // 28/10/2026: without its keys, their directory rows do not decide their bank
  // codes (UNLICENSED_MAP_COUNTRIES).
  if (UNLICENSED_MAP_COUNTRIES.has(countryCode) && !restoredMapKeysLoaded(countryCode)) {
    referenceDataCache.set(countryCode, false);
    return false;
  }

  const prefix = `${countryCode}:`;
  let has = Object.keys(getBicData()).some((k) => k.startsWith(prefix));
  if (!has && WITHDRAWN_BANK_CODE_COUNTRIES.has(countryCode)) {
    // Les pays dont les clés ont quitté ce dépôt : seul un registre privé CHARGÉ
    // est une donnée de référence pour leurs codes numériques, jamais les lignes
    // de l'annuaire (voir WITHDRAWN_BANK_CODE_COUNTRIES). Mémorisé comme les
    // autres : une surcouche rechargée vide ce mémo (resetStatements), et le
    // fichier luxembourgeois ne se branche ou ne se débranche qu'au redémarrage.
    has =
      countryCode === 'LU'
        ? luRegisterConfigured()
        : (countryCode === 'AT' || countryCode === 'BE') && nationalRegisterAvailable(countryCode);
    referenceDataCache.set(countryCode, has);
    return has;
  }
  if (!has) {
    const row = getBicDB()
      .prepare('SELECT 1 AS hit FROM bic_entries WHERE country_code = ? LIMIT 1')
      .get(countryCode) as { hit: number } | undefined;
    has = !!row;
  }
  referenceDataCache.set(countryCode, has);
  return has;
}

/**
 * Year-month the BIC reference set was last refreshed, for dating the answer.
 * Falls back to the empty string rather than inventing a date.
 */
export function getReferenceAsOf(): string {
  return (getLastUpdated() ?? '').slice(0, 7);
}

/** The registered-address block, exactly as `/v1/bic/:code` has always built it. */
export interface RegisteredAddress {
  type: 'registered';
  street: string | null;
  post_code: string | null;
  region: string | null;
  city: string | null;
  country: string;
  romanized: string | null;
  romanization: 'original_latin' | 'gleif_english' | 'unavailable';
  source: string;
  language: string | null;
  as_of: string | null;
}

/**
 * Build the registered-address block from a `bic_entries` row.
 *
 * Extracted from the route rather than copied into the second caller. Two
 * endpoints reading the same table through two hand-written mappings is how
 * they drift, and the drift shows up as one endpoint quietly claiming a
 * romanization the other refuses.
 *
 * No branch guard here on purpose: the guard is applied at SEED time
 * (`addressMatchesBic` in src/db/seed.ts), so a row that reaches this function
 * has already earned its address. Adding a second guard at serve time would
 * either duplicate that rule or, worse, disagree with it.
 */
export function registeredAddress(
  row: Pick<
    BICRow,
    | 'country_code'
    | 'street'
    | 'address_en'
    | 'post_code'
    | 'region'
    | 'city'
    | 'address_source'
    | 'address_lang'
    | 'address_as_of'
  > | null,
): RegisteredAddress | null {
  if (!row || !(row.street || row.address_en)) return null;
  // Decided from the ACTUAL script of the stored street, not the GLEIF language
  // tag, which marks Greek/Arabic entities 'el'/'ar' even when they filed an
  // already-Latin address.
  const nonLatin = hasNonLatinScript(row.street);
  return {
    type: 'registered',
    street: row.street,
    post_code: row.post_code,
    region: row.region,
    city: row.city,
    // The ROW's country, never the caller's. The validate route used to pass
    // the IBAN's country here, and for the curated pairings that cross a
    // border (FR bank codes resolving to Monaco BICs, e.g. FR:11668 ->
    // BERLMCMC) the Monegasque seat address went out stamped country:'FR' —
    // while /v1/bic/:code labelled the SAME row 'MC'. An address block must
    // locate the address it carries.
    country: row.country_code,
    romanized: nonLatin ? (row.address_en ?? null) : (row.street ?? row.address_en ?? null),
    romanization: !nonLatin ? 'original_latin' : row.address_en ? 'gleif_english' : 'unavailable',
    source: row.address_source ?? 'GLEIF',
    language: row.address_lang,
    as_of: row.address_as_of,
  };
}

/**
 * Reset cached prepared statements and LRU cache (call when closing DB)
 */
export function resetStatements(): void {
  stmtByBic11 = null;
  stmtByBic8 = null;
  stmtBic8Stats = null;
  stmtPrefixCount = null;
  bicCache.clear();
  // Cleared with the statements: it is derived from the same database, so a
  // caller swapping databases must not keep the previous one's refresh date.
  lastUpdatedCache = undefined;
  sourceFreshnessCache = undefined;
  // Même base, même raison : une surcouche rechargée peut apporter ou retirer
  // les seules lignes d'un pays (src/lib/restricted-overlay-runtime.ts).
  referenceDataCache.clear();
  restrictedDirectoryCache = undefined;
  // La carte composite et la liste finlandaise lisent aussi la base servie : une
  // surcouche rechargée peut apporter ou retirer les clés PL, FI et LU.
  bicDataCache = null;
  curatedMissingCache.clear();
  restoredLoadedCache.clear();
  resetFiRegister();
  // L'index des traces courantes est calculé sur la même base (bic-trace.ts).
  resetTraceIndex();
}
