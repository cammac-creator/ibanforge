/**
 * The words of the "old IBAN after a bank merger" page, beside its route (the reason is the
 * one `iban-validation-api/copy.ts` gives: long copy, one route, no churn in the catalogues).
 *
 * Written for the person who keeps the supplier list, not for a developer. Three things the
 * text must keep saying, and `page-data.test.ts` holds them: a match is plausible, never
 * proof of who holds the account; a retired code does not mean the old IBAN is dead; the
 * three registers do not cover the same thing.
 *
 * Placeholders: {old} {new} the two codes; {successor} the code named; {name} its bank;
 * {date} a day in words; {country} two letters; {length} a complete length; {since} a year.
 */

export type MergedLocale = 'en' | 'fr' | 'de';

export interface MergedCopy {
  meta: { title: string; description: string; ogLocale: string };
  breadcrumbHome: string;
  eyebrow: string;
  h1: string;
  lead: string;
  tool: {
    label: string;
    before: string;
    after: string;
    privacy: string;
    try: string;
    codeName: Record<'DE' | 'CH' | 'LI' | 'IT', string>;
    state: {
      /** Germany marks a code about to be deleted, Switzerland redirects a number. */
      retired: Record<'DE' | 'CH', string>;
      retiredOn: string;
      successor: string;
      noSuccessor: string;
      inForce: string;
      notListed: string;
    };
    errors: Record<'characters' | 'country' | 'short' | 'long', string>;
    verdict: Record<
      | 'match'
      | 'other-code'
      | 'new-not-listed'
      | 'new-unknown'
      | 'new-retired'
      | 'same-code'
      | 'no-successor'
      | 'old-in-force'
      | 'old-not-listed'
      | 'other-country'
      | 'checksum',
      { title: string; body: string }
    >;
    /** Said under a verdict when one IBAN is cut short. */
    unchecked: string;
    /** Said beside the code read, when the check digits of a complete IBAN fail. */
    wrongDigits: string;
    open: string;
  };
  steps: { heading: string; intro: string; items: string[]; source: string };
  tables: {
    heading: string;
    intro: string;
    cols: { code: string; bank: string; successor: string; date: string };
    it: { heading: string; note: string; link: string };
    de: { heading: string; note: string; link: string };
    ch: { heading: string; note: string; link: string };
  };
  limits: { heading: string; items: string[] };
  bulk: { heading: string; body: string; caption: string; links: { batch: string; recipe: string; key: string } };
  sources: string;
}

const EN: MergedCopy = {
  meta: {
    title: 'Old IBAN after a bank merger: who took over the code?',
    description:
      'Enter a supplier’s old and new IBAN: is the old bank code retired, and does the new one carry the code that took over? Italy, Germany, Switzerland. Nothing is sent.',
    ogLocale: 'en_US',
  },
  breadcrumbHome: 'Home',
  eyebrow: 'Merged banks',
  h1: 'The bank merged. Does the new IBAN fit?',
  lead: 'An old IBAN keeps passing its checksum after its bank is gone. What changes is the bank code: the national register retires it and, in Italy, Germany and Switzerland, often names the code that took over. Enter the two IBANs to see whether they fit.',
  tool: {
    label: 'Compare the old and the new IBAN',
    before: 'Old IBAN',
    after: 'New IBAN (optional)',
    privacy: 'Read in your browser. Neither IBAN leaves this page. The first characters, up to the bank code, are enough.',
    try: 'Try an example:',
    codeName: { DE: 'Bankleitzahl', CH: 'IID', LI: 'IID', IT: 'ABI code' },
    state: {
      retired: { DE: 'Marked for deletion in the Bundesbank’s file.', CH: 'Redirected by SIX.' },
      retiredOn: 'Retired in the register on {date}.',
      successor: 'Taken over by {successor}, {name}.',
      noSuccessor: 'The register names no successor.',
      inForce: 'In force in the register.',
      notListed: 'Not listed in the register we read.',
    },
    errors: {
      characters: 'An IBAN holds letters and digits only: two letters, two check digits, then the bank code.',
      country: 'This page reads Italian, German, Swiss and Liechtenstein IBANs: the three registers that name a successor.',
      short: 'Keep typing: the bank code is not complete yet.',
      long: 'Too long: an IBAN from {country} has {length} characters.',
    },
    verdict: {
      match: {
        title: 'The change is plausible',
        body: 'In the register, {old} gives way to {successor}, {name}, and the new IBAN carries a code of that bank. It does not prove who holds the account: have it confirmed by phone, on a number you already had.',
      },
      'new-not-listed': {
        title: 'No bank holds the new code',
        body: '{new} is not in the register, which lists every code of that country. Do not pay to this IBAN. Ask the supplier, on a number you already had.',
      },
      'new-unknown': {
        title: 'The new code is not in the register we read',
        body: 'The Italian register is partial: Poste Italiane and the branches of European payment institutions are not in it. {new} may be real, but this page cannot confirm it. Ask the supplier which bank it is, on a number you already had.',
      },
      'new-retired': {
        title: 'The new IBAN carries a code that is itself on its way out',
        body: 'The register has retired or redirected {new}, or is about to delete it. A new account does not normally start there. Ask the supplier, on a number you already had.',
      },
      'same-code': {
        title: 'Both IBANs carry the same bank code',
        body: 'If the account changes, a merger does not explain it: the bank code stays the same. Have it confirmed by phone, on a number you already had.',
      },
      'other-code': {
        title: 'The new IBAN carries another code',
        body: 'The register names {successor}, {name}, but the new IBAN carries {new}. It can be legitimate: branches are sometimes sold to another bank, and one bank can hold several codes. Change nothing before the supplier confirms, on a number you already had.',
      },
      'no-successor': {
        title: 'The old code is retired, and no successor is named',
        body: 'The register retires {old} without naming who took over, so the new IBAN cannot be compared. Ask the supplier which bank now holds the account, on a number you already had.',
      },
      'old-in-force': {
        title: 'The register shows no takeover',
        body: 'The code {old} is still in force. Either the merger has not reached the register yet, or the story does not hold. Change nothing before the supplier confirms, on a number you already had.',
      },
      'old-not-listed': {
        title: 'The old code is not in the register we read',
        body: 'It may have been deleted long ago or typed wrong: in Germany, a deleted code leaves the file. In Italy the register is partial, and does not list Poste Italiane or the branches of European payment institutions. Change nothing before the supplier confirms, on a number you already had.',
      },
      'other-country': {
        title: 'The two IBANs are in different countries',
        body: 'A merger alone does not usually move an account to another country. Change nothing before the supplier confirms, on a number you already had.',
      },
      checksum: {
        title: 'One of the two IBANs has a typing error',
        body: 'Its check digits do not match. Copy it again from the document before comparing the banks.',
      },
    },
    unchecked: 'One of the two IBANs is incomplete: its check digits were not verified.',
    wrongDigits: 'Its check digits are wrong: copy it again.',
    open: 'Record of code {code}',
  },
  steps: {
    heading: 'Before you change the supplier record',
    intro: '“Our bank has merged, please use our new IBAN” is a normal letter. It is also a common fraud.',
    items: [
      'Check that the old bank code is retired, and which code took over.',
      'Check that the new IBAN carries that code, or belongs to that bank.',
      'Call the supplier on a number you already had. Never on the one in the letter, and never by answering the e-mail.',
      'Keep the date, the source and the name of the person who confirmed, beside the new IBAN.',
    ],
    source: 'The third step is the advice of the Swiss National Cyber Security Centre on invoice manipulation',
  },
  tables: {
    heading: 'Who took over which code',
    intro: 'Read from the three registers, refreshed with each new edition. Italian names are shortened; the record of each code has them in full.',
    cols: { code: 'Old code', bank: 'Bank', successor: 'Taken over by', date: 'Last day' },
    it: {
      heading: 'Italy, the latest',
      note: 'The register of the Banca d’Italia keeps the history of its codes since {since}. It names the legal successor, which is not always the bank that holds the account: branches can be sold separately.',
      link: 'Look up an Italian code',
    },
    de: {
      heading: 'Germany, codes on their way out',
      note: 'The Bundesbank updates its file every quarter and marks the codes about to be deleted. Only those with a named successor are listed here. Once deleted, a code leaves the file and its successor with it.',
      link: 'Look up a Bankleitzahl',
    },
    ch: {
      heading: 'Switzerland, redirected numbers',
      note: 'SIX redirects these numbers to the bank that took over. The register no longer prints the former name. 04835, for example, was a Credit Suisse number.',
      link: 'Look up a Swiss number',
    },
  },
  limits: {
    heading: 'What this page cannot tell you',
    items: [
      'Whether the old IBAN still works. No register publishes how long a bank forwards payments after a merger, and banks often speak of a transition period without a date.',
      'Who holds the account. A bank code names a bank, never a person or a company.',
      'What happened in other countries. Where a full register is read, a code that is gone comes back as not allocated, without the name of the bank that took over.',
      'The new account number. Never build a new IBAN from the successor’s code: the account number may have changed too.',
    ],
  },
  bulk: {
    heading: 'For a whole supplier list',
    body: 'The API gives the same answer for each IBAN, up to 100 at a time: bank_code_check.retired, superseded_by and, in Italy, retired_on. In Switzerland the answer already names the bank that took over, with the old number in bic.redirected_from.',
    caption: 'What the API answers for {old}, cut down to the fields that matter here',
    links: { batch: 'Check a list by API', recipe: 'Recipe: review supplier bank details', key: 'Get a free key' },
  },
  sources: 'Sources',
};

const FR: MergedCopy = {
  meta: {
    title: 'Ancien IBAN après une fusion : quelle banque a repris ?',
    description:
      'L’ancien et le nouvel IBAN d’un fournisseur : l’ancien code est-il retiré, le nouveau porte-t-il celui qui a repris ? Italie, Allemagne, Suisse. Rien n’est envoyé.',
    ogLocale: 'fr_FR',
  },
  breadcrumbHome: 'Accueil',
  eyebrow: 'Banques fusionnées',
  h1: 'La banque a fusionné. Le nouvel IBAN est‑il cohérent ?',
  lead: 'La clé de contrôle d’un ancien IBAN reste bonne même quand sa banque a disparu. Ce qui change, c’est le code bancaire : le registre national le retire et, en Italie, en Allemagne et en Suisse, nomme souvent celui qui a repris. Entrez les deux IBAN pour voir s’ils vont ensemble.',
  tool: {
    label: 'Comparer l’ancien et le nouvel IBAN',
    before: 'Ancien IBAN',
    after: 'Nouvel IBAN (facultatif)',
    privacy: 'Lu dans votre navigateur. Aucun des deux IBAN ne quitte cette page. Les premiers caractères, jusqu’au code bancaire, suffisent.',
    try: 'Essayer un exemple :',
    codeName: { DE: 'Bankleitzahl', CH: 'IID', LI: 'IID', IT: 'Code ABI' },
    state: {
      retired: { DE: 'Marqué pour suppression dans le fichier de la Bundesbank.', CH: 'Redirigé par SIX.' },
      retiredOn: 'Retiré du registre le {date}.',
      successor: 'Repris par {successor}, {name}.',
      noSuccessor: 'Le registre ne nomme aucun successeur.',
      inForce: 'En vigueur dans le registre.',
      notListed: 'Absent du registre que nous lisons.',
    },
    errors: {
      characters: 'Un IBAN ne contient que des lettres et des chiffres : deux lettres, deux chiffres de contrôle, puis le code bancaire.',
      country: 'Cette page lit les IBAN italiens, allemands, suisses et liechtensteinois : les trois registres qui nomment un successeur.',
      short: 'Continuez : le code bancaire n’est pas encore complet.',
      long: 'Trop long : un IBAN {country} compte {length} caractères.',
    },
    verdict: {
      match: {
        title: 'Le changement est plausible',
        body: 'Dans le registre, {old} est remplacé par {successor}, {name}, et le nouvel IBAN porte un code de cette banque. Cela ne prouve pas à qui est le compte : faites-le confirmer par téléphone, sur un numéro que vous aviez déjà.',
      },
      'new-not-listed': {
        title: 'Aucune banque ne tient le nouveau code',
        body: '{new} n’est pas dans le registre, qui liste tous les codes de ce pays. Ne payez pas sur cet IBAN. Demandez au fournisseur, sur un numéro que vous aviez déjà.',
      },
      'new-unknown': {
        title: 'Le nouveau code n’est pas dans le registre que nous lisons',
        body: 'Le registre italien est partiel : Poste Italiane et les succursales d’établissements de paiement européens n’y sont pas. {new} peut être réel, mais cette page ne peut pas le confirmer. Demandez au fournisseur de quelle banque il s’agit, sur un numéro que vous aviez déjà.',
      },
      'new-retired': {
        title: 'Le nouvel IBAN porte un code lui-même sur le départ',
        body: 'Le registre a retiré ou redirigé {new}, ou va le supprimer. Un nouveau compte ne commence normalement pas là. Demandez au fournisseur, sur un numéro que vous aviez déjà.',
      },
      'same-code': {
        title: 'Les deux IBAN portent le même code bancaire',
        body: 'Si le compte change, une fusion ne l’explique pas : le code bancaire reste le même. Faites-le confirmer par téléphone, sur un numéro que vous aviez déjà.',
      },
      'other-code': {
        title: 'Le nouvel IBAN porte un autre code',
        body: 'Le registre nomme {successor}, {name}, mais le nouvel IBAN porte {new}. Cela peut être normal : des agences sont parfois vendues à une autre banque, et une banque peut avoir plusieurs codes. Ne changez rien avant la confirmation du fournisseur, sur un numéro que vous aviez déjà.',
      },
      'no-successor': {
        title: 'L’ancien code est retiré, sans successeur nommé',
        body: 'Le registre retire {old} sans nommer qui a repris : le nouvel IBAN ne peut pas être comparé. Demandez au fournisseur quelle banque tient désormais le compte, sur un numéro que vous aviez déjà.',
      },
      'old-in-force': {
        title: 'Le registre ne montre aucune reprise',
        body: 'Le code {old} est toujours en vigueur. Soit la fusion n’est pas encore arrivée au registre, soit l’histoire ne tient pas. Ne changez rien avant la confirmation du fournisseur, sur un numéro que vous aviez déjà.',
      },
      'old-not-listed': {
        title: 'L’ancien code n’est pas dans le registre que nous lisons',
        body: 'Il a pu être supprimé il y a longtemps ou être mal recopié : en Allemagne, un code supprimé quitte le fichier. En Italie, le registre est partiel : Poste Italiane et les succursales d’établissements de paiement européens n’y sont pas. Ne changez rien avant la confirmation du fournisseur, sur un numéro que vous aviez déjà.',
      },
      'other-country': {
        title: 'Les deux IBAN sont dans des pays différents',
        body: 'Une fusion seule ne déplace d’ordinaire pas un compte dans un autre pays. Ne changez rien avant la confirmation du fournisseur, sur un numéro que vous aviez déjà.',
      },
      checksum: {
        title: 'L’un des deux IBAN contient une faute de frappe',
        body: 'Ses chiffres de contrôle ne correspondent pas. Recopiez-le depuis le document avant de comparer les banques.',
      },
    },
    unchecked: 'L’un des deux IBAN est incomplet : ses chiffres de contrôle n’ont pas été vérifiés.',
    wrongDigits: 'Ses chiffres de contrôle sont faux : recopiez-le.',
    open: 'Fiche du code {code}',
  },
  steps: {
    heading: 'Avant de changer la fiche du fournisseur',
    intro: '« Notre banque a fusionné, voici notre nouvel IBAN » est une lettre normale. C’est aussi une fraude courante.',
    items: [
      'Vérifiez que l’ancien code bancaire est retiré, et quel code a repris.',
      'Vérifiez que le nouvel IBAN porte ce code, ou appartient à cette banque.',
      'Appelez le fournisseur sur un numéro que vous aviez déjà. Jamais celui de la lettre, et jamais en répondant à l’e-mail.',
      'Gardez la date, la source et le nom de la personne qui a confirmé, à côté du nouvel IBAN.',
    ],
    source: 'La troisième étape est le conseil de l’Office fédéral suisse de la cybersécurité sur la fraude à la facture manipulée',
  },
  tables: {
    heading: 'Qui a repris quel code',
    intro: 'Lu dans les trois registres, à jour de chaque nouvelle édition. Les noms italiens sont raccourcis ; la fiche de chaque code les donne en entier.',
    cols: { code: 'Ancien code', bank: 'Banque', successor: 'Repris par', date: 'Dernier jour' },
    it: {
      heading: 'Italie, les plus récents',
      note: 'Le registre de la Banca d’Italia garde l’histoire de ses codes depuis {since}. Il nomme le successeur légal, qui n’est pas toujours la banque qui tient le compte : des agences peuvent être vendues à part.',
      link: 'Chercher un code italien',
    },
    de: {
      heading: 'Allemagne, les codes sur le départ',
      note: 'La Bundesbank met son fichier à jour chaque trimestre et marque les codes sur le point d’être supprimés. Seuls ceux dont le successeur est nommé sont listés ici. Une fois supprimé, un code quitte le fichier, et son successeur avec lui.',
      link: 'Chercher une Bankleitzahl',
    },
    ch: {
      heading: 'Suisse, les numéros redirigés',
      note: 'SIX redirige ces numéros vers la banque qui a repris. Le registre n’imprime plus l’ancien nom. Le 04835, par exemple, était un numéro de Credit Suisse.',
      link: 'Chercher un numéro suisse',
    },
  },
  limits: {
    heading: 'Ce que cette page ne peut pas dire',
    items: [
      'Si l’ancien IBAN marche encore. Aucun registre ne publie combien de temps une banque fait suivre les paiements après une fusion, et les banques parlent souvent d’une période de transition sans donner de date.',
      'À qui est le compte. Un code bancaire nomme une banque, jamais une personne ni une société.',
      'Ce qui s’est passé dans les autres pays. Là où un registre complet est lu, un code disparu revient comme non attribué, sans le nom de la banque qui a repris.',
      'Le nouveau numéro de compte. Ne fabriquez jamais un nouvel IBAN avec le code du successeur : le numéro de compte a pu changer aussi.',
    ],
  },
  bulk: {
    heading: 'Pour toute une liste de fournisseurs',
    body: 'L’API donne la même réponse pour chaque IBAN, jusqu’à 100 à la fois : bank_code_check.retired, superseded_by et, en Italie, retired_on. En Suisse, la réponse nomme déjà la banque qui a repris, avec l’ancien numéro dans bic.redirected_from.',
    caption: 'Ce que l’API répond pour {old}, réduit aux champs utiles ici',
    links: { batch: 'Contrôler une liste par API', recipe: 'Recette : relire les coordonnées des fournisseurs', key: 'Obtenir une clé gratuite' },
  },
  sources: 'Sources',
};

const DE: MergedCopy = {
  meta: {
    title: 'Bankfusion: alte IBAN prüfen, neue Bankleitzahl finden',
    description:
      'Alte und neue IBAN eines Lieferanten: Ist die alte Bankleitzahl gelöscht, trägt die neue den Nachfolger? Deutschland, Schweiz, Italien. Nichts wird gesendet.',
    ogLocale: 'de_DE',
  },
  breadcrumbHome: 'Startseite',
  eyebrow: 'Fusionierte Banken',
  h1: 'Die Bank hat fusioniert. Passt die neue IBAN?',
  lead: 'Eine alte IBAN besteht die Prüfziffer auch dann noch, wenn es ihre Bank nicht mehr gibt. Was sich ändert, ist die Bankleitzahl: Das nationale Register löscht sie und nennt in Deutschland, der Schweiz und Italien oft den Nachfolger. Geben Sie beide IBANs ein und sehen Sie, ob sie zusammenpassen.',
  tool: {
    label: 'Alte und neue IBAN vergleichen',
    before: 'Alte IBAN',
    after: 'Neue IBAN (optional)',
    privacy: 'Wird in Ihrem Browser gelesen. Keine der beiden IBANs verlässt diese Seite. Die ersten Zeichen bis zur Bankleitzahl genügen.',
    try: 'Beispiel ausprobieren:',
    codeName: { DE: 'Bankleitzahl', CH: 'IID', LI: 'IID', IT: 'ABI-Code' },
    state: {
      retired: { DE: 'In der Datei der Bundesbank zur Löschung vorgemerkt.', CH: 'Von SIX umgeleitet.' },
      retiredOn: 'Im Register gelöscht am {date}.',
      successor: 'Nachfolger: {successor}, {name}.',
      noSuccessor: 'Das Register nennt keinen Nachfolger.',
      inForce: 'Im Register gültig.',
      notListed: 'Nicht in dem Register, das wir lesen.',
    },
    errors: {
      characters: 'Eine IBAN enthält nur Buchstaben und Ziffern: zwei Buchstaben, zwei Prüfziffern, dann die Bankleitzahl.',
      country: 'Diese Seite liest deutsche, schweizerische, liechtensteinische und italienische IBANs: die drei Register, die einen Nachfolger nennen.',
      short: 'Bitte weitertippen: Die Bankleitzahl ist noch nicht vollständig.',
      long: 'Zu lang: Eine IBAN aus {country} hat {length} Zeichen.',
    },
    verdict: {
      match: {
        title: 'Der Wechsel ist plausibel',
        body: 'Im Register tritt {successor}, {name}, an die Stelle von {old}, und die neue IBAN trägt eine Bankleitzahl dieser Bank. Wem das Konto gehört, beweist das nicht: Lassen Sie es sich telefonisch bestätigen, unter einer Nummer, die Sie schon hatten.',
      },
      'new-not-listed': {
        title: 'Keine Bank führt die neue Bankleitzahl',
        body: '{new} steht nicht im Register, das alle Codes dieses Landes enthält. Zahlen Sie nicht auf diese IBAN. Fragen Sie den Lieferanten, unter einer Nummer, die Sie schon hatten.',
      },
      'new-unknown': {
        title: 'Der neue Code steht nicht in dem Register, das wir lesen',
        body: 'Das italienische Register ist unvollständig: Poste Italiane und die Filialen europäischer Zahlungsinstitute fehlen darin. {new} kann echt sein, diese Seite kann es aber nicht bestätigen. Fragen Sie den Lieferanten, um welche Bank es sich handelt, unter einer Nummer, die Sie schon hatten.',
      },
      'new-retired': {
        title: 'Die neue IBAN trägt eine Bankleitzahl, die selbst ausläuft',
        body: 'Das Register hat {new} gelöscht oder umgeleitet oder wird es löschen. Ein neues Konto beginnt normalerweise nicht dort. Fragen Sie den Lieferanten, unter einer Nummer, die Sie schon hatten.',
      },
      'same-code': {
        title: 'Beide IBANs tragen dieselbe Bankleitzahl',
        body: 'Ändert sich das Konto, erklärt eine Fusion das nicht: Die Bankleitzahl bleibt dieselbe. Lassen Sie es sich telefonisch bestätigen, unter einer Nummer, die Sie schon hatten.',
      },
      'other-code': {
        title: 'Die neue IBAN trägt eine andere Bankleitzahl',
        body: 'Das Register nennt {successor}, {name}, die neue IBAN trägt aber {new}. Das kann in Ordnung sein: Filialen werden manchmal an eine andere Bank verkauft, und eine Bank kann mehrere Bankleitzahlen haben. Ändern Sie nichts, bevor der Lieferant es bestätigt, unter einer Nummer, die Sie schon hatten.',
      },
      'no-successor': {
        title: 'Die alte Bankleitzahl läuft aus, ein Nachfolger ist nicht genannt',
        body: 'Das Register legt {old} still, ohne zu nennen, wer übernommen hat. Die neue IBAN lässt sich daher nicht vergleichen. Fragen Sie den Lieferanten, welche Bank das Konto jetzt führt, unter einer Nummer, die Sie schon hatten.',
      },
      'old-in-force': {
        title: 'Das Register zeigt keine Übernahme',
        body: '{old} ist weiterhin gültig. Entweder ist die Fusion noch nicht im Register angekommen, oder die Geschichte stimmt nicht. Ändern Sie nichts, bevor der Lieferant es bestätigt, unter einer Nummer, die Sie schon hatten.',
      },
      'old-not-listed': {
        title: 'Die alte Bankleitzahl steht nicht in dem Register, das wir lesen',
        body: 'Sie kann vor längerer Zeit gelöscht oder falsch abgeschrieben worden sein: In Deutschland verlässt eine gelöschte Bankleitzahl die Datei. In Italien ist das Register unvollständig: Poste Italiane und die Filialen europäischer Zahlungsinstitute fehlen darin. Ändern Sie nichts, bevor der Lieferant es bestätigt, unter einer Nummer, die Sie schon hatten.',
      },
      'other-country': {
        title: 'Die beiden IBANs stammen aus verschiedenen Ländern',
        body: 'Eine Fusion allein verlegt ein Konto in der Regel nicht in ein anderes Land. Ändern Sie nichts, bevor der Lieferant es bestätigt, unter einer Nummer, die Sie schon hatten.',
      },
      checksum: {
        title: 'Eine der beiden IBANs enthält einen Tippfehler',
        body: 'Ihre Prüfziffern stimmen nicht. Übernehmen Sie sie noch einmal aus dem Dokument, bevor Sie die Banken vergleichen.',
      },
    },
    unchecked: 'Eine der beiden IBANs ist unvollständig: Ihre Prüfziffern wurden nicht geprüft.',
    wrongDigits: 'Die Prüfziffern stimmen nicht: bitte neu übernehmen.',
    open: 'Eintrag zu {code}',
  },
  steps: {
    heading: 'Bevor Sie die Lieferantenstammdaten ändern',
    intro: '„Unsere Bank hat fusioniert, bitte verwenden Sie unsere neue IBAN“ ist ein normales Schreiben. Es ist auch eine verbreitete Betrugsmasche.',
    items: [
      'Prüfen Sie, ob die alte Bankleitzahl gelöscht wird und wer sie übernommen hat.',
      'Prüfen Sie, ob die neue IBAN diese Bankleitzahl trägt oder zu dieser Bank gehört.',
      'Rufen Sie den Lieferanten unter einer Nummer an, die Sie schon hatten. Nie unter der Nummer aus dem Schreiben und nie als Antwort auf die E-Mail.',
      'Bewahren Sie Datum, Quelle und den Namen der Person, die bestätigt hat, neben der neuen IBAN auf.',
    ],
    source: 'Der dritte Schritt ist der Rat des Schweizer Bundesamts für Cybersicherheit zum Rechnungsmanipulationsbetrug',
  },
  tables: {
    heading: 'Wer welche Bankleitzahl übernommen hat',
    intro: 'Aus den drei Registern gelesen, mit jeder neuen Ausgabe aktualisiert. Die italienischen Namen sind gekürzt; der Eintrag zu jedem Code zeigt sie vollständig.',
    cols: { code: 'Alter Code', bank: 'Bank', successor: 'Nachfolger', date: 'Letzter Tag' },
    it: {
      heading: 'Italien, die neuesten',
      note: 'Das Register der Banca d’Italia führt die Geschichte seiner Codes seit {since}. Es nennt den Rechtsnachfolger, der das Konto nicht immer führt: Filialen können einzeln verkauft werden.',
      link: 'Einen italienischen Code nachschlagen',
    },
    de: {
      heading: 'Deutschland, Bankleitzahlen vor der Löschung',
      note: 'Die Bundesbank aktualisiert ihre Datei vierteljährlich und kennzeichnet Bankleitzahlen, deren Löschung bevorsteht. Aufgeführt sind hier nur jene mit genanntem Nachfolger. Ist eine Bankleitzahl gelöscht, verlässt sie die Datei und der Hinweis auf den Nachfolger mit ihr.',
      link: 'Eine Bankleitzahl nachschlagen',
    },
    ch: {
      heading: 'Schweiz, umgeleitete Nummern',
      note: 'SIX leitet diese Nummern an die übernehmende Bank um. Der frühere Name steht nicht mehr im Register. 04835 war zum Beispiel eine Nummer der Credit Suisse.',
      link: 'Eine Schweizer Nummer nachschlagen',
    },
  },
  limits: {
    heading: 'Was diese Seite nicht sagen kann',
    items: [
      'Ob die alte IBAN noch funktioniert. Kein Register veröffentlicht, wie lange eine Bank Zahlungen nach einer Fusion weiterleitet, und Banken sprechen oft von einer Übergangsfrist, ohne ein Datum zu nennen.',
      'Wem das Konto gehört. Eine Bankleitzahl nennt eine Bank, nie eine Person oder Firma.',
      'Was in anderen Ländern geschah. Wo ein vollständiges Register gelesen wird, gilt ein verschwundener Code als nicht vergeben, ohne den Namen der übernehmenden Bank.',
      'Die neue Kontonummer. Bilden Sie nie selbst eine neue IBAN aus der Bankleitzahl des Nachfolgers: Auch die Kontonummer kann sich geändert haben.',
    ],
  },
  bulk: {
    heading: 'Für eine ganze Lieferantenliste',
    body: 'Die API gibt dieselbe Antwort für jede IBAN, bis zu 100 auf einmal: bank_code_check.retired, superseded_by und in Italien retired_on. In der Schweiz nennt die Antwort bereits die übernehmende Bank, mit der alten Nummer in bic.redirected_from.',
    caption: 'Was die API für {old} antwortet, auf die hier wichtigen Felder gekürzt',
    links: { batch: 'Eine Liste per API prüfen', recipe: 'Anleitung: Bankdaten von Lieferanten prüfen', key: 'Kostenlosen Schlüssel holen' },
  },
  sources: 'Quellen',
};

const COPIES: Record<MergedLocale, MergedCopy> = { en: EN, fr: FR, de: DE };

export function isMergedLocale(locale: string): locale is MergedLocale {
  return locale === 'en' || locale === 'fr' || locale === 'de';
}

export function mergedCopy(locale: string): MergedCopy {
  return COPIES[isMergedLocale(locale) ? locale : 'en'];
}
