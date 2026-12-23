import type { AlternativesCopy } from './copy';

// Ein Satz pro Zeile, wo eine Zahl steht: die Textwächter des API-Repositorys
// lesen diese Datei Zeile für Zeile und Satz für Satz.
export const COPY_DE: AlternativesCopy = {
  ogLocale: 'de_DE',
  breadcrumbHome: 'Startseite',
  breadcrumbIndex: 'Alternativen',
  eyebrow: 'Im Vergleich',
  disclosure:
    'Wir verkaufen IBANforge; lesen Sie diese Seite mit diesem Wissen. Jede Angabe zu {name} stammt von dessen öffentlichen Seiten, gelesen am {readOn} und unten verlinkt. Ist etwas falsch oder hat sich ein Preis geändert, schreiben Sie an support@ibanforge.com, und wir korrigieren es.',
  labels: {
    strengths: 'Was {name} gut macht',
    theirPrices: 'Preise von {name}',
    readOn: 'So wie seine Seiten sie am {readOn} zeigten.',
    ourPricesNote: 'Aktuelle Preise, dieselben wie auf der Preisseite.',
    allPrices: 'Alle Preise und der Kostenrechner',
    calculation: 'Rechnung',
    betterFor: 'Wann {name} die bessere Wahl ist',
    sources: 'Quellen, gelesen am {readOn}',
    next: 'Weiterlesen',
    compare: 'Vollständiger Vergleich',
    compareBody: 'IBANforge, AbstractAPI, iban.com, IBANAPI und Open-Source-Bibliotheken in einer Tabelle.',
    api: 'IBAN prüfen per API',
    apiBody: 'Was ein Aufruf prüft, und der erste Aufruf in curl, Python und JavaScript.',
    sandbox: 'Sandbox',
    sandboxBody: 'Die echte API in Ihrem Browser, mit Beispiel-IBANs.',
  },
  ours: {
    heading: 'Was IBANforge anders macht',
    items: [
      'Der Bankcode wird in einem vollständigen nationalen Register geprüft: Deutschland (Deutsche Bundesbank, Datei gelesen im {deAsOf}), Schweiz und Liechtenstein (SIX BankMaster, gültig ab {chAsOf}), Österreich, Belgien, Slowakei, Tschechien und Bulgarien. Bei verfügbarem Register kommt ein fehlender Code als not_allocated mit authoritative: true zurück. Eine nicht verfügbare Quelle bleibt unbestimmt.',
      'Bei einem ermittelten Registereintrag oder BIC nennt die Antwort die verfügbare Herkunft und den Datenstand. Status, Quelle und authoritative beachten: Ein fehlender Eintrag in einer zusammengesetzten Zuordnung oder Teilliste beweist nicht, dass ein Code nicht existiert.',
      'Nationale Prüfungen ergänzen die IBAN-Prüfsumme je nach Land und verfügbarer Methode. Eine nicht unterstützte Prüfung bestätigt die Kontonummer nicht; die Antwort unterscheidet diese Zustände.',
      'Ein gehosteter MCP-Transport und das Paket ibanforge-mcp für Integrationen. x402 ermöglicht eine Zahlung pro Aufruf in USDC auf Base, wenn der Client es konfiguriert; die SDKs kaufen keine Credits automatisch.',
      'Eine Kostprobe ohne Schlüssel mit 25 Prüfungen pro Woche auf POST /v1/iban/validate, zum Ausprobieren, bevor Sie einen Schlüssel nehmen.',
    ],
    limitsHeading: 'Was IBANforge nicht macht',
    limits: [
      'Den Namen des Kontoinhabers prüfen. Nutzen Sie einen eigenen Dienst zur Empfängerüberprüfung oder Ihren Zahlungsdienstleister.',
      'Eine erfolgreiche Überweisung aus dem Registereintrag einer Bank garantieren. Fehlende Daten oder eine nicht verfügbare Quelle erfordern eine Prüfung.',
      'Bestätigen, dass ein bestimmtes Konto existiert, offen ist oder Ihrem Lieferanten gehört.',
    ],
    pricesHeading: 'Preise von IBANforge',
    free: [
      'Kostprobe ohne Schlüssel: 25 Prüfungen pro Woche auf POST /v1/iban/validate.',
      'Kostenloser Schlüssel: 200 Anfragen pro Monat, sobald er mit einer E-Mail-Adresse beansprucht ist, auf allen Endpunkten, ohne Karte.',
    ],
    paid: [
      'Pro: 29 $ pro Monat für 10.000 Anfragen, jederzeit kündbar.',
      'Guthabenpakete, die nie verfallen: 1.000 Credits für 4 $, 5.000 für 20 $, 25.000 für 80 $.',
      'x402: 0,005 $ pro Prüfung und 0,002 $ pro IBAN in einem Stapel, in USDC auf Base, ohne Konto.',
    ],
  },
  index: {
    meta: {
      title: 'Alternativen zu IBAN-APIs: IBANAPI, iban.com, AbstractAPI, openiban',
      description:
        'Alternativen zu IBANAPI, iban.com, AbstractAPI, openiban und zum geschlossenen Portal Bankers Almanac Validate: Stärken, Unterschiede, datierte Quellen.',
    },
    h1: 'Alternativen zu IBAN-Prüf-APIs',
    lead:
      'Eine Seite pro Anbieter, mit dem man uns vergleicht: was er gut macht, was IBANforge anders macht, beide Preislisten mit dem Tag, an dem sie gelesen wurden, und wann der andere die bessere Wahl ist.',
    cardCta: 'Vergleich lesen',
    compareLine: 'Alle in einer Tabelle, mit den Open-Source-Bibliotheken:',
    germanyLine: 'Sie prüfen vor allem deutsche IBANs?',
    germanyLink: 'Die Antwort für Deutschland, mit dem Bundesbank-Register',
  },
  fromCompare: {
    heading: 'Eine Seite pro Anbieter',
    body: 'IBANAPI, iban.com, AbstractAPI, openiban und das geschlossene Portal Bankers Almanac Validate, jeweils neben IBANforge: Stärken, Preise oder Quellen und wann welcher passt.',
  },
  vendors: {
    ibanapi: {
      meta: {
        title: 'IBANAPI-Alternative: Preise und Unterschiede im Vergleich',
        description:
          'Sie suchen eine IBANAPI-Alternative? Was IBANAPI gut macht, was IBANforge anders macht (nationale Register, MCP, x402) und beide Preislisten mit Datum.',
      },
      h1: 'Eine Alternative zu IBANAPI',
      lead:
        'IBANAPI ist eine API zur IBAN-Prüfung mit einem kostenlosen Tarif und einer selbst gehosteten Variante. Wenn Sie sie mit IBANforge vergleichen: Hier steht, was jede macht, mit den Preisen beider.',
      summary: 'Ein kostenloser Tarif, der sich erneuert, eine selbst gehostete Engine, Guthaben mit Laufzeit.',
      strengths: [
        'Ein kostenloser Tarif ohne Kreditkarte: 100 Basis-Credits und 20 Credits für Bankabfragen pro 30 Tage, und der kostenlose Tarif erneuert sich automatisch.',
        'Eine selbst gehostete Variante: IBANAPI gibt an, dass seine Prüf-Engine in Ihrer eigenen Infrastruktur laufen kann, ohne Abrechnung pro Anfrage.',
        'Für einige Länder kündigt IBANAPI eine Prüfung der nationalen Kontonummer selbst an.',
        'IBANAPI nennt 90 Länder, mit Banknamen und BIC aus Registern der Zentralbanken. Es löst den Bankcode der IBAN in seinem eigenen Register auf, gebaut aus Zentralbanken, SEPA-Daten und manueller Prüfung, und liefert den BIC, wo er verfügbar ist.',
      ],
      prices: [
        'Free: 0 $ für 30 Tage, mit 100 Basis-Credits und 20 Credits für Bankabfragen.',
        'Professional: 15 $ für 60 Tage, mit 2.000 Basis-Credits und 400 Credits für Bankabfragen.',
        'Business: 40 $ für 180 Tage, mit 7.000 Basis-Credits und 1.500 Credits für Bankabfragen.',
        'Enterprise: 115 $ für 365 Tage, mit 30.000 Basis-Credits und 5.000 Credits für Bankabfragen.',
        'Jede Prüfung verbraucht 1 Basis-Credit; ein Aufruf, der auch die Bankdaten auflöst, verbraucht zusätzlich 1 Credit für Bankabfragen. Die Credits sind an die Laufzeit des Tarifs gebunden.',
      ],
      calculation:
        'Für 2.000 Prüfungen mit Bankdaten, nach den veröffentlichten Preisen: bei IBANforge 8 $ Guthaben (zwei Pakete zu 1.000), das nie verfällt. Bei IBANAPI ist der kleinste einzelne Tarif mit 2.000 Bankabfragen Enterprise, 115 $ für 365 Tage, mit 5.000 inklusive. Mehrfachkäufe eines kleineren Tarifs werden hier nicht verglichen.',
      betterFor: [
        'Sie wollen die Prüf-Engine in Ihrer eigenen Infrastruktur betreiben.',
        'Sie brauchen die Prüfung der nationalen Kontonummer in Ländern, für die IBANAPI sie ankündigt und IBANforge nicht.',
      ],
      note:
        'Was ein Bankcode bedeutet, der in IBANAPIs Register fehlt (niemandem zugeteilt oder nur nicht erfasst), steht nicht auf den Seiten, die wir gelesen haben.',
    },
    'iban-com': {
      meta: {
        title: 'iban.com-Alternative: Preise von IBAN Suite und Unterschiede',
        description:
          'Sie suchen eine iban.com-Alternative? Was IBAN Suite gut macht (BIC-Daten unter SWIFT-Lizenz, Empfängerüberprüfung), was IBANforge anders macht, Preise mit Datum.',
      },
      h1: 'Eine Alternative zu iban.com',
      lead:
        'iban.com verkauft IBAN Suite, einen Dienst für IBAN-Prüfung und Bankdaten mit Jahreslizenz, und einen eigenen Dienst zur Empfängerüberprüfung. Wenn Sie ihn mit IBANforge vergleichen: Hier steht, was jeder macht, mit den Preisen beider.',
      summary: 'BIC-Daten unter SWIFT-Lizenz, Empfängerüberprüfung, britische Sort Codes, Jahreslizenzen.',
      strengths: [
        'IBAN Suite ermittelt den BIC und die Bankdaten hinter einer IBAN, mit BIC-Daten unter Lizenz von S.W.I.F.T., und nennt SEPA-Erreichbarkeit und unterstützte Verfahren.',
        'Bank Account Verification (BAV), bei iban.com auch Verification of Payee genannt, prüft den Namen des Kontoinhabers und antwortet mit Match, No Match, Close Match oder Unavailable, in 21 aufgeführten Ländern.',
        'SORTware, ein eigener Dienst für britische und irische Sort Codes und Kontonummern.',
        'Veröffentlichte Nutzungsbedingungen, Datenschutzerklärung, AVV (DPA) und SLA, und ein angegebenes Limit von 15 Anfragen pro Sekunde je IP-Adresse und je Schlüssel.',
        'Ein kostenloser Test nach Online-Registrierung: 100 Abfragen, einen Monat aktiv. Lizenzen lassen sich online kaufen oder auf Rechnung über den Vertrieb.',
      ],
      prices: [
        'IBAN Suite, pro Jahr: Professional 530 € für 2.000 Abfragen, Business 1.450 € für 20.000, Corporate 2.350 € für 50.000, Enterprise 4.150 € unbegrenzt.',
        'Lizenzen laufen mindestens ein Jahr, die Mehrwertsteuer ist nicht enthalten.',
        'BAV (Empfängerüberprüfung), pro Paket: 2.500 Prüfungen für 2.000 €, 10.000 für 7.000 €, 20.000 für 12.000 €, 50.000 für 25.000 €.',
        'SORTware: 2.800 € pro Jahr, unbegrenzt.',
      ],
      calculation:
        'Für 2.000 Prüfungen mit Bankdaten, nach den veröffentlichten Preisen: bei IBANforge 8 $ Guthaben (zwei Pakete zu 1.000), das nie verfällt. Bei iban.com enthält die Lizenz Professional 2.000 Abfragen pro Jahr für 530 €, ohne Mehrwertsteuer.',
      betterFor: [
        'Sie müssen den Namen des Kontoinhabers prüfen (Empfängerüberprüfung). IBANforge tut das nicht: Es prüft die Bank hinter der IBAN, nicht die Person.',
        'Sie prüfen britische oder irische Sort Codes und Kontonummern.',
        'Sie wollen BIC-Daten unter SWIFT-Lizenz und einen Jahresvertrag, der auf Rechnung bezahlt werden kann.',
      ],
      note:
        'iban.de, das angibt, dass seine IBAN- und BIC-Dienste von iban.com angetrieben werden, nennt im Impressum die Gesellschaft, die in den Bedingungen von iban.com als Lizenzgeber steht. Es nennt 420 € bis 3.800 € pro Jahr bei einem Jahr Laufzeit und einen kostenlosen Test mit 100 Abfragen, einen Monat aktiv.',
    },
    abstractapi: {
      meta: {
        title: 'AbstractAPI-Alternative für IBANs: Preise und Unterschiede',
        description:
          'Sie suchen eine AbstractAPI-Alternative für die IBAN-Prüfung? Was jede zurückgibt, die Tarife beider mit Datum, und wann AbstractAPI die bessere Wahl bleibt.',
      },
      h1: 'Eine Alternative zu AbstractAPI für IBANs',
      lead:
        'Die IBAN Validation API von AbstractAPI beantwortet, ob eine IBAN gültig ist. Wenn Sie sie mit IBANforge vergleichen: Hier steht, was jede zurückgibt, mit den Tarifen beider.',
      summary: 'Ein Gültigkeits-Boolean, hohe Anfrageraten, ein Enterprise-Tarif mit SLA.',
      strengths: [
        'Eine kurze Antwort, leicht einzubauen: Die dokumentierte Antwort enthält die IBAN und is_valid.',
        'Hohe Anfrageraten: 25 Anfragen pro Sekunde im Tarif Standard, 100 in den höheren Stufen.',
        'Ein Enterprise-Tarif auf Anfrage, dessen Karte ein SLA von 99,99 % Verfügbarkeit nennt.',
        'Ein kostenloser Tarif mit 100 Anfragen, bei 1 Anfrage pro Sekunde.',
      ],
      prices: [
        'Standard, jährlich abgerechnet (die voreingestellte Ansicht): 63 $ pro Monat für 60.000 Anfragen pro Jahr.',
        'Standard, monatlich abgerechnet: 69 $ pro Monat für 5.000 Anfragen pro Monat.',
        'Höhere Stufen: 182 $ pro Monat bei jährlicher Abrechnung für 240.000 Anfragen pro Jahr, oder 199 $ pro Monat für 20.000 pro Monat.',
        'Dann 457 $ pro Monat bei jährlicher Abrechnung für 600.000 Anfragen pro Jahr, oder 499 $ pro Monat für 50.000 pro Monat.',
        'Kostenlos: 100 Anfragen, bei 1 Anfrage pro Sekunde.',
      ],
      calculation:
        'Die beiden Antworten decken nicht dasselbe ab: AbstractAPI dokumentiert in seiner Antwort weder BIC noch Banknamen, IBANforge nennt die Bank und ihren BIC. Nur nach Menge, nach den veröffentlichten Preisen: 5.000 Prüfungen kosten bei AbstractAPI 69 $ für einen Monat (Standard, monatlich abgerechnet) und bei IBANforge 20 $ (ein Paket mit 5.000 Credits, ohne Verfall).',
      betterFor: [
        'Sie müssen nur wissen, ob eine IBAN korrekt aufgebaut ist, bei einer hohen Rate einzelner Aufrufe: Standard nennt 25 Anfragen pro Sekunde. IBANforge nimmt 100 Anfragen pro Minute je IP-Adresse an, mit bis zu 100 IBANs in einem Stapelaufruf.',
        'Sie wollen einen Enterprise-Tarif, dessen Karte ein SLA von 99,99 % Verfügbarkeit nennt.',
      ],
    },
    'bankers-almanac-validate': {
      meta: {
        title: 'Bankers Almanac Validate Lite: Alternative für IBAN und BIC',
        description:
          'Das Portal Bankers Almanac Validate Lite & Plus ist geschlossen. Was der Anbieter jetzt anbietet und was IBANforge davon abdeckt: IBAN-Prüfung, Bank und BIC.',
      },
      h1: 'Eine Alternative zu Bankers Almanac Validate Lite und Plus',
      lead:
        'Das Portal Validate Lite & Plus von LexisNexis Risk Solutions ist geschlossen: Laut seiner Seite wurde es zum 30. Juni eingestellt. Wenn Sie damit IBANs geprüft und die Bank mit ihrem BIC gesucht haben, übernimmt IBANforge diesen Teil online, per Karte bezahlt, ohne Vertrag. Den Rest ersetzt es nicht: US-Routing-Nummern und Kontoformate außerhalb der IBAN sind nicht abgedeckt.',
      summary: 'Ein Selbstbedienungsportal, geschlossen zum 30. Juni, ein Enterprise-Produkt, das weiterläuft.',
      strengths: [
        'Das Enterprise-Produkt läuft weiter: Seine Seite kündigt Bankdaten für 195 Länder und mehr als 65.000 Institute an, per API oder Portal.',
        'Es ergänzt IBAN, BIC, ABA-Nummern, Bankcodes und nationale Clearing-Codes und führt durch das Format jedes Landes.',
        'Zahlungskontrollen, Warnungen und Sanktionsprüfung lassen sich laut derselben Seite ohne Code einrichten.',
        'Früheren Nutzern des geschlossenen Portals werden zwei Wege angeboten: Zugang zum kommenden Nachfolger anfragen oder mit Hilfe des Teams zur Enterprise-Lösung wechseln.',
      ],
      prices: [
        'Lite & Plus: wird nicht mehr verkauft. Die Seite des geschlossenen Portals nennt keinen Preis für den Nachfolger, der als bald verfügbar angekündigt ist.',
        'Enterprise: Die Produktseite zeigt keinen öffentlichen Preis; sie bietet einen Kontakt an.',
      ],
      betterFor: [
        'Sie prüfen Zahlungsdaten außerhalb der IBAN-Länder, US-Routing-Nummern eingeschlossen.',
        'Sie möchten einen Anbieter für den gesamten Zahlungsbetrieb, mit Kontrollen, Sanktionsprüfung und festem Ansprechpartner.',
        'Sie warten lieber auf den vom Anbieter angekündigten Nachfolger.',
      ],
      note:
        'IBANforge ist nicht mit LexisNexis Risk Solutions verbunden. Bankers Almanac und Validate sind deren Namen und werden hier nur genannt, um zu sagen, welcher Dienst geschlossen wurde und wessen Seiten gelesen wurden. Die Seite nennt den Tag, den 30. Juni, ohne das Jahr.',
    },
    openiban: {
      meta: {
        title: 'openiban Alternative: Bank und BIC in mehr als sieben Ländern',
        description:
          'Eine Alternative zu openiban? Was openiban gut macht, was seine öffentlichen Seiten und sein Repository zeigen, mit Datum, und was sich beim Wechsel am Aufruf ändert.',
      },
      h1: 'Eine Alternative zu openiban',
      lead:
        'Kurz gesagt: openiban.com ist kostenlos, und die Seite listet Bankdaten für sieben Länder, als „not guaranteed“ (nicht garantiert) gekennzeichnet. IBANforge nennt die Bank und ihren BIC, mit Quelle, in 89 IBAN-Ländern, ab 4 $ für 1.000 Prüfungen, mit einem ersten Versuch ohne Schlüssel. Weiter unten: was jeder von beiden leistet, was die öffentlichen Seiten und das Repository von openiban zeigen und was sich am Aufruf ändert.',
      summary: 'Ein kostenloser öffentlicher Dienst, offener Quellcode, Bankdaten für sieben Länder, ein GET-Aufruf.',
      strengths: [
        'Ein kostenloser, öffentlicher Dienst: Seine Seite nennt ihn einen kostenlosen und öffentlichen Webdienst zur Prüfung und Berechnung von IBANs, und ihre Beispiele rufen ihn ohne Schlüssel auf.',
        'Offener Quellcode: Seine Seite verweist auf den Quellcode von goiban-service für eine Kopie, die Sie selbst betreiben, und das Repository trägt die MIT-Lizenz.',
        'Eine kurze, dokumentierte Antwort: valid, messages, iban, bankData und checkResults, mit einer optionalen Bankcode-Prüfung und BIC-Suche, die seine Seite als „not guaranteed“ kennzeichnet.',
        'Bankcode-Prüfung und BIC-Suche für Belgien, Deutschland, die Niederlande, Luxemburg, die Schweiz, Österreich und Liechtenstein, die Länder, die seine Seite aufzählt.',
        'Eine Aussage dazu, was seine Prüfung bedeutet: valid heißt, dass die IBAN für ihr Land technisch korrekt ist, und auch eine technisch gültige IBAN kann einen erfundenen Bankcode oder eine erfundene Kontonummer enthalten.',
        'Keine personenbezogenen Daten gespeichert und keine Anfrageprotokolle geschrieben, laut seiner Seite, die sagt, alles laufe im Arbeitsspeicher.',
        'Aufrufe aus dem Browser: Seine Seite sagt, sie erlaube domainübergreifenden Zugriff, und zeigt einen Aufruf für JavaScript in einer Seite.',
        'Ein Berechnungs-Endpunkt in der Beta, der aus Land, Bankcode und Kontonummer eine IBAN bildet.',
      ],
      prices: [
        'Kostenlos: Die Beispiele auf seiner Seite rufen ihn ohne Schlüssel auf.',
        'Offener Quellcode unter der MIT-Lizenz, für eine Kopie, die Sie selbst betreiben.',
      ],
      betterFor: [
        'Sie möchten einen kostenlosen Dienst, den eine Seite direkt aus dem Browser aufruft, ohne einen Schlüssel zu verwalten.',
        'Sie betreiben den Dienst selbst: Sein Quellcode ist offen und kann auf Ihren eigenen Servern laufen.',
        'Sie nutzen seinen Berechnungs-Endpunkt in der Beta, den diese Seite nicht abdeckt.',
      ],
      note:
        'IBANforge ist weder mit openiban noch mit apilayer verbunden. „openiban“ ist der Name ihres Dienstes: Diese Seite verwendet ihn nur, um zu sagen, aus welchen öffentlichen Seiten die Fakten stammen.',
      migration: {
        statusHeading: 'Was seine öffentlichen Seiten und sein Repository zeigen, gelesen am {readOn}',
        status: [
          'Der neueste Hinweis auf openiban.com lautet „Openiban is back online“ und ist auf den 25. Juli 2019 datiert. Der letzte Hinweis zu BIC-Daten, „Updated BIC data for DE, LU, NL, BE, CH“, trägt das Datum 24. Januar 2018. Die Fußzeile der Seite lautet © 2019 apilayer.',
          'Sein Quellcode-Repository, apilayer/goiban-service auf GitHub, wurde am 20. Juni 2024 von seinem Eigentümer archiviert und ist schreibgeschützt. Der letzte Commit stammt vom 5. August 2019.',
          'Die erste Zeile der README dieses Repositorys lautet „Openiban is going to be revived, stay tuned!“.',
          'Das sind Tatsachen über seine öffentlichen Seiten und sein Repository. Sie sagen nichts darüber, wie der Dienst heute arbeitet.',
        ],
        othersHeading: 'Es gibt eine weitere Ersatzlösung',
        others: [
          'Es gibt eine kompatible Ersatzlösung: iban.pizza, ein Open-Source-Server (MIT-Lizenz), dessen Seite, gelesen am {readOn}, sagt, er liefere die Routen von openiban.com unverändert, sodass ein bestehender Client nur seine Basis-Adresse ändert. Lesen Sie seine Seite und seine Lizenz selbst: Diese Seite bewertet ihn nicht, und IBANforge ist nicht mit ihm verbunden.',
          'Wenn eine geänderte Adresse genügt, ist das vielleicht der kürzeste Weg. Diese Seite behandelt den anderen, den Wechsel zu IBANforge, bei dem sich der Aufruf selbst ändert.',
        ],
        forWhoHeading: 'Wann IBANforge die bessere Wahl ist',
        forWho: [
          'Sie möchten Register, die an der Quelle gelesen werden, mit ihrem Datum in jeder Antwort: Wird ein Registereintrag oder BIC ermittelt, nennt die Antwort die verfügbare Herkunft und den Datenstand.',
          'Sie möchten ein Feld, das sagt, dass ein Bankcode nicht vergeben ist: Ist das nationale Register verfügbar, liefert ein fehlender Code not_allocated mit authoritative: true, und eine nicht verfügbare Quelle bleibt unschlüssig.',
          'Sie arbeiten mit der Schweiz: SIX-Clearingdaten, die Verbindung zwischen IID und QR-IID, wo verfügbar, und eine Prüfung von Schweizer QR-Rechnungstext.',
          'Sie möchten einen Schlüssel und ein vorab angekündigtes Kontingent (die Preise stehen oben) und eine Person, die die Support-Post unter support@ibanforge.com liest.',
        ],
        forWhoLinks: ['Quellen der Daten', 'Sicherheit und Vertrauen'],
        heading: 'Von openiban zu IBANforge wechseln',
        intro:
          'Der Wechsel ist ein Aufruf. Diese Seite behandelt nur den Prüfaufruf, GET /validate/IBAN_NUMBER auf openiban.com: Seine Länderliste und sein Berechnungs-Endpunkt sind nicht abgedeckt. IBANforge akzeptiert Leerzeichen in einer IBAN und normalisiert sie.',
        requestHeading: 'Der Aufruf',
        requestHead: ['', 'openiban.com', 'IBANforge'],
        requestRows: [
          ['Methode und Adresse', 'GET https://openiban.com/validate/IBAN_NUMBER', 'POST https://api.ibanforge.com/v1/iban/validate'],
          ['Wohin die IBAN kommt', 'In den Pfad der Adresse.', 'In den JSON-Body, in ein Feld namens iban.'],
          [
            'Optionen',
            'getBIC=true und validateBankCode=true, wie seine Seite sie dokumentiert („not guaranteed“).',
            'Nichts einzuschalten: Das Urteil zum Bankcode und die BIC-Suche gehören zur Antwort und sagen, wenn sie nicht möglich waren.',
          ],
          [
            'Schlüssel',
            'Keiner in den Beispielen auf seiner Seite.',
            'Ein Schlüssel im Authorization-Header, auf Ihrem Server aufbewahrt. Die Kostprobe ohne Schlüssel und der kostenlose Schlüssel stehen im Preisblock oben.',
          ],
          [
            'Ungültige IBAN',
            'valid: false, mit dem Grund in messages.',
            'Eine normale Antwort mit valid: false, einem error-Code und einem error_detail-Satz. Andere Status betreffen die Anfrage selbst.',
          ],
        ],
        fieldsHeading: 'Wohin jedes Feld der Antwort geht',
        fieldsHead: ['Feld von openiban', 'Feld von IBANforge', 'Hinweis'],
        fieldsRows: [
          ['valid', 'valid', 'Die IBAN selbst: Struktur, Länge und Prüfsumme. Der Bankcode steht in bank_code_check.'],
          ['messages', 'error, error_detail', 'Nur bei einer ungültigen IBAN. Eine gültige Antwort hat keine Meldungsliste: Lesen Sie bank_code_check.'],
          ['iban', 'iban', 'Die normalisierte IBAN. formatted gibt sie in Vierergruppen aus.'],
          ['bankData.bankCode', 'bban.bank_code und bank_code_check.value', 'Der Bankcode aus der BBAN.'],
          ['bankData.name', 'bic.bank_name und bank_code_check.institution.name', 'Der Block institution ist da, wo ein Register den Inhaber nennt.'],
          ['bankData.zip', 'bank_code_check.institution.post_code', 'null, wenn das Register keine Postleitzahl veröffentlicht. Nicht der Block bic.address, der von GLEIF stammt.'],
          ['bankData.city', 'bank_code_check.institution.town', 'bic.city ist der Ort des BIC-Eintrags.'],
          ['bankData.bic', 'bic.code', 'bic.source, bic.as_of, bic.basis und bic.authoritative sagen, woher der BIC stammt.'],
          [
            'checkResults.bankCode (true oder false)',
            'bank_code_check.status, reason und authoritative; checks.bank_code',
            'Ein Ja oder Nein wird zu einem Urteil mit seiner Grundlage. Nur not_allocated mit authoritative: true sagt, dass ein Code nicht existiert: Lesen Sie die drei Felder zusammen.',
          ],
        ],
        fieldsLinks: ['Eine Prüfantwort lesen', 'Eine niederländische Antwort lesen'],
        differencesHeading: 'Was sich außer dem Aufruf ändert',
        differences: [
          'Der Schlüssel bleibt auf Ihrem Server. Die API antwortet Browsern nur für die Ursprünge ihrer eigenen Liste, ein Browser auf einer anderen Website kann ihre Antworten also nicht lesen: Rufen Sie sie von Ihrem Backend aus auf und bewahren Sie den Schlüssel dort auf. Die Seite von openiban sagt dagegen, sie erlaube domainübergreifenden Zugriff.',
          'Die IBAN reist im Body eines POST, nicht in der Adresse eines GET.',
          'Die Antwort sagt, wie weit man ihr trauen kann: status, reason, authoritative und as_of unterscheiden das Urteil eines nationalen Registers von einer Suche in einer zusammengesetzten Zuordnung. Das checkResults.bankCode von openiban ist ein true oder false.',
        ],
        snippetsHeading: 'Derselbe Aufruf, vorher und nachher',
        beforeLabel: 'Vorher: openiban.com',
        afterLabel: 'Nachher: IBANforge',
        snippetsNote:
          'Ersetzen Sie YOUR_API_KEY durch Ihren Schlüssel und führen Sie den Aufruf von Ihrem Server aus. Für eine echte Antwort vorab öffnen Sie https://api.ibanforge.com/v1/demo/DE: Sie prüft eine Beispiel-IBAN auf der Stelle, ohne Schlüssel und ohne Kontingent.',
        coverageHeading: 'Was die kostenlosen und die bezahlten Angebote abdecken',
        coverageIntro: 'Dieselben Zahlen wie im Preisblock oben und auf der Preisseite:',
      },
    },
  },
};
