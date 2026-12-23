# Sources de données — inventaire

**Relevé le 22/08/2026, en comptant les lignes réellement servies.** La version
précédente de ce fichier datait du 01/04/2026, ne couvrait que la recherche de
sources BIC, et en documentait trois sur les treize utilisées aujourd'hui.

> ⚠️ **Ce document n'est pas un avis juridique.** La colonne « licence » dit ce
> qui a été établi et, quand rien ne l'a été, l'écrit. Une licence supposée est
> pire qu'une licence inconnue : elle empêche d'aller vérifier.

## 22/12/2026 : le registre allemand relu chaque semaine

La Bundesbank change sa Bankleitzahlendatei chaque trimestre (vers le 7 mars, juin, septembre et
décembre). Lue le 1er du mois seulement, un code neuf était refusé avec autorité pendant trois
semaines. `.github/workflows/refresh-de-register.yml` la relit chaque mercredi : `npm run db:seed-blz`,
`npm run bic:enrich -- bundesbank`, `npm run db:seed-de-pruefziffer`, puis
`npm run pages:export -- DE`. `scripts/de-register-diff.ts` ne laisse commiter que ces données, et
seulement quand leur contenu change. Même source et même attribution que le passage mensuel.

## 02/12/2026 : schwifty 2026.11, quatre registres renommés et des origines qui changent (surcouche privée)

Les passages privés du 30/11 et du 02/12/2026 ont publié la surcouche avec `map_ba`, `map_kz`,
`map_md` et `map_rs` **repris** du 01/11 (cause `missing_file`) : le 05/11/2026, schwifty 2026.11.0
(PR amont 353, commit 0ebbcb2c) a renommé `generated_ba`, `generated_kz` et `generated_rs` en
`manual_*` (« named as generated, although no script generates them ») et fondu les deux listes
moldaves dans `manual_md`, qui porte depuis tous les participants du système de paiement de la
Banque nationale de Moldavie (21 codes, dont les 9 d'ibancalculator.com). Le seeder lit désormais
le nouveau nom, puis l'ancien (`REGISTRY_FILES` de `scripts/seed-curated-map.ts`). La reprise
aurait cessé d'être permise le 16/12/2026 (45 jours).

Relu sur la roue 2026.11.4 : les registres gardent maintenant les codes retirés, avec un statut
(`merged`, `delisted`, `closed`). Une banque **fermée** n'a plus de BIC servi par la carte, comme
avant la 2026.11 où elle n'y figurait pas (13 codes IT, 20 ES, 2 PL, 1 BA, 1 RS) ; `merged` et
`delisted` restent servis. Et plusieurs registres ont changé d'origine : Géorgie (liste de la
Banque nationale), Estonie (Association des banques), Italie (registres de la Banca d'Italia,
BIC par GLEIF, l'ancienne liste en dernier recours), Roumanie (GLEIF). Le crédit de chaque ligne
(`bic.source`) nomme ce que la roue lue compile ; l'origine du membre, qui sert au retrait sur
demande, ne change pas.

## 30/11/2026 (soir) : le Kazakhstan, la Géorgie, la Moldavie et l'Ukraine, par les listes de leurs banques centrales (cas 2, surcouche privée)

Des codes de banque que l'API ne savait pas nommer (aucune clé publique pour les trois premiers pays,
quatorze pour l'Ukraine). Les quatre sources viennent de la collecte du 30/11/2026
(`docs/internal/donnees-fraiches-2026-11-30/`, fiche I) et ont été relues en ligne le même jour.
Aucune ne publie de condition de réutilisation : **cas 2** de la grille du 28/10/2026, avec sa
précision du 06/11/2026. Servies depuis le fichier privé du serveur, source citée avec sa date,
retirées dans les 48 heures sur demande claire (`RESTRICTED_WITHDRAWN=<origine>`). **Aucune ligne dans
ce dépôt** : les tests n'utilisent que des banques inventées.

| Pays | Éditeur et liste | Adresse | Lu le 30/11/2026 | Origine |
|---|---|---|---|---|
| KZ | Banque nationale du Kazakhstan (NBRK), « Справочник БИК РК » | `https://nationalbank.kz/ru/page/spravochnik-bik-rk-ps` | 33 lignes : BIC, code de banque à 3 chiffres, nom russe | `nationalbank.kz` |
| GE | Banque nationale de Géorgie (NBG), « IBAN Bank Codes » | `https://nbg.gov.ge/en/payment-system/iban` | 21 lignes : nom, code RTGS (BIC8), code IBAN à 2 lettres ; fichier du 19/06/2025 | `nbg.gov.ge` |
| MD | Banque nationale de Moldavie (BNM), liste des identifiants des participants au système de paiement | PDF lié depuis `https://bnm.md/ro/content/iban` | 20 identifiants de 2 caractères, aucun BIC, aucune date | `bnm.md` |
| UA | Banque nationale d'Ukraine (NBU), jeu ouvert « get_data_branch » | `https://bank.gov.ua/NBU_BankInfo/get_data_branch?json` | 5 662 lignes, dont 111 banques têtes : 59 en activité, 52 en liquidation ; aucun BIC | `bank.gov.ua` |

**Les conditions.** Aucune phrase d'usage sur les quatre sources (pages lues le 30/11/2026) ; les
`robots.txt` n'interdisent pas ces adresses (Géorgie : tout permis sauf `/generate-structure-pdf/` ;
Ukraine : rien d'interdit ; Moldavie : `robots.txt` absent ; Kazakhstan : d'autres pages `/ru/page/…`
sont interdites, pas celle-ci). Silence n'est pas permission : d'où le cas 2 plutôt que le cas 1.

**Le code, et pourquoi c'est celui de l'IBAN** (table de format de `iban-core`) : Kazakhstan `3!n13!c`
(code à trois chiffres, zéros à gauche gardés, positions 5 à 7) ; Géorgie `2!a16!n` (deux LETTRES,
positions 5 et 6) ; Moldavie `2!c18!c` (identifiant de deux caractères, positions 5 et 6) ; Ukraine
`6!n19!c` (le MFO à six chiffres, positions 5 à 10). Les codes en lettres (Géorgie, Moldavie) se lisent à
la largeur exacte, sans zéros (`normaliseCode`, `src/lib/national-registers.ts`). Chaque chargeur
refuse plutôt que deviner : code de la mauvaise forme, code en double, nom vide, numéros d'ordre
rompus, en-tête absent ou changé, plafond de taille (octets et lignes) et délai (`scripts/bounded-read.ts`).

**Le BIC.** Gardé seulement s'il a la forme d'un BIC du pays (positions 5 et 6 : `KZ` ou `GE`), sinon le
nom seul : un participant dont le BIC imprimé est celui d'un autre pays est NOMMÉ, son BIC n'est pas servi et
n'est pas criblé (pas de criblage d'un BIC étranger dans ce lot), et la conformité garde alors le plancher
(voir plus bas). La Moldavie et l'Ukraine n'en publient pas.

**Ce qui est lu.** Kazakhstan : le seul tableau de la page. Géorgie : le tableau de la page (JSON de
`__NEXT_DATA__`) ; le fichier XLSX connu ne sert que si la page ne répond pas, et son nom porte la date
de l'édition (`as_of`, dit « edition »). Moldavie : la page imprimable porte le lien du PDF (relu à chaque
passage, un seul lien sinon échec), l'adresse connue en repli seulement si la page ne répond pas ;
`pdftotext -layout`. Ukraine : seules les banques TÊTES (`TYP` = 0) sont servies, par `GLMFO` : les
directions régionales, représentations et agences portent le MFO de leur banque, jamais un MFO d'IBAN à elles.
Kazakhstan, Moldavie et Ukraine sont datés du jour de lecture (« read by IBANforge on », jamais « publié le »).

**Les banques ukrainiennes en liquidation.** Une tête dont le statut est « Ліквідація » (52 dans l'édition
lue) n'est ni servie comme vivante, ni écartée en silence : elle va dans la table des codes radiés
(`national_bank_codes_retired`, la même que celle de l'Italie, `RETIRED_TABLE`), avec la date de statut
que le jeu donne (`retired_on`) et pas de successeur. La réponse est celle d'un code radié :
`verified`, `retired: true`, `retired_on`, `authoritative: false`, `bank_code_holder: "inferred"`, la banque
dans `institution`, et un `register` qui dit « in liquidation (Ліквідація) since <date> ». Une clé publique
de la carte qui nommerait une banque en liquidation est élaguée au chargement
(`pruneRetiredItalianCodes`, `src/lib/bic-lookup.ts`, étendue à l'Ukraine). Un autre statut sur une tête
(le jeu en a un troisième, « Тимчасово призупинено діяльність », qui ne porte que des agences dans l'édition
lue) fait échouer le chargeur. Membre `register_ua_retired`, repris et en panne avec `register_ua`.

**Ce que ça change dans les réponses.** Listes PARTIELLES (`NON_EXHAUSTIVE_REGISTERS` ; `EXHAUSTIVE` faux) :
un code listé répond `verified`, `match: "register"`, `authoritative: false`, `bank_code_holder:
"confirmed"`, la banque dans `institution` (le nom seul), avec le crédit daté et la réserve dans `register`
(`src/lib/central-bank-list-credit.ts`) ; un code absent garde la réponse d'avant, jamais `not_allocated`.
La liste GAGNE sur la carte composite là où elle répond, sans jamais faire perdre un criblage : pour le
Kazakhstan, la Géorgie et la Moldavie, dont les clés viennent de la compilation ibancalculator (membres `map_kz`,
`map_ge`, `map_md`), un code listé sans BIC valide garde le BIC de la clé quand l'établissement de la clé concorde
avec le nom de la liste (mots distinctifs latins identiques, `listNameMatchesBank`), donc il reste criblé ; sinon
(autre nom, ou nom sans lettres latines, rien ne se devine d'une translittération) `bic: null` comme le Danemark,
pour ne pas servir le BIC d'une autre banque que `institution`. Un code listé AVEC un BIC du pays prend le BIC
de la liste. L'Ukraine garde la clé publique d'un code listé : ses quatorze clés ont été recoupées par le nom avec
la liste le 30/11/2026 (toutes des têtes en activité, noms concordants). Ces quatre pays ne sont PAS dans `privateRegisterNotLoaded` : sans la surcouche,
ils répondent comme avant (`src/lib/central-bank-lists-enrich.test.ts`).

Avant et après, sur la base publique puis sur la base publique plus les quatre listes (essai local du 30/11/2026,
hors dépôt, sans les clés ibancalculator de la surcouche) : un code kazakh, géorgien ou moldave listé passe de
`unavailable` / `no_reference_data_for_country` à `verified` avec sa banque ; un code absent de la liste reste
`unavailable` ; un code ukrainien actif sans clé passe de `not_in_register` / `absent_from_reference_data` à
`verified` ; une banque ukrainienne en liquidation passe de `not_in_register` à `verified` + `retired` ;
un code ukrainien que personne ne porte reste `not_in_register`.

**La conformité** (route payante, `src/lib/compliance-response.ts`). Règle de l'intégrateur du 30/11/2026 : une liste
de banque centrale ne fait jamais perdre un criblage, et un code qu'elle nomme SANS BIC ne voit jamais son score baisser
par rapport à la réponse d'avant elle (un code qu'elle nomme AVEC un BIC du pays est désormais criblé : son score
peut baisser, parce que le criblage a lieu).
- Un code que la liste nomme et qui reste SANS BIC (Moldavie toujours ; participant kazakh ou géorgien au BIC
  étranger ou absent ; banque ukrainienne) n'est pas criblé : il est compté comme avant la liste, un code non
  vérifié (`bank_code_unverified`), et, pour KZ, GE et MD, le plancher `bank_code_data_unavailable` s'y ajoute
  que les clés du pays soient servies ou non (`CENTRAL_BANK_LIST_FLOOR`). Ukraine : pas de plancher (le pays n'en
  a jamais eu), le score d'avant : 20 medium.
- Un code kazakh ou géorgien listé AVEC un BIC du pays, ou dont la clé concorde, est criblé comme tout code qui a un
  BIC : le plancher ne le concerne pas, et son score est celui d'un code criblé (il baisse seulement parce que
  le criblage a lieu ; la clé concordante, elle, donne exactement la réponse d'avant).
- Une banque ukrainienne en liquidation suit le chemin d'un code non vérifié (20 medium, `bank_code_unverified`,
  `no_bank_resolved`), aucun code de raison nouveau ; les codes radiés italiens, eux, ne bougent pas
  (essai de `src/lib/central-bank-lists-enrich.test.ts`).
- Turquie : inchangée (plancher seulement quand aucune clé turque n'est servie).
Mesuré dans l'essai (score avant, après) : sans clé du pays, MD 50 → 50, KZ sans BIC 50 → 50, UA actif 20 → 20,
UA en liquidation 20 → 20 ; avec les clés, KZ dont la clé concorde 20 → 20 (BIC gardé, criblé), MD dont la clé
nomme une autre banque 10 → 50 (plancher, `bic: null`), UA 20 → 20.

**Planchers** (`RESTRICTED_FLOORS`, communs aux chargeurs) : `register_kz` 16, `register_ge` 10, `register_md` 10,
`register_ua` 29, `register_ua_retired` 26 : environ la moitié de l'édition lue. Le plancher des banques
en liquidation est vérifié avant qu'aucune ligne ne soit écrite (jamais des noms frais à côté de radiations
reprises d'un autre jour). La chaîne privée prend ces membres au passage mensuel suivant ; une source en panne
laisse le membre absent ou repris de la surcouche précédente, sans bloquer les autres. Tant que la surcouche
servie ne les porte pas, `GET /health` les nomme sous `restricted_overlays.bic.absent` et rien ne change.

## 18/11/2026 (nuit) : la Turquie, par la liste des participants de la TCMB (cas 2, surcouche privée)

Des codes de banque turcs demandés sans réponse, que les clés de la TBB (`map_tr`, surcouche privée
depuis le 28/10/2026) ne portent pas. La source est dans la collecte privée du 06/11/2026 et a été
relue en ligne le 18/11/2026 (même fichier, même taille).

**La source.** La banque centrale de Turquie (TCMB, « CBRT » sur son site anglais) publie « TCMB
Ödeme Sistemleri Katılımcıları (2026) », un PDF d'une page lié depuis la page de son système EFT
(`https://www.tcmb.gov.tr/wps/wcm/connect/TR/TCMB%20TR/Main%20Menu/Temel%20Faaliyetler/Odeme%20Sistemleri/Turkiyedeki%20Odeme%20Sistemleri/Elektronik%20Fon%20Transfer%20%28EFT%29%20Sistemi`,
lien « buradan ») : un numéro d'ordre, un code de participant à quatre chiffres et un nom par ligne,
des remarques datées en pied de page (adhésions, changements de nom, sorties du système), **aucun
BIC**, aucune date de publication (propriétés du fichier : 18/09/2026).

**Les conditions, lues le 18/11/2026.** « Kullanım Şartları »
(`https://www.tcmb.gov.tr/wps/wcm/connect/TR/TCMB+TR/Bottom+Menu/Diger/Kullanim+Sartlari`) :
« Sitede yer alan bilgiler, kaynak gösterilmek suretiyle yayımlanabilir; ancak bu bilgilerin ticari
amaçlarla kullanımı TCMB’nin yazılı iznine tabidir. » ; version anglaise (« Disclaimer ») :
« Information published in this site may be quoted by specific reference thereto, but the use of
such information for commercial purposes shall be subject to prior written permission of the
CBRT. » Le fichier ne porte aucune condition à lui. Usage commercial soumis à l'accord écrit :
**cas 2** de la grille du 28/10/2026 (la même clause que la TBB), avec sa précision du 06/11/2026.
Servie depuis le fichier privé du serveur, source citée, sans demande d'autorisation préalable ni
relance ; une demande claire de retrait ou d'arrêt d'usage de la TCMB est traitée sous 48 heures
(`RESTRICTED_WITHDRAWN=tcmb.gov.tr`). **Aucune ligne dans ce dépôt** : les tests n'utilisent que des
participants inventés.

**Le code.** Le code de banque de l'IBAN turc a cinq chiffres (positions 5 à 9) ; la liste en donne
quatre. Le communiqué IBAN de la TCMB
(`https://www.tcmb.gov.tr/wps/wcm/connect/EN/TCMB+EN/Bottom+Menu/IBAN/Communique`, lu le 18/11/2026),
article 4 (4) : « Bank codes are determined and announced by the Central Bank of the Republic of
Turkey. » Son IBAN d'exemple, « TR47 0000 1001 0000 0350 9300 01 », porte 00001 : le code de
participant de la TCMB elle-même, 0001, précédé d'un zéro. Recoupé sur les 46 codes que la liste
partage avec la compilation de la TBB : même établissement partout, deux noms mis à part (plus bas).
C'est notre lecture, et le crédit servi la dit.

**Ce qui est lu et servi** (`scripts/seed-national-tr.ts`, appelé par `scripts/seed-national.ts`
en chaîne privée, `SEED_FAMILY=restricted`, membre `register_tr` de `national_bank_codes`) : chaque
participant numéroté sous 0800, son code stocké comme l'IBAN le porte (un zéro devant), son nom tel
que publié sans les marques de note (« (*) » à « (****) »). Le lien du PDF est relu sur la page à
chaque passage (un seul lien dont le nom porte « Ödeme Sistemleri Katılımcıları », sinon échec) ;
page et PDF sous plafond (2 et 5 Mo) et délai de 60 secondes ; texte par `pdftotext -layout`. Échec
plutôt que devinette : en-tête absent, numéros d'ordre qui ne se suivent pas, code en double, nom
vide, ligne inconnue entre deux participants. Plancher : 34 lignes (`RESTRICTED_FLOORS`).

**Ce qui est écarté, et pourquoi.** Les participants numérotés à partir de 0800 (dans l'édition lue,
le dépositaire central et la poste) : la lecture « un zéro devant » n'est vérifiée que sur des
banques, et aucune source de première main lue ne montre un IBAN de l'un d'eux. La liste du système
FAST (`https://fast.tcmb.gov.tr/wps/wcm/connect/fast/katilimcilar`), qui ajoute des établissements
de paiement et de monnaie électronique, n'est pas lue, pour la même raison.

**Ce que ça change dans les réponses.** La liste est lue APRÈS la carte composite
(`decideBankCode`, `src/lib/enrich.ts`) : elle ne répond que pour un code que les clés de la TBB ne
portent pas. Un tel code répond `verified`, `match: "register"`, `authoritative: false`,
`bank_code_holder: "confirmed"`, l'établissement dans `institution` (le nom seul), et dans
`bank_code_check.register` « Source: Central Bank of the Republic of Türkiye (TCMB), list of
participants in the TCMB payment systems (TCMB Ödeme Sistemleri Katılımcıları),
https://www.tcmb.gov.tr (read by IBANforge on <date>) » suivi de la réserve de la liste partielle
(`src/lib/tr-credit.ts`) ; `as_of` est le mois de lecture ; `bic` reste null. Ni
`NATIONAL_REGISTERS` ni `NON_EXHAUSTIVE_REGISTERS` : un code absent garde la réponse d'avant, jamais
`not_allocated`, et les textes qui décrivent la couverture par pays ne changent pas (la Turquie n'y
est pas un pays à registre). Quand la lecture de la carte échoue, la liste ne répond pas à sa place
(`lookup_failed`) : une clé de la TBB aurait peut-être répondu. Sur la conformité, un code nommé par
la TCMB seule perd le drapeau `bank_code_unverified`. Quand les clés de la TBB sont servies, son
`risk_score` baisse donc de 10. Quand elles ne le sont pas (membre absent ou retiré), la liste répond
seule et le plancher qui tenait déjà tout code turc à `elevated` dans cet état reste (drapeau
`bank_code_data_unavailable`, `src/lib/compliance-response.ts`, décision du 18/11/2026 à la relecture
de la PR 645) : `risk_score` et `risk_level` ne bougent pas. Dans les deux cas, sans BIC, l'établissement
n'est toujours pas confronté aux listes de sanctions (`bank_screened: false`, `no_bank_resolved`),
comme avant. `src/lib/tr-enrich.test.ts` tient les quatre états de la surcouche :

| `map_tr` | `register_tr` | Code des deux | Code de la TCMB seule | Code d'aucune |
|---|---|---|---|---|
| absent | absent | `unavailable` / `no_reference_data_for_country` (comme avant) | idem | idem |
| chargé | absent (la production tant que la chaîne privée n'a pas construit la liste) | la clé de la TBB (comme avant) | `not_in_register` / `absent_from_reference_data` (comme avant) | idem |
| chargé | chargé | la clé de la TBB, inchangée | nommé par la TCMB, sans BIC | `not_in_register` / `absent_from_reference_data` (comme avant) |
| retiré | chargé | nommé par la TCMB, sans BIC | nommé par la TCMB, sans BIC | `unavailable` / `no_reference_data_for_country` (comme avant dans cet état) |

**Deux noms qui diffèrent.** Pour deux codes que les deux sources portent, la TCMB écrit le nom
qu'une banque a pris en 2026 et la compilation de la TBB l'ancien (changements notés par la TCMB
elle-même en pied de son PDF, et confirmés pour l'un par la déclaration de la banque sur KAP, pour
l'autre par GLEIF). La réponse servie ne change pas : la clé de la TBB garde la main, avec le BIC
qu'elle donne. Laisser la TCMB gagner sur le NOM seulement reste une décision à prendre.

**Le BIC.** Aucun. La TCMB n'en publie pas ; un BIC trouvé en rapprochant un nom de la liste avec
GLEIF ou l'annuaire serait notre déduction, que la mention de la TCMB ne couvre pas (elle cite la
liste, pas notre rapprochement). Même règle que `src/lib/listed-holders.ts` (« aucun BIC n'est tiré
du nom »).

**La chaîne privée** prend ce membre au passage mensuel suivant : `pdftotext` est déjà requis pour la
Mongolie, aucune variable n'est nouvelle ; le passage doit joindre `www.tcmb.gov.tr` (joint le
18/11/2026 depuis le Mac de l'exploitant, non vérifié depuis les machines de GitHub). Une source en
panne laisse le membre absent ou repris de la surcouche précédente, sans bloquer les autres
(`mayBeAbsent`, `scripts/restricted-carry-over.ts`). Tant que la surcouche servie ne le porte pas,
`GET /health` nomme `register_tr` sous `restricted_overlays.bic.absent`, et rien ne change dans les
réponses.

## 18/11/2026 (soir) : des néobanques nommées, et la liste suédoise relue en entier (cas 1, dans ce dépôt)

Des codes de banque demandés sans réponse, et la liste suédoise d'où viennent toutes les clés `SE:`,
relue contre la carte. Tout vient de la collecte privée du 06/11/2026 (aucun téléchargement nouveau) et
de sources que ce dépôt peut porter ; aucun membre n'entre dans la famille sous conditions.

**Les sources.**
- **Bankinfrastruktur i Sverige AB**, tableau des numéros de clearing et des IBAN ID
  (`https://www.bankinfrastruktur.se/media/rrnhercd/tabell-for-nedladdning.csv`, lu le 06/11/2026 ;
  aucune date dans le fichier, en-tête HTTP `Last-Modified` du 06/08/2026). Publique selon la réponse
  écrite de Finance Sweden du 30/09/2026 (plus bas, et `NOTICE`), sous l'avertissement que chaque
  réponse porte. La page dit que l'information « uppdateras och kompletteras kontinuerligt » (est mise
  à jour et complétée en continu) : elle ne se dit pas complète, et une absence n'y prouve rien.
- **Banque nationale de Croatie (HNB)**, fichier « e-payment service provider codes »
  (`https://www.hnb.hr/documents/d/guest/e-payment-service-provider-codes`), daté du 27/03/2025
  (propriétés du classeur et `Last-Modified`), lu le 06/11/2026 : reproduction permise avec « Izvor:
  HNB » (`NOTICE`).
- **mdomke/schwifty** (MIT), listes manuelles `manual_dk.v2.json` et `manual_fr.json` (commit amont
  `b68efcf1`), sans source nommée : les appariements code → BIC de Lunar, Banking Circle et Deblock,
  comme les autres listes manuelles de schwifty restées dans la carte (section du 29/09/2026).
- Confirmations de première main, lues et non recopiées : la liste des établissements joignables de la
  Bundesbank (SEPA-Clearer, validité du 02/11/2026 : `DBLKFR22` « Deblock SAS », `LUNADK22` « Lunar
  Bank A/S », `LUNADK2B` « Lunar Bank AS », `SXPYDKKK` « BANKING CIRCLE DENMARK ») ; la liste des
  participants TIPS de la BCE (cellule B2 : 01/10/2026 ; `DBLKFR22XXX` « DEBLOCK SAS ») ; la liste des
  IFM de la BCE (code `FR17748` = DEBLOCK) ; GLEIF (`LUNADK22`, `SXPYDKKK`) ; la page d'aide de Lunar
  (« For Lunar, the registration number is 6695. »,
  `https://support.lunar.app/en/articles/8544674-find-your-registration-and-account-number`, lue le
  18/11/2026). Aucune source de première main lue ne donne le numéro 8900 à Banking Circle : il ne
  repose que sur schwifty.

**Ce qui change dans `src/db/bic_data.json`** (17 867 → 17 880 clés), tenu par
`src/db/composite-map-additions.test.ts` :

| Clé | Avant | Après | Source et raison |
|---|---|---|---|
| `SE:211`, `213`, `214`, `215`, `217`, `218` | absente | `JUNTSEGG`, `ZIMPSES2`, `TRLYSESS`, `REVOSESS`, `PPPVLUL2`, `STTOIE22` (+`XXX`) | liste suédoise ; BIC connus de l'annuaire |
| `SE:212` | absente | `SVVVSESSXXX` | liste suédoise : Steven AB a `SVVVSESS` pour les clearings 2120 à 2126 et un BIC à lui pour chacun de 2127, 2128 et 2129 ; une clé par IBAN ID ne porte qu'un BIC : celui de la plage principale, que GLEIF donne au LEI de Steven AB |
| `SE:918`, `SE:960` | absente | `DABASESXXXX`, `BCIRSE22XXX` | liste suédoise (Danske Bank, seconde plage ; Banking Circle) |
| `SE:971` | absente | `LUNADK2BXXX`, nom « Lunar Bank » | liste suédoise ; BIC absent de l'annuaire, attesté par la Bundesbank : la clé porte le nom de la liste |
| `SE:910` | `NNSESES1XXX` | `NNSESE22XXX` | BIC de la liste ; les deux sont à Nordnet dans GLEIF (même LEI) |
| `SE:928` | `RESUSE21XXX` | `RESUSE2HXXX`, nom « Resurs Bank AB » | BIC de la liste ; l'ancien ne vient que de la copie SwiftCodes de 2018, le nouveau n'est pas dans l'annuaire |
| `SE:955`, `966`, `970` | `AVANSES1`, `SVEASES1`, `EKMLSE21` | `AVANSESX`, `SVEASESS`, `EKMLSE2S` | BIC de la liste, que GLEIF donne au même établissement ; les anciens `AVANSES1` et `EKMLSE21` ne viennent que de la copie SwiftCodes de 2018, `SVEASES1` est aussi à Svea Bank dans GLEIF |
| `DK:6695` | absente | `LUNADK22XXX` | schwifty ; Lunar le publie ; BIC dans GLEIF et chez la Bundesbank |
| `DK:8900` | absente | `SXPYDKKKXXX` | schwifty ; BIC dans GLEIF et chez la Bundesbank (« BANKING CIRCLE DENMARK ») |
| `FR:17748` | absente | `DBLKFR22XXX`, nom « Deblock SAS » | schwifty ; code donné à Deblock par la liste des IFM de la BCE ; BIC attesté par la BCE (TIPS) et la Bundesbank, absent de l'annuaire |

Gardées telles quelles : `SE:930` (Swedbank), absente de la liste, qui ne se dit pas complète ;
`SE:958` (`BMPBSESSXXX`), gardée par le contrôle de l'après-midi (la liste nomme Aion Bank pour 958,
sans BIC, et GLEIF rattache le préfixe `BMPB` à UniCredit NV/SA : lien non établi). Les 29 autres clés
suédoises avaient déjà le BIC de la liste. Mesure par `scripts/audit/curated-map-replay.ts` (instantanés hors du
dépôt, sans surcouche) : aucune réponse des 61 autres pays de la carte ne change.

**Les codes qu'une liste nomme sans BIC** (`src/lib/listed-holders.ts`, test
`src/lib/listed-holders.test.ts`). La carte ne sait porter un code qu'avec un BIC. Deux codes que nos
deux listes nomment sans BIC répondent désormais `verified`, `bank_code_holder: "confirmed"`,
`match: "register"`, `authoritative: false`, l'établissement dans `institution` (le nom seul), la
liste, sa mention et sa date dans `register`, et `bic: null` : `HR:4501006` (AIRCASH d.o.o. Zagreb,
`as_of` 2025-03, le fichier de la HNB) et `SE:216` (Trade Republic Bank, `as_of` 2026-11, le jour de
lecture de la liste, qui n'en porte pas). Aucun BIC n'est tiré du nom (GLEIF connaît un BIC suédois à
Trade Republic, mais la liste n'en donne pas, et la mention de Bankinfrastruktur ne peut pas couvrir
notre rapprochement). Le module ne répond que là où la carte se tait : aucune réponse qui nommait déjà
une banque ne change. Ni la Croatie ni la Suède n'entrent dans `NATIONAL_REGISTERS` ou
`NON_EXHAUSTIVE_REGISTERS` : un code absent garde la réponse d'avant, jamais `not_allocated`, et les
textes qui décrivent la couverture par pays ne changent pas (même forme que les listes d'Estonie, du
Monténégro et de Serbie, mais publique).

**Le Danemark avec et sans la surcouche.** La liste d'e-nettet (`register_dk`) ne porte ni 6695 ni
8900 ; elle est partielle, et un code qu'elle ne porte pas garde la carte (`resolveBank`,
`decideBankCode`). `src/lib/dk-enrich.test.ts` tient que les deux codes répondent la même chose avec et
sans elle : `verified` par la carte composite, `LUNADK22XXX` et `SXPYDKKKXXX`. La Bundesbank liste
aussi `LUNADK2B` pour Lunar, et c'est le BIC que la liste suédoise donne à l'IBAN ID 971 : un appelant
qui compare un BIC danois de Lunar sur `bic.bic8` peut tenir l'autre des deux.

**Ce qui n'est pas construit, et pourquoi** (détail dans le rapport privé du chantier) :
- **SE 783.** La règle officielle est sur la page de Bankinfrastruktur : les positions 5 à 7 de l'IBAN
  suédois sont l'IBAN ID, « de tre första siffrorna i respektive banks angivna huvud-clearingnummer »
  (les trois premiers chiffres du numéro de clearing principal de la banque), et le tableau donne 800 à
  Swedbank pour les clearings 7000 à 8999. Un IBAN qui porte 783 a donc été construit avec les trois
  premiers chiffres d'un numéro de clearing de Swedbank (7830 à 7839) au lieu de l'IBAN ID. Le dire dans
  la réponse demande un nouveau code de `next_steps` ou un nouveau champ, donc un changement du contrat
  publié : laissé à la décision de Claude-Alain. En attendant, 783 répond comme avant (« absent de nos
  données »), jamais `not_allocated` : la liste ne se dit pas complète.
- **ES 0075 et FI 310, banques fermées.** Le chemin qui sert un code radié (`retired`, `retired_on`,
  `superseded_by`, des champs qui existent) ne passe que par un registre partiel chargé dans
  `bic.sqlite` (`national_bank_codes_retired`, aujourd'hui l'Italie) ou par la Bundesbank. Y faire
  entrer l'Espagne ou la Finlande demande de régénérer la base publique ou d'ajouter un membre à la
  surcouche et une branche : pas fait ici, et le rang 8 du classement réserve ce changement de sens
  (« vérifié » qui devient « fermé ») à un essai. Les faits établis : ES 0075, Banco Popular Español,
  baja avec effet au 26/09/2018 pour fusion par absorption dans Banco Santander (résolution du Banco de
  España du 15/10/2018, BOE-A-2018-14689) ; FI 310 : clients particuliers de Handelsbanken en Finlande
  repris par S-Bank le 01/12/2024, code 31 absent de la liste de Finance Finland du 16/03/2026.

## 18/11/2026 : la liste néerlandaise et les localités suisses, relues par le robot mensuel

Deux fichiers suivis, servis par l'API, qu'aucun robot ne relisait : la liste BIC de
Betaalvereniging Nederland (`src/db/nl-psp.json`, écrite par `scripts/refresh-nl-psp.ts`,
`npm run db:refresh-nl-psp`) restait à son édition du 19/06/2026 alors que la source en
publiait une du 03/11/2026, et le répertoire des localités de swisstopo
(`data/ch-localities.json`, `npm run db:seed-ch-localities`) à sa version du 01/10/2026
alors que swisstopo le republie chaque mois. Depuis ce jour, le robot mensuel
(`.github/workflows/refresh-bic.yml`, le 1er du mois) les relit tous deux, après le
registre de l'ABE et avant la porte de qualité et les tests, et les commite avec la base :
pas de sixième robot, la forme des cinq étant tenue par `scripts/workflow-hardening.test.ts`.
Relus le même jour dans ce dépôt : liste néerlandaise du 03/11/2026, répertoire du
01/11/2026.

**Une source en panne ne coûte pas le mois.** Même règle que le registre tchèque : une page
ou un fichier qui ne répond pas (refus HTTP, réseau, délai ; une page de refus servie à la
place du fichier compte comme une panne), ou une édition plus ancienne que celle du dépôt,
laisse le fichier tel quel, sort en 0, et écrit `nl_psp=not_loaded` ou
`ch_localities=not_loaded` ; les étapes « Dutch PSP list not loaded » et « Swiss localities
not loaded », placées après le commit et le battement, en font un passage rouge et une alerte
Telegram. Un fichier qui a changé de forme fait échouer l'étape, pour un humain, comme avant.
Les deux scripts ont un délai par requête (30 et 60 secondes) ;
celui des localités n'en avait pas. Aucun texte public ne porte plus le compte ni la date de
ces deux fichiers (`NOTICE` renvoie au fichier), pour que le robot ne les rende pas faux.

**Retouches du soir (réserves de la relecture de la PR 640).** Comptent désormais aussi comme
« non relue », le fichier en place restant servi : une page néerlandaise qui répond sans son
lien (une page de refus servie en 200, comme celle du pare-feu de bnb.bg), un lien illisible
(sauté), une réponse ou une archive au-delà de son plafond, et une liste néerlandaise tronquée,
sous son plancher de 70 ou privée de plus d'un dixième des prestataires déjà servis, comptés
identifiant par identifiant (même borne que la porte de la surcouche privée ; ces prestataires
complètent aussi la carte composite, une perte retirerait des codes résolus). Un départ réel de
plus d'un dixième s'écrit à la main, après lecture de l'édition :
`NL_PSP_ACCEPT_LOSS=1 npm run db:refresh-nl-psp`. Les plafonds sont contrôlés pendant la
réception, plus seulement après (`scripts/bounded-read.ts`) : page néerlandaise 2 Mo,
classeur 5 Mo, 40 Mo décompressé, 20 000 lignes ; élément STAC 1 Mo, archive suisse 20 Mo,
CSV décompressé 50 Mo. Une édition de chaque source en est une petite fraction.

**La Bulgarie (`bg_bae`)** était déjà dans ce robot : les passages du 01/11 et du 10/11/2026
ont joint bnb.bg depuis les machines de GitHub et chargé l'édition du 09/10/2026 ; la BNB en
publie une du 13/11/2026 (lue le 18/11/2026 hors de GitHub, sur une copie jetable de la base). Un passage du
robot la prendra, avec une réserve : la porte de qualité (`scripts/refresh-diff.ts`) peut
refuser tout le commit pour une autre source, la Bulgarie comprise. Le passage du robot lancé
à la main le 18/11/2026 au soir l'a prise (édition du 13/11/2026). Un refus du pare-feu de
bnb.bg servi en 200 était traité comme un téléchargement manqué, en silence (sortie 0, aucune
alarme, la table reste). Depuis le même soir, il garde la table et la sortie 0, mais il écrit
`bg_bae=not_loaded`, et l'étape « Bulgarian BAE register not loaded » en fait un passage
rouge et une alerte après le commit, comme pour le registre tchèque. Le téléchargement a
aussi un délai de 60 secondes, qu'il n'avait pas.

## 18/11/2026 : les jours de clearing de SIC et d'euroSIC, et les jours de fermeture de T2 (cas 1, dans ce dépôt)

**Ce qui est publié.** La page `/clearing-calendar/2027` du site (trois langues) et son fichier
`frontend/data/clearing-calendar/2027.json` : des dates seulement (les jours de semaine sans jour
de clearing, par système), les adresses des sources et l'horodatage du fichier lu. Aucun texte de
SIX n'est recopié. Rien n'entre dans l'API.

**Les sources.**
- SIX Interbank Clearing, *Clearing Day Calendar* (CSV) :
  `https://api.six-group.com/api/epcd/clearingday/v1/calendar.csv`, services `PCR_P` (SIC) et
  `PER_P` (euroSIC), lu par `scripts/export-clearing-calendar.ts`
  (`npm run pages:export-calendar -- 2027`). La dernière cellule de l'en-tête porte un horodatage
  qui suit l'instant de la requête à quelques millisecondes près : le fichier est produit à la
  demande. La page l'affiche donc comme l'heure de LECTURE du fichier, pas comme une édition de
  SIX (qui dit, elle, « updated daily at around 4:30 pm »). Le fichier ne garde que les jours à venir : relancé
  après le 1er janvier de l'année demandée, le script refuse au lieu d'écrire une année trouée.
- T2 : la règle de la BCE (« What is T2? »,
  `https://www.ecb.europa.eu/paym/target/t2/html/index.en.html`, lue le 18/11/2026) : fermé le
  samedi et le dimanche et, pour le règlement en euros, le 1er janvier, le Vendredi saint, le lundi
  de Pâques, le 1er mai, les 25 et 26 décembre. Calculée depuis la date de Pâques.

**La deuxième lecture de chaque date** (`frontend/lib/clearing-calendar.test.ts`, lue le
18/11/2026) : le tableau *Schedule of clearing days 2027* de SIX (PDF anglais, créé le 28/09/2026,
`https://www.six-group.com/dam/download/banking-services/interbank-clearing/en/payment_services/sic/banking-holidays.pdf` ;
l'adresse allemande sert le même fichier anglais, la française porte d'autres années sous un titre
2027 et n'est pas utilisée) et la liste des « TARGET closing day » de la BCE
(`https://www.ecb.europa.eu/ecb/contacts/working-hours/html/index.en.html`).

**Les conditions, lues le 18/11/2026.**
- La page du calendrier, la spécification CSV V 1.0 et la spécification de l'API (YAML, HTML et
  PDF du zip) ne portent qu'un avertissement de responsabilité : « SIX assumes no responsibility
  for the completeness of the information provided in this document, nor for any damages from
  actions taken based on this information. SIX reserves the express right to change or delete
  this information at any time. » Aucune licence, aucune interdiction ; marquées « Sensitivity: C1
  Public ».
- Les conditions générales du site disent : « The entire content of the SIX website is protected
  by copyright law. Consequently, presentations, brochures, flyers, graphics, texts, designs,
  charts, etc., may not be reproduced or reused in any way or used for commercial purposes. »
  (`https://www.six-group.com/en/services/legal/terms-and-conditions/terms-of-use.html`). Ce
  n'est PAS le cas du BankMaster ci-dessous, dont le document d'accompagnement donne une
  permission expresse : ici, les documents qui accompagnent le calendrier sont muets. Le
  classement en cas 1 (dans ce dépôt) repose sur deux choses. La nature de ce qui est repris :
  des jours de fermeture sont des faits, pas une œuvre, et la clause des conditions générales est
  une clause de droit d'auteur qui énumère du contenu éditorial ; la page ne reprend ni texte ni
  graphique de SIX, et cite la source. Et le choix du propriétaire du 18/11/2026 (« Une page
  gratuite sur le site avec les jours fermés de 2027, source citée »). Une demande claire de SIX
  de retirer ces dates se traite sous 48 heures (règle du 06/11/2026).
- Le PDF *Schedule of clearing days 2027*, dont le tableau de dates sert de seconde lecture dans
  un test du dépôt, ne porte lui-même aucune condition ni licence, seulement la mention « Sensitivity: C1 Public » (relu le 18/11/2026) : seules
  les conditions générales du site s'y appliquent, avec la même lecture.
- BCE : « users of this website may make free use of the information obtained directly from it
  [...] the ECB must be cited as the source »
  (`https://www.ecb.europa.eu/services/disclaimer/html/index.en.html`).

**À relire avant 2028.** euroSIC s'arrête « effective 31 December 2027 » (SIX) : le fichier de
2028 n'aura plus `PER_P`, et le script, qui exige ce service, devra le laisser de côté.

## 18/11/2026 : le Danemark, les îles Féroé et le Groenland, par la liste IBAN d'e-nettet (cas 2, surcouche privée)

**La source.** e-nettet A/S, la société qui exploite l'infrastructure commune des banques
danoises, publie sur `https://www.iban-denmark.com/` (adresse vers laquelle
`https://www.e-nettet.dk/iban/` redirige ; titre « IBAN - E-nettet », Finance Denmark et e-nettet
comme contacts) la liste « IBAN Denmark, Greenland and Faroe Islands » : un fichier XLSX dont le
nom porte la date de l'édition (édition lue : 11.12.2025, nom de fichier
`IBAN-Denmark-Greenland-and-Faroe-Islands-11-12-2025-v2.0.xlsx`). La page dit que la liste
« is updated whenever there are changes » : une édition ancienne est celle en vigueur. Chaque
ligne donne une **plage** de numéros de registre (registreringsnummer, positions 5 à 8 de
l'IBAN des trois pays), le nom de la banque, le pays de l'IBAN (DK, FO ou GL), sa ville et son
BIC. Collectée en privé le 06/11/2026, relue le 18/11/2026.

**Les conditions.** La page et le fichier ne publient aucune condition de réutilisation (relu le
18/11/2026) : **cas 2** de la grille du 28/10/2026, avec sa précision du 06/11/2026. Servie
depuis le fichier privé du serveur, source citée, sans demande d'autorisation préalable ni
relance ; une demande claire de retrait ou d'arrêt d'usage de son propriétaire est traitée sous
48 heures (`RESTRICTED_WITHDRAWN=e-nettet.dk`, qui retire les trois membres ensemble). **Aucune
ligne dans ce dépôt** : les tests n'utilisent que des banques inventées.

**Ce qui est lu et servi** (`scripts/seed-national-dk.ts`, appelé par `scripts/seed-national.ts`
en chaîne privée, `SEED_FAMILY=restricted`) :

| Pays | Membre | Ce qui est servi |
|---|---|---|
| Danemark | `register_dk` | chaque code de chaque plage, avec le nom et la ville tels que la liste les écrit, et le BIC |
| Îles Féroé | `register_fo` | idem (lignes `FO`, dans la section danoise comme dans la section féroïenne) |
| Groenland | `register_gl` | idem (lignes `GL`) |

Le lien du fichier est relu sur la page à chaque passage (un seul lien `.xlsx` d'e-nettet.dk,
sinon échec) ; l'adresse relevée le 06/11 ne sert qu'en repli quand la page ne répond pas. Les
plages sont développées en codes de quatre chiffres dans `national_bank_codes`, la table des
autres registres partiels. Une ligne dont un code n'est pas un nombre de 0 à 9999, dont la plage
est inversée ou couvre plus de 1 000 codes, dont le pays n'est ni DK, ni FO, ni GL, ou qui n'a pas
de nom, est écartée et comptée. Un BIC est servi s'il a la forme ISO 9362 et le pays de la ligne
en lettres 5-6, sinon la ligne est gardée sans BIC. Un code donné deux fois à l'identique n'en
fait qu'un ; donné à deux titulaires différents, il est **ambigu, non servi**, et compté (un cas
dans l'édition lue, où l'une des deux lignes porte aussi le seul BIC mal formé du fichier).
Planchers à environ la moitié de l'édition lue (`RESTRICTED_FLOORS`).

**La date.** `as_of` est la date de l'édition, lue dans le nom du fichier et recoupée avec le
texte du lien, jamais le jour du téléchargement ; à défaut de date dans le nom, la date de
modification inscrite dans le classeur. Une date future est refusée.

**Ce que ça change dans les réponses.** Un code listé répond `verified`, `match: "register"`,
`authoritative: false`, l'établissement dans `institution` (nom et ville, aucune rue),
`bank_code_holder: "confirmed"`, et dans `bank_code_check.register` le crédit daté « Source:
e-nettet A/S, IBAN Denmark, Greenland and Faroe Islands (www.iban-denmark.com), edition
<date> » suivi de la réserve du registre partiel ; `bic.source` porte le même crédit,
`bic.basis: "national_register"`, `as_of` le mois de l'édition. `bic.authoritative` vaut `true`
alors que `bank_code_check.authoritative` vaut `false`, exprès (relecture de la PR 638, point 6) :
la liste imprime le BIC de chaque plage pour convertir un compte en IBAN, l'appariement est donc
le sien et non le nôtre (`curated_map` le dirait faussement), tandis que l'attribution des
numéros n'y est pas publiée. C'est la séparation de Saint-Marin, d'Israël, de la Mongolie et de
la Russie, avec une nuance à garder en tête : e-nettet est l'opérateur de l'infrastructure des
banques, pas une autorité de surveillance. **Partiel** : la liste sert à
traduire un IBAN en banque et en BIC, elle ne publie pas l'attribution des numéros de registre
(des établissements qui émettent des IBAN danois n'y figurent pas) : `NON_EXHAUSTIVE_REGISTERS`,
jamais `NATIONAL_REGISTERS`. Un code absent de la liste garde la réponse d'avant (la carte
composite), jamais `not_allocated`. **Là où la liste répond, elle gagne sur la carte composite,
BIC compris**, même quand sa ligne n'a pas de BIC (`bic: null` plutôt qu'une clé qui nommerait une
autre banque), comme les listes d'autorité estonienne et serbe : les clés DK, FO et GL de la
carte sont un assemblage à nous, pas une source officielle.

**Sans la surcouche** (membre absent, retiré, ou passage qui ne l'a pas encore construit), la
liste n'est ni lue ni nommée : ces trois pays répondent par la carte composite, comme avant pour
les clés qu'elle porte encore (les clés retirées le même jour répondent « absent de nos
données », paragraphe suivant), et la colonne `register` de l'audit de fichier ne nomme pas la
liste (`servedRegisterCoverage`, `src/lib/enrich.ts` ; `registerCoverage`, que lisent les textes
publics, garde le nom de la liste, que la production sert). Ils ne sont **pas** dans
`privateRegisterNotLoaded` (`src/lib/enrich.ts`), parce que la carte y répondait déjà ; les y
mettre ferait dire « registre non consulté » à chaque code qu'elle ne porte pas
(`src/lib/dk-enrich.test.ts` le tient). L'export des pages pays (`frontend/data/countries.json`)
ne porte plus de réponse calculée pour DK, FO et GL (`private_register: true`, comme AT, BE, SM,
IL, MN et RU) : la base publique n'y répond pas comme la production.

**Les clés DK et FO de la carte publique, 18/11/2026.** Confrontées à la liste, 14 des 17 clés `DK:`
de `src/db/bic_data.json`, ajoutées à la main le 08/04/2026 (`f954275d`) sans source nommée,
étaient **contredites par la liste de l'opérateur** : elles nommaient une autre banque que celle
de la liste, et l'API les servait `verified`. Elles sont retirées du fichier : sans la surcouche,
ces codes répondent « absent de nos données » (`not_in_register` /
`absent_from_reference_data`, `bic: null`), jamais un BIC faux. Les trois clés que la liste
confirme restent. **La clé `FO:9870`**, relue sur la liste le 18/11/2026 (édition du 11.12.2025,
relecture de la PR 638, point 1) : la liste donne à ce code la même banque, avec un autre BIC
que la clé. Retirée comme les clés danoises : la consigne était « contredite, retirée ;
confirmée, gardée ». À savoir pour un retour en arrière : le BIC de la clé (`SUSPFOT1`) est
celui que l'annuaire GLEIF associe à cette banque, et l'annuaire public ne connaît pas celui de
la liste. Les autres clés FO et GL sont confirmées par la liste ou absentes de celle-ci, et
restent. Rien ne reconstruit les clés retirées :
`scripts/build-bic-data.ts` ne lit aucune source danoise, et sa liste féroïenne écrite à la
main ne porte plus 9870.

**La chaîne privée** prend ces membres au passage mensuel suivant : le paquet `xlsx` est déjà
une dépendance, aucun outil système n'est requis (contrairement à `pdftotext` pour la
Mongolie), aucune variable. Le passage doit joindre `www.iban-denmark.com` et `www.e-nettet.dk`
(non vérifié depuis les machines de GitHub). Une source en panne au premier passage laisse les
trois membres absents, sans bloquer les autres (`mayBeAbsent`,
`scripts/restricted-carry-over.ts`). **Une condition nouvelle, pour toute la famille** : en mode
`SEED_FAMILY=restricted`, `scripts/seed-national.ts` refuse désormais une base `BIC_DB_PATH`
située dans un dépôt git (la même garde que les surcouches) ; `overlay seed` travaille sous le
dossier temporaire du système, ce qui passe, mais si le dépôt privé plaçait `TMPDIR` dans son
propre checkout, tout le passage BIC échouerait. La garde est tenue par
`scripts/restricted-seeders-offline.test.ts` (base dans un dépôt git jetable : refus avant toute
requête, rien de créé).

**Relecture de la PR 638, suites (18/11/2026).** Le chargeur lit les liens de la page en un
temps linéaire (une page piégée de la taille admise le tenait des secondes, puis bien plus) ;
il mesure l'archive XLSX avant que SheetJS ne la décompresse (40 Mo décompressés au plus,
200 parties) et ne construit pas les lignes au-delà de la borne de la feuille ; il ne se replie
sur l'adresse connue que si la page ne répond pas (refus HTTP, réseau, délai), jamais sur une
page plus grosse que son plafond. `GET /health` nomme `register_dk`, `register_fo` et
`register_gl` sous `restricted_overlays.bic.absent` tant que la surcouche servie ne les porte
pas (`src/lib/restricted-overlay-runtime.test.ts`).

## 29/10/2026 : la garantie de l'État des 24 banques cantonales, lue dans les lois (cas 1)

**Ce qui est servi.** Un bloc `state_guarantee` sur `GET /v1/ch/clearing/:iid` et
sur l'outil MCP `lookup_ch_clearing`, pour les 24 banques cantonales seulement :
`guaranteed` (la loi cantonale rend-elle le canton responsable des engagements de
la banque quand ses fonds propres ne suffisent pas), `canton`, `source` (la loi, son
numéro au recueil cantonal, l'article), `url` (le texte lu), `as_of` (le jour de la
lecture) et, pour la BEKB, la BCV et la BCGE, une `note`. Table :
`src/lib/ch-state-guarantee.ts`.

**La source et sa licence.** Les 24 lois cantonales, lues article par article le
29/10/2026 au recueil officiel de chaque canton (Vaud : la BLV, version en vigueur
depuis le 01/03/2025 ; Schwyz : le texte consolidé au 01/01/2015 que l'index SRSZ
du canton donne ce jour-là, ce que dit `source`). Les lois et autres actes officiels
ne sont pas protégés par le droit d'auteur (LDA art. 5) : cas 1, la table vit dans
ce dépôt.

**Ce que dit la table.** 21 garanties inscrites dans la loi ; aucune pour la BEKB
(art. 4 abrogé au 01/01/2006 ; art. T1-1 : depuis le 01/01/2013, seules les
obligations d'emprunt encore en cours à cette date, jusqu'à leur échéance, et à titre
subsidiaire les autres engagements qui existaient au 01/01/2006, jusqu'à leur
échéance ou la fin du délai de résiliation), pour la BCV (aucun article de garantie
dans la LBCV) et pour la BCGE (art. 4 abrogé au 01/01/2013, garantie transitoire
plafonnée jusqu'au 31/12/2016). Soleure et Appenzell Rhodes-Extérieures n'ont plus de
banque cantonale. Les exclusions de chaque loi (dettes subordonnées, capital de
participation, filiales) restent dans cette loi, sans catégorie à part : le plus
souvent dans l'article de la garantie ; à Fribourg (LBCF art. 5 al. 3) et à
Neuchâtel (LBCN art. 8 al. 3), dans un autre article, que `source` cite aussi. La
condition de défaut qu'ajoutent Obwald et Glaris n'en fait pas une catégorie à part.

**Rattachement par numéro, jamais par nom.** Clé : l'IID du siège dans le
BankMaster de SIX, confirmé par son BIC dans l'annuaire le 29/10/2026 ; une agence
ou un QR-IID prend l'entrée de son `headquarters_iid`. `ch-state-guarantee.test.ts`
tient la table contre `data/bic.sqlite` dans les deux sens : un rafraîchissement qui
déplace un IID rougit.

**Ce qui n'est pas servi.** Rien dans `validate_iban` ni dans `check_compliance`
(qui recopie `validate_iban`) : le bloc décrit l'établissement et n'entre dans aucun
score. Aucune note de solidité, aucun délai de paiement.

**Entretien.** Relire les 24 textes une fois par an ; réforme connue à suivre :
Bâle-Campagne (2026).

## 28/10/2026 : agir d'abord, corriger si on nous le demande

Décision de Claude-Alain du 28/10/2026 (« go pour B ») : la règle « permission
d'abord » des 24/09 et 29/09 ne vaut plus pour le **service** ; elle vaut toujours
pour le **dépôt public**. Quatre cas :

| Cas | Ce que c'est | Ce que fait l'API | Dans ce dépôt ? |
|---|---|---|---|
| 1. Libre | conditions qui permettent l'usage commercial (GLEIF, Bundesbank, SIX, BCE, UE, GAFI, Banca d'Italia…) | servi, source citée, sans rien demander | oui, avec sa mention |
| 2. Zone grise | « non commercial », « tous droits réservés », « accord écrit », propriétaire silencieux (NBP, EBA Clearing, ONU, SECO, TBB…) | servi depuis le fichier privé, source citée, **sans attendre de réponse ni écrire de lettre de permission par défaut** | **jamais** |
| 3. Le propriétaire a répondu | licence ou arrêt demandés | servi pendant la discussion ; un « arrêtez » écrit est suivi dans les 48 heures | **jamais** |
| 4. Copié chez un concurrent | compilations de sites qui vendent le même service (ibancalculator.com, iban.es, internationalmoneytransfers.org) | servi depuis le fichier privé, source citée | **jamais** |

Tout ce qui est ajouté ou rétabli au titre des cas 2 à 4 passe par la famille sous
conditions (`src/lib/restricted-family.ts`, fichier privé du serveur) : rien dans
ce dépôt, les paquets npm ou les exports du site. Chaque membre de la famille
porte son **origine** (`origin`) ; un propriétaire qui demande l'arrêt se retire
en quelques minutes par `RESTRICTED_WITHDRAWN=<origine ou membre>` sur le serveur
(Railway redémarre au changement de variable ; `GET /health` →
`restricted_overlays.<base>.withdrawn` le confirme, `withdrawn_unmatched` montre
une faute de frappe), puis le membre est retiré de la famille dans les 48 heures.
Pas d'extraction active sur le site d'un concurrent (IBAN inventés envoyés à son
validateur) sans l'accord explicite de Claude-Alain.

Ce qui est appliqué le même jour :

| Donnée | Membre(s) | Origine | Comment c'est servi |
|---|---|---|---|
| Liste suisse des sanctions (SECO), export complet lu par `scripts/seco-list.ts` | `seco` | `seco.admin.ch` | chaîne privée hebdomadaire ; nommée dans `matched_lists` et `meta.sources` ; le robot public ne la télécharge plus (`data/compliance.sqlite` n'en porte aucune ligne) |
| Registre public de la FINMA, lu par le flux d'OpenSwissData (décision du 06.11.2026) | `finma_register` | `finma.ch` | chaîne privée hebdomadaire (`scripts/seed-finma-register.ts`) ; `compliance.finma_register`, IBAN suisse seulement, source et date dans chaque réponse, jamais dans le score ; ni liste d'alerte, ni gestionnaires de fortune ; rapprochement par identifiants seulement |
| Clés turques de la TBB (`manual_tr` de schwifty) | `map_tr` | `tbb.org.tr` | clés de la carte, depuis la dernière roue schwifty, chaque mois |
| Clés AE (`manual_ae`), BA, GE, KZ, MD, EE, RS et le reste d'IT (`generated_*` ; `manual_*` pour BA, KZ, MD et RS depuis schwifty 2026.11) | `map_ae`, `map_ba`, `map_ge`, `map_kz`, `map_md`, `map_ee`, `map_rs`, `map_it` | `ibancalculator.com` (origine du 29/09 ; crédit à jour de la roue, section du 02/12/2026) | idem |
| Clés ES (`generated_es`) | `map_es` | `iban.es` | idem |
| Clés RO (`generated_ro`) | `map_ro` | `internationalmoneytransfers.org` (origine du 29/09 ; GLEIF depuis schwifty 2026.11) | idem |
| Registres EPC (SEPA, VoP) | `epc_sepa`, `epc_vop` (inchangés) | `europeanpaymentscouncil.eu` | chaque réponse lue dans ces registres porte « Source: European Payments Council » et le jour d'extraction (`sepa.register_source` / `register_as_of` de la validation, `reachability.source` / `as_of` et `vop.source` / `as_of` de la conformité) |

Les clés rétablies sont servies **en complément**, code par code (`supplement`) :
une clé du fichier public, ou reconstruite depuis une source officielle (IT depuis
la Banca d'Italia et GLEIF, RO depuis GLEIF), garde toujours la réponse ; en
Estonie et en Serbie, la liste de l'autorité (fichiers privés) gagne partout où
elle répond, même sans BIC. Chaque réponse tirée de ces clés nomme la compilation
et l'origine dans `bic.source` (« IBANforge curated bank-code map; mdomke/schwifty
<version> (MIT), compiled from <origine> ») et date la compilation dans `bic.as_of`.
La recherche par préfixe reste fermée dans les huit pays de
`UNLICENSED_MAP_COUNTRIES` ; sans clés chargées (surcouche absente, membre absent
ou retiré), ces pays répondent toujours « non consulté ». Les comptes de la roue
2026.10.1 diffèrent de ceux du 29/09 (la compilation a grandi) : la roue lue est
celle du mois, ses comptes sont ceux du passage.

## 28/10/2026 (suite) : Israël et Mongolie, registres partiels par la surcouche privée

Suite du point 7 de la règle (pays où l'API ne nommait aucune banque ; recherche du jour dans le
dossier interne du chantier). Deux sources officielles de la **case 2**, servies depuis la surcouche
privée comme Saint-Marin (`national_bank_codes`, registres **partiels** de `NON_EXHAUSTIVE_REGISTERS`) :
un code listé nomme son titulaire, une absence ne dit rien (jamais `not_allocated`). Relues chaque mois
par la chaîne privée (`scripts/seed-national.ts`, `SEED_FAMILY=restricted`). **Aucune ligne dans ce
dépôt** : les tests n'utilisent que des banques inventées.

| Pays | Membre | Origine | Source | Ce qui est servi |
|---|---|---|---|---|
| Israël (code = positions 5 à 7) | `register_il` | `boi.org.il` | Banque d'Israël sur data.gov.il : « List of banking corporations in Israel » (jeu 375) et, pour les codes qu'elle ne porte pas, « Bank branches » (agences ouvertes), lus par l'API du portail (`scripts/seed-national-il.ts`) | le nom ; le BIC publié, mis en majuscules, seulement s'il est israélien (lettres 5-6 = `IL` : le BIC britannique d'une succursale est écarté) ; aucun BIC pour un code venu de la liste des agences |
| Mongolie (code = positions 5 à 8) | `register_mn` | `mongolbank.mn` | Mongolbank, registre unifié des participants au système de paiement, PDF lié depuis `mongolbank.mn/mn/p/1306`, lu par `pdftotext -layout` (`scripts/seed-national-mn.ts`) | le nom en cyrillique, tel que publié ; le BIC de la **seule colonne SWIFT**, rangé par sa position sous l'en-tête (les colonnes RTGS et ACH+ sont des identifiants nationaux : un participant sans SWIFT a `bic: null`) ; banques en liquidation (ЭХА) écartées |

**Conditions lues.** Israël : licence « אחר (פתוח) » (« autre (ouvert) ») sans texte sur data.gov.il ;
les conditions du site de la Banque d'Israël réservent la reproduction à son accord écrit. Mongolie :
aucune condition publiée, un « Copyright » seul. D'où la case 2 : servi, source citée, retiré dans les
48 heures sur demande (`RESTRICTED_WITHDRAWN=boi.org.il` ou `mongolbank.mn`).

**Le crédit.** `bank_code_check.register` et `bic.source` portent « Source: Bank of Israel, <jeu>
(data.gov.il), dataset updated <date> » (la date de mise à jour du jeu, que les conditions historiques
du portail demandaient de citer avec son nom) et « Source: Bank of Mongolia (Mongolbank), unified
register of payment system participants (read by IBANforge on <date>) » (la Mongolbank ne date pas son
PDF : c'est le jour de lecture, dit comme tel) ; `register` ajoute la réserve du registre partiel.
Le BIC est celui de l'autorité : `bic.basis: "national_register"` (`PARTIAL_REGISTERS_PAIRING_THE_BIC`).

**Sans la surcouche** (membre absent ou retiré), un code de ces deux pays absent de la carte composite
répond `unavailable` / `national_register_unavailable`, comme Saint-Marin. La clé publique `IL:020` de la
carte reste en place ; là où il répond, le registre passe devant elle.

**La chaîne privée** lit la Mongolie avec `pdftotext` (poppler) : le passage mensuel du dépôt privé doit
l'avoir. Un échec de lecture laisse le membre absent ou repris (`scripts/restricted-carry-over.ts`), sans
bloquer les autres.

**Non intégré, exprès.** La Russie (répertoire BIK de la Banque de Russie, conditions de la case 1) :
l'intégrer touchait aux sanctions, décision de Claude-Alain, prise le soir même (section suivante).
Oman, Libye, Somalie, Mauritanie, Djibouti, Soudan, Timor oriental, Burundi : aucune table officielle
code → banque trouvée le 28/10/2026.

## 28/10/2026 (soir) : la Russie, « nommer seulement »

Décision de Claude-Alain : pour un IBAN russe, l'API **nomme** l'établissement d'après le répertoire
officiel des BIK de la Banque de Russie, et la conformité dit s'il figure sur une liste de sanctions
déjà en base. Rien d'autre (ni adresse, ni comptes).

| Membre | Table | Origine | Ce qui est servi |
|---|---|---|---|
| `register_ru` | `national_bank_codes` (`RU`) | `cbr.ru` | le BIK (positions 5 à 13 de l'IBAN), le nom en cyrillique tel que publié, le BIC SWIFT que le répertoire marque par défaut (`DefaultSWBIC="1"`), seulement s'il est russe ; établissements de crédit (`PtType` 20) et succursales (30), actifs (`PSAC`) et sans restriction de participation (`RstrList`) ; une succursale dont le siège (`PrntBIC`) n'est pas servi est écartée |
| `register_ru_licences` | `ru_bik_licences` | `cbr.ru` | pour chaque BIK servi, le numéro de licence de son établissement (`RegN` sans le numéro de succursale : « 963/10 » → « 963 ») : lu par la conformité seule |

**Source.** Message ED807 (« Справочник БИК ») quotidien, archive ZIP derrière
`https://www.cbr.ru/s/newbik` (un seul fichier `AAAAMMJJ_ED807_full.xml`, en windows-1251), lu par
`scripts/seed-national-ru.ts` dans la chaîne privée (`scripts/seed-national.ts`,
`SEED_FAMILY=restricted`). Seule cette adresse répond à un client sans navigateur ; les pages de
cbr.ru sont derrière un mur anti-robot.

**Conditions lues.** `https://www.cbr.ru/about/` : reproduction « sans aucune restriction », à la seule
condition d'un lien vers la source ; `https://cbr.ru/user_agreement/` §3.2 : la citation renvoie au
site. **Case 1.** Le répertoire passe tout de même par la surcouche privée, par prudence pour un pays
sous sanctions : retrait en minutes par `RESTRICTED_WITHDRAWN=cbr.ru`, jamais dans ce dépôt, un paquet
ou un export.

**Le crédit.** `bank_code_check.register` et `bic.source` portent « Source: Bank of Russia, BIC
directory of the Bank of Russia payment system (ED807), https://www.cbr.ru, business day <date> »
(`BusinessDay` du fichier) ; `register` ajoute la réserve du registre partiel. Le BIC est celui de
l'autorité (`bic.basis: "national_register"`), jamais celui du siège prêté à une succursale.

**Partiel.** La Banque de Russie attribue tous les BIK, mais seuls ses établissements de crédit et
succursales sont servis : un BIK absent garde la réponse d'avant, jamais `not_allocated`. Sans la
surcouche, un IBAN russe répond `unavailable` / `national_register_unavailable`.

**Les sanctions (`src/lib/compliance.ts`, `bankKeys` ; `src/lib/ru-institution.ts`).** En Russie,
l'axe banque ne compare plus un BIC8 exact. Deux écarts mesurés le 28/10/2026 entre le répertoire et
les listes en base : les listes portent souvent un autre BIC de la même banque que celui qu'elle
emploie (Sovcombank : `SOMRRUM1` sur la liste de l'OFAC, `SOMRRUMM` au répertoire ; les succursales
de VTB ont des BIC `VTBRRUM2…`, la liste nomme `VTBRRUMM`), et la plupart des succursales n'ont pas de
BIC SWIFT à elles. D'où la règle russe :

- le BIC SWIFT par défaut de chaque ligne de l'**établissement**, c'est-à-dire de toutes les lignes de
  sa licence (le siège, éventuellement sur plusieurs lignes comme Sovcombank, et toutes ses
  succursales : une seule personne morale), passe aux listes, pas seulement celui de la ligne ; les
  BIC secondaires du répertoire ne sont ni servis ni comparés ;
- chacun est comparé sur ses **six premiers caractères** (code de l'institution et pays). Le chargeur
  refuse un répertoire où deux licences serviraient un même préfixe : la règle ne vaudrait plus, et
  le passage reprend la surcouche précédente ;
- la même règle vaut pour `GET /v1/bic/:code` et la conformité par BIC, selon le pays du BIC ; un BIC
  russe y est comparé sur ses six premiers caractères même sans la surcouche ;
- un établissement sans aucun BIC SWIFT n'est pas contrôlé, et le dit : `bank_screened: false`,
  `institution_listed: null`, `checks.institution_sanctions: "unknown"`, jamais « non listé ». Le pays
  reste sanctionné et le niveau reste `critical` ; de même quand le registre est servi sans la table
  des licences (l'établissement ne se lit pas en entier) ;
- limite qui demeure : une banque qu'une liste désigne **sans** BIC (la table `sanctioned_entities` ne
  garde que les entrées qui en portent un), ou sous un BIC d'un autre préfixe (un BIC secondaire, par
  exemple), n'est pas reconnue et répond « non listée ». Le contrôle reste celui des listes déjà en base, par BIC, comme partout.

Le chemin BIC (`GET /v1/bic/:code`, conformité par BIC) lit le répertoire pour étendre le contrôle à
l'établissement, sans rien en reproduire dans la réponse : il ne porte donc pas le crédit, que portent
les réponses qui nomment la banque.

Ailleurs qu'en Russie, la règle d'avant ne change pas (BIC8 exact).

Contrôle exhaustif du 28/10/2026, sur une copie locale (listes publiques de la base : OFAC et UE) :
663 établissements servis, tous nommés avec leur BIC tel que publié ; 251 marqués sanctionnés, 255
contrôlés sans correspondance, 157 sans BIC SWIFT dans leur licence donc non contrôlés ; aucun écart
avec un calcul indépendant fait sur le fichier source.

## 29/10/2026 : le NPA et la localité, au répertoire officiel de swisstopo (cas 1, dans ce dépôt)

Décision de Claude-Alain du 29/10/2026, 15 h 06 (« localites = Oui » sur la page du
chantier rentabilité) : contrôler le NPA et la localité des adresses suisses et
liechtensteinoises au répertoire officiel, en avertissement, jamais en refus.

| | |
|---|---|
| Jeu | Répertoire officiel des localités avec NPA et périmètre (Amtliches Ortschaftenverzeichnis), Office fédéral de topographie swisstopo, ordonnance sur les noms géographiques, art. 24 ; saisi par les services cantonaux du cadastre avec la Poste (fiche geocat `972cd117-f1ed-4818-be14-233d89ab9fdf`) |
| Où on le lit | élément STAC `ortschaftenverzeichnis_plz` de la collection `ch.swisstopo-vd.ortschaftenverzeichnis_plz` (data.geo.admin.ch), fichier `ortschaftenverzeichnis_plz_4326.csv.zip` |
| Version servie | celle que porte `data/ch-localities.json` (`version`, date de l'élément STAC, et `fetched_on`, jour de lecture). Première lecture : version du 01/10/2026, lue le 29/10/2026 : 5 716 lignes, 3 190 NPA, dont 13 au Liechtenstein (canton vide) |
| Conditions, lues le 29/10/2026 | https://www.swisstopo.admin.ch/en/terms-of-use-free-geodata-and-geoservices : « The free geodata and geoservices of swisstopo may be used, distributed and made accessible. Furthermore, they may be enriched and processed and also used commercially. A reference to the source is mandatory. » Mentions admises, entre autres : « Federal Office of Topography swisstopo » et « ©swisstopo ». La fiche STAC dit `license: proprietary` et renvoie à cette page |
| Cas | 1 : dans ce dépôt (`data/ch-localities.json`), avec la mention |
| Ce qui est gardé | NPA, chiffre additionnel, localité, commune, canton, langue ; ni coordonnées, ni part d'adresses, ni numéro de commune |
| Ce qui est servi | le bloc `postcode_locality` de `POST /v1/address/check` et `check_postal_address`, le même dans `sps_check` de la QR-facture (avec un avertissement quand le couple n'est pas répertorié), un avertissement dans l'audit de fichier ; chaque réponse porte la source, sa version et « ©swisstopo » |
| Rafraîchissement | `npm run db:seed-ch-localities` (mensuel chez swisstopo), lancé par le robot mensuel `refresh-bic.yml` depuis le 18/11/2026 ; une source en panne laisse le fichier et lève l'alarme « Swiss localities not loaded » |

Ce que le répertoire ne dit pas : il décrit le territoire, chaque NPA avec son
périmètre. Les NPA de cases postales et d'entreprises (1211 Genève, 3003 Bern,
2501 Biel, 8010 Zürich, mesurés absents le 29/10/2026) n'y sont pas, ni un NPA
suisse employé hors du territoire (8238 Büsingen, 6911 Campione). Quand la
localité écrite figure sous un autre NPA de la même zone postale, la réponse est
`not_verifiable`, sans avertissement ; un NPA absent n'est jamais dit inexistant.

Exonymes des grandes villes (« Genf », « Berne ») : libellés allemand, français,
italien et anglais de Wikidata (CC0), lus le 29/10/2026 par numéro de commune de
l'OFS, écrits dans `src/lib/ch-localities.ts` (`CH_TOWN_EXONYMS`). Ils servent
seulement à ne pas signaler une adresse juste et ne sont jamais servis.

## 25/09/2026 : la famille sous conditions a quitté le dépôt public

Ce qui peut être servi mais pas redistribué (décision de Claude-Alain du
24/09/2026, liste unique dans `src/lib/restricted-family.ts`) n'est plus dans
aucun fichier de ce dépôt, hors historique git :

| Retiré | D'où | Servi par l'API ? |
|---|---|---|
| lignes `eba_step2`, `nbp`, `oenb` de `bic_entries` ; registres AT, BE, SM de `national_bank_codes` ; `pra_banks` | `data/bic.sqlite` | oui, depuis le dépôt privé (surcouche) |
| liste `UN` de `sanctioned_entities` ; `sepa_participants` ; `vop_participants` | `data/compliance.sqlite` | oui, depuis le dépôt privé (surcouche) |
| clés AT, BE, LU, PL, FI (5 454 clés) | `src/db/bic_data.json` | AT, BE : par les registres de la surcouche ; **PL, FI, LU : par la surcouche** (membres `map_pl`, `map_fi`, `map_lu`, table `curated_bank_codes`, reconstruits chaque mois depuis la publication PyPI de schwifty) ; LU aussi par le registre de l'ABBL (fichier privé) |
| liste transcrite de Finance Finland | `src/lib/fi-register.ts` (lit désormais la base servie) | oui, par la surcouche (membre `register_fi`, liste statique recopiée d'une surcouche à l'autre) |
| exports AT, BE, SM ; blocs EPC des autres exports et des exemples | `frontend/data/`, fixtures MCP et SDK, documentation | les pages `/at`, `/be`, `/sm` lisent l'API à la demande |
| entrées GB (FCA) | `scripts/data/eu-emi-register-2026-05-22.json` | non |

Les robots publics tournent sans `SEED_FAMILY` (mode public ; la variable n'accepte
que `restricted`, toute autre valeur est refusée) : ils ne téléchargent plus aucun
membre et écrivent des bases sans la famille ;
`src/lib/public-base-family-free.test.ts` échoue si une ligne revient. Les bases
suivies se reconstruisent sans téléchargement par `npm run overlay -- strip`.
Sans surcouche, chaque réponse qui dépend de la famille dit « non consulté »
(`national_register_unavailable`, `screened: false`, drapeaux `*_unavailable`),
jamais « non ». Dans les tableaux ci-dessous, les lignes de ces sources
décrivent désormais ce que sert l'API, pas le contenu du dépôt ; leurs comptes
datent d'avant le retrait.

## 29/09/2026 : les correspondances banque → BIC sans droit ont quitté la carte ET le service

Décision de Claude-Alain du 29/09/2026 (point 4), sur l'inventaire des licences
de la carte composite : les clés que l'import schwifty du 08/04/2026 avait
tirées de sites commerciaux, ou d'éditeurs qui réservent l'usage commercial,
quittent `src/db/bic_data.json` **et** ne sont plus servies. Contrairement au
retrait du 25/09, aucune surcouche privée ne les ramenait : l'usage par l'API
n'était pas plus autorisé que la redistribution. **Depuis le 28/10/2026, elles
sont de nouveau servies, depuis la surcouche privée seulement** (section
ci-dessus) ; la colonne « Ce que répond l'API » décrit la période du 29/09 au
28/10, et ce que répond l'API sans surcouche.

| Pays | Clés retirées | Origine réelle (fichier schwifty) | Pourquoi | Remplacement | Ce que répond l'API |
|---|---:|---|---|---|---|
| AE | 56 | ibancalculator.com (`manual_ae`) | site commercial, données aspirées en lui envoyant des IBAN inventés, aucune licence | aucun | `bic: null`, `unavailable` / `no_reference_data_for_country` |
| BA | 25 | ibancalculator.com (`generated_ba`) | idem | aucun | idem |
| EE | 16 | ibancalculator.com (`generated_ee`) | idem | **aucune clé reprise** ; revenue le 08/10/2026 par les pages de la Finantsinspektsioon, voir la section de ce jour | idem pour un code que la liste de l'autorité ne porte pas, et partout où le fichier privé n'est pas branché ; un code listé répond `verified` là où il l'est |
| GE | 20 | ibancalculator.com (`generated_ge`) | idem | aucun | idem, y compris par la recherche par préfixe |
| KZ | 49 | ibancalculator.com (`generated_kz`) | idem | aucun | idem |
| MD | 9 | ibancalculator.com (`generated_md`) | idem | aucun | idem, y compris par la recherche par préfixe |
| RS | 26 | ibancalculator.com (`generated_rs`) | idem | **aucune clé reprise** ; revenue le 10/10/2026 par la liste PDF de la Banque nationale de Serbie, voir la section de ce jour | idem pour un code que la liste ne porte pas, et partout où le fichier privé n'est pas branché ; une banque listée répond `verified` là où il l'est |
| TR | 48 | Türkiye Bankalar Birliği (`manual_tr`) | usage commercial soumis à l'accord écrit de la TBB (clause écrite) | aucun | idem |
| IT | 219 | codes et BIC de ibancalculator.com (`generated_it`) | site commercial, codes et BIC aspirés de sa page des codes banque (`blz.html`), aucune licence | **175 reconstruites** : code ABI → LEI (Banca d'Italia, CC BY 4.0) → BIC (GLEIF, table BIC↔LEI de SWIFT) ; 120 au même BIC, 55 à un BIC différent (souvent le BIC propre de la banque locale au lieu de celui de son organe central) | code reconstruit : le BIC reconstruit ; sinon (sans LEI, LEI sans BIC, plusieurs BIC sans siège unique, code hors registre) : pas de BIC, verdict du registre inchangé, ou `absent_from_reference_data` hors registre (Poste Italiane 07601) |
| ES | 242 | iban.es (`generated_es`), lié à IBAN.com | site commercial, conditions d'IBAN.com contre la compilation d'annuaires | aucun (les 145 clés venues des fichiers nationaux par sigalor, et 4 ajouts manuels, restent) | `bic: null`, `not_in_register` / `absent_from_reference_data`, comme tout code absent de la carte |
| RO | 46 | internationalmoneytransfers.org (`generated_ro`) | « Reproduction is prohibited » (clause écrite) | **23 reconstruites depuis GLEIF seul**, toutes au même BIC : le code roumain est `BIC[:4]`, un seul BIC8 roumain de GLEIF y répond. La copie SwiftCodes (groupe B, droits non établis) n'est jamais lue pour reconstruire | code reconstruit : même réponse ; sinon la recherche par préfixe de l'annuaire répond comme pour tout code roumain absent de la carte, en nommant sa source (SwiftCodes pour 12 codes au même BIC8, 2 préfixes ambigus avec `candidates`), ou `absent_from_reference_data` (9) |

La règle de reconstruction ne regarde jamais l'ancienne valeur : une dérivation
ambiguë ou vide retire la clé, même quand l'un des candidats était l'ancien BIC.
Elle est écrite et testée dans `scripts/derive-map-keys.ts` ; la garde des huit
pays retirés en entier est `UNLICENSED_MAP_COUNTRIES` (`src/lib/bic-lookup.ts`,
test `src/lib/unlicensed-map.test.ts`). Mesure avant/après, code par code, par
`scripts/audit/curated-map-replay.ts` : aucune réponse des 55 autres pays de la
carte ne change ; en Slovénie, Lituanie, Hongrie et Croatie, seul `bic.source`
change, pour porter la mention due (ci-dessous). Attributions et citations : `NOTICE` (groupe A pour la Banca
d'Italia et GLEIF, groupe C pour les sources retirées).

Hors de ce retrait, et inchangé : les pays dont l'inventaire n'a trouvé aucune
condition publiée (NO, SE, LV, et les listes manuelles de schwifty sans source
nommée : FR, PT, IT, IE, BG, GB, CR, GR, ME, CY, AD, ES, IS, IL, MC) restent dans
la carte (depuis le 28/10/2026, sans lettre de permission par défaut : une
réponse qui arrive est suivie) ;
l'Italie garde donc aussi ses 69 clés manuelles d'origine inconnue. SI, LT, HU
et HR, dont les éditeurs autorisent la reproduction avec mention, entrent au
groupe A de `NOTICE`, et chaque réponse tirée de leurs clés porte cette mention
dans `bic.source` (« Vir: Banka Slovenije » avec la phrase de gratuité que
demande Banka Slovenije, « Source: Lietuvos bankas », « Forrás: Magyar Nemzeti
Bank », « Izvor: HNB »). Depuis le 01/10/2026, les 36 clés suédoises aussi : la
liste de Bankinfrastruktur i Sverige AB est publique (réponse écrite de Finance
Sweden du 30/09/2026), sous son avertissement, que porte chaque réponse.

## 07/10/2026 : 31 des 44 codes italiens restés sans BIC retrouvent le leur, depuis des sources ouvertes

La reconstruction du 29/09 avait laissé 44 codes italiens sans BIC (38 du
registre, 6 hors registre, dont Poste Italiane 07601). Chacun a été repris
code par code, uniquement sur des sources ouvertes, par
`scripts/derive-map-keys.ts --add`, qui garde la règle du 29/09 (l'ancien BIC
n'est jamais lu, une dérivation ambiguë ne donne rien) et ajoute deux étapes :

1. **Succursale d'une banque étrangère** (23 codes). La Banca d'Italia ne publie
   pas de LEI pour la succursale, ou publie un LEI de succursale auquel GLEIF
   n'associe aucun BIC : une succursale n'a pas de personnalité juridique, son
   BIC italien appartient au LEI du siège. La liste quotidienne des IFM de la
   BCE (édition du 06/10/2026) nomme la succursale italienne et le LEI de son
   siège (`HEAD_LEI`) ; la ligne BCE est retrouvée par le LEI publié par la
   Banca d'Italia, ou à défaut par le nom exact ET la ville, uniques des deux
   côtés. Puis le BIC italien unique que GLEIF associe à ce LEI. Aucune valeur
   de la BCE n'est servie avec ces clés : la liste ne sert qu'à choisir.
2. **Le site de la banque elle-même** (8 codes), en dernier : le BIC écrit sur
   le domaine de la banque ou de son groupe, jamais un annuaire de codes IBAN
   ou BIC. Il ne peut que départager les BIC de siège que GLEIF associe déjà à
   la banque (03048, 03104) ; un site qui en nomme un autre est un conflit et
   ne donne rien. Pour un code hors registre (Poste Italiane), une phrase de la
   banque doit porter le code lui-même. Adresse, date et phrase citée :
   `scripts/data/it-bank-site-bics.json` ; le script refuse une phrase qui
   n'épelle pas le BIC.

Restent sans BIC, comme voulu (`not_in_register` / `absent_from_reference_data`
hors registre, verdict du registre inchangé sinon) : 8 codes du registre sans
BIC dans aucune source ouverte (03179, 03269, 03296, 03386, 03407, 03593,
10312, 36944), et 5 codes hors des registres d'IBAN (23004, 23018, 23019 et
31011 figurent chez la Banca d'Italia, mais dans des registres que le
chargeur italien ne lit pas parce qu'ils ne sont pas ceux des émetteurs d'IBAN :
sociétés de gestion, intermédiaires financiers ; 36087 n'y figure nulle part). Mesure code par code (`scripts/audit/curated-map-replay.ts`) :
31 codes italiens gagnent un BIC, aucun autre code italien et aucun des 63
autres pays ne change de réponse.

## 08/10/2026 : l'Estonie et le Monténégro, par leurs sources officielles (fichiers privés)

Deux registres **partiels**, servis depuis deux fichiers PRIVÉS, sur le modèle de la Grèce :
`EE_REGISTER_PATH` et `ME_REGISTER_PATH` désignent les fichiers, que lisent `src/lib/ee-register.ts` et
`src/lib/me-register.ts` (relus sans redémarrage, comme `GR_REGISTER_PATH`). Ils sont écrits par
`scripts/seed-ee-register.ts` et `scripts/seed-me-register.ts`, branchés dans `enrich.ts`
(`decideBankCode` et `resolveBank`). **Aucune ligne des tables n'est dans ce dépôt** : ni `data/bic.sqlite`, ni
la carte composite, ni un fichier de `src/db/`. Sans la variable, le pays répond comme avant.

### Les permissions

Les lettres de septembre demandaient de réutiliser ces codes « in our API responses, one entry per
request ». Les deux réponses disent oui à cet usage ; la publication des tables complètes dans le dépôt
public n'a pas été demandée (décision de la session principale, 08/10/2026).

- **Estonie.** Permission reçue le 05/10/2026 de la Finantsinspektsioon : ses informations publiques
  « may be used … including in connection with the provision of commercial services », sans autre
  permission. Source à citer : Finantsinspektsioon.
- **Monténégro.** Permission reçue le 07/10/2026 de la Banque centrale du Monténégro : usage commercial
  autorisé avec la source « Central Bank of Montenegro » ; la mise à jour des données est de notre
  responsabilité.

### Où sont les fichiers, et comment les mettre en ligne

- **Dans la copie de travail de ce chantier** (dossier ignoré par git, vérifié avec `git check-ignore`) :
  `docs/internal/registres-ee-me-2026-10-08/ee-register.json` et `me-register.json`, en mode 600. Les
  chargeurs y écrivent par défaut ; ils refusent un chemin que git suivrait dans un dépôt.
- **En production** (étape de la session principale, comme pour `GR_REGISTER_PATH`) : poser les deux
  fichiers sur le volume de l'API (par exemple sous `/app/data/`, hors du dépôt), puis les variables
  `EE_REGISTER_PATH` et `ME_REGISTER_PATH` avec leurs chemins absolus. Depuis le 23/12/2026, le remplacement passe par `PUT /v1/admin/private-registers/<pays>`
  (`docs/consignes/surcouche.md`) : l'API relit le fichier sans redémarrage. Prouver ensuite une réponse en ligne
  (`EE382200221020145685` doit nommer Swedbank AS). Retirer une variable éteint le pays.
- **Relire à la main** : `npx tsx scripts/seed-ee-register.ts` et `npx tsx scripts/seed-me-register.ts`
  réécrivent le fichier ; avec `--check`, ils comparent sans écrire (sortie 1 si la page a changé, avec les
  différences). Une page qui change de forme fait échouer le script ; la disparition d'un code demande
  `--accept-loss` après lecture. La banque centrale a écrit que la mise à jour du Monténégro nous revient :
  aucun workflow ne relit ces pages, un contrôle `--check` périodique reste à brancher.

### Ce qui a été lu, le 08/10/2026

| Source | Adresse | Lu |
|---|---|---|
| Finantsinspektsioon, établissements de crédit et succursales étrangères | `fi.ee/en/banking-and-credit/applying-activity-licences/identity-codes-international-account-numbers-credit-institutions` | 10 codes ; « Page last edited on 25/08/2025 » |
| Finantsinspektsioon, établissements de paiement et de monnaie électronique | `fi.ee/en/payment-and-e-money-services/applying-operating-licence-payment-services/identity-codes-international-account-numbers-payment-institutions-and-e-money-institutions` | 9 codes ; « Page last edited on 09/09/2026 » |
| Eesti Pangaliit, liste des codes de banque (BIC seulement) | `pangaliit.ee/settlements-and-standards/bank-codes` | 13 BIC joints |
| Banque centrale du Monténégro, RTGS, « Banking identification codes in the RTGS system » | `cbcg.me/en/core-functions/payment-system/payment-systems/rtgs-system` | 12 banques, aucune date sur la page |

Les tests ne gardent que de petites citations de ces pages (`scripts/fixtures/registers/`, quelques lignes
chacune, sans script ni clé du site) et un fichier privé d'essai de quelques lignes aux dates inventées
(`src/test-support/ee-me-fixtures.ts`).

### Partiels, et pourquoi aucun des deux n'entre dans `NATIONAL_REGISTERS`

- **Estonie.** Eesti Pangaliit liste trois codes que les pages de l'autorité ne portent pas le
  08/10/2026 : 00 (AS TBB pank), 83 (Svenska Handelsbanken AB Eesti filiaal) et 99 (AS Pocopay). Ils
  ne sont **pas importés** (les codes viennent de l'autorité seule) et ne sont jamais refusés. La page
  des établissements de crédit n'a pas été modifiée depuis août 2025. Un code présent nomme son
  titulaire ; un code absent garde la réponse d'avant (`unavailable` /
  `no_reference_data_for_country`, `bic: null`), jamais `not_allocated`.
- **Monténégro.** Le tableau liste des banques, pas l'attribution de l'espace des codes. Le tableau
  voisin des « participants » du RTGS (23 lignes, sans BIC : le Trésor 830 et 832, les douanes 805,
  l'administration fiscale 820, le ministère de l'Intérieur 825 et 840, le compte de liquidité 831,
  le dépositaire central 929, le fonds de garantie des dépôts 931, deux banques en faillite 714 et 715)
  **n'est pas lu**. Un code absent garde la réponse de la carte composite.

Ni l'un ni l'autre n'est dans `NON_EXHAUSTIVE_REGISTERS` : ils n'existent que là où le fichier est
branché, comme le Luxembourg et la Grèce (`registerCoverage()` ne les connaît pas ; `registerCountries()`
les ajoute quand la variable est posée).

### Le BIC

- **Monténégro :** la banque centrale publie le BIC à côté du code ; l'appariement est le sien
  (`bic.basis: "national_register"`, `bic.authoritative: true`) et passe devant une clé de la carte
  composite. La carte donnait au code 535 (Prva banka Crne Gore) le BIC `NIKBMEP2XXX` ; la réponse sert
  maintenant `PRVAMEPG`. Les onze autres BIC concordaient déjà. Les douze BIC sont dans l'annuaire.
- **Estonie :** les pages de l'autorité ne publient pas de BIC. Il vient de la liste d'Eesti Pangaliit,
  **joint par le code, à nom identique** des deux côtés ; l'appariement est le nôtre
  (`bic.basis: "curated_map"`, `authoritative: false`) et `bic.source` nomme Pangaliit. Six codes
  n'ont aucun BIC (15, 62, 55, 21, 01, 72) : `bic: null`. Cinq d'entre eux ont, dans notre annuaire GLEIF,
  un BIC au même nom légal ; **il n'est pas utilisé**, parce qu'un nom qui concorde n'est pas un
  appariement publié (le code 72, Unifiedpost Payments Eesti, n'a aucun BIC estonien de l'annuaire
  à son nom). Les ajouter reste une décision de la session principale.
- **Pangaliit n'a pas de conditions publiées sur cette page**, et aucune permission n'est consignée :
  NOTICE, groupe B. Elle renvoie elle-même à la Finantsinspektsioon comme source officielle des codes.

### Les dates

Estonie : chaque page porte sa date de dernière modification, gardée séparément (25/08/2025 et
09/09/2026) avec le jour de lecture ; le crédit dit « page last edited » et « read by IBANforge on »,
jamais « published ». Monténégro : la page ne date rien ; le crédit dit « no publication date stated;
read by IBANforge on ». Dans les deux cas `as_of` porte le mois de lecture.

### Ce que ça change dans les réponses, là où les fichiers sont branchés

Estonie, IBAN `EE38 2200 2210 2014 5685` (code 22) : `unavailable` / `no_reference_data_for_country`,
`bic: null` → `verified`, `match: "register"`, `authoritative: false`, titulaire Swedbank AS, BIC
`HABAEE2X`. Monténégro, IBAN d'exemple officiel `ME25 5050 0001 2345 6789 51` (code 505) : inchangé
(505 n'est pas dans le tableau de la banque centrale). `UNLICENSED_MAP_COUNTRIES` garde l'Estonie : les
clés de la carte restent retirées, et un code que la liste ne porte pas répond comme avant. Là où le
fichier estonien est branché, `uncoveredCountries()` (`positioning.ts`) sort l'Estonie de la phrase des
pays « sans données » et du décompte « in all but N » (7 au lieu de 8) du `/llms.txt` de l'API et de
l'OpenAPI ; les copies statiques (README, `llms.txt`, `llms-full.txt`) gardent la phrase sans fichier,
que `positioning.test.ts` leur impose, comme pour le Luxembourg et la Grèce.

Textes du site mis à jour le même jour, sans réécriture large, dans les trois langues : la FAQ et le
tableau comparatif de `frontend/messages/{en,fr,de}.json` (l'Estonie sort des pays sans données, l'Estonie
et le Monténégro entrent dans les listes partielles), `frontend/content/*/docs/iban-validate.mdx` (le
Monténégro rejoint Saint-Marin parmi les BIC `national_register`), `frontend/content/*/docs/data-sources.mdx`
(l'exception estonienne), la phrase de `src/mcp/server.ts` sur Saint-Marin, et `frontend/data/countries.json`
régénéré par `npm run pages:export-countries` (les deux pays y sont des registres privés, sans réponse
exportée, comme le Luxembourg ; l'export a aussi mis à jour `generated_at` et le mois de la réponse
italienne).

## 10/10/2026 : la Serbie, par la liste PDF de la Banque nationale de Serbie (fichier privé)

Même modèle que l'Estonie et le Monténégro (section du 08/10/2026), décision de Claude-Alain du
10/10/2026. Un registre **partiel** servi depuis un fichier PRIVÉ désigné par `RS_REGISTER_PATH`
(`src/lib/rs-register.ts`, relu sans redémarrage), écrit par `scripts/seed-rs-register.ts`, branché dans
`enrich.ts` (`decideBankCode` et `resolveBank`). **Aucune ligne de la table n'est dans ce dépôt.** Sans la
variable, la Serbie répond comme avant.

### La permission (reçue le 09/10/2026)

De la Banque nationale de Serbie (service des systèmes de paiement), texte utile : « you have permision to
use the data you've requested and only for the purpose you've requested, which is reuse of the PDF list of
the banks participating in Serbia's RTGS and Clearing payment systems, giving each bank's three-character
NBS code, BIC/SWIFT code and company registration number (matični broj), for commercial purposes only. As
stated in your request, bank list will be credited as "Source: National Bank of Serbia" with the
publication date. » La NBS ajoute qu'elle n'est pas responsable des décisions prises sur ces données, et que
les liens doivent mener directement à www.nbs.rs, sans usage publicitaire. Notre demande portait sur les
réponses de l'API, une entrée par requête : la publication de la table dans le dépôt public n'a pas été
demandée.

Ce qui est servi : le crédit « Source: National Bank of Serbia » avec la date du document, dans
`bank_code_check.register` et `bic.source` ; l'adresse du document sur `www.nbs.rs` (jamais un lien
publicitaire) ; et, dans `register`, l'absence de responsabilité de la NBS. Le `/llms.txt` de l'API
répète le crédit et l'adresse quand le fichier est branché.

### La source

`https://www.nbs.rs/export/sites/NBS_site/documents-eng/platni-sistem/banks_account_numbers.pdf`,
« Account numbers and bank identification codes of participants in the NBS RTGS and clearing system »,
deux pages. Lu le 10/10/2026 : **20 lignes, 19 banques serbes importées**. Le document porte en tête la date
« 1/9/2026 », lue jour/mois/année (le PDF a été créé le 02/09/2026, `Last-Modified` du 02/09/2026) : le
**1er septembre 2026**, que le crédit imprime. Le jour de lecture est gardé à part. (La NBS publie aussi
`ucesnici_RTGS_e.pdf`, la liste des participants au RTGS, sans code ni BIC, et `banks_in_int_po.pdf`, la
compensation internationale : ni l'un ni l'autre n'est lu.)

**Le code.** Le document n'a pas de colonne « code ». Le code NBS à trois caractères, c'est-à-dire les
positions 5 à 7 de l'IBAN serbe, est le début à trois chiffres du groupe central du compte de la banque à
la NBS (`908 – 10501 – 97` : code 105). La liste de la compensation internationale de la NBS le confirme
(colonne ID : 105, 145, 155, 160…). Le chargeur vérifie la clé ISO 7064 mod 97-10 de chacun des 20 comptes
(tous justes le 10/10/2026), ce qui attrape une ligne mal lue, et refuse un texte dont le nombre de comptes
« 908 – … » diffère de celui des lignes lues.

**Le texte.** Le PDF est lu avec `pdftotext -raw` (poppler, `brew install poppler`), aucune bibliothèque
PDF n'étant ajoutée aux dépendances ; les tests ne gardent qu'une citation de quelques lignes du texte
extrait (`scripts/fixtures/registers/rs-nbs-participants-2026-10-10.txt`).

### Partiel, et ce qui est écarté

- **Partiel** : la liste nomme des banques participantes, pas l'attribution de l'espace des codes (la NBS,
  908, n'y figure pas comme participante). Un code absent garde la réponse d'avant (`unavailable` /
  `no_reference_data_for_country`, `bic: null`), jamais `not_allocated`. Pas dans `NATIONAL_REGISTERS` ni
  `NON_EXHAUSTIVE_REGISTERS` : le pays n'existe que là où le fichier est branché. Mesuré le 10/10/2026 :
  l'IBAN d'exemple du registre IBAN pour la Serbie (`RS35 2600 0560 1001 6113 79`, code 260) porte un code
  que la liste ne porte pas, et garde la réponse d'avant.
- **Écarté** : la vingtième ligne, Euroclear Bank SA/NV (BIC belge `MGTCBEBE`, numéro d'entreprise belge). Il
  participe aux systèmes mais n'émet pas d'IBAN serbe ; le chargeur ne garde que les lignes à BIC serbe et
  le dit.
- **Le matični broj** reste dans le fichier privé (champ `registration_number`) et n'est **jamais servi** : le
  bloc `institution` n'a aucun champ pour lui, et la NBS autorise le réemploi du numéro dans le cadre de la
  demande, pas de le publier. Un test vérifie qu'aucune réponse ne le contient. Il pourra servir à joindre
  un jour un LEI ; ce n'est pas fait.

### Le BIC

La liste publie le BIC à côté de chaque banque, onze caractères (`XXX` compris, gardés tels que publiés) :
l'appariement est celui de la NBS (`bic.basis: "national_register"`, `bic.authoritative: true`), comme pour
le Monténégro. Les 19 BIC sont dans notre annuaire. `PARTIAL_REGISTERS_PAIRING_THE_BIC` (`register-lists.ts`)
compte la Serbie avec Saint-Marin et le Monténégro, et le contrat OpenAPI et les descriptions MCP la
nomment.

### La date dans les réponses

`bank_code_check.as_of` porte le mois de la date du document (2026-09), la moitié datée du crédit ; `register`
imprime « list dated 2026-09-01 » et « read by IBANforge on <jour de lecture> ».

### Où est le fichier, et comment le mettre en ligne

- **Dans la copie de travail** (dossier ignoré par git, mode 600) :
  `docs/internal/registres-ee-me-2026-10-08/rs-register.json`, à côté des deux autres (le dossier garde le nom
  de la première livraison). À copier avant de retirer la copie de travail, ou à régénérer par
  `npx tsx scripts/seed-rs-register.ts` (poppler requis).
- **En production** : poser le fichier sur le volume de l'API, hors du dépôt, et la variable
  `RS_REGISTER_PATH` (chemin absolu), comme pour `GR_REGISTER_PATH`. Depuis le 23/12/2026, le remplacement passe par `PUT /v1/admin/private-registers/<pays>`. Prouver ensuite
  `RS35160000012345678956` : « BANCA INTESA AKCIONARSKO DRUŠTVO BEOGRAD », `DBDBRSBGXXX`, un `register` qui
  commence par « Source: National Bank of Serbia ».
- **Licence retirée (23/12/2026)** : la liste NBS du 31/10/2026 porte une banque de moins, ALTA banka, dont la Banque
  nationale de Serbie a retiré la licence (communiqué `https://nbs.rs/sr_RS/scripts/showcontent/index.html?id=21850`, ouvert et lu
  le 23/12/2026). Son code ne doit plus être confirmé par une autre source : `REVOKED_BANK_CODES` (`src/lib/bic-lookup.ts`)
  l'écarte de la carte composite. Un code perdu par un registre se cherche d'abord là : licence retirée, fusion ou page tronquée.
- **Relecture à la main** : `npx tsx scripts/seed-rs-register.ts --check` compare sans écrire (sortie 1 si le
  document a changé) ; sans `--check` le fichier est réécrit ; la disparition d'un code demande
  `--accept-loss`. Aucun workflow ne relit la page.

### Ce que ça change dans les réponses, là où le fichier est branché

`unavailable` / `no_reference_data_for_country`, `bic: null` → `verified`, `match: "register"`,
`authoritative: false`, banque nommée, BIC de la NBS. `uncoveredCountries()` (`positioning.ts`) sort aussi la
Serbie de la phrase des pays « sans données » et du décompte « in all but N » (6 au lieu de 8 avec l'Estonie
et la Serbie branchées) ; les copies statiques gardent la phrase sans fichier. Textes du site alignés dans
les trois langues, là où ils contredisaient : la FAQ et le tableau comparatif de `frontend/messages`
(la Serbie sort des pays sans données et entre dans les listes partielles), `iban-validate.mdx` (la Serbie
rejoint Saint-Marin et le Monténégro parmi les BIC `national_register`), `data-sources.mdx` (l'exception
serbe), la phrase de `src/mcp/server.ts`, et `frontend/data/countries.json` régénéré par
`npm run pages:export-countries`.

## Ce qui alimente `bic.sqlite`

Comptes relevés le 22/08/2026, à recompter après chaque rafraîchissement
mensuel (`getEntryCount()`, jamais un nombre écrit à la main).

| Source | Lignes | Licence | Établie ? |
|---|---:|---|---|
| PeterNotenboom/SwiftCodes | 82 102 | MIT accordée par l'auteur du dépôt, **pas par SWIFT** | ⚠️ **droits de SWIFT non établis** (groupe B de `NOTICE` depuis le 24/09/2026 ; le dépôt dit seulement « All the info is grabbed from public websites ») — ⚠️ **données figées à janvier 2018**, voir ci-dessous |
| GLEIF (LEI) et table BIC↔LEI de SWIFT | 39 297 | **CC0** pour les données LEI ; la **table BIC↔LEI** relève de la licence de SWIFT, avec sa mention obligatoire (voir plus bas) | ✅ CC0 **vérifié à la source le 23/08/2026** ; licence SWIFT **lue le 24/09/2026** |
| Deutsche Bundesbank (Bankleitzahlendatei) | 143 | usage professionnel autorisé, **attribution obligatoire**, sans modification | ✅ **vérifié le 23/08/2026** — deux réserves ci-dessous |
| SIX BankMaster (clearing suisse) | 1 164 | « may be used freely » | ✅ **vérifié le 23/08/2026** |
| SIX Group (BIC) | 20 | même publication que le BankMaster | ⚠️ à confirmer séparément |
| EBA Clearing STEP2 SCT | 189 | « All rights reserved by EBA CLEARING », aucune licence publiée | ⏳ **demande de permission envoyée le 16/09/2026** (lettre et précision d'usage à clearing@ebaclearing.eu) ; servi avec crédit en attendant la réponse, retrait sur leur mot — voir la section du 16/09 |
| Oesterreichische Nationalbank — SEPA-Zahlungsverkehrs-Verzeichnis (`national_bank_codes`, pays AT) | 869 au 29/07/2026 | aucune condition sur la page du répertoire (pied « Copyright © Oesterreichische Nationalbank ») ; le jeu est listé sur data.gv.at, où l'usage est en règle générale CC BY 4.0 | ⏳ **lettre envoyée le 16/09/2026** à oenb.info@oenb.at (permission, licence data.gv.at, formule d'attribution) ; servi avec crédit « Source: Oesterreichische Nationalbank, SEPA-Zahlungsverkehrs-Verzeichnis, read in <mois> » |
| Banque nationale de Belgique — bank identification codes, Protocol Secretariat (`national_bank_codes`, pays BE) | 790 au 29/07/2026 | aucune condition sur la page (lue le 16/09/2026 : formulaire pour ajouter/modifier un code, renvoi « to the financial institution concerned or the SWIFT-website » pour un usage précis) | ⏳ **lettre envoyée le 16/09/2026** à info@nbb.be ; servi avec crédit et mois de lecture |
| Finance Finland (Finanssiala ry) — Finnish monetary institution codes and BICs (table `src/lib/fi-register.ts`, pays FI) | 22 lignes, édition du 16.03.2026 | aucune condition sur le site (lu le 16/09/2026) ; document PDF transcrit à la main | ⏳ **lettre envoyée le 16/09/2026** à ffi@financefinland.fi (permission, attribution, notification des éditions). **Régime prudent depuis le 16/09/2026** : un résultat confirme, une absence ne refuse rien (`authoritative: false`) |
| Bulgarian National Bank — registre BAE et BIC (`bg_bae`, pays BG) | par édition du registre | réponse écrite du service de presse le 27/08/2026 : réutilisation permise « respecting the Rights for using the BNB site » = citer la source, ne pas altérer ni déformer | ✅ **accordée sous conditions le 27/08/2026** ; `source` et `as_of` stockés et servis, noms en cyrillique tels que publiés |
| NBP (Pologne) | 21 | publication publique | ❌ non établie — mur anti-robot |
| OFAC (sanctions) | — | domaine public, **17 U.S.C. §105** (le CC0 lu le 24/08/2026 dans l'inventaire du Treasury n'y figure plus le 24/09/2026) | ✅ §105 **vérifié le 24/08/2026** ; CC0 plus vérifiable depuis le 24/09/2026 |
| ONU (liste consolidée CSNU) | — | ⚠️ **tous droits réservés, usage personnel NON COMMERCIAL uniquement** | ✅ établie le 24/08/2026 — position arrêtée, voir la section citations |
| UE (liste consolidée + réutilisation Commission) | — | **CC BY 4.0**, Décision du 12/12/2011 | ✅ vérifié le 24/08/2026 |
| Bank of England — List of PRA-regulated Banks (table `pra_banks`) | 281 au 2026-08 | permission écrite du 25/08/2026, **attribution à la Bank of England ET au mois de la liste obligatoire** | ✅ **accordée le 25/08/2026 — ingérée le 25/08/2026**, voir ci-dessous |
| BCE — liste quotidienne des IFM (table `ecb_mfi`) | 5 373 au 2026-09-16 | usage libre, **citation de la BCE** + **mention « gratuit à la source » à CHAQUE accès** dès que l'information est vendue | ✅ **lue à la source le 26/08/2026 — ingérée le 26/08/2026**, voir ci-dessous |
| Banco de España — liste des IFM espagnoles (table `bde_mfi`) | 238 au 2026-08-25 | reproduction « faithfully, without any manipulation », **citation du Banco de España** + **même mention « gratuit à la source » à chaque mise à disposition** | ✅ **lue à la source le 26/08/2026 — ingérée le 26/08/2026**, voir ci-dessous |
| Národná banka Slovenska — prevodník des codes d'identification (`national_bank_codes`, pays SK) | 38 en version 225 (effet 18.05.2026) | réutilisation et traitement confirmés par écrit le 09/09/2026, **citation de la NBS obligatoire** ; conditions du fichier conservées | ✅ **réponse du 09/09/2026 relue le 14/09/2026** — ingérée le 06/09/2026, voir ci-dessous |
| Česká národní banka — Číselník kódů platebního styku (`national_bank_codes` et `national_bank_codes_pending`, pays CZ) | 46 en édition 254 (effet 01.09.2026) | conditions du site, § 3 : stocker, transmettre et reproduire permis, **« Zdroj: ČNB » obligatoire**, faits et sens d'un extrait inchangés ; avis écrit du service des paiements du 27/08/2026 dans le même sens | ✅ **conditions lues le 24/09/2026 — ingéré le 25/09/2026**, voir ci-dessous |
| Banca d'Italia : registres des banques, établissements de paiement et de monnaie électronique, historique et fusions (`national_bank_codes` et `national_bank_codes_retired`, pays IT) | 464 codes en vigueur et 1 907 radiés, édition du 23/09/2026 | open data **CC BY 4.0** (portail AgID dati.gov.it et catalogue DCAT de la Banca d'Italia) : réutilisation commerciale permise, **citer la source et indiquer les modifications** | ✅ **conditions lues le 24/09/2026 et relues le 25/09/2026, ingéré le 25/09/2026**, registre **partiel**, voir ci-dessous |
| Banca Centrale della Repubblica di San Marino — banques opérationnelles (`national_bank_codes`, pays SM) | 4 au 06/09/2026 | aucune condition d'utilisation publiée ; **confirmation écrite du 16/10/2026** que l'usage décrit est acceptable si l'information est reproduite exactement, attribuée à sa source et présentée sans tromper, **attribution « Source: Central Bank of the Republic of San Marino, Operating Banks » avec la date de consultation** | ✅ **confirmé par écrit le 16/10/2026** (pas une licence : sans obligation pour la Banque) — ingérée le 06/09/2026, voir ci-dessous |

### Ce qui a été lu, mot pour mot

Relevé le **23/08/2026**. Chaque ligne porte la phrase citée et l'URL, pour que le
prochain lecteur puisse contredire plutôt que refaire.

**GLEIF — CC0.** ✅
> « The data on GLEIF's website is provided under a Creative Commons (CC0) license. »
> — <https://www.gleif.org/en/about/open-data>

Aucune obligation d'attribution n'est énoncée. CC0 est une renonciation au droit
d'auteur, pas une licence à conditions.

**Table BIC↔LEI de SWIFT — licence lue le 24/09/2026.** ⚠️ La table qui relie
les BIC aux LEI n'est pas couverte par le CC0 de GLEIF : elle est développée par
SWIFT et publiée sous le *BIC/LEI Mapping Table License Agreement* (annexe II,
21/12/2017), lié en pied de la page GLEIF. Licence gratuite pour tout usage, y
compris commercial, « provided always that any copy of the Mapping Table, in
whole or in part, includes the following notice » :
> « SWIFT © and database rights [insert date (i.e. month and year) of the Mapping Table version].
> All rights reserved.
> This Mapping Table has been developed by SWIFT. Any use of the Mapping Table, in whole or
> in part, is subject to the BIC/LEI Mapping Table License Agreement as published with the
> Mapping Table available on GLEIF’s website.
> The Mapping Table is updated monthly. For the latest BIC information and updates, always
> refer to www.swift.com/bic . »
> — <https://www.gleif.org/lei-data/lei-mapping/download-bic-to-lei-relationship-files/2017-12-21_annex-2_bic-to-lei-mapping-table-license-agreement_final.pdf>

La formule servie jusqu'au 24/09/2026 (« This service uses the BIC to LEI
relationship file… ») n'avait aucune source : elle ne figure pas dans cette
licence. `NOTICE` porte la formule exacte, et `/llms.txt` de l'API la sert mot
pour mot depuis la PR 240 (`src/lib/bic-lei-notice.ts`) ; le `llms.txt` du
site renvoie à ce texte servi. Le mois de version n'est stocké nulle part :
`src/db/seed.ts` prend la dernière table publiée (`mapping.gleif.org/api/v2/bic-lei/latest`)
à chaque rafraîchissement mensuel ; les lignes `gleif` du 01/09/2026 viennent
de la version d'août 2026 (`LEI-BIC-20260828.zip`). Le mois servi est donc
déduit de la date de chargement des lignes `gleif` (le mois qui précède le
rafraîchissement du 1er). Reste à faire : stocker ce mois au chargement, ce qui
lèverait la seule limite de cette déduction (un rafraîchissement manuel lancé
entre la publication de fin de mois et la fin de ce mois).

**SIX BankMaster — usage libre.** ✅
> « All the details published in the Bank Master Data are based on information
> provided by the respective banks/institutions. **Information in the Download
> Bank Master may be used freely.** SIX assumes no responsibility for the
> completeness of this information, nor for any damages from actions taken based
> on this information. SIX reserves the express right to change or delete this
> information from its website at any time. »
> — *Record description bank master V3.0*, daté 03/2023, marqué « Sensitivity:
> C1 Public », page 3 :
> <https://www.six-group.com/dam/download/banking-services/interbank-clearing/en/bc_bank_master/bankmaster-v3-record-description-en.pdf>

🚨 **Piège majeur, à ne pas rejouer.** Les *conditions générales du site* SIX
disent l'**inverse** :
> « The entire content of the SIX website is protected by copyright law.
> Consequently, presentations, brochures, flyers, graphics, texts, designs,
> charts, etc., may not be reproduced or reused in any way or used for commercial
> purposes. » — <https://www.six-group.com/en/services/legal/terms-of-use.html>

Cette clause énumère du **contenu éditorial** (brochures, textes, graphiques),
et la page de téléchargement du Bank Master ne publie, elle, aucune condition.
**La condition qui gouverne la donnée est celle du document qui accompagne la
donnée**, pas celle du site qui l'héberge. Un balayage qui s'arrête aux CGU
conclut à l'interdiction et fait retirer une source parfaitement utilisable.

**Deutsche Bundesbank — autorisé, sous deux conditions.** ✅
> « It is free for you to store, forward or reproduce information created by the
> Deutsche Bundesbank for your personal or **business** use. The information must
> not be changed or falsified. » — attribution demandée : **« Quelle: Deutsche
> Bundesbank »**
> — <https://www.bundesbank.de/de/startseite/benutzerhinweise/nutzungsbedingungen-fuer-den-allgemeinen-gebrauch-der-website-763554>

⚠️ **Deux réserves, à trancher par Claude-Alain, pas par moi :**
1. **L'attribution demandée est une formule exacte** — « Quelle: Deutsche
   Bundesbank ». Nos surfaces écrivent « Bundesbank ». Proche, pas identique.
2. **« must not be changed or falsified »** : nous ne falsifions rien, mais nous
   reformatons (import en base, service via API, BIC recomposé). Savoir si cela
   compte comme une modification est une question à poser à la Bundesbank, pas à
   résoudre en lisant la phrase une deuxième fois.

⚠️ **La restriction commerciale de la Bundesbank ne s'applique PAS aux données.**
La phrase « Eine darüber hinausgehende Nutzung für kommerzielle Zwecke … ist
nicht zulässig » figure dans la section **images et vidéos**. La confondre avec
la règle sur les données ferait retirer une source utilisable — symétrique du
piège SIX ci-dessus.

**OFAC — domaine public (17 U.S.C. §105) ; CC0 lu le 24/08/2026, plus vérifiable depuis le 24/09/2026.** ✅
> « Copyright protection under this title is not available for any work of the
> United States Government » — 17 U.S.C. §105
> — <https://www.govinfo.gov/content/pkg/USCODE-2023-title17/html/USCODE-2023-title17-chap1-sec105.htm>

Et surtout, la déclaration **propre au dataset** : l'inventaire machine du
Treasury (obligatoire sous l'OPEN Government Data Act) porte pour la liste SDN
`"license": "http://creativecommons.org/publicdomain/zero/1.0/"` —
<https://www.treasury.gov/jsonfiles/data.json>, relayé par
<https://catalog.data.gov/dataset/specially-designated-nationals-sdn-and-blocked-persons-list>.
Seules réserves (usa.gov) : ne pas suggérer d'endossement, ne pas utiliser les
logos fédéraux. Nous ne faisons ni l'un ni l'autre.

⚠️ **Relu le 24/09/2026 : `data.json` ne porte plus aucune entrée OFAC ou SDN**
(231 jeux, aucun ne nomme la liste). La déclaration CC0 lue le 24/08 n'est donc
plus vérifiable ; `NOTICE` ne cite plus que le §105, qui suffit.

**ONU — établie, et c'est la réponse qui dérange.** ⚠️ (24/08/2026)
> « None of the materials provided on this web site may be used, reproduced or
> transmitted, in whole or in part, in any form or by any means […] without
> permission in writing from the publisher. »
> — <https://www.un.org/en/about-us/copyright>
> « The United Nations grants permission to Users to […] download and copy the
> information, documents and materials […] for the User's **personal,
> non-commercial** use »
> — <https://www.un.org/en/about-us/terms-of-use>

Le XML de la liste consolidée lui-même (2,2 Mo, servi via un blob Azure signé)
ne porte **aucune** mention de licence interne. Les conditions générales du
site sont donc la seule base écrite trouvée.
**Un résultat gênant établi vaut plus qu'un résultat commode supposé** — c'est
exactement pour cela qu'on lit à la source.

**Position arrêtée le 24/08/2026 : la source est conservée.** La liste
consolidée du Conseil de sécurité existe pour être appliquée ; elle est
utilisée ici exclusivement à des fins de filtrage de sanctions — l'usage
auquel elle est destinée — comme le fait l'ensemble du secteur de la
conformité. Aucune permission écrite spécifique n'est établie à ce jour, et ce
document le dit plutôt que de le supposer ; une demande de permission reste
possible à tout moment si l'ONU ou un client le souhaite.

**EBA Clearing — pas de licence, nulle part.** ❌ (24/08/2026)
La note du 23/08 (« page 403 ») était un mauvais diagnostic : l'URL avait
changé. La liste vit à
<https://www.ebaclearing.eu/services-sepa-payments/step2-sct/participants/> et
le fichier réel est un XLSX « STEP2 SCT Reachable PSPs List » (~8 700 entrées,
en-têtes BIC / nom / commentaire, aucune clause de droits dans le fichier).
La seule mention trouvée sur tout le site :
> « All rights reserved by EBA CLEARING »
> — <https://www.ebaclearing.eu/legal-and-disclaimer/>

« Tous droits réservés » sans grant publié = pas de permission établie. Même
classe de décision que l'ONU, en moins restrictif (rien n'interdit, rien
n'autorise) : écrire à EBA CLEARING, ou retirer, ou documenter l'incertitude.


### ⚠️ SwiftCodes : la source la plus grosse ne bouge plus depuis 2018

**Relevé le 22/09/2026, à la source.** Le dépôt `PeterNotenboom/SwiftCodes`
n'a plus reçu de publication depuis le **09.08.2019**, et le dernier commit
qui a touché le dossier de données est « Update for 2018 », daté du
**27.01.2018**. Ses 82 102 lignes — environ deux tiers de `bic_entries` —
décrivent donc le paysage bancaire de janvier 2018.

Le rafraîchissement mensuel re-clone ce même fichier figé, donc `updated_at`
avance tous les mois sans que le contenu bouge : la date d'import ne dit rien
de la donnée. C'est pour cela que `src/lib/source-vintage.ts` porte la date
réelle, que `/health` sert `source_as_of` à côté de `last_updated`, et qu'un
BIC résolu par la recherche par préfixe sur une ligne SwiftCodes porte les
deux dates.

**Conséquence pratique** : une banque créée, absorbée ou renommée depuis 2018
peut manquer, ou porter un nom périmé, dans la partie SwiftCodes du
répertoire. Les registres nationaux (SIX, Bundesbank, OeNB, BNB, NBS, ČNB, BNB
bulgare) et GLEIF, eux, sont bien rafraîchis chaque mois — c'est pourquoi
`bank_code_check` et `bic.basis` existent : ils disent quelle partie du
répertoire a répondu.

## Ce qui alimente `compliance.sqlite`

| Source | Contenu | URL de rafraîchissement |
|---|---|---|
| OFAC (US Treasury) | 223 entités | `treasury.gov/ofac/downloads/sdn.csv` |
| ONU | 5 entités | `scsanctions.un.org/resources/xml/en/consolidated.xml` |
| Union européenne | 2 entités | `webgate.ec.europa.eu/fsd/fsf/…` |
| SECO (Suisse) | chaîne privée depuis le 28/10/2026 (membre `seco`), plus dans ce fichier | `sesam.search.admin.ch/…/downloadXmlGesamtliste.xhtml` |
| GAFI / FATF | listes pays | relevé `fatf_as_of` en base |
| EPC — SCT | participants | `europeanpaymentscouncil.eu/…/sct.csv` |
| EPC — SCT Inst | participants | `…/sct_inst.csv` |
| EPC — SDD Core | participants | `…/sdd_core.csv` |
| EPC — VoP | participants | `…/vop.csv` |

⚠️ **Le fetch SECO rendait zéro ligne au 26/07/2026** (constat du correctif
`f8547b4`). Vérifié le 22/08 : les sanctions en base portent OFAC, UN et EU.
**SECO n'y apparaît pas.** Le flux est branché, il ne rapporte rien : ne pas
annoncer SECO tant que la table ne le porte pas.

**28/10/2026 : SECO lue de nouveau, par la chaîne privée.** L'export de recherche
(`searchSanctionWithExport.xhtml?…&action=exportXml`) répondait HTTP 500 chaque
dimanche depuis le 12/07. La liste est désormais lue dans l'**export complet**
(`downloadXmlGesamtliste.xhtml`, environ 42 Mo, `list-type="whole-list"`) par
`scripts/seco-list.ts`, **par structure** : cette liste garde l'histoire (cibles
radiées, blocs `added` et `removed`), et une extraction sur le texte brut y
accuserait une banque radiée et fabriquerait un BIC à partir d'un nom de société.
Le 07/10, l'essai de la PR 361 y trouvait une dizaine de BIC de banque, dont deux
qu'aucune autre liste servie ne nomme. Les conditions des sites fédéraux demandant
un accord écrit pour reproduire leur contenu, la liste est **servie depuis la
surcouche privée** (membre `seco`, cas 2 de la règle du 28/10), jamais écrite dans
`data/compliance.sqlite` : `scripts/refresh-compliance.ts` ne la télécharge qu'avec
`SEED_FAMILY=restricted`. Les réponses la nomment (`matched_lists`,
`meta.sources`) ; les surfaces de couverture disent encore « OFAC, EU, UN »
(annonce à part, `ANNOUNCEMENT_PENDING` dans `src/routes/sanctions-claims.test.ts`).
Chaque liste mesurée a son **plancher** (`scripts/sanctions-source-floor.ts`), sur
la taille publiée. Pour l'OFAC et l'UE (robot public) : vide, sous le plancher
absolu, en baisse de plus de 20 % ou sans plus aucun BIC, elle est reprise de la
base précédente, et sans reprise possible le robot échoue sans remplacer la base.
Pour SECO (chaîne privée), seuls le plancher absolu et la règle « plus aucun BIC »
s'appliquent : la base précédente y est la base publique fusionnée avec la
surcouche, dont `metadata.source_records` ne porte pas la mesure de SECO ; une
liste refusée y est reprise de la surcouche précédente, sinon le membre est
absent et la porte du manifeste refuse de perdre un membre déjà publié.

**06/09/2026 — le rafraîchissement hebdomadaire a échoué sur un 500 de l'UE** (SECO a
répondu 500 aussi, comme depuis juillet) : la base produite ne portait plus qu'OFAC et ONU,
la porte des « claims » du workflow l'a refusée (à raison), et la base en production a
vieilli d'une semaine. Relancé à la main le 07/09 (l'UE répondait de nouveau) : succès,
commit `cda7b34b`. Depuis le 07/09, `scripts/compliance-carry-over.ts` recopie la liste
manquante depuis la base précédente quand son téléchargement échoue, à condition que cette
base ait moins de 21 jours, et l'inscrit dans `metadata.carried_over` (liste et date réelle
des lignes) : les listes qui ont rafraîchi partent, la liste en panne est servie périmée et
dite telle, et une panne de trois semaines fait de nouveau échouer le run.

## Carte composite `src/db/bic_data.json` (code banque → BIC)

Absente de cet inventaire jusqu'au 24/09/2026. Environ 24 000 clés `PAYS:code`,
servies avec `authoritative: false` là où aucun registre national ne répond.
Origines, relevées dans l'historique git et dans les scripts des projets amont :

| Origine | Pays | Données d'origine |
|---|---|---|
| sigalor/iban-to-bic (MIT), `scripts/build-bic-data.ts` | DE, AT, FR, NL, BE, ES, LU | fichiers publiés par les banques nationales et associations : Bundesbank (DE), OeNB (AT), BNB (BE), Betaalvereniging (NL), BCE (FR, ES), **registre de l'ABBL (LU)** |
| schwifty (MIT), import du 08/04/2026 (`9e8e34a8`) | après les retraits du 25/09 et du 29/09 : NO, SI, CH, LT, HU, FR, PT, IT, SK, SE, CZ, IE, LV, BG, CR, GR, HR, GB, LI, DE, ME, CY, NL, AD, ES, IS, IL, MC | **pas seulement des registres nationaux** : fichiers de banques centrales pour une partie des pays (SI, LT, HU, HR, CZ, SK, DE, CH, LI, NL…), contributions manuelles sans source nommée pour d'autres (FR, PT, IT, IE, BG, GB…) ; les fichiers tirés de sites commerciaux (ibancalculator.com, iban.es) ou d'éditeurs qui réservent l'usage commercial (TBB, comparateur roumain) sont retirés le 29/09/2026, voir plus haut |
| SIX BankMaster | CH | voir plus haut |
| clés dérivées de `bic_entries` (`51f86e96`) | GB, IE, **SM**, **la plupart des clés NL** et les autres pays dont le code banque de l'IBAN est alphabétique | les sources de `bic.sqlite` (GLEIF, et SwiftCodes du groupe B). Les 11 clés SM sont des préfixes de BIC tirés de là, pas une donnée de la BCSM ni de schwifty (le code bancaire d'un IBAN saint-marinais compte six caractères, ces clés de quatre lettres ne servent probablement jamais) ; 729 des 735 clés NL ajoutées le jour de l'import schwifty viennent de ce mécanisme, pas de schwifty |
| reconstruction du 29/09/2026 (`scripts/derive-map-keys.ts`) | IT (175 clés), RO (23 clés) | IT : LEI publié par la Banca d'Italia pour le code, puis BIC que GLEIF associe à ce LEI ; RO : le BIC8 roumain unique de GLEIF qui commence par le code. Jamais la copie SwiftCodes |
| ajouts du 07/10/2026 (même script, `--add`) | IT (31 clés) | 23 : succursale italienne d'une banque étrangère, LEI de son siège donné par la liste des IFM de la BCE, puis BIC italien que GLEIF associe à ce LEI ; 8 : BIC publié par la banque sur son propre site (adresse, date et phrase citée dans `scripts/data/it-bank-site-bics.json`). Trace code par code : `scripts/data/it-map-additions-2026-10-07.json` |
| ajouts manuels (`e6a99891`, `f954275d`, corrections datées) | quelques clés par pays | sources citées dans chaque commit |

**Clés confrontées le 18/11/2026.** Après les clés danoises (plus haut), les 172 clés de la carte
dont le BIC8 n'est connu d'aucune source de l'annuaire ont été confrontées une par une à une source
de première main : la liste des IFM de la BCE (code national et LEI), les fichiers BIC-LEI de
GLEIF, les registres nationaux déjà chargés (Bundesbank, SIX BankMaster), des listes de codes de
banques centrales (Lietuvos bankas, banque centrale du Brésil, du Kosovo, de São Tomé, banque
nationale d'Ukraine), la liste de Betaalvereniging, et le site de la banque. Une absence d'une
liste partielle n'a jamais suffi à retirer une clé.

- **48 clés corrigées** : le code désigne le bon établissement, mais le BIC servi n'existait pas.
  45 par un LEI commun (la liste des IFM donne le LEI de l'établissement pour le code, GLEIF donne
  le BIC de ce LEI), dont 35 caisses régionales de Crédit Agricole : la carte portait la tige
  `AGRIFRCC8xx`, qu'aucune source n'a jamais listée, au lieu d'`AGRIFRPP8xx` (et, pour `FR:18206`,
  un autre suffixe). `FR:10278` : le BIC que la banque publie elle-même (« Au Crédit Mutuel, le
  BIC est CMCIFR2A. », `https://www.creditmutuel.fr/fr/particuliers/comptes/rib-iban-tout-savoir.html`,
  lu le 18/11/2026). `IE:USBK` : le BIC que GLEIF donne pour ce préfixe. `DE:50127700` : le BIC du
  fichier de la Bundesbank ; cette correction ne se voit pas dans les réponses, qui lisaient déjà
  le BIC de la Bundesbank avant la carte.
- **58 clés retirées.** Ce que chacune répond ensuite dépend du pays :
  - 16 dont GLEIF rattache le BIC à une entité inactive (LEI retiré) ou à une société dont
    l'activité n'est pas la tenue de comptes (GB 12, NL 2, KW 1, MT 1) : la dérivation du
    08/04/2026 (`51f86e96`) avait pris tout BIC de l'annuaire pour un code de banque. GLEIF nomme
    le détenteur d'un BIC, pas son agrément : les clés dont le détenteur est actif et peut tenir
    des comptes sont restées. Ces codes sont alphabétiques : sans la clé, ils répondent « absent
    de nos données » tant qu'aucun BIC de même préfixe n'est dans l'annuaire, ce qui est le cas
    à cette date.
  - 32 clés du lot ajouté à la main le 08/04/2026 (`f954275d`) sans source nommée, dont le BIC
    n'est publié nulle part (EG 10, UA 7, AL 6, BR 6, TN 3) : pour quatre codes brésiliens,
    l'établissement que la banque centrale nomme porte un autre BIC dans l'annuaire, et deux BIC
    égyptiens portaient le pays RU. Elles répondent « absent de nos données » (`not_in_register`
    / `absent_from_reference_data`, `bic: null`), jamais un BIC faux.
  - 7 qu'une source de première main contredit ou ne peut pas porter, même réponse : `LT:30500`
    (code retiré de la liste de Lietuvos bankas entre deux éditions), `XK:25` (la banque centrale
    du Kosovo donne ce BIC sous un autre code), trois banques de São Tomé absentes du registre de
    la banque centrale et dont le BIC n'est publié nulle part, une clé espagnole qui n'a pas la
    forme d'un code de banque, et `FR:17806`, établissement connu de la liste des IFM mais dont
    aucun BIC n'est attesté.
  - 3 sans effet sur les réponses (`DE:51410600`, `CH:31100`, `CH:83036`) : `pruneStaleGermanCodes`
    et `pruneStaleSwissCodes` les écartaient déjà au chargement, et le registre national répond
    `not_allocated` comme avant. Elles quittent seulement le fichier.
- **66 clés gardées** : 32 confirmées par une source de première main (leur BIC manque seulement
  à l'annuaire) ; 32 sans preuve suffisante dans un sens ni dans l'autre (surtout des prestataires
  étrangers de la liste lituanienne repris de schwifty ; aussi `GR:087`, `LV:IRCA`, `NL:ARTX`,
  trois codes lituaniens absents d'une liste qui n'est pas complète) ; et deux gardées malgré un
  indice contraire, à reprendre avec la liste officielle du pays : `XK:50` (la banque centrale
  nomme aujourd'hui un autre établissement pour ce code, un changement de nom n'est pas exclu) et
  `ME:535` (traitée plus haut par la liste de la banque centrale du Monténégro).

`src/db/composite-map-control.test.ts` tient les listes et la réponse d'un code retiré, et
`scripts/build-bic-data.ts` ne reconstruit plus les clés retirées de ses listes écrites à la main.
**Ce que ce contrôle ne couvre pas** : il n'a regardé que les clés dont le BIC manque à
l'annuaire. Restent à confronter aux listes officielles : `XK:23`, que la liste de la banque
centrale du Kosovo donne sous le BIC retiré avec `XK:25` ; `ST:0006` et `ST:0009`, absentes du
même registre de São Tomé que les trois clés retirées ; les clés britanniques de la dérivation du
08/04/2026 (tout BIC britannique de l'annuaire, sociétés comprises) ; et le reste du lot du
08/04/2026 dont le BIC existe.

**Clés brésiliennes et kosovares, 30/11/2026, et format de l'IBAN brésilien.** Le contrôle du
18/11 avait laissé `XK:23` à confronter et n'avait retiré que six des douze clés brésiliennes ; les six
restantes (`00000000`, `02038232`, `33646988`, `60701190`, `60746948`, `90400888`) et les clés
kosovares ont été confrontées aux deux listes officielles, relues en entier.

- **Brésil**, liste des participants du STR de la Banque centrale du Brésil
  (`https://www.bcb.gov.br/content/estabilidadefinanceira/str1/ParticipantesSTR.csv`, licence
  ODbL, lue le 30/11/2026 ; le code de banque de l'IBAN est l'ISPB, les huit premiers caractères du
  BBAN). Quatre des six clés touchées (deux corrigées, deux retirées), deux gardées (`BR:60701190` Itaú et `BR:90400888` Santander, justes).
  `BR:00000000` : le STR dit Banco do Brasil, la carte servait `BCBRBRDFXXX` (Banque centrale) :
  corrigée en `BRASBRRJXXX`. `BR:60746948` : le STR dit Banco Bradesco, la carte servait
  `BBVABRSPXXX` (BBVA Brasil) : corrigée en `BBDEBRSPXXX`. `BR:02038232` : le STR dit Banco
  Sicoob, la carte servait `DEUTBRSPXXX` (Deutsche Bank) et aucun BIC de Sicoob n'est attesté dans
  notre annuaire : retirée. `BR:33646988` : absent du STR, servait le BIC de Banco do Brasil sous un
  autre code : retirée.
- **Kosovo**, « Structure of Kosovo banking accounts standard numbers », version 5, Banque centrale
  du Kosovo (déposée en novembre 2024,
  `https://bqk-kos.org/wp-content/uploads/2024/11/V-5-Structure_of_Kosovo_banking_accounts_standard_numbers-1-1.docx`),
  table « Banks Codes (National ID) » : `XK:21` et `XK:22` étaient intervertis (21 = Turkiye Is
  Bankasi `ISBKXKPR`, 22 = Ziraat Bankasi `TCZBXKPR`) ; `XK:23` est Banka Credins Kosovo
  `CDISXKPR` (la carte servait `PHHAXKPR`, PriBank) ; `XK:12`, la Banka e Re e Kosovës fusionnée
  dans NLB Prishtina, est ajoutée avec le BIC de NLB. Le BIC de Credins manque seulement à
  l'annuaire, comme les clés gardées le 18/11 : la clé porte le nom de la liste. `XK:18`
  (Komercijalna Banka) n'a aucun BIC dans la liste : pas de clé. `XK:50` (Paysera) n'est pas touchée.
- **Ce que répond un code retiré** : `valid: true`, `bank_code_check.status: not_in_register`,
  `reason: absent_from_reference_data`, `bic: null`, comme pour les clés retirées le 18/11.
  `src/db/composite-map-control.test.ts` tient les listes ; `scripts/build-bic-data.ts` porte les
  clés kosovares corrigées, pour qu'une reconstruction ne les défasse pas.
- **Format de l'IBAN brésilien.** Le registre IBAN de SWIFT dit, depuis août 2026,
  `BR2!n8!c5!n10!n1!c1!c` : identifiant de banque alphanumérique sur huit caractères, type de compte
  lettre ou chiffre, longueur 29 inchangée. La bibliothèque `iban-core` (paquet `ibanforge@2.1.0`)
  porte encore `8!n5!n10!n1!a1!c` et refusait en `invalid_bban_structure` un IBAN au nouveau format.
  L'API le rattrape sans toucher au paquet (`src/lib/iban-br-format.ts`, `validateIBAN`, et les
  descriptions de `src/lib/countries.ts`, même exception documentée que `SEPA_MEMBERS_EXTRA`) ;
  à retirer quand la bibliothèque publiée suit le registre. Le texte du registre a été lu en miroir
  texte, non sur le PDF de SWIFT.

**Clés CZ, 25/09/2026** : les 36 clés tchèques ont été confrontées au číselník
de la ČNB (édition 254). Deux nommaient des codes supprimés, `CZ:4000` (Expobank
CZ puis Max banka, supprimé le 09/04/2025 à la fusion avec Banka CREDITAS) et
`CZ:8280` (supprimé le 01/12/2024) : retirées du fichier. Les 34 autres portent
le BIC que la ČNB publie pour le code. `pruneStaleNationalCodes()` et la garde
de `lookupByCountryBank()` (`src/lib/bic-lookup.ts`) empêchent qu'une
reconstruction du fichier ou une nouvelle édition les ramène.

**Clés IT, 25/09/2026** : les 454 clés italiennes ont été confrontées aux registres
de la Banca d'Italia (édition du 23/09/2026). 286 nomment un code en vigueur ;
8 un code que les registres ne listent pas (Poste Italiane, le Trésor, des
succursales d'établissements européens : une absence ne prouve rien, elles
restent) ; **160 un code que la Banca d'Italia a radié**, dont `IT:03111`, qui
servait « Banca Carige » pour le code d'UBI Banca, absorbée par Intesa Sanpaolo
en 2021 : ces 160 clés sont retirées du fichier. `pruneRetiredItalianCodes()` et
la garde de `lookupByCountryBank()` (`src/lib/bic-lookup.ts`) empêchent qu'une
reconstruction du fichier ou une nouvelle radiation les ramène.

**Clés IT, 29/09/2026** : les 219 clés dont le code et le BIC venaient
d'ibancalculator.com sont retirées ; 175 sont reconstruites depuis le LEI que
publie la Banca d'Italia et le BIC que GLEIF associe à ce LEI (voir la section
du 29/09/2026 en tête de ce fichier). Les 69 clés des listes manuelles de
schwifty et les 6 clés de sigalor ne bougent pas.

**Clés DK, 18/11/2026** : 14 des 17 clés danoises, contredites par la liste IBAN de
l'opérateur de l'infrastructure danoise (e-nettet), sont retirées du fichier ; les trois
qu'elle confirme restent. Voir la section du 18/11/2026 en tête de ce fichier.

Les licences MIT de sigalor et schwifty couvrent leurs compilations, pas les
droits des éditeurs nationaux. **Décision du 24/09/2026 : les clés AT, BE, LU,
PL et FI sortent du dépôt public** (conditions non établies, non commerciales,
ou permission limitée à l'API : ABBL, voir la section ABBL plus bas). **Fait le
25/09/2026** : 5 454 clés retirées. Le même jour, décision de la session
principale : pas de perte de service, les clés PL, FI et LU et la liste
finlandaise sont servies par la surcouche (membres `map_pl`, `map_fi`, `map_lu`
et `register_fi`, venus après la première surcouche : un fichier écrit avant eux
les laisse « absents », sans refus ni alerte). Sans surcouche, un code polonais
ou finlandais répond `unavailable` / `no_reference_data_for_country` (non
consulté). Les autres pays tirés de schwifty ont été inventoriés un par un le
29/09/2026 : les restrictifs sont retirés (section en tête de ce fichier), les
redistribuables SI, LT, HU et HR entrent au groupe A de `NOTICE`, les inconnus
attendent. Détail et attributions : `NOTICE`.

## Hors dépôt, délibérément

**Vocalink — table de contrôle modulo britannique** (`valacdos.txt`,
`scsubtab.txt`), téléchargée à la construction de l'image par
`scripts/seed-uk-modulus.ts`.

🚨 **Ne doit jamais entrer dans le dépôt ni dans un paquet publié.** Vérifié le
22/08 : absente du dépôt, absente de l'historique, absente du paquet npm du SDK
(4 fichiers packés : README, deux fichiers `dist`, manifeste). Le Dockerfile
tolère l'échec de ce téléchargement : un lien pourri doit coûter le contrôle
britannique, jamais le déploiement.

**La famille « sous conditions » — surcouche privée** (étape 3 de la sortie des
données, 25/09/2026). Décision de Claude-Alain du 24/09/2026 : tout ce qui n'est
pas redistribuable sort du dépôt public, l'ONU est gardée hors du dépôt, la
Slovaquie reste publique (la Tchéquie aussi, conditions de la ČNB ci-dessous ;
l'Italie aussi, open data CC BY 4.0 de la Banca d'Italia, ci-dessous). La
liste des membres vit en UN endroit,
`src/lib/restricted-family.ts` (extraction, chargeur et seeders la lisent) :

| Base | Membre | Lignes |
|---|---|---|
| `bic.sqlite` | `eba_step2`, `nbp`, `oenb` | `bic_entries` de ces trois sources |
| `bic.sqlite` | `register_at`, `register_be`, `register_sm` | `national_bank_codes` de ces trois pays |
| `bic.sqlite` | `pra` | `pra_banks` entière |
| `compliance.sqlite` | `un` | `sanctioned_entities` de la liste `UN` |
| `compliance.sqlite` | `epc_sepa`, `epc_vop` | `sepa_participants` et `vop_participants` entières |
| `bic.sqlite` | `map_pl`, `map_fi`, `map_lu` (depuis le 25/09/2026) | `curated_bank_codes` : les clés PL, FI et LU de la carte composite |
| `bic.sqlite` | `register_fi` (depuis le 25/09/2026, liste statique) | `fi_monetary_codes` entière : la liste de Finance Finland |

Les quatre derniers membres sont venus après la première surcouche publiée
(`mayBeAbsent`) : un fichier écrit avant eux ne les porte pas, et le chargeur les
lit « absents » (ni servis ni refusés, sans alerte) au lieu de refuser le fichier.
Un membre déjà servi qui deviendrait absent reste une perte, refusée partout : le
tirage refuse le fichier (`members_lost`), le rechargement garde ce qu'il sert, le
redémarrage préfère la copie acceptée dès qu'un de ses membres manque au fichier
posé, et la porte du manifeste refuse la release (`lost_member`, même sous
« accepter une baisse »). Les clés
viennent chaque mois de la dernière publication de mdomke/schwifty sur PyPI
(`scripts/seed-curated-map.ts`, empreinte SHA-256 de la roue vérifiée contre
l'index) ; la liste finlandaise, statique (un PDF transcrit à la main), est
recopiée telle quelle d'une surcouche à l'autre et ne change que par un geste
manuel (`FI_LIST_PATH`).

Hors de cette constante, retirés à l'étape du retrait (25/09/2026, règle de la
décision du 24/09/2026 « tout ce qui n'est pas redistribuable sort », groupe C de
`NOTICE`) : les clés AT, BE, LU, PL et FI de la carte composite
`src/db/bic_data.json` et la liste transcrite de `src/lib/fi-register.ts` (les
clés PL, FI et LU et la liste sont redevenues des membres le même jour, voir
ci-dessus ; les clés AT et BE, non : les registres de la surcouche répondent), les
exports AT, BE et SM du site,
les blocs EPC des exports et des réponses d'exemple suivies (`frontend/data/countries.json`,
`captured-iban.json`, `mcp/fixtures/api-answers.json`, `sdks/fixtures/quickstart-api.json`,
les fixtures des SDK .NET et Java, la documentation du site), et les entrées GB (FCA) de
`scripts/data/eu-emi-register-2026-05-22.json`. `six_group` reste public : ses lignes
viennent du fichier Bank Master de SIX (« may be used freely »).

- **Deux fichiers privés**, un par base, désignés par `RESTRICTED_BIC_OVERLAY_PATH`
  et `RESTRICTED_COMPLIANCE_OVERLAY_PATH` (chemins absolus, sur le disque du
  serveur, jamais dans un dépôt). Chacun porte les tables de la famille, créées
  depuis les définitions de la constante, plus `overlay_meta` (format, base, date,
  générateur, empreinte de la base lue, et selon la base `source_last_refresh` =
  `metadata.last_refresh` de la conformité lue, ou `source_bic_entries_updated_at`
  = la plus récente date de chargement de `bic_entries` de la base BIC lue) et
  `overlay_members` (par membre : lignes, empreinte du contenu, date de chargement
  des lignes quand la table en porte une, `as_of` ou mois de liste, source ; aucune
  date de chargement pour AT, BE et SM, que personne ne date).
- **Fusion au démarrage, la donnée la plus fraîche servie membre par membre** :
  `entrypoint.sh` recopie les bases publiques à chaque démarrage ; l'API copie la
  base publique fraîche à côté du fichier privé et décide pour chaque membre :
  la surcouche sert si la base publique n'a aucune ligne du membre, si la
  surcouche est strictement plus récente (datée de la même façon des deux côtés :
  `last_refresh` pour la conformité, plus récent `updated_at` pour OeNB, NBP et
  EBA STEP2 décidés ensemble, mois de liste puis `updated_at` pour la PRA, `as_of`
  pour SM), ou si les contenus sont identiques ; sinon les lignes publiques sont
  gardées (`kept_public`, sans alerte : c'est un rafraîchissement public plus
  récent). AT et BE, non datés, restent donc publics dès qu'ils diffèrent. Le
  `last_refresh` servi n'est jamais plus frais qu'un membre servi par la
  surcouche. La base publique n'est jamais modifiée.
- **Contrôles** : intégrité SQLite, version du format (2), base attendue, aucune
  vue ni déclencheur, aucune table inconnue ni ligne hors de la famille (sinon
  fichier refusé) ; pour chaque membre, table et colonnes identiques à la
  constante, plancher de lignes (ceux des seeders pour AT, BE, SM et PRA), compte
  et empreinte du contenu (sinon membre refusé, les autres servis). Le SQL lu dans
  la surcouche n'est jamais exécuté. Refus : raison au journal, alerte
  d'exploitation `overlay:<base>`. `GET /health` → `restricted_overlays`.
- **Dernière surcouche acceptée** : gardée à côté du fichier privé
  (`restricted-<base>.accepted.sqlite`). Au démarrage, si le fichier de la variable
  est refusé (entier ou en partie), elle est fusionnée avec la base publique
  fraîche et servie à sa place (`fallback: true` dans `/health`, alerte rouge) ;
  sans elle, base publique seule et « non consulté » là où la donnée manque.
- **Rechargement sans redémarrage** : un fichier remplacé (dépôt par un fichier
  voisin puis `mv`) est vu en dix minutes au plus, et seule sa base est
  refusionnée. Un fichier refusé, ou qui cesserait de servir un membre servi
  aujourd'hui, laisse la surcouche courante en service ; il n'est pas reconstruit
  aux passages suivants tant qu'il ne change pas. Après avoir libéré un volume
  plein, redéposer ou redémarrer.
- **Retirer ou déplacer une surcouche** : retirer la variable, redémarrer,
  vérifier `off` dans `/health`, puis effacer dans le dossier de l'ancien fichier
  privé `restricted-*.merged-*.sqlite*`, `restricted-*.accepted.sqlite` et, si
  l'on renonce, la surcouche elle-même. Sinon environ 36 Mo et une copie complète
  de la famille restent sur le volume, et une variable reposée plus tard
  reprendrait l'ancienne copie acceptée. Effacer le seul fichier privé n'est PAS
  un retour arrière : la fusion déjà faite reste servie jusqu'au redémarrage.
- **Extraction sans téléchargement** : `npm run overlay -- extract --bic <copie>
  --compliance <copie> --out-dir <dossier hors de tout dépôt git>` (crée le
  dossier en 0700 ; refuse tout dépôt git ou copie de travail, un lien ou un lien
  dur en sortie ; lit des copies ; refuse sous un plancher ou sur une baisse de
  plus de 10 % d'un membre d'au moins 50 lignes sans `--allow-shrink`). Contrôle :
  `npm run overlay -- check`.
- **Seeders à sortie choisie**, pour le futur dépôt privé de rafraîchissement :
  `BIC_DB_PATH` (enrich, national, PRA), `COMPLIANCE_DB_PATH` (conformité),
  `SEED_FAMILY=restricted` (la famille seule), enchaînés par
  `npm run overlay:seed -- --kind bic|compliance --out <fichier>`. La sortie doit
  être hors de tout dépôt (`$RUNNER_TEMP` en CI), et `overlay:seed` pose
  `SEED_TMP_DIR` dans son dossier de travail : les téléchargements et la base de
  conformité en construction ne passent plus par `.tmp-bic-enrich/` et
  `.tmp-compliance/` du checkout (désormais ignorés par git). Sans ces variables
  (sans `SEED_FAMILY`, le mode public, depuis le 25/09/2026), les workflows publics
  écrivent des bases sans la famille et ne téléchargent aucun de ses membres.

## Ce que les surfaces publiques annoncent

- Pied de page, **corrigé le 22/08/2026** : il citait quatre sources sur treize et
  leur attribuait à toutes un rafraîchissement mensuel. Il nomme désormais les six
  registres bancaires **et** les listes de sanctions, chaque groupe avec **sa vraie
  cadence** — mensuelle pour les données bancaires (`refresh-bic.yml`, `0 3 1 * *`),
  hebdomadaire pour les sanctions et les registres EPC (`refresh-compliance.yml`,
  `0 3 * * 0`). Les deux cadences sont vérifiées sur les exécutions réelles.
- ⚠️ **Deux sources sont volontairement absentes du pied de page** :
  **SECO**, parce que son flux ne rapportait rien (voir plus haut ; servie par la
  surcouche depuis le 28/10/2026, annonce en attente), et **le GAFI**,
  parce que ses listes sont **statiques** — maintenues à la main dans
  `src/lib/compliance-static.ts` et datées par `FATF_AS_OF`. Le workflow les
  réinsère chaque semaine, ce qui n'est pas la même chose que les rafraîchir.
  Les ranger sous « hebdomadaire » aurait été faux.
- Accueil et `/llms.txt` : GLEIF, annuaire SWIFT, Bundesbank, SIX, NBP, EBA Step2.
- **Une seule attribution nommée, et elle est contractuelle** (posée le
  25/08/2026, en même temps que la donnée) : « Bank of England (List of Banks,
  \<mois\>) ». Elle figure sur le pied de page et le bandeau d'accueil dans les
  trois langues, sur les trois `llms.txt` (API + `frontend/public/llms.txt` +
  `frontend/public/llms-full.txt`) et dans les trois pages
  `docs/data-sources.mdx`. Sur le `llms.txt` de l'API le mois est **lu de la
  base** (`praAttribution()`), sur les fichiers statiques il est **épinglé par
  un test de garde** (`src/routes/pra-attribution.test.ts`) qui compare la
  chaîne écrite au `list_month` réellement chargé — sans quoi le mois pourrirait
  en silence au premier rafraîchissement, ce qui serait une violation de la
  permission et pas un simple défaut de fraîcheur.
- **Aucune autre licence n'est nommée sur aucune surface publique.**

## Ce qui reste à faire, par ordre de risque

1. **Établir les licences encore marquées ❌.** Six sur treize sont établies :
   GLEIF (CC0 pour les LEI, 23/08 ; licence SWIFT de la table BIC↔LEI, 24/09),
   Bundesbank, SIX BankMaster (23/08), puis **UE (CC BY 4.0)**, **OFAC
   (§105)** et **ONU** (24/08). **SwiftCodes n'en fait plus partie depuis le
   24/09/2026** : la MIT vient de l'auteur du dépôt, les droits de SWIFT ne
   sont pas établis (groupe B de `NOTICE`). Au 24/08, restaient **EBA
   Clearing** (« all rights reserved », aucun grant), **NBP**, **EPC** et le
   **GAFI** — les trois derniers derrière des murs anti-robot, voir la mesure
   ci-dessous. La position sur l'ONU est arrêtée depuis le 24/08 (voir la
   section citations), et une demande de permission est PARTIE à la FCA le
   même jour (`firm.queries@fca.org.uk`, leur adresse « Write to us »).

   ### 🚨 Le goulot est l'ACCÈS, pas le temps de lecture — mesuré le 24/08/2026

   Ces pages sont publiques et gratuites, et pourtant la moitié se refuse à
   toute lecture programmatique. Relevé en interrogeant chaque URL avec un
   User-Agent de navigateur réel :

   | Page de conditions | Mesure du 24/08 |
   |---|---|
   | Commission européenne | ✅ lue — **CC BY 4.0**, Décision du 12/12/2011 |
   | GAFI (`fatf-gafi.org/en/pages/terms-and-conditions.html`) | ✅ **lu le 26/08 via le navigateur de Claude-Alain** — data : commercial permis avec attribution |
   | EPC (`europeanpaymentscouncil.eu/terms-use`) | ✅ **lu le 26/08 (navigateur C-A)** — non commercial par défaut → lettre |
   | NBP (`nbp.pl/en/terms-of-use/`) | ✅ **lu le 26/08 (navigateur C-A)** — personnel non commercial → couvert par la lettre EWIB |
   | OFAC / Treasury | ⏳ joignable, la bonne page de conditions reste à situer |
   | EBA Clearing | ⏳ site joignable en 200 ; c'est l'URL de la page participants qui a changé, **pas** un 403 comme noté le 23/08 |

   ⚠️ **Un 200 n'est pas une preuve d'accès.** `nbp.pl/en/terms-of-use/` répond
   200 et sert un écran de détection de robot. Vérifier le CONTENU, jamais le
   code de statut : c'est exactement l'erreur que la règle « ne jamais annoncer
   sans la preuve » existe pour attraper.

   ⚠️ **Le contournement par archive n'existe pas ici** : `web.archive.org` est
   bloqué au niveau du harnais, pas du site.

   **Conséquence pour l'arbitrage :** un mur anti-robot ne dépend pas du modèle
   qui interroge. Aucune montée en puissance ne débloque ces quatre pages —
   seul un navigateur le fait. Les ranger parmi les tâches « à faire faire par
   un agent plus capable » serait une erreur de diagnostic.
2. ✅ **Pied de page aligné le 22/08/2026** — voir la section ci-dessus.
3. **Décider si les licences doivent être publiées.** Pour un acheteur qui
   passe par un service achats, une page qui nomme ses sources et leurs
   conditions est un argument ; son absence est une question de plus à traiter
   par mail.

## Piste GB — instruite le 24/08/2026, les deux sources sont « permission d'abord »

Le Royaume-Uni est le seul pays où une source nouvelle paierait vraiment (le
plus gros usage réel, zéro donnée d'institution autoritative — seul le modulus
Vocalink tourne). Les deux candidates ont été lues à la source :

**Bank of England / PRA — « List of Banks ».** Un CSV mensuel, ~300 banques
agréées, colonnes Firm Name / FRN / **LEI** (donc joignable à notre base GLEIF
sans heuristique de noms). Techniquement idéal. Mais **aucune mention de
licence** ni sur la page ni dans le fichier, et les conditions générales du
site disent :
> « You may (and unless otherwise specifically stated, such as in the case of
> the Rulebook and the Database […]) download, display or print the Resources
> for personal use or internal use within an individual organisation for
> **non-commercial purposes**. »
> — <https://www.bankofengland.co.uk/legal>

L'exception Open Government Licence du site vise la **Database statistique**
(« Reproduction of data in the Database is subject to the terms of the UK Open
Government Licence ») — pas les listes de firmes. Défaut = non commercial.

**FCA — Financial Services Register.** Les conditions générales interdisent
explicitement notre cas :
> « You must not use data from this site to provide a **data feed** to any
> comparison table or any other website without our written permission. »
> — <https://www.fca.org.uk/legal>

L'API du registre a peut-être ses propres conditions (la leçon SIX/Bundesbank :
la bonne règle n'est pas dans les CGU générales) — mais la page développeur
(`register.fca.org.uk/Developer/s/`) est une application Salesforce qui ne rend
**rien** sans JavaScript : à lire dans un navigateur, comme GAFI/EPC/NBP.

**Conclusion : la piste GB passe par une demande de permission écrite**, pas
par un import. Les deux demandes sont parties le 24/08/2026.

### ✅ 07/09/2026 — la FCA accepte l'usage décrit (Register API)

Après le détail de l'usage envoyé le 07/09 à 07 h 31 UTC (une requête = une firme, bloc nom / FRN /
statut / crédit « Source: FCA Financial Services Register » / date de récupération, ni comparateur ni
liste ni copie en masse, cache ≤ 24 h, pas d'endorsement, volume individuel sous les limites), le
Register Team a répondu le même jour à 07 h 39 UTC :

> « Based on what you've described, your approach is acceptable provided that usage remains in line with
> the Register API Terms of Use (See Register Terms of Use) and the applicable rate limits (which can be
> viewed in the API developer portal). We do not disallow using the data for commercial purposes. »

Quatre conditions, à porter dans le code le jour du branchement et rappelées dans notre remerciement du
même jour : (1) les Terms of Use du registre et les limites de débit publiées dans le portail, sans
contournement ; (2) **aucun usage marketing** (« using the data to target or market to entities contained
within the dataset ») ; (3) **nous sommes responsables de traitement (GDPR) pour la donnée reçue** ;
(4) exclusion de responsabilité de la FCA. Le service est une bêta throttlée, sans SLA, avec une API
améliorée annoncée pour 2027 et ses propres conditions le moment venu.

Ce que cela permet : le registre des firmes agréées (banques, EMI, PI, milliers d'entrées) servi **par
requête**, à la manière du bloc `pra_authorisation`, avec le crédit et la date sur chaque réponse.
Préalable technique : un compte sur le portail FS Developer (l'e-mail devient l'identifiant d'API), clé
posée sur Railway (`FCA_REGISTER_API_KEY`). La liste PRA de la Bank of England reste la source des ~300
banques ; le Register couvre le reste.

**07/09/2026 — branchement construit, en attente de la clé du portail.** `GET /v1/gb/firm/:frn`
(`src/routes/gb-firm.ts`, client et cache dans `src/lib/fca-register.ts`) est écrit, testé sans réseau et
documenté (OpenAPI `lookupGbFirm`, `/docs/gb-firms` EN/FR/DE, llms.txt). Tant que `FCA_REGISTER_API_KEY`
et `FCA_REGISTER_API_EMAIL` (l'e-mail du compte, identifiant de l'API) ne sont pas posées sur Railway, la
route répond `503 not_configured` avant toute lecture de clé ou de paiement, et n'apparaît pas dans la
table x402. Les quatre conditions sont dans le code : espacement des appels (une requête en vol, 1 100 ms
entre deux, une seule attente sur 429 — 🚨 constante à aligner sur la limite publiée dans le portail le
jour de la clé ; les clients tiers rapportent dix requêtes par dix secondes) ; test `marketing-guard`
qui rougit si un module CRM ou de prospection importe le client ; seule la ressource `/Firm/{frn}` est
appelée, jamais `/Individuals` ; exclusion de responsabilité de la FCA sur chaque réponse. Schéma confirmé
sans le portail (SPA illisible) par trois clients open source qui enregistrent de vrais échanges :
CyborgFinance/FCARegisterLaravel (en-têtes `x-auth-email` / `x-auth-key`, exemple `Firm/{FRN}`),
release-art/fca-api (table des codes `FSR-API-02-01-00` trouvé / `-11` absent / `-21` requête invalide,
échanges du 27/02/2026), craigpotter/fca-php-sdk (absence enregistrée le 14/06/2023 : HTTP 200,
`Data: null`). Une absence est servie `200 found:false`, facturée et mise en cache comme une réponse
(un 404 serait remboursé par le middleware de clé et jamais réglé par x402 : chaque absence gratuite
ferait de la route un balayeur de l'espace des FRN aux frais du registre). **Tranché le 07/09 au soir :
la marge « stale » est à zéro** (`FCA_STALE_GRACE_MS = 0`) : l'usage décrit à la FCA dit « cache ≤ 24 h »,
donc une copie de plus d'un jour n'est jamais servie, panne ou pas — la route répond 502 et dit que le
registre est indisponible. Rouvrir la marge suppose d'écrire d'abord à la FCA.

### ✅ 08/09/2026 — la Hellenic Bank Association accepte la réutilisation commerciale des fichiers HEBIC

Lettre du lot 2 partie le 08/09 à 10 h 40 UTC (adresse générale de la HBA) ; réponse d'un Senior Director de
l'association à 11 h 16 UTC, trente-six minutes plus tard :

> « Indeed, IBANforge can reuse HEBIC files in its API responses normalised and credited as "Source: Hellenic
> Bank Association (HEBIC)" explicitly stating the following Important Note "HBA is not responsible for the
> accuracy of the data given by the banks. HBA has the right to make any adjustments when necessary and is not
> responsible for any misuse of the Greek Banking System (HEBIC) index". »

Deux conditions, à porter dans le code le jour du branchement : (1) le crédit exact « Source: Hellenic Bank
Association (HEBIC) » ; (2) **l'Important Note reproduite en entier** sur
chaque réponse qui sert une donnée HEBIC (champ `notice` du bloc registre, jamais résumée) et dans la
documentation. Remerciement envoyé le 08/09 avec le rappel des deux conditions.

**Précision de la HBA reçue le 14/09/2026 : le fichier est partiel pour les émetteurs d'IBAN grecs.**
Les codes HEBIC ne sont pas attribués aux établissements de paiement et de monnaie électronique qui
émettent des IBAN grecs. Pour leurs codes à trois chiffres, la HBA renvoie à la Bank of Greece,
autorité compétente : <https://www.bankofgreece.gr/en/main-tasks/supervision/supervised-institutions>.
Ce renvoi ne constitue ni une liste complète déjà vérifiée ni une autorisation de réutiliser une autre source.

Ce que le fichier permet : confirmer l'établissement et l'adresse associés à un code bancaire présent
(positions 5 à 7 de l'IBAN). **Une absence ne prouve jamais que le code n'existe pas.** L'intégration doit
donc suivre `NON_EXHAUSTIVE_REGISTERS`, avec `authoritative: false`, sans verdict `not_allocated` déduit
de cette seule absence. Le fichier des agences est distinct ; la présence du code bancaire ne valide pas
les chiffres de l'agence. Source : <https://www.hba.gr/info/hebicmap>.

**Édition, pas date inventée.** La HBA confirme le 14/09 qu'elle ne fournit aucune date exacte de publication.
La page nomme l'édition « 2026 B' τρίμηνο » (2026 T2), encore visible à la relecture du 14/09. Citer
l'édition et la date de consultation, en les distinguant ; ni la réponse reçue ni la consultation ne sont
la date de publication du fichier.

Le chantier grec existait sur des branches locales (`registre-gr-*`, 09/09/2026) qui traitaient HEBIC
comme un registre qui fait foi et l'écrivaient dans la base publique. **Repris le 07/10/2026 depuis
`main`, autrement** : chemin partiel, fichier privé, voir la section « HBA : l'index HEBIC grec (import
privé) » en fin de fichier. Les anciennes branches ne sont ni relancées ni publiées.

### ✅ 10/09/2026 — Betaalvereniging Nederland confirme la réutilisation de sa liste BIC

Réponse initiale du 31/08/2026, retransmise le 10/09 et relue le 14/09 : la liste BIC peut être utilisée
gratuitement, sans accord de licence formel, avec **attribution à Betaalvereniging Nederland** et une
**mise en garde indiquant qu'un BIC ou un code bancaire peut être modifié, retiré ou ajouté à tout moment**.
L'association ne garantit pas l'exactitude permanente de la liste. Ces conditions devront accompagner
les données lors de leur utilisation ; cette permission n'établit pas à elle seule l'exhaustivité du registre.

L'association indique que son flux RSS constitue le seul historique des changements et qu'il remonte
à au moins treize mois au moment de sa réponse. Ne pas en déduire une profondeur historique garantie
ou une archive complète disponible depuis une autre source. La présente entrée consigne les conditions ;
elle ne déclare aucun nouvel import ni modification de l'API.

### ✉️ 16/09/2026 — quatre lettres parties (OeNB, BNB, Finance Finland, EBA CLEARING), et la position en attendant

Décision de Claude-Alain du 16/09/2026 sur l'audit du jour (« on assume et on écrit, on avisera ensuite selon
les réponses ») : les quatre registres servis sans condition d'usage lue reçoivent le même modèle de lettre que
la Bank of England, la Slovaquie et la Grèce (qui a marché trois fois sur trois). Envoyées le 16/09 au soir depuis
`claude-alain@ibanforge.com` par le relais du CRM, consignées dans l'espace Correspondances (quatre correspondants
créés) :

| Destinataire | Adresse | Objet de la demande |
|---|---|---|
| Oesterreichische Nationalbank | oenb.info@oenb.at | permission de réutiliser le SEPA-Zahlungsverkehrs-Verzeichnis (CSV), la licence data.gv.at s'applique-t-elle, formule d'attribution |
| Banque nationale de Belgique (Protocol Secretariat) | info@nbb.be | permission de réutiliser la liste des bank identification codes, formule d'attribution |
| Finance Finland | ffi@financefinland.fi | permission de réutiliser la liste des codes d'établissements monétaires, attribution, notification des nouvelles éditions ou forme lisible par machine |
| EBA CLEARING | clearing@ebaclearing.eu | permission d'utiliser la liste des STEP2 SCT reachable PSPs comme source de l'annuaire BIC ; une **précision** envoyée quelques minutes après la première lettre, qui décrivait l'usage de façon trop large (« réponse SEPA ») : la liste sert de source de noms pour des BIC qu'aucun autre annuaire ne nomme, moins de deux cents |

Position tant qu'aucune réponse n'est arrivée : les quatre sources restent servies **avec crédit et date**, rien
n'est redistribué ni altéré ; une réponse négative entraîne le retrait des lignes concernées, comme pour
AusPayNet. Bulgarie : rien à demander, la BNB a déjà répondu (27/08, ci-dessus dans le tableau). Réponses à
surveiller dans l'entrant (le CRM les rattache aux correspondants).

### ⛔ 03/09/2026 — AusPayNet refuse la réutilisation du répertoire BSB

Refus explicite, relu le 14/09/2026, de l'usage proposé : extraire le CSV BSB public, le normaliser et
redistribuer ses données dans l'API commerciale IBANforge, même avec attribution. AusPayNet invoque les
conditions de son site et son rôle de gestionnaire des codes.

**Aucune donnée issue de ce fichier ne doit être importée, stockée ou servie par IBANforge.** Ne pas
traiter AusPayNet comme un registre autoritatif ni contourner le refus par une copie du même fichier.
Cette interdiction porte sur cette source et cet usage ; elle ne préjuge pas des droits d'une autre
source australienne indépendante, qui exigerait sa propre vérification. Aucune intégration BSB n'est
introduite par cette mise à jour documentaire.

### ✅ 25/08/2026 — la Bank of England a accordé la permission

Réponse du service Engagement and Enquiries de la Bank of England, reçue le
25/08/2026 :

> « The information is publicly available on the Bank's website, and we have
> no objection to the use you describe, provided appropriate attribution to
> the Bank of England is maintained. »

Le périmètre couvert est celui décrit dans la demande et repris mot pour mot
dans leur réponse : la **List of Banks mensuelle de la PRA comme source de
référence dans le service d'API**, avec attribution à la Bank of England
**et au mois de publication de la liste**. La permission est donc
conditionnelle et son périmètre est précis — un usage qui sortirait de cette
description (revente du fichier brut, par exemple) n'est pas couvert.

✅ **Ingestion faite le 25/08/2026, avec l'attribution posée dans le même
commit** — c'était la condition du oui, pas une étape suivante.

- `scripts/seed-pra-banks.ts` (`npm run db:seed-pra`) télécharge
  `banks-list-YYMM.csv`, remonte jusqu'à deux mois en arrière si le mois courant
  n'est pas encore publié, et **abandonne sans rien casser** (log + sortie 0,
  table intacte) si le téléchargement, le parse ou le plancher de cohérence
  échoue — même doctrine que Vocalink plus haut. Il ne droppe jamais la table
  avant d'avoir un parse complet en main.
- Table `pra_banks` dans `data/bic.sqlite` : 281 établissements en 2026-08,
  quatre sections (`uk_incorporated` 148, `non_uk_branch` 120,
  `gibraltar_branch` 6, `eea_sro_branch` 7). Le mois est **lu du préambule du
  fichier** (« List of PRA-regulated Banks as at  01 August 2026 », deux espaces
  après « at »), jamais de l'horloge : une attribution au mauvais mois est la
  seule erreur irrattrapable de ce chantier.
- Servi dans `pra_authorisation` sur `/v1/bic/:code` et sur la validation d'un
  IBAN GB. **Jointure par LEI uniquement, jamais par nom.**
- 🚨 **La section des succursales publie le LEI du SIÈGE** (son en-tête de
  colonne le dit : « Head Office LEI »), et GLEIF rattache ce LEI à tous les BIC
  de la maison mère dans le monde. Mesuré sur la base réelle au moment de
  l'ingestion : une jointure LEI sans portée touchait **1 100 lignes BIC hors
  GB/GI** — autant de réponses payantes annonçant un agrément britannique sur un
  BIC de Francfort ou de Tokyo. Le bloc n'est donc servi que pour les BIC **GB**
  (plus **GI** pour la section Gibraltar).
- **Aucune branche négative.** Le préambule du fichier dit lui-même qu'il « does
  not supersede the Financial Service Register », et la liste ne couvre qu'un
  agrément (recevoir des dépôts). Une absence ne produit **aucun bloc**, jamais
  `authorised: false`.

La FCA, elle, a accusé réception le 24/08 (dossier ouvert, réponse de fond
promise sous 2 jours ouvrés) — son registre des firmes est un périmètre
distinct de la liste des banques, les deux démarches restent utiles.

## EBA — registre PSD2 des établissements de paiement et de monnaie électronique

Ingéré le 26/08/2026. La « copie d'or » que l'EBA republie chaque jour :
329 122 entités, dont 4 416 agréments utiles sur 30 pays.

**Licence.** « Reproduction of all EBA material on this site is authorised,
provided the source is acknowledged » — <https://www.eba.europa.eu/legal-notice>.
L'attribution est la condition, donc `source` et `as_of` sont des **colonnes
stockées** servies sur chaque surface, jamais des littéraux : la copie change
tous les jours, une date écrite en dur est une attribution périmée dès le
lendemain.

**Intégrité — la seule source du corpus qui se prouve.** Le manifeste
(`euclid.eba.europa.eu/register/api/filemetadata`) publie le SHA-256 du ZIP du
jour, et le ZIP contient un second SHA-256 pour le JSON qu'il transporte. Le
seeder vérifie **les deux**. Un écart laisse `psd_entities` intacte et sort en 0
— même doctrine que la PRA : un téléchargement tronqué ne remplace jamais de
bonnes lignes.

**Volumétrie.** Le JSON pèse 217 Mo une fois décompressé, ce qui exclut un
`JSON.parse`. Le seeder scanne le flux d'inflate en comptant les accolades et
n'émet qu'une entité à la fois (`DepthTwoScanner`). Il ne s'appuie pas sur
l'indentation : un reformatage en amont viderait silencieusement un lecteur
ligne à ligne.

**Ce qui est gardé.** 5 types sur 9. `PSD_AG` (322 467 agents, 98 % du fichier)
n'émet pas d'IBAN ; `PSD_BR` (succursales) ne porte **aucun** code national —
mesuré : 0 sur 244, la jointure serait impossible par construction ;
`PSD_EXC` et `PSD_ENL` ne sont pas des agréments.

| type EBA | stocké comme | lignes |
|---|---|---|
| `PSD_EPI` | `exempted_payment_institution` | 2 758 |
| `PSD_PI` | `payment_institution` | 1 014 |
| `PSD_EMI` | `emi` | 427 |
| `PSD_AISP` | `aisp` | 129 |
| `PSD_EEMI` | `exempted_emi` | 88 |

### 🚨 Le fichier n'a NI BIC NI LEI — et un seul pays est servi

Vérifié exhaustivement sur les 217 Mo : les entités portent treize clés de
propriétés, **aucune n'est un identifiant que cette API sait déjà joindre**. La
seule jointure candidate vers un IBAN est donc `pays + code national de
référence` — or ce code est celui sous lequel l'autorité nationale classe un
agrément, ce qui n'est presque jamais le code que porte l'IBAN du pays.

Mesuré pays par pays contre les codes banques que nous détenons déjà (carte
curée, BLZ Bundesbank, registres AT/BE) :

| pays | lignes | largeur code IBAN | conformité de format | recouvrement | verdict |
|---|---|---|---|---|---|
| **ES** | 112 | 4 | **100 %** | 1, et il concorde | ✅ **SERVI** |
| PT | 17 | 4 | 82 % | 0 | écarté |
| HR | 21 | 7 | 19 % | 0 | écarté |
| PL | 2 449 | 8 | 0 % | 0 | écarté — NIP (10 chiffres) |
| NL | 226 | 4 | 0 % | 0 | écarté — référence DNB `R203521` |
| CZ / SK | 179 / 16 | 4 | 0 % | 0 | écarté — IČO (8 chiffres) |
| LT | 178 | 5 | 0 % | 0 | écarté — `LB000237` |
| FR | 130 | 5 | 0 % | 0 | écarté — SIREN (9 chiffres) |
| DE | 95 | 8 | 0 % | 0 | écarté — n° BaFin (6 chiffres), pas la BLZ |
| MT / IE | 91 / 70 | 4 | 0 % | 0 | écarté — `C106255`, `C58301` |
| IT | 80 | 5 | 0 % | 0 | écarté — codice fiscale (11) |
| CY | 52 | 3 | 0 % | 0 | écarté — `115.1.2.5` |
| LU | 39 | 3 | 0 % | 0 | écarté — `Z00000035` |
| AT | 9 | 5 | 0 % | 0 | écarté — n° FMA `481488x` |
| SE, FI, DK, BE, NO, LV, EE, HU, BG, RO, GR, SI, IS, LI | — | — | 0 % | 0 | écarté — n° d'entreprise ou fiscal |

**Pourquoi l'Espagne est démontrée, et pas seulement plausible :**

1. Les 112 codes espagnols font **exactement 4 chiffres**, la largeur qu'un
   IBAN ES porte en positions 1-4.
2. Les plages suivent les types **sans exception** : 67xx = les 12 `PSD_EMI`,
   68xx/69xx = les établissements de paiement et AISP, 86xx-88xx = des entités
   dont les noms publiés se terminent **tous** par « E.F.C. » (Establecimiento
   Financiero de Crédito). Ce dernier point est décisif : il est confirmé par le
   texte du registre lui-même, sans référence à nos données. C'est bien le
   **código de entidad du Banco de España** qui est publié ici.
3. Les banques espagnoles vivent en 0xxx-3xxx. **Zéro** des 112 codes PSD n'y
   entre — les plages sont disjointes, donc ce registre ne peut pas décrire une
   banque comme un établissement de paiement.
4. Le seul code présent des deux côtés concorde : 6717 = « BNEXT ELECTRONIC
   ISSUER, E.D.E. » ici et `BNXTESM2` dans notre carte curée, construite
   indépendamment. L'autre clé espagnole hors plage bancaire que nous
   détenions, 6723 (Modulr Finance B.V. Sucursal en España), est absente pour
   une raison **structurelle et non contradictoire** : c'est une *succursale*,
   et les succursales sont des lignes `PSD_BR`, qui ne portent aucun code.

Le Portugal est le meilleur candidat suivant et reste écarté : 4 chiffres, la
bonne largeur, mais 17 entités, aucun recouvrement, et des codes éparpillés sur
1800/32xx/75xx/81xx/82xx/87xx au lieu de la plage réservée unique que montre
l'Espagne. **Plausible n'est pas démontré.** Malte est écarté pour une raison
plus tranchante : un code banque maltais *est* une abréviation à 4 lettres du
nom de l'établissement, donc les deux abréviations MFSA qui « matchent » sont
exactement la coïncidence de nom que `pra-banks.ts` refuse de joindre.

### Ce qui est servi

- `scripts/seed-eba-psd.ts` (`npm run db:seed-psd`), branché sur
  **`refresh-bic.yml`** (mensuel) et non sur le `refresh-compliance.yml`
  hebdomadaire : `psd_entities` vit dans `data/bic.sqlite`, or le workflow
  hebdomadaire ne stage que `data/compliance.sqlite`. L'y mettre reviendrait
  soit à courser l'autre job sur le même fichier, soit — pire, parce que c'est
  silencieux — à semer une table jamais commitée.
- Bloc `psd_registration` sur la validation d'un IBAN : `entity_type`, `name`,
  `country`, `competent_authority`, `source`, `as_of`. **`source` et `as_of`
  sont obligatoires et verrouillés par un test** qui parcourt tous les codes
  servis, pas un échantillon : un bloc sans source est une infraction à la
  licence, pas un champ manquant.
- `issuer.type` peut être **rempli, jamais écrasé** : seule une classification
  `default` — une hypothèse, pas un constat — cède la place, et la nouvelle
  valeur `classification: 'register'` dit d'où vient le verdict. Seuls `emi` et
  `payment_institution` bougent un type d'émetteur ; un AISP n'émet rien et les
  deux types « exempted » sont des **dispenses** d'agrément, pas des agréments.
- **Aucune branche négative.** Le disclaimer du registre dit lui-même qu'il
  « has no legal significance » et qu'un établissement omis reste agréé. Une
  absence ne produit **aucun bloc**, jamais `registered: false`.
- La mesure est encodée en test contre la table semée : conformité de format
  espagnole ≥ 95 % (seuil), et **zéro** code PSD dans la plage bancaire
  0xxx-3xxx (invariant dur — c'est celui dont l'échec produirait un faux
  positif payant). Un refresh qui dégrade la correspondance rougit.

⚠️ **Le score de `/v1/iban/compliance` bouge pour ces IBAN, volontairement.**
`calculateRiskScore` ajoute +10 pour `emi` et +15 pour `payment_institution`.
Mesuré avant/après sur la base réelle :

| IBAN | avant | après |
|---|---|---|
| ES…6702 (EMI agréé) | `issuer_type: null`, score 10, `low` | `emi`, score 20, `medium`, flag `emi_issuer` |
| ES…6802 (EP agréé) | `issuer_type: null`, score 10, `low` | `payment_institution`, score 25, `medium` |
| ES…2100 (CaixaBank) | `bank`, score 0, `low` | **inchangé** |

C'est la prémisse du produit qui fonctionne, pas une régression : un IBAN émis
par un établissement de monnaie électronique porte un risque de contrepartie
qu'un IBAN bancaire n'a pas, et jusqu'ici les IBAN de monnaie électronique
espagnols étaient notés comme si l'on ne savait rien d'eux. Un établissement de
crédit n'est pas touché. Épinglé par un test, parce que c'est une surface
**payante** et qu'un score qui bouge en silence se remarque chez le client
avant de se remarquer ici.

## ✅ 26/08/2026 — les quatre pages murées, lues par Claude-Alain (captures/collages navigateur)

Les murs anti-robots (403 GAFI/EPC, mur NBP, SPA FCA) sont tombés par le bon
outil : le navigateur de Claude-Alain. Quatre verdicts, cités mot pour mot.

**GAFI / FATF — ✅ EXPLOITABLE, usage commercial expressément permis.**
> « Permitted Use – Except where additional restrictions apply as stated
> above, you can extract from, download, copy, adapt, print, distribute,
> share and embed data for any purpose, **even for commercial use**. You
> must give appropriate credit to the FATF by using the citation associated
> with the relevant data, or, if no specific citation is available […]:
> FATF (year), (dataset name), (data source) DOI or URL (accessed on (date)). »
> — Terms, Conditions and Disclaimers, section 2 « Data », fatf-gafi.org, lu le 26/08/2026

Conditions : attribution au format ci-dessus, à RÉPERCUTER en cascade dans
toute sous-licence ; jamais le logo ; jamais d'implication d'endossement.
Le contenu écrit (hors data) est en CC BY 4.0. Attribution posée le 26/08
sur les pages data-sources publiques (3 langues).

**Formule remplie le 24/09/2026** (l'ancienne formule publiée n'avait ni
l'année ni une date de consultation) :

> FATF (2026), High-Risk and Other Monitored Jurisdictions, FATF public statements of the October 2026 plenary, https://www.fatf-gafi.org (accessed on 3 November 2026).

Elle est construite par `fatfCitation()` à partir de `FATF_AS_OF` (mois de la
plénière) et de `FATF_ACCESSED_ON` (jour de lecture des déclarations du GAFI :
le 03/11/2026, lu dans un navigateur, le site répondant 403 aux scripts, pour la
plénière des 28-30 octobre ; auparavant le 10/07/2026, commit `766d711d`, pour
celle des 17-19 juin), dans `src/lib/compliance-static.ts`. Les trois pages
data-sources et `NOTICE` ne peuvent pas appeler la fonction :
`src/routes/fatf-attribution.test.ts` les épingle sur elle (ce fichier
compris), et échoue si la date de consultation précède l'ouverture de la
plénière (`FATF_PLENARY_OPENED_ON`, le 28/10/2026 pour la plénière d'octobre).

**EPC — ❌ NON COMMERCIAL par défaut → permission d'abord.**
> « In principle, the information contained in this website can be
> reproduced, redistributed and transmitted for **non-commercial purposes**,
> as long as the EPC as its source is acknowledged. »
> — Disclaimer, europeanpaymentscouncil.eu, lu le 26/08/2026

Vérifié le même jour : les CSV des registres (sct, sct_inst, sdd_core, vop)
ne portent AUCUNE condition interne — le disclaimer du site gouverne.
Les rulebooks exigent une approbation écrite préalable (nous ne les
reproduisons pas). → Demande de permission à écrire à secretariat@epc-cep.eu
(adresse publiée dans le disclaimer), sur le modèle Bank of England.
Les registres EPC alimentent aujourd'hui sepa/vop_participant : statut à
clarifier par la lettre, position documentée ici en attendant.

**NBP — ❌ usage personnel NON COMMERCIAL.**
> « Narodowy Bank Polski makes no objections to saving files, copying pages
> in full or in part or making printouts for personal use, provided that
> they do not serve commercial purposes. »
> — Terms of Use, § 1.6, nbp.pl, lu le 26/08/2026

Nos 21 lignes NBP dans bic.sqlite ne sont pas couvertes par ce texte. La
demande déjà envoyée au helpdesk NBP (26/08, au sujet d'EWIB) couvre la
question ; si la réponse est négative, retirer les 21 lignes.

**FCA Developer — la page des conditions API reste illisible (SPA), mais
l'Accessibility Statement livre un canal : RegisterAPISupport@fca.org.uk.**
La réponse de fond au dossier ouvert (#212491959) reste la voie principale.

## ✅ 07/09/2026 — deux contradictions de l'atlas tranchées (PL, GL)

L'atlas des sources d'août 2026 laissait deux questions ouvertes « à trancher avant toute promesse ».

**Pologne — le code banque de l'IBAN est le numéro de règlement à huit chiffres, pas le
numéro d'institution.** Le RIAD de la BCE identifie une banque polonaise par son numéro
d'institution (trois chiffres, `PL00105` = ING Bank Śląski dans la liste des MFI) ; l'EWIB de la
NBP porte le *numer rozliczeniowy* complet (huit chiffres : trois d'institution, quatre d'unité,
un de contrôle). L'IBAN porte les huit. Position : `bank_code_check.value` reste le numéro de
règlement (positions 5-12 de l'IBAN), vérifié contre la carte composite (`authoritative: false`)
tant que la NBP n'a pas répondu à la demande de réutilisation d'EWIB (26/08, relance prévue
le 10/09). Ce que la carte ne pouvait pas dire, le chiffre de contrôle le dit : il est calculé
sur les sept premiers chiffres avec les poids 3, 9, 7, 1, 3, 9, 7, complément de la somme
modulo 10 (`src/lib/pl-settlement-number.ts`). L'ordonnance qui le définit (Zarządzenie
nr 7/2017 Prezesa NBP w sprawie sposobu numeracji banków i rachunków bankowych, texte
consolidé du 30/08/2019, modifié le 03/12/2025) n'est lisible ni sur nbp.pl (mur anti-robot)
ni dans la base juridique qui la sert (payante) : l'algorithme est épinglé par les numéros
publiés qu'il reproduit (10100000 NBP, 10201026 PKO BP, 10901014 Santander/Erste, 11402004
mBank), dans le test du module. Servi comme bloc `check_digit` à côté du verdict, jamais comme
`not_allocated` : une impossibilité structurelle et le silence d'un registre sont deux réponses
différentes.

**Groenland — Grønlandsbanken, c'est 6471, et 1601 n'existait nulle part.** Trois citations
convergentes mais périmées (PDF Finanstilsynet 2008, 2009, 2011) donnaient 6471 ; « 1601 »
n'avait aucune source primaire et figurait pourtant dans notre carte curatée
(`GL:1601 → GRENGLGXXXX`, commit e6a99891), servi comme `verified`. Tranché par deux sources
actuelles et indépendantes : le registre des banques de la Finanstilsynet (Bilag 5.1,
`cdn.finanstilsynet.dk/finanstilsynet/media/44631/Bilag5_1PI.pdf`, Grønlandsbanken A/S sous
le reg.nr. 6471) et le compte que publie une institution publique groenlandaise (Grønlands
Nationalmuseum & Arkiv, `da.nka.gl/arkivet/serviceydelser/` : « Grønlandsbanken, kontonummer
6471-100-155-5 ») ; l'exemple officiel du registre IBAN pour GL (`GL89 6471 0001 0002 06`)
porte le même numéro, et GLEIF connaît GRENGLGX comme Grønlandsbanken, Nuuk. Fait :
`GL:6471 → GRENGLGXXXX` ajouté, `GL:1601` retiré. `GL:6460 → FIFBFOTXXXX` (BankNordik,
même numéro que son entrée FO) est laissé tel quel : le numéro est celui de la banque, pas
d'un pays, et rien ne le contredit.

## Sources écartées, et pourquoi

| Source | Motif |
|---|---|
| OpenSanctions ISO 9362 | licence non commerciale |
| baumerdev/bankdata-germany | AGPL |
| maranemil/swift-bic-all | licence inconnue, données obtenues par moissonnage |

**How to apply :** ce fichier se recompte, il ne se recopie pas.
`sqlite3 data/bic.sqlite "SELECT source, COUNT(*) FROM bic_entries GROUP BY source"`
et `sqlite3 data/compliance.sqlite "SELECT source_list, COUNT(*) FROM sanctioned_entities GROUP BY source_list"`
donnent les deux tableaux du haut.


---

## BCE + Banco de España — l'identité officielle (`official_identity`)

**Statut : ✅ licences lues à la source le 26/08/2026, ingestion faite le même
jour.** Les deux publient quotidiennement ; les deux imposent la même condition
inhabituelle, et c'est elle qui a dicté la forme du bloc servi.

### Ce qui a été lu, mot pour mot

**BCE** — https://www.ecb.europa.eu/services/disclaimer/html/index.en.html :

> « When such information is distributed or reproduced, it must appear
> accurately and the ECB must be cited as the source. »

> « Where the information is incorporated in documents that are sold (regardless
> of the medium), the natural or legal person publishing the information must
> inform buyers, both before they pay any subscription or fee **and each time
> they access** the information taken from this website, that the information
> **may be obtained free of charge** through this website. »

🚨 **L'octroi commence par « Subject to the exception below »** — clause lue
jusqu'au bout le 26/08/2026, parce qu'une licence dont on ne lit que les
conditions et pas l'exception n'est pas une licence lue. L'exception ne nous
concerne pas :

> « **As an exception to the above**, any reproduction, publication or reprint,
> in whole or in part, of **documents that bear the name of their authors**, such
> as ECB Working Papers and ECB Occasional Papers, in the form of a different
> publication (whether printed or produced electronically) is permitted only
> with the explicit prior written authorisation of the ECB or the authors. »

Elle vise les **publications signées** (Working Papers, Occasional Papers). La
liste quotidienne des IFM est un jeu de données statistique sans auteur : elle
tombe dans l'octroi libre, sous les quatre conditions ci-dessus.

**Banco de España** — https://www.bde.es/wbe/en/pie/aviso-legal/ :

> « Any distribution or reproduction of information disseminated on the Banco de
> España website shall be carried out **faithfully, without any manipulation or
> alteration of the content**, and the Banco de España shall always be cited as
> the source. »

> « When such information is incorporated into documents or other media that are
> to be sold or transferred for consideration, the individual or legal entity
> publishing or disseminating the information by whatever means, shall inform
> buyers and/or transferees that the information **may be obtained free of
> charge** from the Banco de España website, both before they pay any
> subscription or fee **and on each occasion** that the information taken from
> the Banco de España website is made available to them. »

> « The Banco de España shall not be liable for any loss or damage resulting
> from decisions taken on the basis of the information published on this site. »

🚨 **Écart assumé par rapport au cadrage initial du chantier**, qui réservait la
mention « gratuit à la source » à la BCE : le Banco de España impose exactement
le même devoir, dans les mêmes termes, dès que la donnée est vendue. L'API est
vendue. Les **deux** blocs portent donc la mention, chacun pointant vers son
propre site.

### Ce que ça impose au code

- La mention ne peut pas vivre sur une page de documentation : « à chaque
  accès » veut dire **dans chaque bloc de chaque réponse**. `source`,
  `free_of_charge` et `as_of` sont donc des champs **non optionnels** de
  `OfficialIdentity`, et `src/lib/official-identity.ts` en est le seul
  constructeur.
- Un test sérialise chaque bloc possible et échoue s'il manque la phrase, la
  source ou la date (`src/lib/official-identity.test.ts`). Il porte sur la
  **phrase**, pas sur le nom du champ : un renommage qui perdrait la mention ne
  peut pas le passer.
- `authoritative` est typé **littéral `false`** : `authoritative: true` est une
  erreur de compilation, pas une remarque de revue. Les deux publient en
  **relais** — l'attribution des codes reste aux autorités nationales — et le
  Banco de España décline toute valeur probatoire.
- Le bloc est **purement informationnel et additif** : il ne touche ni `valid`
  ni `bank_code_check`. Un test le verrouille explicitement. Faire passer l'une
  de ces deux sources par `NATIONAL_REGISTERS` (dans `src/lib/enrich.ts`) aurait
  posé `authoritative: true` et transformé une absence en `not_in_register` —
  une affirmation qu'aucun des deux ne soutient.

### Ingestion

- `scripts/seed-ecb-mfi.ts` (`npm run db:seed-mfi`) alimente les deux tables et,
  comme le seeder PRA, **abandonne sans rien casser** (log + sortie 0, table
  intacte) sur échec de téléchargement, de parse ou de plancher de cohérence.
- **BCE** : `mfi_csv_YYMMDD.csv`, **UTF-16LE avec BOM, séparateur tabulation**,
  CRLF — malgré l'extension `.csv`. Lu en UTF-8 le fichier se découpe quand même
  en champs : la panne est silencieuse, d'où le contrôle d'en-tête sur les 14
  colonnes attendues. Publié **les jours ouvrés seulement** ; le seeder remonte
  jusqu'à 4 jours. Un fichier absent répond **404 avec ~97 Ko de page d'erreur
  HTML**, donc le test est `response.ok`, jamais la taille.
- **`list_date` ne vient jamais de l'horloge.** Côté BCE c'est la date du nom du
  fichier qui a répondu 200 ; côté Banco de España c'est l'en-tête HTTP
  `Last-Modified` (le fichier n'est daté ni dedans ni dans son URL) — et **si
  cet en-tête manque, l'ingestion est abandonnée** plutôt que datée du jour.
- **Banco de España** : CSV virgule, UTF-8 BOM, chaque champ **rembourré de
  centaines d'espaces** (export à largeur fixe déguisé en CSV). Un code non
  trimé ne joint rien, silencieusement et pour toujours.

### La jointure, et ce qui a été refusé

- **Par LEI** (`/v1/bic/:code`) : sans portée pays, **contrairement à
  `pra_authorisation`**. Ce bloc dit **qui est** le titulaire du LEI, pas ce
  qu'il a le droit de faire quelque part ; une identité légale ne change pas
  selon le BIC par lequel on est entré. Le fan-out est réel et va dans l'autre
  sens : mesuré le 26/08/2026, 232 des LEI de la liste portent **plusieurs
  BIC8** (un seul en couvre 42, dans autant de pays), donc une ligne répond
  légitimement à beaucoup de lookups. Aucune ambiguïté inverse : le fichier ne
  contient **aucun LEI en double**.
- **FR** : le code RIAD est `FR` + le **code banque à 5 chiffres** (`FR30004` =
  BNP Paribas — vérifié aussi sur Société Générale, LCL, La Banque Postale). La
  colonne `national_bank_code` n'est remplie **que** pour les lignes FR.
- 🚨 **La forme ne suffit pas, le pays est obligatoire.** Sur le fichier réel,
  1 240 lignes allemandes et 569 polonaises ont la **même forme** `XX` +
  5 chiffres — et `DE07802` est une Bausparkasse dont le BLZ est 60430000, pas
  07802. Servir le nom d'un établissement allemand derrière un IBAN français,
  sur un appel payant, est exactement ce que ce garde-fou empêche.
- **ES** : la colonne `SUPERVISORY CODE` du Banco de España publie le **code
  banque à 4 chiffres nu** (0182 = BBVA). Quatre lignes publient des codes du
  type `FI2680` — des fonds monétaires, pas des banques : filtrées par
  `/^\d{4}$/`. Corroboration utile : 227 des codes RIAD espagnols de la BCE
  coïncident avec ceux du Banco de España, mais c'est bien le Banco de España
  qui publie l'espace de codes et dont la formule d'attribution est reproduite.
- ❌ **Portugal non implémenté** : l'heuristique de mapping qui circule n'est
  documentée nulle part par la BCE. Une règle non documentée n'a pas sa place
  derrière une réponse payante.
- 🚨 Deux lignes portent `E$` en pays (la BCE elle-même et la BEI) : ce n'est
  pas un code ISO. Stocké tel quel, aucune contrainte `CHECK` sur la colonne, et
  aucun chemin par code national ne peut l'atteindre.

### Attribution servie

Le crédit vit **dans la base**, jamais en dur : `getEcbMfiCount()`,
`getBdeMfiCount()`, `getEcbListDate()` et `getBdeListDate()` alimentent
`/llms.txt`. La formule espagnole est reproduite mot pour mot :

> Own elaboration based on data from the Banco de España website (www.bde.es)


## NBS — le prevodník slovaque (`national_bank_codes`, pays SK)

Ingéré le **06/09/2026**. Page officielle, stable :
<https://nbs.sk/en/payments/general-information/directories-and-registers/directory-identification-codes-domestic-payment-system-in-sr/>

### Ce qui a été lu, mot pour mot

Conditions d'utilisation du site, titre « Podmienky používania », lues à la
source le **06/09/2026** :

> « Informácie zverejňované na internetovej stránke NBS je povolené ukladať,
> rozmnožovať a ďalej používať* bez predchádzajúceho súhlasu Národnej banky
> Slovenska. Národná banka Slovenska však musí byť uvedená ako zdroj týchto
> informácií a príslušný elektronický súbor nesmie byť obsahovo ani inak
> pozmeňovaný. »
> — <https://nbs.sk/disclaimer-sk/>

Traduction de travail : les informations publiées sur le site de la NBS peuvent
être stockées, reproduites et réutilisées sans accord préalable de la Národná
banka Slovenska. La NBS doit toutefois être citée comme source de ces
informations et le fichier électronique concerné ne doit être modifié ni dans
son contenu ni autrement.

L'astérisque renvoie à une note de bas de page qui ne concerne **que** la
reproduction des billets en euros (décision BCE/2003/4) : sans rapport avec un
répertoire de codes de paiement.

### La position et la réponse reçue

**Position retenue par Claude-Alain le 24/09/2026 : le registre slovaque est
publiable, avec la citation.** L'API sert **un enregistrement par requête**, noms
verbatim, avec le crédit « Zdroj: Národná banka Slovenska », la version et la
date d'effet lues sur la page. Les lignes extraites figurent aussi dans le dépôt
public (`data/bic.sqlite`, `frontend/data/registers/sk-bank.json`), avec la même
citation dans `NOTICE` (groupe A). Le fichier électronique de la NBS lui-même
n'est ni republié ni modifié.

**Réponse de la NBS du 09/09/2026, relue le 14/09/2026**, à la demande du
26/08 sur l'extraction de champs dans une API commerciale : la NBS indique
que le répertoire est disponible pour réutilisation, notamment pour traitement,
et demande de citer **Národná banka Slovenska** comme source. Elle fournit
le fichier <https://nbs.sk/dokument/53533909-a9c9-4727-8b89-c9fca5e214ca/stiahnut/?force=true>.
La mention « sans réponse » est donc périmée. Cette clarification porte sur
l'usage décrit ; conserver l'attribution, les noms verbatim et la traçabilité
de l'édition. Elle ne remplace pas les conditions générales par une licence
ouverte sans restrictions ni ne fige l'UUID du fichier pour les rafraîchissements.

### Ce que ça impose au code

- `source` et `as_of` sont des **colonnes** de `national_bank_codes`, lues par
  toutes les surfaces (`nationalRegisterEdition()` / `nationalRegisterCredit()`
  dans `src/lib/national-registers.ts`). Un crédit écrit en dur pourrit au
  premier rafraîchissement — et ici il rompt une condition de licence.
- Les noms sont stockés **verbatim**, `trim()` des bords seulement : ni
  translittération, ni nettoyage des espaces insécables internes.
- AT et BE laissent ces deux colonnes à `NULL` et gardent `getReferenceAsOf()` :
  leurs éditeurs ne demandent aucun crédit et ne publient aucune date d'édition.

### Base normative : cherchée, pas trouvée

Ni la page du répertoire ni le PDF qu'elle publie ne citent d'acte normatif
(`Opatrenie` absent des deux, vérifié le 06/09/2026). La revendication
d'autorité repose donc sur ce que la page **est** : la NBS publie le répertoire
complet des codes qu'elle attribue aux prestataires du système de paiement
domestique, en éditions numérotées et datées. **Aucun texte n'est cité ici
faute d'avoir pu le vérifier** — un article de loi inventé dans un commentaire
de licence serait pire que l'absence honnête.

### Le piège du lien direct

`https://www.nbs.sk/_img/documents/_platobnesystemy/eurosips/prevodnik_ik_tps_sr.csv`
répond encore **HTTP 200** et sert une édition **périmée** (en-tête slovaque,
42 lignes, trois banques parties — 5200, 8050, 8170 — et aucune des trois
arrivées — 2250, 3030, 6363). Mesuré le 06/09/2026. Le seeder part de la page
et suit l'ancre qui finit par « (CSV) », dont l'UUID change à chaque version.


## ČNB — le číselník tchèque (`national_bank_codes`, pays CZ)

Ingéré le **25/09/2026** (édition 254, en vigueur depuis le 01/09/2026). Page
officielle : <https://www.cnb.cz/cs/platebni-styk/ucty-kody-bank/>. Étude
complète : dossier privé `docs/internal/registres-2026-09-24/`.

### Ce qui a été lu, mot pour mot

Conditions d'utilisation du site, « Podmínky užívání internetových stránek
ČNB », § 3, lues à la source le **24/09/2026** :

> « Naše internetové informace můžete ukládat, předávat dále a rozmnožovat s
> výjimkou autorských textů, t.j. takových textů, v jejichž záhlaví nebo zápatí
> je uveden autor […] a obrázků, z nichž je zřejmé, že práva k obrázkům nevlastní
> ČNB. […] ČNB musí být vždy uvedena jako zdroj informací (Zdroj: ČNB), soubor
> nesmí být obsahově ani jinak pozměňován a musí být otevřen vždy v novém okně
> prohlížeče. Pokud je použit výňatek z textu, rozdělení na více textů nebo
> spojení více textů, nesmí dojít ke změně faktů a smyslu textu. »
> — <https://www.cnb.cz/cs/ochrana-osobnich-udaju-a-pravni-ujednani/podminky-uzivani-internetovych-stranek-cnb/>

Traduction de travail : on peut stocker, transmettre et reproduire les
informations du site, sauf textes signés et images de tiers ; la ČNB doit
toujours être citée (« Zdroj: ČNB ») ; le fichier ne doit être modifié ni dans
son contenu ni autrement, et il doit toujours être ouvert dans une nouvelle
fenêtre du navigateur ; en cas d'extrait, de découpage ou de réunion de textes,
les faits et le sens ne doivent pas changer.

La clause de la nouvelle fenêtre vise l'ouverture d'un fichier de la ČNB dans
un navigateur. IBANforge ne sert ni n'ouvre ce fichier : l'API sert des champs
extraits, un enregistrement par requête, ce que couvre la phrase sur les
extraits (et l'avis du 27/08/2026 cité plus bas). Elle est donc sans objet ici.

Base de l'exhaustivité, vyhláška č. 169/2011 Sb., publiée par la ČNB
(<https://www.cnb.cz/export/sites/cnb/cs/platebni-styk/.galleries/pravni_predpisy/download/vyhl_169_2011.pdf>),
lue le **24/09/2026** et relue le **25/09/2026** sur le PDF publié (texte extrait
par `pdftotext`, coupures de fin de ligne recollées) :

> § 4 : « Číslo účtu ve formátu IBAN je tvořeno 24 alfanumerickými znaky, kdy
> […] c) pátý až osmý znak obsahují číslice kódu platebního styku (§ 6) […] »
>
> § 6 al. 2 : « Česká národní banka uveřejňuje kódy platebního styku, které
> poskytovateli platebních služeb přidělila, v Číselníku kódů platebního styku
> v České republice, a to způsobem umožňujícím dálkový přístup. »

Les positions 5 à 8 de tout IBAN tchèque sont le code de paiement, et la ČNB
publie dans ce číselník les codes qu'elle a attribués : un code absent de
l'édition en vigueur n'est attribué à personne. C'est ce qui range la Tchéquie
dans `NATIONAL_REGISTERS` (`authoritative: true`), comme la Slovaquie.

### La position

- **Commercial** : aucune restriction commerciale dans ces conditions (la seule
  interdiction commerciale de la page vise le logo de la ČNB).
- **Extraction de champs** : prévue par la dernière phrase citée, à condition
  que les faits et le sens restent intacts. L'API sert un enregistrement par
  requête, noms verbatim (diacritiques compris), BIC tel que publié, avec
  l'édition et sa date d'effet.
- **Avis écrit** : réponse du département des paiements de la ČNB du
  27/08/2026 à la demande du 26/08 : l'extraction du code et du BIC, avec la
  source et la date, n'altère pas l'information ; avis personnel du service,
  pas une position juridique de la ČNB. Les conditions du site suffisent sans
  lui.
- **Aucune lettre à écrire.**

### Ce que ça impose au code

- `source` porte la mention exigée **en tête** : « Zdroj: ČNB, Číselník kódů
  platebního styku v ČR, verze N » ; `as_of` porte la date d'effet de
  l'édition. `nationalRegisterCredit('CZ')` en fait « … verze N (platný od
  AAAA-MM-JJ) » pour `/llms.txt`. Le nom du registre servi dans
  `bank_code_check.register` contient lui aussi « Zdroj: ČNB », parce qu'un
  refus et les codes publiés sans BIC n'ont pas de bloc `bic` pour porter la
  mention.
- **Chaque édition paraît avant sa date d'effet** (règles du ČKPS, art. III.3 ;
  le CSV de l'édition 254 est daté du 24/08/2026 pour un effet au 01/09/2026),
  et le CSV ne porte **ni numéro ni date** : le chargeur lit l'édition et la
  date sur la page, garde l'édition en vigueur dans `national_bank_codes` et
  l'édition annoncée dans `national_bank_codes_pending`. La bascule se fait **à
  la requête**, à minuit heure de Prague le jour d'effet
  (`src/lib/national-registers.ts`, `activeTable()`), jamais au jour du
  téléchargement. Toutes les éditions ne partent pas le 1er (251 le
  16/03/2026, 245 le 09/04/2025), alors que le rafraîchissement mensuel tourne
  le 1er.
- L'édition en vigueur se lit dans son CSV **numéroté**
  (`kody_bank_CR_<N>.csv`). La page lie ce fichier numéroté pour une édition
  annoncée (copie archivée du 28/08/2026 : 254 lié par `kody_bank_CR_254.csv`,
  253 par le fichier non numéroté). Quand rien n'est annoncé, le numéroté est
  comparé au CSV lié par la page ; s'ils diffèrent, ou si le lié ne se lit pas,
  le numéroté est chargé, aucune annonce n'est écrite et un avertissement est
  journalisé ; le rafraîchissement suivant relit la page.
- Une annonce lue dans son fichier **numéroté** est écrite même si ses codes,
  noms et BIC sont ceux de l'édition en vigueur (des éditions ne changent que
  la colonne CERTIS, non stockée : 235→236, 248→249, 250→251). Seule une
  annonce lue dans le fichier non numéroté, identique à l'édition en vigueur,
  est écartée : ce fichier ne porte pas de numéro et n'a peut-être pas encore
  bougé.
- Une source **injoignable** (réseau, erreur HTTP, connexion coupée pendant le
  transfert, délai dépassé), une **page de refus servie en HTTP 200** (page sans
  le nom « Česká národní banka », ou HTML à la place d'un CSV), des dates
  **contradictoires** entre la page et l'historique, ou une édition **plus
  ancienne** que celle déjà servie laissent les deux tables telles quelles et
  ne font pas échouer le rafraîchissement mensuel (on ne sait pas si cnb.cz
  répond aux machines de GitHub). Un changement de **format** (page de la ČNB
  sans la phrase « Číselník N platný od … », CSV sans son en-tête, édition sous
  le plancher) le fait échouer.
- **Pas de silence** : une source non chargée écrit une annotation `::warning::`
  et la sortie d'étape `cz_register=not_loaded`. Une étape finale « Czech
  register not loaded (cnb.cz) » la change en run rouge, ce qui envoie l'alerte
  Telegram existante. Dans le rafraîchissement mensuel, cette étape vient APRÈS
  le commit et le battement : les autres sources sont déjà poussées.
- **Relecture quotidienne** : `.github/workflows/refresh-cz-register.yml`, chaque
  jour à 05:17 UTC, lance le chargeur tchèque SEUL (`seed-national.ts CZ`, rien
  d'autre n'est téléchargé). Il ne commite que si le CONTENU des lignes CZ a
  changé (`scripts/cz-register-diff.ts` compare la base à celle de HEAD, table
  par table, et refuse le commit si une autre table, un autre pays ou le schéma
  diffère), après le même garde de qualité (`refresh-diff.ts`) et les tests ;
  même alerte Telegram. Groupe de concurrence `bic-sqlite-writer`, partagé avec
  `refresh-bic.yml` : les deux ne s'écrasent jamais. Raison : une édition qui
  entre en vigueur hors du 1er (251 le 16/03/2026) ferait sinon refuser, avec
  autorité, les codes qu'elle crée jusqu'au mois suivant.

### Les pièges de la source

- Le serveur envoie le CSV avec `Content-Type: text/html;charset=UTF-8` : rien
  ne filtre sur le type, c'est la ligne d'en-tête qui prouve le fichier.
- La page porte un bloc commenté qui pointe vers `admin-cnb.cz.net`, serveur
  d'administration de la ČNB : les commentaires HTML sont retirés avant toute
  lecture.
- Certaines éditions ouvrent sur une marque d'ordre d'octets (253 oui, 254 non).
- Onze codes de l'édition 254 n'ont pas de BIC (caisses d'épargne-logement,
  coopérative, Banking Circle, Multitude Bank…) : ce sont des attributions
  réelles, gardées avec un BIC nul.
- L'historique des changements (PDF, depuis 2009) donne les successeurs en
  texte libre seulement : aucun `superseded_by` n'est servi pour la Tchéquie.

## Banca d'Italia : les registres italiens (`national_bank_codes` et `national_bank_codes_retired`, pays IT)

Ingérés le **25/09/2026** (édition du 23/09/2026). Deux jeux de l'open data de la
Banca d'Italia (base GIAVA), repris sur le portail AgID dati.gov.it : « Lista
intermediari » (`VFLUSSO_INTERMEDIARIO`, l'élenco **historique** des
intermédiaires, mis à jour chaque jour) et « Lista fusioni, incorporazioni,
cessioni attività e passività ecc. » (`VFLUSSO_EVENTO`, chaque semaine). Page de
téléchargement : <https://infostat.bancaditalia.it/GIAVAInquiry-public/ng/#/area-download>.
Catalogue DCAT de la Banca d'Italia, qui déclare la licence jeu par jeu :
<https://www.bancaditalia.it/footer/open-data/Open_Data_BdI.rdf>. Étude complète :
dossier privé `docs/internal/registres-2026-09-24/`.

### 🚨 Un registre partiel : une absence ne prouve rien

Les registres listent les **banques** (`TIPO_ALBO` 001), les **établissements de
paiement** (012) et de **monnaie électronique** (016, et l'ancien 010 pour
l'historique) que la Banca d'Italia inscrit. Ils ne publient pas l'attribution de
l'espace ABI, et trois émetteurs réels d'IBAN italiens n'y figurent pas : Poste
Italiane (07601), la Banca d'Italia elle-même (01000, Trésor) et les succursales
d'établissements de paiement européens (Qonto, 36092). L'Italie est donc dans
`NON_EXHAUSTIVE_REGISTERS` (`src/lib/enrich.ts`), comme Saint-Marin : un code en
vigueur nomme son titulaire (`verified`, `authoritative: false`), un code absent
garde la réponse de la carte composite, jamais `not_allocated`.

Le filtre se fait par **registre**, jamais par plage de codes : des établissements
de paiement portent des codes 19xxx (AGOS-DUCATO 19309), et les autres registres
(SGR, art. 106, OICR) nomment des sociétés qui n'émettent aucun IBAN.

### Le vrai apport : les codes radiés

Un code que le registre déclare **radié** est un fait positif, pas une absence.
Il répond `verified` avec `retired: true`, `retired_on` (dernier jour où le
registre porte le code pour son dernier titulaire) et, s'il existe,
`superseded_by`, le **successeur légal** en vigueur ; `authoritative` reste
false et le titulaire est `inferred` (personne ne tient ce code aujourd'hui).
Jamais un refus : la durée pendant laquelle un ancien IBAN reste joignable après
une fusion italienne n'est publiée nulle part. Le nom périmé de la carte curée
n'est plus servi (`bic` est null).

Trois règles, tenues par `scripts/seed-national-it.test.ts` :

- l'historique se lit **par date** : un code peut être réattribué (03111 : Banca
  Lombarda de 1998 à 2007, puis UBI Banca de 2008 à 2021) ou réinscrit (03268,
  Banca Sella, radiée fin 2005 et réinscrite le lendemain). Un code qui a un
  titulaire en vigueur est en vigueur ; sinon c'est son dernier titulaire qui
  fait foi ;
- le successeur se suit **par entité** (`ID_INT`), jamais par code, à travers
  les seules fusions (002) et incorporations (003), jusqu'à la première entité en
  vigueur. Une entité qui a changé de code (BNP Paribas SA, 03181 puis 03479) a
  pour successeur son nouveau code. Les **cessions** d'actifs et de guichets ne
  font pas de successeur légal : la Banca Popolare di Vicenza (05728, liquidée en
  2017, actifs cédés à Intesa Sanpaolo) n'en a pas ;
- ce successeur est **légal**, rien de plus : avant son absorption par Intesa
  Sanpaolo, UBI avait cédé des guichets à BPER, dont les comptes sont partis chez
  BPER. Le texte de `next_steps` le dit.

Mesuré sur l'édition du 23/09/2026 : 464 codes en vigueur (414 banques, 39
établissements de paiement, 11 de monnaie électronique), 1 907 codes radiés,
dont 1 130 avec un successeur légal en vigueur. Aucune entité n'est le passif de
deux fusions ou incorporations ; une seule incorporation prend effet loin de la
radiation (IW Bank, sortie du registre des banques en 2022 et incorporée comme
SIM en 2024 par Fideuram), et elle reste son successeur légal.

### Ce qui a été lu, mot pour mot

Conditions du site de la Banca d'Italia, lues le **24/09/2026** et relues le
**25/09/2026** sur <https://www.bancaditalia.it/footer/copyright/index.html> :

> « La stampa e il salvataggio (su disco o su altri supporti di memorizzazione)
> dei contenuti di questo sito sono consentiti per solo uso personale, con
> esclusione di ogni utilizzo per fini di lucro o per trarne qualsivoglia utilità
> economica. […] Fanno eccezione gli open data della Banca d'Italia, inclusi nel
> portale AgID raggiungibile al link https://dati.gov.it , i quali sono rilasciati
> con licenza Creative Commons Attribuzione 4.0 Internazionale (CC-BY 4.0). Tale
> licenza ne consente il riutilizzo, anche per fini commerciali, a condizione di
> citarne la fonte indicando eventuali modifiche apportate. »

Les deux jeux sont publiés sur dati.gov.it par l'organisation Banca d'Italia
sous « Creative Commons Attribuzione 4.0 Internazionale (CC BY 4.0) » (API CKAN,
24/09/2026), et le catalogue DCAT de la Banca d'Italia déclare la même licence
pour chaque distribution (`<dct:license rdf:resource="https://creativecommons.org/licenses/by/4.0/"/>`,
relu le 25/09/2026).

Licence CC BY 4.0, section 3(a)(1), lue le 24/09/2026 sur
<https://creativecommons.org/licenses/by/4.0/legalcode.en> : « identification of
the creator(s) […]; a copyright notice; […] a URI or hyperlink to the Licensed
Material to the extent reasonably practicable; indicate if You modified the
Licensed Material […]; and indicate the Licensed Material is licensed under this
Public License, and include the text of, or the URI or hyperlink to, this Public
License. » Le jeu ne porte aucune mention de droit d'auteur à reproduire.

Attention : le même institut publie d'autres documents hors du portail AgID (un
ancien `Elenco_banche.pdf`, par exemple), qui restent sous l'interdiction
générale. Seuls les jeux de dati.gov.it sont couverts.

### La position

- **Commercial** : oui, expressément.
- **Permission écrite** : pas nécessaire. **Aucune lettre à écrire.**
- **Mention** : l'auteur, le jeu, la licence et son URI, l'édition, et
  l'indication des modifications (« normalised and joined by IBANforge » : codes
  ramenés à cinq chiffres, codes en vigueur choisis, codes radiés datés et reliés
  à leur successeur par la liste des fusions).

### Ce que ça impose au code

- `source` porte l'auteur, le jeu et la licence : « Banca d'Italia, Albi ed elenchi
  di vigilanza (open data, CC BY 4.0, https://creativecommons.org/licenses/by/4.0/) » ;
  `as_of` porte l'édition, lue dans le **nom du fichier** du ZIP
  (`2026-09-23_INTERMEDIARI.csv`), jamais dans `dct:modified` du catalogue, qui
  date les métadonnées. `nationalRegisterCredit('IT')` en fait « Source: …,
  edition AAAA-MM-JJ; normalised and joined by IBANforge » pour `/llms.txt`.
- Le nom servi dans `bank_code_check.register` porte lui aussi l'auteur, le jeu,
  la licence et la modification : sur un code radié, aucun bloc `bic` ne porte le
  crédit à sa place. Même choix que « Zdroj: ČNB » dans le nom tchèque.
- Le registre ne publie **aucun BIC** : pour un code en vigueur, le BIC servi
  reste celui de la carte composite (`basis: curated_map`), jamais inventé.
  Depuis le 29/09/2026, les clés qui venaient d'ibancalculator.com sont
  reconstruites depuis le LEI que le registre publie et le BIC que GLEIF associe
  à ce LEI (`scripts/derive-map-keys.ts`) ; parmi elles, un code sans LEI, ou dont
  le LEI n'a pas de BIC unique, n'a plus de BIC plutôt qu'une correspondance sans
  source. Les autres clés italiennes (fichiers nationaux par sigalor, ajouts
  manuels sans source nommée) sont inchangées.
- Adresse servie : le siège légal **en Italie** (pour une banque étrangère, sa
  succursale italienne, l'entité titulaire du code) ; le LEI quand la Banca
  d'Italia le publie. Sur un code radié, le nom du dernier titulaire seulement.
- **Relecture hebdomadaire** : `.github/workflows/refresh-it-register.yml`, chaque
  jeudi à 05:37 UTC (le fichier des événements est hebdomadaire, celui des
  intermédiaires quotidien ; mesuré de juin à septembre 2026, le contenu utile
  change quelques fois par mois). Le chargeur italien tourne SEUL
  (`seed-national.ts IT`, jamais dans la passe mensuelle, qui ne dépend donc pas
  de bancaditalia.it). Il ne commite que si le CONTENU des lignes IT a changé
  (`scripts/it-register-diff.ts` refuse le commit si une autre table, un autre
  pays ou le schéma diffère), après le garde de qualité et les tests, et réexporte
  alors les pages `/it` (`pages:export -- IT`). Groupe de concurrence
  `bic-sqlite-writer`, partagé avec les deux autres écrivains de la base.
- Une source **injoignable**, une **page** servie à la place du ZIP (le serveur
  d'authentification répond une page HTML de 1 Ko sans pot à cookies) ou une
  édition **plus ancienne** que celle déjà servie laissent les deux tables telles
  quelles, écrivent `::warning::` et la sortie `it_register=not_loaded`, que la
  dernière étape change en run rouge et en alerte Telegram. Un changement de
  **format** (colonne manquante, nombre de champs qui bouge, archive sans le
  fichier attendu, édition sous les planchers) fait échouer le run.

### Les pièges de la source

- **Poignée de main à cookies** : l'adresse de téléchargement répond 302 vers
  `auth.bancaditalia.it/oam/…`, qui renvoie vers `infostat…/obrar.cgi`, qui renvoie
  vers le fichier ; les cookies posés en chemin sont exigés au dernier saut. Le
  chargeur suit les redirections à la main, un pot par téléchargement.
- ZIP d'un seul CSV UTF-8 avec BOM, séparateur `;`, champs rembourrés d'une espace,
  en-tête qui commence par « ID_INT » précédé d'une espace. Des **guillemets
  littéraux** (« C.D. "ALBO UNICO" ») ne sont pas des délimiteurs : un analyseur CSV
  classique les mangerait. Le commentaire de l'archive annonce une longueur plus
  grande que celle qu'il a (`unzip` : « zipfile comment truncated »).
- `COD_MECC` s'écrit sans zéro de tête (`3111` pour 03111) ; plusieurs milliers de
  lignes anciennes n'ont pas de code du tout.
- **Sans le filtre des périodes ouvertes** (`DATA_F_VAL = 9999-12-31`), on sert des
  noms périmés.
- Un code radié de la liste des banques peut rester vivant dans un autre registre
  (une banque devenue SIM ou intermédiaire art. 106) : le chargeur ne regarde que
  les quatre registres des IBAN, et le code est bien radié de ceux-là.

## BCSM — les banques opérationnelles de Saint-Marin (`national_bank_codes`, pays SM)

Ingérée le **06/09/2026**. Page :
<https://www.bcsm.sm/en/functions/statutory-functions/payment-system/operating-banks>

### 🚨 Le point le plus important : ce registre n'est PAS exhaustif

C'est le premier registre ingéré dont une **absence ne prouve rien**, et tout le
reste en découle. La page s'intitule « Operating Banks » : elle liste les quatre
banques que la BCSM supervise, elle ne publie **pas** l'attribution de l'espace
des codes ABI. Trois faits, tous vérifiables :

- Saint-Marin agrée aussi des prestataires de services de paiement et de monnaie
  électronique qui **ne sont pas des banques** ; au moins un détient un BIC
  saint-marinais et participe à EBA STEP2, et il n'est pas sur cette page.
- L'IBAN d'exemple officiel du registre ISO 13616, `SM86U0322509800000000270100`,
  porte le code ABI `03225` — **absent de la page**.
- Rien sur bcsm.sm ne prétend que cette liste épuise l'espace des codes.

Conséquences dans le code, à ne pas « ranger » plus tard :

- **SM n'est PAS dans `NATIONAL_REGISTERS`** (`src/lib/enrich.ts`). Le docstring
  de cette table le dit lui-même : « Adding a country here is a claim that a miss
  means non-existence. » Un premier jet l'y avait mis, et le défaut n'était pas
  seulement le `not_allocated` attendu : la retombée composite lit
  `const registerDown = !!national`, donc chaque absence saint-marinaise aurait
  répondu `national_register_unavailable` — « registre inconsultable » — à propos
  d'un registre consulté qui avait répondu. Le mensonge change de cible, pas de
  nature.
- SM vit dans `NON_EXHAUSTIVE_REGISTERS`, sur un chemin séparé : un résultat est
  `verified` avec le bloc `institution`, une absence **retombe** telle quelle.
- SM n'est **pas** dans `pruneStaleNationalCodes` (`src/lib/bic-lookup.ts`).
- `nationalRegisterIsExhaustive()` porte la distinction, plutôt qu'une liste de
  pays recopiée à chaque endroit.

### L'usage, confirmé par écrit le 16/10/2026

Vérifié le **06/09/2026** : bcsm.sm ne publie **aucune condition d'utilisation**
(une politique de confidentialité et un « © Central Bank of the Republic of San
Marino » en pied de page, rien d'autre). Nous avons donc écrit le 07/09/2026.

Le **16/10/2026**, le service des relations extérieures de la BCSM a répondu par
écrit. En substance :

- l'usage des informations de la page « Operating Banks » tel que notre message
  le décrivait (nommer la banque derrière un IBAN saint-marinais, y compris pour
  des clients payants) « is acceptable provided that the information is
  accurately reproduced, appropriately attributed to its source, and not
  presented in a misleading manner » ;
- « The proposed attribution — “Source: Central Bank of the Republic of San
  Marino, Operating Banks”, together with the date on which the information was
  accessed — is acceptable » ;
- elle prend acte que l'absence d'un code de la page n'est pas présentée comme
  la preuve que ce code n'existe pas (c'est notre comportement : `authoritative:
  false`, raison `absent_from_reference_data`, jamais `not_allocated`) ;
- pour les codes ABI des établissements de paiement et de monnaie électronique,
  elle recommande de consulter les sections correspondantes de son site.

Son courriel porte un avertissement : il est envoyé de bonne foi et ne crée
**aucune obligation** pour la Banque. Ce n'est donc **ni une licence formelle ni
un engagement** de sa part : une confirmation écrite que cet usage est
acceptable, aux trois conditions ci-dessus. Elle porte sur l'usage décrit, dans
les réponses de l'API ; la publication de la liste dans ce dépôt n'a pas été
demandée et n'est pas couverte : les quatre lignes restent dans la surcouche
privée (membre `register_sm`).

Ce que le code en fait (21/10/2026) :

- la formule acceptée est une constante, `SM_CREDIT` (`src/lib/sm-credit.ts`),
  comme pour la Grèce, le Monténégro ou la Serbie ; `bic.source` sert `smCredit(jour de lecture)`, soit « Source: Central
  Bank of the Republic of San Marino, Operating Banks (read by IBANforge on
  2026-10-01) » pour la lecture du 01/10/2026 ;
- `bank_code_check.register` sert le même crédit suivi de la réserve « Banks
  only: the list does not publish the allocation of the ABI code space, so an
  absence is not a non-allocation » (`smRegisterName`). C'est elle qui tient la
  troisième condition ;
- le nom par pays, qui ne lit aucune ligne (`registerCoverage` : pages pays,
  colonne `register` de l'audit de fichier), reste un nom, sans date ni
  « Source: » : « Central Bank of the Republic of San Marino, Operating Banks
  (banks only; …) » ;
- seule la **date** vient des lignes (`as_of`). Le libellé que les lignes
  stockent (« operating banks », sans « Source: ») date d'avant la réponse et
  n'est plus servi : la surcouche en service n'a pas à être reconstruite ;
- un code absent de la liste répond exactement comme avant, sans aucun crédit de
  la BCSM.

**Piste future, rien d'importé** : les codes ABI des établissements de paiement
et de monnaie électronique saint-marinais, dans les sections du site de la BCSM
que sa réponse recommande. Une telle source changerait ce qu'une absence peut
dire ; elle demanderait sa propre lecture et sa propre relecture des conditions.

### La date : la nôtre, et le crédit le dit

La page ne porte **ni numéro d'édition ni date de révision**. `as_of` est donc le
**jour de lecture**, et `nationalRegisterCredit('SM')` l'écrit « read by IBANforge
on … » plutôt qu'entre parenthèses nues : une date nue s'y lirait comme celle de
la BCSM et la surestimerait. C'est aussi la « date on which the information was
accessed » que la BCSM demande à côté de l'attribution. Corollaire assumé : chaque exécution du seeder réécrit les
quatre lignes avec une date neuve, donc `data/bic.sqlite` et `sm-bank.json`
bougent à chaque rafraîchissement même si la page n'a pas changé.

### Deux pièges du HTML, tenus par la fixture de test

- 🚨 **Le nom de la première banque est coupé en deux `<strong>` sans espace**
  (`<strong>Banca</strong><strong>Agricola Commerciale …</strong>`). Un
  déballage naïf des balises — et un navigateur — rendent « BancaAgricola ». Ce
  n'est pas le nom de l'établissement : notre propre ligne GLEIF pour BASMSMSM
  porte « BANCA AGRICOLA COMMERCIALE ISTITUTO BANCARIO SAMMARINESE ». Les
  balises sont donc remplacées par une **espace**, ce qui est lire à travers une
  frontière d'élément, pas modifier la donnée.
- Le quatrième bloc écrit « Telephone/Fax: » là où les trois autres écrivent
  « Phone/Fax: », et le libellé d'ouverture alterne entre « Corporate name: » et
  « Company name: ». Seuls « ABI Code: » et « SWIFT BIC: » servent d'ancres.

### Ce que ça a apporté, mesuré

Avant ingestion (06/09/2026), **tout** IBAN saint-marinais répondait `bic: null`,
y compris pour les quatre vraies banques : les onze clés `SM:` de la carte curée
sont des radicaux de BIC à quatre lettres (`SM:BASM`, `SM:MAOI`…) alors qu'un
IBAN saint-marinais porte **cinq chiffres**. Elles ne pouvaient jamais
correspondre. Gain net, rien à élaguer.


## ABBL — registre luxembourgeois IBAN/BIC (import privé)

Source officielle : <https://www.abbl.lu/professionals/payments/luxembourg-register-of-iban-bic-codes/>.
La page de publication <https://www.abbl.lu/publications/abbl-luxembourg-register-of-iban-bic-codes/>
lie le classeur courant. Le lien est résolu à chaque import ; sa partie variable ne doit pas être figée.

Une confirmation écrite du 15/09/2026 autorise l'utilisation décrite : une entrée normalisée
par réponse API, y compris commerciale, avec « Source: ABBL, Luxembourg register of IBAN/BIC codes »
et date de publication, actualisation mensuelle et sans redistribution du fichier source.
La preuve complète reste dans le dossier interne privé. Cela ne crée pas une licence générale
pour redistribuer le registre dans le dépôt, les exports ou les paquets.

### Stockage et raccordement

`scripts/seed-lu-register.ts` produit un fichier JSON privé, jamais `data/bic.sqlite`.
`LU_REGISTER_PATH` désigne explicitement ce fichier. Aucun téléchargement au traitement d'une
requête, aucune clé API ni donnée client dans cet import. Le fichier est écrit en mode 600
par remplacement atomique, après contrôle des en-têtes, codes, BIC luxembourgeois, doublons,
date et taille minimale. Un recul de date ou une baisse de plus de 10 % demande une vérification
manuelle et laisse l'édition précédente intacte. Un fichier local invalide bloque aussi son
remplacement automatique : l'opérateur doit examiner la situation. La route d'administration du
23/12/2026 garde ces règles : un fichier servi illisible se remplace seulement avec `repair=1`, et tout
code perdu s'annonce par son nombre exact.

La date est celle de publication visible sur la page, pas la date de téléchargement ni
le `dateModified` technique du site. La mention « published » l'explicite dans le crédit servi.
Chaque correspondance porte la source et la date dans `bic` et `bank_code_check`.
Le BIC provient directement du couple publié par l'ABBL. Le contrôle d'allocation garde
`authoritative: false` : une absence ne devient pas `not_allocated`. Aucun total de couverture
ni page de liste n'est ajouté avant activation et vérification en production.

L'import et le lecteur sont prêts pour l'intégrateur ; ni le stockage de production ni la
chaîne de déploiement ne sont modifiés ici. L'import doit être exécuté mensuellement dans le
circuit privé autorisé. Il n'est pas ajouté au workflow public qui régénère et commite les bases.


## HBA : l'index HEBIC grec (import privé)

Repris le 07/10/2026 sur le modèle de l'ABBL ci-dessus. Source : <https://www.hba.gr/info/hebicmap>
(page qui nomme l'édition) et <https://www.hba.gr/info/hebicmap/downloadbanks> (fichier des banques,
CSV en Windows-1253, adresse stable). Seul le fichier des banques est lu.

**Pourquoi privé.** La permission du 08/09/2026 (section ✅ plus haut) porte sur la réutilisation des
fichiers HEBIC « in its API responses », normalisés et crédités : la même portée que la lettre de
l'ABBL. Elle ne couvre pas une copie du fichier dans ce dépôt public, dans `data/bic.sqlite`, dans un
export du site ou dans un paquet (décision de Claude-Alain du 24/09/2026 : ce qui n'est pas
redistribuable sort du dépôt public). Aucune ligne HEBIC n'est donc commitée ; les tests utilisent des
lignes inventées.

**Pourquoi partiel.** La HBA a précisé le 14/09/2026 que HEBIC ne couvre pas les établissements de
paiement et de monnaie électronique qui émettent des IBAN grecs. Un code présent nomme son titulaire
(`verified`, `authoritative: false`, bloc `institution`) ; un code absent retombe sur la réponse que
la Grèce recevait avant (carte composite), jamais `not_allocated`. La Grèce n'entre ni dans
`NATIONAL_REGISTERS` ni dans `NON_EXHAUSTIVE_REGISTERS` (`enrich.ts`) : elle a son chemin propre,
comme le Luxembourg, et `src/lib/gr-register.test.ts` vérifie qu'elle n'est jamais un registre qui
fait foi.

### Stockage et raccordement

`scripts/seed-gr-register.ts` produit un fichier JSON privé, jamais `data/bic.sqlite`, et refuse un
chemin relatif ou situé dans un dépôt git. `GR_REGISTER_PATH` désigne ce fichier
(`src/lib/gr-register.ts`). Écriture en mode 600 par remplacement atomique, après contrôle de
l'en-tête, des codes (trois chiffres), des doublons, de l'édition et d'un plancher de 25
établissements ; un recul d'édition ou une baisse de plus de 10 % demande une vérification manuelle
et laisse le fichier précédent intact. Le remplacement est relu sans redémarrage. Sans la variable,
rien ne change pour la Grèce ; un fichier configuré illisible donne `unavailable` / `lookup_failed`,
jamais un rejet.

### Les deux conditions de la HBA, servies

`bank_code_check.register`, présent sur chaque réponse que ce registre décide, porte le crédit exact
« Source: Hellenic Bank Association (HEBIC) », l'édition, le jour de lecture, la réserve du registre
partiel, puis l'Important Note **en entier**, entre guillemets, mot pour mot. Le `llms.txt` de l'API
la répète quand le fichier est branché (« et dans la documentation »). HEBIC ne publie ni BIC ni LEI :
le bloc `bic` reste celui de la carte composite.

### La date

La HBA ne date pas ses éditions : le fichier garde l'édition que la page nomme (« 2026 Q2 » pour
« Έκδοση 2026 B' τρίμηνο ») et le jour de lecture, séparément. Le crédit dit « read by IBANforge
on », jamais « published » ; `as_of` porte le mois de lecture. Relu le 07/10/2026 : édition 2026 T2,
35 établissements, aucune adresse non reconnue.

### Ce qui reste à la session principale

L'activation : poser le fichier sur le volume de production et la variable `GR_REGISTER_PATH`, puis
prouver une réponse grecque en ligne. Depuis le 23/12/2026, le remplacement passe par `PUT /v1/admin/private-registers/<pays>`.
L'import mensuel dans le circuit privé autorisé, jamais dans le
workflow public qui régénère et commite les bases. Ni page `/gr`, ni export, ni exemple tiré de HEBIC
avant une décision sur la portée de la permission (le site n'est pas une « réponse de l'API »).
