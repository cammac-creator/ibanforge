import type { AlternativesCopy } from './copy';

// Une phrase par ligne là où un chiffre apparaît : les gardes de prose du dépôt
// de l'API lisent ce fichier ligne par ligne et phrase par phrase.
export const COPY_FR: AlternativesCopy = {
  ogLocale: 'fr_FR',
  breadcrumbHome: 'Accueil',
  breadcrumbIndex: 'Alternatives',
  eyebrow: 'Côte à côte',
  disclosure:
    'Nous vendons IBANforge : lisez cette page en le sachant. Chaque fait sur {name} vient de ses pages publiques, relues le {readOn} et citées en bas de page. Si une information est fausse ou si un prix a changé, écrivez à support@ibanforge.com et nous corrigerons.',
  labels: {
    strengths: 'Ce que {name} fait bien',
    theirPrices: 'Les prix de {name}',
    readOn: 'Tels que ses pages les affichaient le {readOn}.',
    ourPricesNote: 'Prix en vigueur, les mêmes que sur la page des tarifs.',
    allPrices: 'Tous les tarifs et le calculateur de coût',
    calculation: 'Calcul',
    betterFor: 'Quand {name} est le meilleur choix',
    sources: 'Sources, relues le {readOn}',
    next: 'Aller plus loin',
    compare: 'Comparaison complète',
    compareBody: 'IBANforge, AbstractAPI, iban.com, IBANAPI et les bibliothèques open source dans un même tableau.',
    api: 'API de validation IBAN',
    apiBody: 'Ce qu’un appel vérifie, et le premier appel en curl, Python et JavaScript.',
    sandbox: 'Bac à sable',
    sandboxBody: 'La vraie API dans votre navigateur, avec des IBAN d’exemple.',
  },
  ours: {
    heading: 'Ce qu’IBANforge fait autrement',
    items: [
      'Le code banque est vérifié dans un registre national complet en Allemagne (Deutsche Bundesbank, fichier lu en {deAsOf}), en Suisse et au Liechtenstein (SIX BankMaster, valable dès le {chAsOf}), ainsi qu’en Autriche, Belgique, Slovaquie, Tchéquie et Bulgarie. Si le registre est disponible, un code absent revient not_allocated avec authoritative: true. Une source indisponible reste un cas indéterminé.',
      'Lorsqu’un registre ou un BIC est résolu, la réponse indique la provenance et les dates disponibles. Lisez le statut, la source et authoritative : une carte composite ou une liste partielle ne permet pas de conclure qu’un code absent n’existe pas.',
      'Des contrôles nationaux complètent la clé IBAN selon le pays et la méthode disponible. Un contrôle non pris en charge n’est pas une validation du numéro de compte ; la réponse distingue ces états.',
      'Un transport MCP hébergé et le paquet ibanforge-mcp pour intégrer les outils. x402 permet de payer un appel en USDC sur Base si le client le configure ; les SDK n’achètent pas automatiquement de crédits.',
      'Un essai sans clé de 25 validations par semaine sur POST /v1/iban/validate, pour essayer avant de prendre une clé.',
    ],
    limitsHeading: 'Ce qu’IBANforge ne fait pas',
    limits: [
      'Vérifier le nom du titulaire du compte. La Verification of Payee passe par un service dédié ou votre prestataire de paiement.',
      'Garantir le succès d’un virement à partir de la présence de la banque dans un registre. Une donnée absente ou une source indisponible demande une revue.',
      'Confirmer qu’un compte précis existe, est ouvert ou appartient à votre fournisseur.',
    ],
    pricesHeading: 'Les prix d’IBANforge',
    free: [
      'Essai sans clé : 25 validations par semaine sur POST /v1/iban/validate.',
      'Clé gratuite : 200 requêtes par mois une fois réclamée avec une adresse e-mail, sur toutes les routes, sans carte.',
    ],
    paid: [
      'Pro : 29 $ par mois pour 10 000 requêtes, résiliable à tout moment.',
      'Packs de crédits qui n’expirent jamais : 1 000 crédits pour 4 $, 5 000 pour 20 $, 25 000 pour 80 $.',
      'x402 : 0,005 $ par validation et 0,002 $ par IBAN dans un lot, en USDC sur Base, sans compte.',
    ],
  },
  index: {
    meta: {
      title: 'Alternatives aux API IBAN : IBANAPI, iban.com, AbstractAPI, openiban',
      description:
        'Alternatives à IBANAPI, iban.com, AbstractAPI, openiban et au portail fermé Bankers Almanac Validate : ce que chacun fait bien, ce qui diffère.',
    },
    h1: 'Alternatives aux API de validation IBAN',
    lead:
      'Une page par fournisseur auquel on nous compare : ce qu’il fait bien, ce qu’IBANforge fait autrement, les deux grilles de prix avec le jour où elles ont été relues, et quand l’autre est le meilleur choix.',
    cardCta: 'Lire la comparaison',
    compareLine: 'Tous dans un même tableau, avec les bibliothèques open source :',
    germanyLine: 'Vous contrôlez surtout des IBAN allemands ?',
    germanyLink: "La réponse pour l'Allemagne, avec le registre de la Bundesbank",
  },
  fromCompare: {
    heading: 'Une page par fournisseur',
    body: 'IBANAPI, iban.com, AbstractAPI, openiban et le portail fermé Bankers Almanac Validate, chacun à côté d’IBANforge : points forts, prix ou sources, et quand choisir l’un ou l’autre.',
  },
  vendors: {
    ibanapi: {
      meta: {
        title: 'Alternative à IBANAPI : prix et différences, côte à côte',
        description:
          'Vous cherchez une alternative à IBANAPI ? Ce qu’IBANAPI fait bien, ce qu’IBANforge fait autrement (registres nationaux, MCP, x402) et les deux grilles de prix, datées.',
      },
      h1: 'Une alternative à IBANAPI',
      lead:
        'IBANAPI est une API de validation IBAN avec une offre gratuite et une version auto-hébergée. Si vous la comparez à IBANforge, voici ce que fait chacune, avec les prix des deux.',
      summary: 'Une offre gratuite qui se renouvelle, un moteur auto-hébergeable, des crédits liés à une période.',
      strengths: [
        'Une offre gratuite sans carte bancaire : 100 crédits de base et 20 crédits de recherche bancaire par 30 jours, et l’offre gratuite se renouvelle automatiquement.',
        'Une version auto-hébergée : IBANAPI indique que son moteur de validation peut tourner dans votre propre infrastructure, sans appel facturé à la requête.',
        'Pour certains pays, IBANAPI annonce un contrôle du numéro de compte national lui-même.',
        'IBANAPI annonce 90 pays, avec des noms de banque et des BIC issus de registres de banques centrales. Il résout le code banque de l’IBAN dans son propre registre, construit à partir des banques centrales, de données SEPA et d’une relecture manuelle, et renvoie le BIC là où il est disponible.',
      ],
      prices: [
        'Free : 0 $ pour 30 jours, avec 100 crédits de base et 20 crédits de recherche bancaire.',
        'Professional : 15 $ pour 60 jours, avec 2 000 crédits de base et 400 crédits de recherche bancaire.',
        'Business : 40 $ pour 180 jours, avec 7 000 crédits de base et 1 500 crédits de recherche bancaire.',
        'Enterprise : 115 $ pour 365 jours, avec 30 000 crédits de base et 5 000 crédits de recherche bancaire.',
        'Chaque validation consomme 1 crédit de base ; un appel qui résout aussi les données bancaires consomme en plus 1 crédit de recherche bancaire. Les crédits sont liés à la période de l’offre.',
      ],
      calculation:
        'Pour 2 000 validations avec données bancaires, d’après les prix publiés : chez IBANforge, 8 $ de crédits prépayés (deux packs de 1 000) qui n’expirent jamais. Chez IBANAPI, la plus petite offre unique qui compte 2 000 recherches bancaires est Enterprise, 115 $ pour 365 jours, qui en inclut 5 000. Les achats répétés d’une offre plus petite ne sont pas comparés ici.',
      betterFor: [
        'Vous voulez faire tourner le moteur de validation dans votre propre infrastructure.',
        'Il vous faut le contrôle du numéro de compte national dans des pays où IBANAPI l’annonce et où IBANforge ne le fait pas.',
      ],
      note:
        'Ce que signifie un code banque absent du registre d’IBANAPI (attribué à personne, ou simplement pas répertorié) n’est pas dit sur les pages que nous avons lues.',
    },
    'iban-com': {
      meta: {
        title: 'Alternative à iban.com : prix d’IBAN Suite et différences',
        description:
          'Vous cherchez une alternative à iban.com ? Ce qu’IBAN Suite fait bien (BIC sous licence SWIFT, vérification du bénéficiaire), ce qu’IBANforge fait autrement, prix datés.',
      },
      h1: 'Une alternative à iban.com',
      lead:
        'iban.com vend IBAN Suite, un service de validation et de données bancaires sous licence annuelle, et un service distinct de vérification du bénéficiaire. Si vous le comparez à IBANforge, voici ce que fait chacun, avec les prix des deux.',
      summary: 'BIC sous licence SWIFT, vérification du bénéficiaire, sort codes britanniques, licences annuelles.',
      strengths: [
        'IBAN Suite identifie le BIC et les données bancaires derrière un IBAN, avec des données BIC sous licence de S.W.I.F.T., et annonce la joignabilité SEPA et les schémas pris en charge.',
        'Bank Account Verification (BAV), qu’iban.com appelle aussi Verification of Payee, vérifie le nom du titulaire et répond Match, No Match, Close Match ou Unavailable, dans 21 pays listés.',
        'SORTware, un service distinct pour les sort codes et numéros de compte du Royaume-Uni et d’Irlande.',
        'Des conditions, une politique de confidentialité, un DPA et un SLA publiés, et une limite de débit annoncée de 15 requêtes par seconde par adresse IP et par clé.',
        'Un essai gratuit par inscription en ligne : 100 requêtes, actif un mois. Les licences s’achètent en ligne, ou sur facture auprès de l’équipe commerciale.',
      ],
      prices: [
        'IBAN Suite, par an : Professional 530 € pour 2 000 requêtes, Business 1 450 € pour 20 000, Corporate 2 350 € pour 50 000, Enterprise 4 150 € en illimité.',
        'Les licences durent un an au minimum, et la TVA n’est pas comprise.',
        'BAV (vérification du bénéficiaire), par paquet : 2 500 vérifications pour 2 000 €, 10 000 pour 7 000 €, 20 000 pour 12 000 €, 50 000 pour 25 000 €.',
        'SORTware : 2 800 € par an, en illimité.',
      ],
      calculation:
        'Pour 2 000 validations avec données bancaires, d’après les prix publiés : chez IBANforge, 8 $ de crédits prépayés (deux packs de 1 000) qui n’expirent jamais. Chez iban.com, la licence Professional comprend 2 000 requêtes par an pour 530 €, hors TVA.',
      betterFor: [
        'Vous devez vérifier le nom du titulaire du compte (vérification du bénéficiaire). IBANforge ne le fait pas : il vérifie la banque derrière l’IBAN, pas la personne.',
        'Vous validez des sort codes et des numéros de compte britanniques ou irlandais.',
        'Vous voulez des données BIC sous licence SWIFT, et un contrat annuel payable sur facture.',
      ],
      note:
        'iban.de, qui se dit propulsé par iban.com pour ses services IBAN et BIC, nomme dans ses mentions légales la société que les conditions d’iban.com désignent comme concédant de licence. Il affiche de 420 € à 3 800 € par an pour une durée d’un an, et un essai gratuit de 100 requêtes actif un mois.',
    },
    abstractapi: {
      meta: {
        title: 'Alternative à AbstractAPI pour les IBAN : prix et différences',
        description:
          'Une alternative à AbstractAPI pour valider des IBAN ? Ce que renvoie chacune, les offres des deux avec leur date, et quand AbstractAPI reste le meilleur choix.',
      },
      h1: 'Une alternative à AbstractAPI pour les IBAN',
      lead:
        'L’API IBAN Validation d’AbstractAPI répond si un IBAN est valide. Si vous la comparez à IBANforge, voici ce que renvoie chacune, avec les offres des deux.',
      summary: 'Un booléen de validité, des débits élevés, une offre Enterprise avec SLA.',
      strengths: [
        'Une réponse courte, simple à brancher : la réponse documentée porte l’IBAN et is_valid.',
        'Des débits élevés : 25 requêtes par seconde en Standard, 100 sur les paliers supérieurs.',
        'Une offre Enterprise, sur devis, dont la carte annonce un SLA de disponibilité de 99,99 %.',
        'Une offre gratuite de 100 requêtes, à 1 requête par seconde.',
      ],
      prices: [
        'Standard, facturé à l’année (la vue affichée par défaut) : 63 $ par mois pour 60 000 requêtes par an.',
        'Standard, facturé au mois : 69 $ par mois pour 5 000 requêtes par mois.',
        'Paliers supérieurs : 182 $ par mois facturés à l’année pour 240 000 requêtes par an, ou 199 $ par mois pour 20 000 par mois.',
        'Puis 457 $ par mois facturés à l’année pour 600 000 requêtes par an, ou 499 $ par mois pour 50 000 par mois.',
        'Gratuit : 100 requêtes, à 1 requête par seconde.',
      ],
      calculation:
        'Les deux réponses ne couvrent pas le même terrain : AbstractAPI ne documente ni BIC ni nom de banque dans sa réponse, IBANforge nomme la banque et son BIC. Pour le seul volume, d’après les prix publiés : 5 000 validations coûtent 69 $ pour un mois chez AbstractAPI (Standard, facturé au mois) et 20 $ chez IBANforge (un pack de 5 000 crédits, sans expiration).',
      betterFor: [
        'Il vous suffit de savoir si un IBAN est bien formé, avec un débit élevé d’appels unitaires : Standard annonce 25 requêtes par seconde. IBANforge accepte 100 requêtes par minute et par adresse IP, avec jusqu’à 100 IBAN dans un appel par lot.',
        'Vous voulez une offre Enterprise dont la carte annonce un SLA de disponibilité de 99,99 %.',
      ],
    },
    'bankers-almanac-validate': {
      meta: {
        title: 'Alternative à Bankers Almanac Validate Lite : IBAN et BIC',
        description:
          'Le portail Bankers Almanac Validate Lite & Plus a fermé. Ce que propose son éditeur, et ce qu’IBANforge en couvre : contrôle d’IBAN, nom de la banque et BIC.',
      },
      h1: 'Une alternative à Bankers Almanac Validate Lite et Plus',
      lead:
        'Le portail Validate Lite & Plus de LexisNexis Risk Solutions est fermé : sa page dit qu’il a été retiré le 30 juin. Si vous vous en serviez pour contrôler des IBAN et trouver la banque et son BIC, IBANforge fait cette partie en ligne, payée par carte, sans contrat. Il ne remplace pas le reste : les routing numbers américains et les formats de compte hors IBAN ne sont pas couverts.',
      summary: 'Un portail en libre-service fermé le 30 juin, un produit Enterprise qui continue.',
      strengths: [
        'Le produit Enterprise continue : sa page annonce des données bancaires sur 195 pays et plus de 65 000 établissements, par API ou par portail.',
        'Il complète IBAN, BIC, numéros ABA, codes bancaires et codes de compensation nationaux, et guide l’utilisateur dans le format de chaque pays.',
        'Les contrôles de paiement, les alertes et le filtrage des sanctions se règlent sans code, d’après la même page.',
        'Aux anciens utilisateurs du portail fermé, deux voies sont offertes : demander l’accès au remplaçant à venir, ou passer à la solution Enterprise avec l’aide de son équipe.',
      ],
      prices: [
        'Lite & Plus : ne se vend plus. La page du portail fermé ne donne aucun prix pour le remplaçant, annoncé comme bientôt disponible.',
        'Enterprise : la page du produit ne montre aucun prix public ; elle propose un contact.',
      ],
      betterFor: [
        'Vous contrôlez des coordonnées hors des pays de l’IBAN, routing numbers américains compris.',
        'Vous voulez un seul fournisseur pour toute une activité de paiement, avec contrôles, filtrage et interlocuteur attitré.',
        'Vous préférez attendre le remplaçant annoncé par son éditeur.',
      ],
      note:
        'IBANforge n’est pas affilié à LexisNexis Risk Solutions. Bankers Almanac et Validate sont ses noms, cités ici seulement pour dire quel service a fermé et quelles pages ont été lues. Sa page donne le jour, le 30 juin, sans l’année.',
    },
    openiban: {
      meta: {
        title: 'Alternative à openiban : banque et BIC au-delà de sept pays',
        description:
          'Une alternative à openiban ? Ce qu’openiban fait bien, ce que montrent ses pages publiques et son dépôt, avec les dates, et ce qui change dans l’appel quand on migre.',
      },
      h1: 'Une alternative à openiban',
      lead:
        'En bref : openiban.com est gratuit, et sa page liste des données bancaires pour sept pays, marquées « not guaranteed » (non garanties). IBANforge nomme la banque et son BIC, avec la source, dans 89 pays de l’IBAN, dès 4 $ les 1 000 validations, avec un premier essai sans clé. Plus bas : ce que fait chacun, ce que montrent les pages publiques et le dépôt d’openiban, et ce qui change dans l’appel.',
      summary: 'Un service public gratuit, un code ouvert, des données bancaires pour sept pays, un appel GET.',
      strengths: [
        'Un service public et gratuit : sa page le présente comme un service web gratuit et public de validation et de calcul d’IBAN, et ses exemples l’appellent sans clé.',
        'Un code ouvert : sa page renvoie vers le code de goiban-service, pour une copie que vous hébergez vous-même, et le dépôt porte la licence MIT.',
        'Une réponse courte et documentée : valid, messages, iban, bankData et checkResults, avec un contrôle du code banque et une recherche du BIC facultatifs, que sa page marque « not guaranteed ».',
        'Validation du code banque et recherche du BIC pour la Belgique, l’Allemagne, les Pays-Bas, le Luxembourg, la Suisse, l’Autriche et le Liechtenstein, les pays que sa page énumère.',
        'Une déclaration sur la portée de son contrôle : valid veut dire que l’IBAN est techniquement correct pour son pays, et même un IBAN techniquement valide peut porter un code banque ou un numéro de compte fabriqué.',
        'Aucune donnée personnelle stockée et aucun journal de requêtes écrit, selon sa page, qui dit que tout se passe en mémoire.',
        'Des appels depuis un navigateur : sa page dit qu’elle autorise l’accès inter-domaines et montre un appel écrit pour du JavaScript dans une page.',
        'Un point d’accès de calcul, en bêta, qui construit un IBAN à partir d’un pays, d’un code banque et d’un numéro de compte.',
      ],
      prices: [
        'Gratuit : les exemples de sa page l’appellent sans clé.',
        'Code ouvert sous licence MIT, pour une copie que vous hébergez vous-même.',
      ],
      betterFor: [
        'Vous voulez un service gratuit qu’une page appelle directement depuis le navigateur, sans clé à garder.',
        'Vous hébergez le service vous-même : son code est ouvert et peut tourner sur vos propres serveurs.',
        'Vous utilisez son point d’accès de calcul, en bêta, que cette page ne couvre pas.',
      ],
      note:
        'IBANforge n’est affilié ni à openiban ni à apilayer. « openiban » est le nom de leur service : cette page ne l’emploie que pour dire de quelles pages publiques viennent les faits.',
      migration: {
        statusHeading: 'Ce que montrent ses pages publiques et son dépôt, relus le {readOn}',
        status: [
          'La note la plus récente d’openiban.com est « Openiban is back online », datée du 25 juillet 2019. La dernière note sur les données BIC, « Updated BIC data for DE, LU, NL, BE, CH », date du 24 janvier 2018. Le pied de page indique © 2019 apilayer.',
          'Son dépôt de code, apilayer/goiban-service sur GitHub, a été archivé par son propriétaire le 20 juin 2024 et est en lecture seule. Le dernier commit date du 5 août 2019.',
          'La première ligne du README de ce dépôt dit « Openiban is going to be revived, stay tuned! ».',
          'Ce sont des faits sur ses pages publiques et son dépôt. Ils ne disent rien de la manière dont le service se comporte aujourd’hui.',
        ],
        othersHeading: 'Un autre remplaçant existe',
        others: [
          'Un remplaçant compatible existe : iban.pizza, un serveur open source (licence MIT) dont la page, relue le {readOn}, dit qu’il sert les routes d’openiban.com sans changement, de sorte qu’un client existant ne change que son adresse de base. Lisez vous-même sa page et sa licence : cette page ne le note pas, et IBANforge ne lui est pas affilié.',
          'Si changer l’adresse suffit, c’est peut-être le chemin le plus court. Cette page couvre l’autre, le passage à IBANforge, où l’appel lui-même change.',
        ],
        forWhoHeading: 'Quand IBANforge est le meilleur choix',
        forWho: [
          'Vous voulez des registres lus à la source, avec leur date dans chaque réponse : lorsqu’un registre ou un BIC est résolu, la réponse indique la provenance et les dates disponibles.',
          'Vous voulez un champ qui dit qu’un code banque n’est pas attribué : si le registre national est disponible, un code absent renvoie not_allocated avec authoritative: true, et une source indisponible reste non concluante.',
          'Vous travaillez avec la Suisse : les données de clearing de SIX, le lien entre IID et QR-IID lorsqu’il est disponible, et un contrôle du texte d’une QR-facture suisse.',
          'Vous voulez une clé et un quota annoncés d’avance (les prix sont plus haut), et une personne qui lit le courrier du support à support@ibanforge.com.',
        ],
        forWhoLinks: ['Sources des données', 'Sécurité et confiance'],
        heading: 'Passer d’openiban à IBANforge',
        intro:
          'Le passage tient en un appel. Cette page ne couvre que l’appel de validation, GET /validate/IBAN_NUMBER sur openiban.com : sa liste de pays et son point d’accès de calcul ne sont pas couverts. IBANforge accepte les espaces dans un IBAN et le normalise.',
        requestHeading: 'L’appel',
        requestHead: ['', 'openiban.com', 'IBANforge'],
        requestRows: [
          ['Méthode et adresse', 'GET https://openiban.com/validate/IBAN_NUMBER', 'POST https://api.ibanforge.com/v1/iban/validate'],
          ['Où va l’IBAN', 'Dans le chemin de l’adresse.', 'Dans le corps JSON, dans un champ nommé iban.'],
          [
            'Options',
            'getBIC=true et validateBankCode=true, tels que sa page les documente (« not guaranteed »).',
            'Rien à activer : le verdict sur le code banque et la recherche du BIC accompagnent la réponse, et disent quand ils n’ont pas pu être faits.',
          ],
          [
            'Clé',
            'Aucune dans les exemples de sa page.',
            'Une clé dans l’en-tête Authorization, gardée sur votre serveur. L’essai sans clé et la clé gratuite sont dans le bloc de prix plus haut.',
          ],
          [
            'IBAN invalide',
            'valid: false, avec la raison dans messages.',
            'Une réponse normale avec valid: false, un code error et une phrase error_detail. Les autres statuts concernent la requête elle-même.',
          ],
        ],
        fieldsHeading: 'Où va chaque champ de la réponse',
        fieldsHead: ['Champ d’openiban', 'Champ d’IBANforge', 'Remarque'],
        fieldsRows: [
          ['valid', 'valid', 'L’IBAN lui-même : structure, longueur et clé de contrôle. Le code banque est dans bank_code_check.'],
          ['messages', 'error, error_detail', 'Seulement pour un IBAN invalide. Une réponse valide n’a pas de liste de messages : lisez bank_code_check.'],
          ['iban', 'iban', 'L’IBAN normalisé. formatted le donne par groupes de quatre.'],
          ['bankData.bankCode', 'bban.bank_code et bank_code_check.value', 'Le code banque pris dans le BBAN.'],
          ['bankData.name', 'bic.bank_name et bank_code_check.institution.name', 'Le bloc institution est présent lorsqu’un registre nomme le titulaire.'],
          ['bankData.zip', 'bank_code_check.institution.post_code', 'null si le registre ne publie pas de code postal. Ce n’est pas le bloc bic.address, qui vient de GLEIF.'],
          ['bankData.city', 'bank_code_check.institution.town', 'bic.city est la ville de l’entrée BIC.'],
          ['bankData.bic', 'bic.code', 'bic.source, bic.as_of, bic.basis et bic.authoritative disent d’où vient le BIC.'],
          [
            'checkResults.bankCode (true ou false)',
            'bank_code_check.status, reason et authoritative ; checks.bank_code',
            'Un oui ou un non devient un verdict avec sa base. Seul not_allocated avec authoritative: true dit qu’un code n’existe pas : lisez les trois champs ensemble.',
          ],
        ],
        fieldsLinks: ['Lire une réponse de validation', 'Lire une réponse néerlandaise'],
        differencesHeading: 'Ce qui change en plus de l’appel',
        differences: [
          'La clé reste sur votre serveur. L’API ne répond aux navigateurs que pour les origines de sa propre liste : un navigateur sur un autre site ne peut pas lire ses réponses. Appelez-la depuis votre serveur et gardez la clé là. La page d’openiban, elle, dit qu’elle autorise l’accès inter-domaines.',
          'L’IBAN voyage dans le corps d’un POST, pas dans l’adresse d’un GET.',
          'La réponse dit jusqu’où lui faire confiance : status, reason, authoritative et as_of distinguent le verdict d’un registre national d’une recherche dans une carte composite. Le checkResults.bankCode d’openiban est un true ou un false.',
        ],
        snippetsHeading: 'Le même appel, avant et après',
        beforeLabel: 'Avant : openiban.com',
        afterLabel: 'Après : IBANforge',
        snippetsNote:
          'Remplacez YOUR_API_KEY par votre clé et lancez l’appel depuis votre serveur. Pour voir d’abord une vraie réponse, ouvrez https://api.ibanforge.com/v1/demo/DE : elle valide un IBAN d’exemple à la demande, sans clé et sans quota.',
        coverageHeading: 'Ce que couvrent les offres gratuites et payantes',
        coverageIntro: 'Les mêmes chiffres que le bloc de prix plus haut et que la page des tarifs :',
      },
    },
  },
};
