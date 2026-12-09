import type { SwissApiCopy } from './copy';

export const COPY_DE: SwissApiCopy = {
  meta: {
    title: 'IBAN-API für ein ERP in der Schweiz: was SIX leistet',
    description:
      'Welche API prüft die IBAN Ihrer Lieferanten in einem ERP in der Schweiz? Was SIX leistet, was IBANforge ergänzt, mit der echten Antwort der API.',
    ogLocale: 'de_DE',
  },
  breadcrumbHome: 'Startseite',
  hero: {
    eyebrow: 'Schweiz · Liechtenstein · SIX · ERP',
    h1: 'IBAN-API für ein ERP in der Schweiz: was SIX leistet, was IBANforge ergänzt',
    answer:
      'Für Schweizer und liechtensteinische IBAN ist das Bankenstamm-Register von SIX (BankMaster) die massgebende Quelle. IBANforge liest dieses Register: Die API sagt, ob die Bankleitzahl vergeben ist, nennt die Bank und ihren 11-stelligen BIC und gibt zu jeder Antwort Quelle und Datum an. Für ausländische Lieferanten in derselben Datei antwortet sie in {countries} Ländern und sagt jedes Mal, woher die Antwort stammt.',
    limit:
      'Weder SIX noch IBANforge prüfen den Namen des Kontoinhabers, und keiner von beiden belegt, dass das Konto existiert oder offen ist.',
    interest:
      'Wir verkaufen IBANforge. SIX ist die offizielle Quelle des Schweizer Registers: Die Seite sagt auch, wann SIX allein genügt.',
    tryIt: 'In der Sandbox ausprobieren',
    table: 'Zur Tabelle «Ihre Frage, SIX, IBANforge»',
  },
  six: {
    heading: 'Was SIX leistet',
    intro:
      'Das Folgende stammt aus Seiten von SIX, gelesen am {date} (Links unten). Was diese Seiten nicht sagen, steht hier nicht.',
    items: [
      {
        title: 'Die Swiss Bank Master API',
        body: 'Das API-Portal von SIX veröffentlicht eine «Swiss Bank Master API» (Version 3). Laut ihrer Beschreibung gibt sie Zugriff auf die Stammdaten, die für elektronische Zahlungen in der Schweiz nötig sind, und listet alle Teilnehmer der Zahlungssysteme SIC und euroSIC auf. Sie liefert den Bankenstamm als JSON und als CSV: IID, Name, Adresse, 11-stelliger BIC, QR-IID, Teilnahme an SIC, euroSIC, Instant Payments in CHF und LSV+/BDD. SIX schreibt, dass diese Daten täglich veröffentlicht werden.',
      },
      {
        title: 'Eine IBAN-Prüfung und die IID',
        body: 'Ein Endpunkt derselben API validiert eine IBAN. Laut Beschreibung antwortet er mit einem Ergebnis (OK, falsche Prüfziffer, falsche Länge oder falsches Format, ungültige IID für die Schweiz und Liechtenstein) und, wenn verfügbar, mit der IID. Name und BIC der Bank stehen im Bankenstamm, über die IID: Ihre Software muss beides selbst zusammenführen.',
      },
      {
        title: 'Wie man Zugang erhält',
        body: 'Das Portal von SIX nennt für den Zugang zu den APIs den Kontakt, der in der Beschreibung jeder API steht, hier den SIC-Service. Die Beschreibung der API, die wir gelesen haben, veröffentlicht weder einen Preis noch eine Nutzungsgrenze: Klären Sie das mit SIX, bevor Sie eine produktive Anbindung bauen.',
      },
      {
        title: 'Das IBAN-Tool, dessen Download endet',
        body: 'SIX kündigt an, dass das IBAN-Tool (Windows- und Java-Version) ab dem 1. Januar 2027 nicht mehr zum Download angeboten wird. Die Plausibilisierung einer IBAN, einschliesslich der Gültigkeitsprüfung der IID, steht weiterhin auf der Webseite von SIX zur Verfügung.',
      },
    ],
    sourcesTitle: 'Quellen von SIX',
    readOn: 'gelesen am {date}',
    sources: [
      {
        label: 'SIX, Swiss Bank Master API v3 (API-Portal)',
        url: 'https://apiportal.six-group.com/apis/swiss-bank-master-api-ch-v3/docs',
      },
      {
        label: 'SIX, FAQ des API-Portals',
        url: 'https://apiportal.six-group.com/faqs',
      },
      {
        label: 'SIX, Download Bankenstamm',
        url: 'https://www.six-group.com/de/products-services/banking-services/interbank-clearing/online-services/download-bank-master.html',
      },
      {
        label: 'SIX, IBAN (Produktabkündigung des IBAN-Tools)',
        url: 'https://www.six-group.com/de/products-services/banking-services/payment-standardization/standards/iban.html',
      },
    ],
    retirementLink: 'Die Termine des IBAN-Tools von SIX und eine Methode für die Migration',
  },
  ours: {
    heading: 'Was IBANforge für die Schweiz und Liechtenstein leistet',
    items: [
      {
        title: 'Das SIX-Register, jede Woche neu gelesen',
        body: 'IBANforge liest den Bankenstamm von SIX (BankMaster, {iids} Zeilen im letzten Export) und liest ihn jede Woche neu. SIX führt ihn täglich nach: Unsere Kopie kann bis zu eine Woche hinter SIX liegen. Jede Antwort nennt ihr Register in bank_code_check.register und ihr Datum in as_of. Eine Bankleitzahl, die im Register fehlt, antwortet not_allocated mit authoritative: true.',
      },
      {
        title: 'Der 11-stellige BIC, mit den Weiterleitungen',
        body: 'Der BIC stammt aus der Zeile des Registers, und bic.basis: national_register sagt das. Hat SIX einen Code in einen anderen überführt, nennt die Antwort den Nachfolger und behält den alten Code in redirected_from: Das Beispiel unten ist ein früherer Credit-Suisse-Code, der auf UBS weitergeleitet wird. Ersetzen Sie die Bankverbindung eines Lieferanten nicht automatisch nach dieser Weiterleitung: Ordnen Sie die Abweichung zur Prüfung ein.',
      },
      {
        title: 'QR-IBAN und QR-IID',
        body: 'Eine IID zwischen 30000 und 31999 ist eine QR-IID. Die Route GET /v1/ch/clearing/:iid nimmt eine IID oder eine QR-IID und liefert das Institut, seinen BIC, die Teilnahme an SIC und euroSIC, Instant Payments in CHF, LSV+/BDD und die QR-IID. Sie verlangt einen Schlüssel oder die Zahlung pro Aufruf (x402): Die Kostprobe ohne Schlüssel deckt sie nicht ab.',
      },
      {
        title: 'QR-Rechnung, Referenzen, Kalender',
        body: 'Die Prüfung einer QR-Rechnung und die einer Zahlungsreferenz (der QR-Referenz, QRR) sind kostenlos und ohne Schlüssel. Der Clearing-Kalender nennt die Schliessungstage von SIC, euroSIC und T2.',
      },
    ],
    links: {
      clearing: 'Die Schweizer Clearing-Route, Feld für Feld',
      iid: 'Jede IID auf ihrer eigenen Seite, ohne Aufruf',
      qrBill: 'Eine QR-Rechnung kostenlos prüfen',
      calendar: 'Clearing-Kalender {year}',
      docs: 'QR-IBAN: Konto, Referenz und QR-Rechnung',
    },
  },
  beyond: {
    heading: 'Was IBANforge über die Schweiz hinaus ergänzt',
    intro:
      'Eine Schweizer Lieferantendatei enthält auch deutsche, französische, italienische oder österreichische IBAN. Das Register von SIX sagt über sie nichts, und jedes Land hat sein eigenes.',
    items: [
      {
        title: 'Die nationalen Register, ganz oder teilweise gelesen',
        body: 'Die Register von Deutschland, Österreich, Belgien, der Slowakei, Tschechien, Bulgarien, der Schweiz und Liechtenstein werden vollständig gelesen: Ein fehlender Code kommt als not_allocated zurück. In den übrigen IBAN-Ländern der {countries} abgedeckten nennt ein Teilregister oder eine zusammengesetzte Tabelle die Bank, und die Antwort sagt, dass sie einen Code nicht ausschliessen kann.',
      },
      {
        title: 'Der Emittententyp',
        body: 'issuer.type unterscheidet eine Bank, eine Digitalbank, ein E-Geld-Institut und ein Zahlungsinstitut. Das hilft, E-Geld-Institute und virtuelle IBAN zu erkennen.',
      },
      {
        title: 'SEPA-Erreichbarkeit und das VoP-Register des EPC',
        body: 'Für jede erkannte SEPA-Bank: die Verfahren SCT, SCT Inst und SDD nach den Registern des EPC und ihr Eintrag im Verification-of-Payee-Register des EPC. Eine Bank, die in diesem Register fehlt, kommt als false zurück, was nicht belegt, dass sie Anfragen ignoriert.',
      },
      {
        title: 'Sanktionen auf Ebene der Bank',
        body: 'POST /v1/iban/compliance vergleicht den BIC der Bank mit den Listen von OFAC, EU und UNO und das Land mit einer festen Liste sanktionierter Rechtsordnungen. Nie den Namen des Begünstigten.',
      },
      {
        title: 'Eine ganze Lieferantendatei',
        body: 'Das Datei-Audit nimmt eine CSV- oder Excel-Datei mit einer Spalte IBAN: Eine kostenlose Vorschau sagt, was zu korrigieren ist, die kommentierte Arbeitsmappe ist kostenpflichtig. Über die API nimmt die Sammelprüfung bis zu 100 IBAN je Aufruf.',
      },
    ],
    links: {
      audit: 'Audit einer Lieferantendatei',
      pricing: 'Preise und Zugang',
      iban: 'IBAN-Formate und Register nach Land',
    },
  },
  limits: {
    heading: 'Was keiner von beiden tut',
    intro: 'Eine Bankleitzahl im Register kann trotzdem zum falschen Konto gehören.',
    items: [
      {
        title: 'Der Name des Kontoinhabers',
        body: 'Keine der beiden APIs gleicht einen Namen mit einem Konto ab. Die Felder der Antwort von SIX beschreiben Banken, keine Kontoinhaber; IBANforge antwortet nie mit Match oder No Match.',
      },
      {
        title: 'Die Existenz des Kontos',
        body: 'Eine vergebene Bankleitzahl nennt eine Bank im Register, belegt aber kein offenes Konto. Das weiss nur die Bank des Begünstigten.',
      },
      {
        title: 'Verification of Payee in der Schweiz',
        body: 'Die europäische Pflicht zur Verification of Payee bindet die Zahlungsdienstleister der EU-Mitgliedstaaten: im Euroraum seit dem 9. Oktober 2025, in den übrigen Mitgliedstaaten ab dem 9. Juli 2027. Sie bindet die Schweizer Banken nicht: Unser Beitrag vom 2. September 2026 findet dort weder eine Pflicht noch ein Datum und nennt zu jeder Aussage das Dokument. Weder SIX noch IBANforge ersetzen sie.',
      },
      {
        title: 'Wo die Daten laufen',
        body: 'IBANforge wird aus der Schweiz betrieben; seine API wird in der EU gehostet, in der Region Amsterdam, und die Website läuft auf einem Server in der Schweiz.',
      },
    ],
    vopLink: 'Verification of Payee und die Schweiz',
    trustLink: 'Sicherheit und Vertrauen: Hosting und Aufbewahrung',
  },
  when: {
    heading: 'Wann SIX genügt, wann IBANforge dient',
    sixAlone: {
      title: 'SIX allein genügt, wenn …',
      body: 'Ihre Datei nur Schweizer und liechtensteinische IBAN enthält, Sie die offiziellen Daten möglichst nah an ihrer täglichen Veröffentlichung wollen und Ihr Team bereit ist, IBAN-Prüfung und Bankenstamm selbst zusammenzuführen und den Zugang mit SIX zu klären. Für eine einzelne Prüfung durch eine Person genügt auch die Webseite von SIX.',
    },
    ours: {
      title: 'IBANforge dient, wenn …',
      body: 'Ihre Datei mehrere Länder mischt oder Sie eine einzige Antwort wollen, die Validierung, Bank, BIC, Weiterleitung, Zahlungswege und Quelle vereint, mit einem einzigen HTTP-Vertrag und einer Kostprobe ohne Schlüssel. Es dient auch dazu, eine Lieferantendatei auf einmal oder eine QR-Rechnung zu prüfen.',
    },
  },
  table: {
    heading: 'Ihre Frage, SIX, IBANforge',
    intro:
      'Spalte SIX: was die Dokumentation der Swiss Bank Master API beschreibt, gelesen am {date}. Spalte IBANforge: die Felder der API, in der Antwort weiter unten zu lesen.',
    cols: { question: 'Ihre Frage', six: 'SIX', ours: 'IBANforge' },
    rows: [
      {
        question: 'Ist die Schweizer Bankleitzahl vergeben?',
        six: 'Die IBAN-Prüfung antwortet für die Schweiz und Liechtenstein «ungültige IID»; der Bankenstamm listet die IID.',
        ours: 'bank_code_check: not_in_register, not_allocated, authoritative.',
      },
      {
        question: 'Welche Bank, welcher BIC?',
        six: 'Im Bankenstamm, 11-stelliger BIC, über die IID.',
        ours: 'In derselben Antwort wie die Validierung: bic.code, bic.bank_name, bic.source.',
      },
      {
        question: 'Wurde eine IID überführt?',
        six: 'Bei einer überführten IID trägt der Bankenstamm ein Feld «neue IID».',
        ours: 'redirected_from und die Nachfolgebank, in derselben Antwort.',
      },
      {
        question: 'SIC, euroSIC, Instant Payments, LSV+?',
        six: 'Felder jeder Zeile des Bankenstamms.',
        ours: 'Der Block clearing der Validierung und GET /v1/ch/clearing/:iid.',
      },
      {
        question: 'QR-IBAN?',
        six: 'Zeilen vom Typ QR-IID (30000 bis 31999), ihrer Bank zugeordnet.',
        ours: 'clearing.qr_iid, is_qr_iid auf der Clearing-Route und die Prüfung der QR-Rechnung.',
      },
      {
        question: 'Ein deutscher, französischer oder italienischer Lieferant in derselben Datei?',
        six: 'Register des Schweizer Finanzplatzes: Die anderen Länder sind nicht sein Gegenstand.',
        ours: '{countries} Länder, jede Antwort nennt ihre Quelle.',
      },
      {
        question: 'Aktualität?',
        six: 'Daten täglich veröffentlicht.',
        ours: 'Jede Woche neu gelesen, in as_of datiert.',
      },
      {
        question: 'Zugang und Preis?',
        six: 'Zugang über den Kontakt des Portals; in der Beschreibung ist kein Preis veröffentlicht.',
        ours: 'Kostprobe ohne Schlüssel, kostenloser Schlüssel, Preise auf der Preisseite.',
      },
      {
        question: 'Der Name des Kontoinhabers, die Existenz des Kontos?',
        six: 'Nein.',
        ours: 'Nein.',
      },
    ],
  },
  example: {
    heading: 'Die echte Antwort für eine Schweizer IBAN',
    intro:
      'Beispiel-IBAN aus der öffentlichen Demo von IBANforge, ein früherer Credit-Suisse-Code. Die Antwort unten ist die der API, gekürzt auf die hier wichtigen Felder, unverändert.',
    answerTitle: 'CH56 0483 5012 3456 7800 9',
    answerNote:
      'Der Code 04835 wurde in die IID 00230 überführt: Das Register von SIX leitet ihn auf die UBS Switzerland AG weiter. valid ist wahr, weil die Prüfziffer stimmt; was das Register davon hält, sagt bank_code_check.',
    capturedOn: 'Antwort abgerufen am {captured}.',
    extract: 'Auszug aus der Antwort',
    curlTitle: 'Der Aufruf, ohne Schlüssel',
    curlNote: 'Für den Betrieb nehmen Sie einen Schlüssel.',
    keyLink: 'Preise und Zugang',
    getTitle: 'Im Browser zu öffnen',
    getNote:
      'Diese Adresse antwortet auf die Beispiel-IBAN der Schweiz und nennt den Zeitpunkt der Antwort. Sie nimmt nie eine IBAN entgegen: Für Ihre eigene nehmen Sie den POST-Aufruf.',
  },
  faq: {
    heading: 'Häufige Fragen',
    items: [
      {
        q: 'Welche API soll ich nutzen, um die IBAN meiner Lieferanten vor der Zahlung in einem ERP in der Schweiz zu prüfen?',
        a: 'Für ausschliesslich Schweizer und liechtensteinische IBAN ist die Swiss Bank Master API von SIX die offizielle Quelle, zusammen mit ihrem Bankenstamm zu verwenden. Enthält die Datei auch ausländische Lieferanten, antwortet IBANforge in einem Aufruf für {countries} Länder: Validierung, Bank, BIC, Quelle und Vergabe der Bankleitzahl, wo das nationale Register gelesen wird. Keine der beiden prüft den Namen des Kontoinhabers.',
      },
      {
        q: 'Kann eine Schweizer IBAN mit richtiger Prüfziffer auf eine Bank zeigen, die es nicht gibt?',
        a: 'Ja. Die Beispiel-IBAN aus dem Register von Swift, CH93 0076 2011 6238 5295 7, besteht die Prüfziffer, und ihre Bankleitzahl 00762 ist im Register von SIX niemandem zugeteilt. IBANforge antwortet not_allocated; die IBAN-Prüfung von SIX hat eine ungültige IID gemeldet (abgerufen am 9. Dezember 2026).',
      },
      {
        q: 'Was tun mit einer früheren, überführten IID in der Lieferantendatei?',
        a: 'Die Nachfolgebank und den BIC lesen, die das Register liefert, den alten Code in redirected_from behalten und die Abweichung zur Prüfung einordnen. Ersetzen Sie die Bankverbindung eines Lieferanten nicht automatisch.',
      },
      {
        q: 'Kann man ohne Konto ausprobieren?',
        a: 'Ja: Die Demoseite für die Schweiz öffnet sich im Browser, und die Validierungsroute hat eine Kostprobe ohne Schlüssel. Grenzen und Preise stehen auf der Preisseite.',
      },
    ],
  },
  next: {
    heading: 'Weiterlesen',
    retirement: 'Ende des IBAN-Tools von SIX: die Anbindung für 2027 vorbereiten',
    swissIban: 'Eine Schweizer IBAN prüfen: Prüfziffer, IID-Register von SIX, QR-IBAN',
    qrIban: 'Schweizer QR-IBAN: Konto, Referenz und Prüfung der QR-Rechnung',
    german: 'Dieselbe Frage für Deutschland: die Bundesbank',
    alternatives: 'Alternativen, eine Seite pro Anbieter',
  },
};
