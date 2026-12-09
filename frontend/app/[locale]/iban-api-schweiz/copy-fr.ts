import type { SwissApiCopy } from './copy';

export const COPY_FR: SwissApiCopy = {
  meta: {
    title: 'API IBAN pour un ERP en Suisse : ce que fait SIX',
    description:
      'Quelle API pour contrôler les IBAN de vos fournisseurs dans un ERP en Suisse ? Ce que fait SIX, ce que l’API IBANforge ajoute, avec la réponse réelle de l’API.',
    ogLocale: 'fr_FR',
  },
  breadcrumbHome: 'Accueil',
  hero: {
    eyebrow: 'Suisse · Liechtenstein · SIX · ERP',
    h1: 'API IBAN pour un ERP en Suisse : ce que fait SIX, ce qu’IBANforge ajoute',
    answer:
      'Pour des IBAN suisses et liechtensteinois, la source de référence est le registre des banques de SIX (BankMaster). IBANforge lit ce registre : il dit si le code banque est attribué, nomme la banque et son BIC à 11 caractères, et cite la source et la date de chaque réponse. Pour les fournisseurs étrangers d’un même fichier, il répond dans {countries} pays, en disant à chaque fois d’où vient la réponse.',
    limit:
      'Ni SIX ni IBANforge ne contrôlent le nom du titulaire, et aucun des deux ne prouve que le compte existe ou est ouvert.',
    interest:
      'Nous vendons IBANforge. SIX est la source officielle du registre suisse : la page dit aussi quand SIX suffit seul.',
    tryIt: 'Essayer dans le bac à sable',
    table: 'Au tableau « votre question, SIX, IBANforge »',
  },
  six: {
    heading: 'Ce que fait SIX',
    intro:
      'Ce qui suit vient des pages de SIX lues le {date} (liens plus bas). Ce que ces pages ne disent pas n’est pas écrit ici.',
    items: [
      {
        title: 'L’API Swiss Bank Master',
        body: 'Le portail d’API de SIX publie une API « Swiss Bank Master » (version 3). Sa description : elle donne accès aux données de base nécessaires aux paiements électroniques en Suisse, et liste tous les participants connectés aux systèmes SIC et euroSIC. Elle sert le fichier des banques en JSON et en CSV : IID, nom, adresse, BIC à 11 caractères, QR-IID, participation à SIC, à euroSIC, aux paiements instantanés en CHF et à LSV+/BDD. SIX écrit que ces données sont publiées chaque jour.',
      },
      {
        title: 'Un contrôle d’IBAN, et l’IID',
        body: 'Un point d’accès de la même API valide un IBAN. D’après sa description, il répond par un résultat (OK, clé de contrôle fausse, longueur ou format incorrects, IID invalide pour la Suisse et le Liechtenstein) et par l’IID quand il est disponible. Le nom de la banque et son BIC se lisent dans le fichier des banques, par l’IID : c’est à votre logiciel de joindre les deux.',
      },
      {
        title: 'Comment y accéder',
        body: 'Le portail de SIX indique que l’accès aux API passe par le contact nommé dans la description de chaque API, ici le service SIC. La description de l’API que nous avons lue ne publie ni tarif ni limite d’usage : renseignez-vous auprès de SIX avant de bâtir une intégration de production.',
      },
      {
        title: 'L’outil IBAN, dont le téléchargement s’arrête',
        body: 'SIX annonce qu’à partir du 1er janvier 2027 son outil IBAN (versions Windows et Java) ne sera plus disponible en téléchargement. La vérification de la validité d’un IBAN, y compris le contrôle de l’IID, reste disponible sur sa page web.',
      },
    ],
    sourcesTitle: 'Sources de SIX',
    readOn: 'lu le {date}',
    sources: [
      {
        label: 'SIX, API Swiss Bank Master v3 (portail d’API)',
        url: 'https://apiportal.six-group.com/apis/swiss-bank-master-api-ch-v3/docs',
      },
      {
        label: 'SIX, FAQ du portail d’API',
        url: 'https://apiportal.six-group.com/faqs',
      },
      {
        label: 'SIX, Téléchargement du fichier des banques',
        url: 'https://www.six-group.com/fr/products-services/banking-services/interbank-clearing/online-services/download-bank-master.html',
      },
      {
        label: 'SIX, IBAN (avis d’arrêt de l’outil IBAN)',
        url: 'https://www.six-group.com/fr/products-services/banking-services/payment-standardization/standards/iban.html',
      },
    ],
    retirementLink: 'Les dates de l’outil IBAN de SIX et une méthode de migration',
  },
  ours: {
    heading: 'Ce qu’IBANforge fait pour la Suisse et le Liechtenstein',
    items: [
      {
        title: 'Le registre SIX, relu chaque semaine',
        body: 'IBANforge lit le fichier des banques de SIX (BankMaster, {iids} lignes dans le dernier export) et le relit chaque semaine. SIX le tient à jour chaque jour : notre copie peut avoir jusqu’à une semaine de retard. Chaque réponse nomme son registre dans bank_code_check.register et sa date dans as_of. Un code banque absent du registre répond not_allocated avec authoritative: true.',
      },
      {
        title: 'Le BIC à 11 caractères, avec les redirections',
        body: 'Le BIC vient de la ligne du registre, et bic.basis: national_register le dit. Quand SIX a fusionné un code dans un autre, la réponse nomme le successeur et garde l’ancien code dans redirected_from : l’exemple plus bas est un ancien code Credit Suisse redirigé vers UBS. Ne remplacez pas les coordonnées d’un fournisseur d’après cette redirection : classez l’écart pour revue.',
      },
      {
        title: 'QR-IBAN et QR-IID',
        body: 'Un IID entre 30000 et 31999 est un QR-IID. La route GET /v1/ch/clearing/:iid accepte un IID ou un QR-IID et renvoie l’établissement, son BIC, la participation à SIC et à euroSIC, les paiements instantanés en CHF, LSV+/BDD et le QR-IID. Elle demande une clé ou un paiement à l’appel (x402) : l’essai sans clé ne la couvre pas.',
      },
      {
        title: 'QR-facture, références, calendrier',
        body: 'Le contrôle d’une QR-facture et celui d’une référence de paiement (la référence QR, QRR) sont gratuits, sans clé. Le calendrier de clearing donne les jours de fermeture de SIC, d’euroSIC et de T2.',
      },
    ],
    links: {
      clearing: 'La route de clearing suisse, champ par champ',
      iid: 'Chaque IID sur sa page, sans appel',
      qrBill: 'Contrôler une QR-facture, gratuitement',
      calendar: 'Calendrier de clearing {year}',
      docs: 'QR-IBAN : compte, référence et QR-facture',
    },
  },
  beyond: {
    heading: 'Ce qu’IBANforge ajoute au-delà de la Suisse',
    intro:
      'Un fichier fournisseurs suisse contient aussi des IBAN allemands, français, italiens ou autrichiens. Le registre de SIX ne dit rien d’eux, et chaque pays a le sien.',
    items: [
      {
        title: 'Les registres nationaux, lus en entier ou en partie',
        body: 'Les registres de l’Allemagne, de l’Autriche, de la Belgique, de la Slovaquie, de la Tchéquie, de la Bulgarie, de la Suisse et du Liechtenstein sont lus en entier : un code absent revient not_allocated. Dans les autres pays IBAN couverts (sur {countries}), un registre partiel ou une table composite nomme la banque, et la réponse dit qu’elle ne peut pas exclure un code.',
      },
      {
        title: 'Le type d’émetteur',
        body: 'issuer.type distingue une banque, une banque numérique, un établissement de monnaie électronique et un établissement de paiement. Cela aide à repérer les établissements de monnaie électronique et les IBAN virtuels.',
      },
      {
        title: 'La joignabilité SEPA et le registre VoP de l’EPC',
        body: 'Pour chaque banque SEPA reconnue : les schémas SCT, SCT Inst et SDD d’après les registres de l’EPC, et son inscription au registre Verification of Payee de l’EPC. Une banque absente de ce registre revient false, ce qui ne prouve pas qu’elle ignore les demandes.',
      },
      {
        title: 'Les sanctions, au niveau de la banque',
        body: 'POST /v1/iban/compliance compare le BIC de la banque aux listes OFAC, UE et ONU, et le pays à une liste fixe de juridictions sanctionnées. Jamais le nom du bénéficiaire.',
      },
      {
        title: 'Un fichier fournisseurs entier',
        body: 'L’audit de fichier prend un CSV ou un Excel avec une colonne IBAN : un aperçu gratuit dit quoi corriger, le classeur annoté est payant. Par l’API, une validation par lot prend jusqu’à 100 IBAN par appel.',
      },
    ],
    links: {
      audit: 'Audit de fichier fournisseurs',
      pricing: 'Prix et accès',
      iban: 'Formats IBAN et registres par pays',
    },
  },
  limits: {
    heading: 'Ce que ni l’un ni l’autre ne fait',
    intro: 'Un code banque attribué dans le registre peut encore couvrir le mauvais compte.',
    items: [
      {
        title: 'Le nom du titulaire',
        body: 'Aucune des deux API ne compare un nom à un compte. Les champs de la réponse de SIX décrivent des banques, pas des titulaires ; IBANforge ne répond jamais Match ou No Match.',
      },
      {
        title: 'L’existence du compte',
        body: 'Un code banque attribué nomme une banque du registre ; il ne prouve pas que le compte est ouvert. Seule la banque du bénéficiaire le sait.',
      },
      {
        title: 'La Verification of Payee en Suisse',
        body: 'L’obligation européenne de Verification of Payee lie les prestataires de paiement des États membres de l’UE : la zone euro depuis le 9 octobre 2025, les autres États membres dès le 9 juillet 2027. Elle ne lie pas les banques suisses : notre article du 2 septembre 2026 n’y trouve ni obligation ni date, et donne le document derrière chaque affirmation. Ni SIX ni IBANforge ne s’y substituent.',
      },
      {
        title: 'Où tournent les données',
        body: 'IBANforge est exploité depuis la Suisse ; son API est hébergée dans l’UE, dans la région d’Amsterdam, et son site tourne sur un serveur en Suisse.',
      },
    ],
    vopLink: 'La Verification of Payee et la Suisse',
    trustLink: 'Sécurité et confiance : hébergement et conservation',
  },
  when: {
    heading: 'Quand SIX suffit, quand IBANforge sert',
    sixAlone: {
      title: 'SIX seul suffit si…',
      body: 'votre fichier ne contient que des IBAN suisses et liechtensteinois, vous voulez la donnée officielle au plus près de sa publication quotidienne, et votre équipe est prête à joindre elle-même le contrôle d’IBAN et le fichier des banques et à convenir de l’accès avec SIX. Pour un contrôle ponctuel fait par une personne, la page web de SIX suffit aussi.',
    },
    ours: {
      title: 'IBANforge sert si…',
      body: 'votre fichier mêle des pays, ou si vous voulez une seule réponse qui réunit validation, banque, BIC, redirection, rails de paiement et source, avec un contrat HTTP unique et un essai sans clé. Il sert aussi à contrôler un fichier fournisseurs d’un coup, ou une QR-facture.',
    },
  },
  table: {
    heading: 'Votre question, SIX, IBANforge',
    intro:
      'Colonne SIX : ce que décrit la documentation de l’API Swiss Bank Master, lue le {date}. Colonne IBANforge : les champs de l’API, à lire dans la réponse plus bas.',
    cols: { question: 'Votre question', six: 'SIX', ours: 'IBANforge' },
    rows: [
      {
        question: 'Le code banque suisse est-il attribué ?',
        six: 'Le contrôle d’IBAN répond « IID invalide » pour la Suisse et le Liechtenstein ; le fichier des banques liste les IID.',
        ours: 'bank_code_check : not_in_register, not_allocated, authoritative.',
      },
      {
        question: 'Quelle banque, quel BIC ?',
        six: 'Dans le fichier des banques, BIC à 11 caractères, par l’IID.',
        ours: 'Dans la même réponse que la validation : bic.code, bic.bank_name, bic.source.',
      },
      {
        question: 'Un IID a-t-il été fusionné ?',
        six: 'Pour un IID fusionné, le fichier des banques porte un champ « nouvel IID ».',
        ours: 'redirected_from et la banque successeur, dans la même réponse.',
      },
      {
        question: 'SIC, euroSIC, paiements instantanés, LSV+ ?',
        six: 'Champs de chaque ligne du fichier des banques.',
        ours: 'Le bloc clearing de la validation, et GET /v1/ch/clearing/:iid.',
      },
      {
        question: 'QR-IBAN ?',
        six: 'Lignes de type QR-IID (30000 à 31999) rattachées à leur banque.',
        ours: 'clearing.qr_iid, is_qr_iid sur la route de clearing, et le contrôle de QR-facture.',
      },
      {
        question: 'Un fournisseur allemand, français ou italien du même fichier ?',
        six: 'Registre de la place financière suisse : les autres pays ne sont pas son objet.',
        ours: '{countries} pays, chaque réponse nomme sa source.',
      },
      {
        question: 'Fraîcheur ?',
        six: 'Données publiées chaque jour.',
        ours: 'Relu chaque semaine, daté dans as_of.',
      },
      {
        question: 'Accès et prix ?',
        six: 'Accès par le contact du portail ; aucun tarif publié dans la description.',
        ours: 'Essai sans clé, clé gratuite, prix publiés sur la page des tarifs.',
      },
      {
        question: 'Le nom du titulaire, l’existence du compte ?',
        six: 'Non.',
        ours: 'Non.',
      },
    ],
  },
  example: {
    heading: 'La réponse réelle, pour un IBAN suisse',
    intro:
      'IBAN d’exemple de la démonstration publique d’IBANforge, un ancien code Credit Suisse. La réponse ci-dessous est celle de l’API, raccourcie aux champs qui comptent ici, sans retouche.',
    answerTitle: 'CH56 0483 5012 3456 7800 9',
    answerNote:
      'Le code 04835 a été fusionné dans l’IID 00230 : le registre de SIX le redirige vers UBS Switzerland AG. valid est vrai parce que la clé de contrôle passe ; c’est bank_code_check qui dit ce que le registre en pense.',
    capturedOn: 'Réponse relevée le {captured}.',
    extract: 'Extrait de la réponse',
    curlTitle: 'L’appel, sans clé',
    curlNote: 'Pour l’exploitation, prenez une clé.',
    keyLink: 'Prix et accès',
    getTitle: 'À ouvrir dans un navigateur',
    getNote:
      'Cette adresse répond sur l’IBAN d’exemple de la Suisse et donne l’heure de la réponse. Elle n’accepte jamais un IBAN : pour le vôtre, utilisez l’appel POST.',
  },
  faq: {
    heading: 'Questions fréquentes',
    items: [
      {
        q: 'Quelle API utiliser pour contrôler les IBAN de mes fournisseurs avant de payer, dans un ERP en Suisse ?',
        a: 'Pour des IBAN suisses et liechtensteinois seulement, l’API Swiss Bank Master de SIX est la source officielle, à joindre avec son fichier des banques. Si le fichier contient aussi des fournisseurs étrangers, IBANforge répond en un appel pour {countries} pays : validation, banque, BIC, source, et attribution du code là où le registre national est lu. Aucune des deux ne contrôle le nom du titulaire.',
      },
      {
        q: 'Un IBAN suisse dont la clé de contrôle est juste peut-il pointer vers une banque qui n’existe pas ?',
        a: 'Oui. L’IBAN d’exemple du registre de Swift, CH93 0076 2011 6238 5295 7, passe la clé de contrôle, et son code banque 00762 n’est attribué à personne dans le registre de SIX. IBANforge répond not_allocated ; le contrôle d’IBAN de SIX a signalé un IID invalide (relevé le 9 décembre 2026).',
      },
      {
        q: 'Que faire d’un ancien IID fusionné dans le fichier fournisseurs ?',
        a: 'Lire la banque successeur et le BIC que renvoie le registre, garder l’ancien code dans redirected_from, et classer l’écart pour revue. Ne remplacez pas automatiquement les coordonnées d’un fournisseur.',
      },
      {
        q: 'Peut-on essayer sans compte ?',
        a: 'Oui : la page de démonstration pour la Suisse s’ouvre dans un navigateur, et la route de validation a un essai sans clé. Les limites et les prix sont sur la page des tarifs.',
      },
    ],
  },
  next: {
    heading: 'Pour aller plus loin',
    retirement: 'Fin de l’outil IBAN SIX : préparer son intégration pour 2027',
    swissIban: 'Vérifier un IBAN suisse : clé de contrôle, registre des IID de SIX, QR-IBAN',
    qrIban: 'QR-IBAN suisse : compte, référence et contrôle de QR-facture',
    german: 'La même question pour l’Allemagne : la Bundesbank',
    alternatives: 'Alternatives, une page par fournisseur',
  },
};
