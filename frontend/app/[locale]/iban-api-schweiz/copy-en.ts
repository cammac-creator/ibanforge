import type { SwissApiCopy } from './copy';

export const COPY_EN: SwissApiCopy = {
  meta: {
    title: 'IBAN API for an ERP in Switzerland: what SIX does',
    description:
      'Which API checks your suppliers’ IBANs in an ERP in Switzerland? What SIX does, what the IBANforge API adds, with the real answer of the API.',
    ogLocale: 'en_US',
  },
  breadcrumbHome: 'Home',
  hero: {
    eyebrow: 'Switzerland · Liechtenstein · SIX · ERP',
    h1: 'IBAN API for an ERP in Switzerland: what SIX does, what IBANforge adds',
    answer:
      'For Swiss and Liechtenstein IBANs, the reference source is the SIX bank register (BankMaster). IBANforge reads that register: it says whether the bank code is allocated, names the bank and its 11-character BIC, and cites the source and the date of every answer. For the foreign suppliers of the same file it answers in {countries} countries, saying each time where the answer comes from.',
    limit:
      'Neither SIX nor IBANforge checks the name of the account holder, and neither proves that the account exists or is open.',
    interest:
      'We sell IBANforge. SIX is the official source of the Swiss register: the page also says when SIX alone is enough.',
    tryIt: 'Try it in the sandbox',
    table: 'To the table “your question, SIX, IBANforge”',
  },
  six: {
    heading: 'What SIX does',
    intro:
      'What follows comes from SIX pages read on {date} (links below). What those pages do not say is not written here.',
    items: [
      {
        title: 'The Swiss Bank Master API',
        body: 'The SIX API portal publishes a “Swiss Bank Master API” (version 3). By its description, it gives access to the master data required for electronic payments in Switzerland and lists all participants connected to the SIC and euroSIC payment systems. It serves the bank master as JSON and as CSV: IID, name, address, 11-character BIC, QR-IID, participation in SIC, euroSIC, instant payments in CHF and LSV+/BDD. SIX writes that this data is published daily.',
      },
      {
        title: 'An IBAN check, and the IID',
        body: 'One endpoint of the same API validates an IBAN. By its description it answers with a result (OK, wrong check digits, wrong length or format, invalid IID for Switzerland and Liechtenstein) and, where available, the IID. The bank’s name and BIC are read in the bank master, through the IID: your software has to join the two.',
      },
      {
        title: 'How to get access',
        body: 'The SIX portal says access to its APIs goes through the contact named in the description of each API, here the SIC service. The API description we read publishes neither a price nor a usage limit: ask SIX before you build a production integration.',
      },
      {
        title: 'The IBAN tool, whose download ends',
        body: 'SIX announces that from 1 January 2027 its IBAN tool (Windows and Java versions) will no longer be available for download. The plausibility check of an IBAN, including the validation of the IID, remains available on its web page.',
      },
    ],
    sourcesTitle: 'SIX sources',
    readOn: 'read on {date}',
    sources: [
      {
        label: 'SIX, Swiss Bank Master API v3 (API portal)',
        url: 'https://apiportal.six-group.com/apis/swiss-bank-master-api-ch-v3/docs',
      },
      {
        label: 'SIX, FAQ of the API portal',
        url: 'https://apiportal.six-group.com/faqs',
      },
      {
        label: 'SIX, Download Bank Master',
        url: 'https://www.six-group.com/en/products-services/banking-services/interbank-clearing/online-services/download-bank-master.html',
      },
      {
        label: 'SIX, IBAN (product discontinuation notice of the IBAN tool)',
        url: 'https://www.six-group.com/en/products-services/banking-services/payment-standardization/standards/iban.html',
      },
    ],
    retirementLink: 'The dates of the SIX IBAN tool and a method for the migration',
  },
  ours: {
    heading: 'What IBANforge does for Switzerland and Liechtenstein',
    items: [
      {
        title: 'The SIX register, re-read every week',
        body: 'IBANforge reads the SIX bank master (BankMaster, {iids} rows in the latest export) and re-reads it every week. SIX updates it daily: our copy can be up to a week behind. Every answer names its register in bank_code_check.register and its date in as_of. A bank code missing from the register answers not_allocated with authoritative: true.',
      },
      {
        title: 'The 11-character BIC, with redirections',
        body: 'The BIC comes from the register row, and bic.basis: national_register says so. When SIX has merged one code into another, the answer names the successor and keeps the old code in redirected_from: the example below is a former Credit Suisse code redirected to UBS. Do not replace a supplier’s bank details automatically from that redirection: file the difference for review.',
      },
      {
        title: 'QR-IBAN and QR-IID',
        body: 'An IID between 30000 and 31999 is a QR-IID. The route GET /v1/ch/clearing/:iid takes an IID or a QR-IID and returns the institution, its BIC, participation in SIC and euroSIC, instant payments in CHF, LSV+/BDD and the QR-IID. It needs a key or pay-per-call payment (x402): the keyless trial does not cover it.',
      },
      {
        title: 'QR-bill, references, calendar',
        body: 'The check of a QR-bill and that of a payment reference (the QR reference, QRR) are free, with no key. The clearing calendar gives the closing days of SIC, euroSIC and T2.',
      },
    ],
    links: {
      clearing: 'The Swiss clearing route, field by field',
      iid: 'Every IID on its own page, no call needed',
      qrBill: 'Check a QR-bill, free',
      calendar: 'Clearing calendar {year}',
      docs: 'QR-IBAN: account, reference and QR-bill',
    },
  },
  beyond: {
    heading: 'What IBANforge adds beyond Switzerland',
    intro:
      'A Swiss supplier file also holds German, French, Italian or Austrian IBANs. The SIX register says nothing about them, and each country has its own.',
    items: [
      {
        title: 'National registers, read in full or in part',
        body: 'The registers of Germany, Austria, Belgium, Slovakia, the Czech Republic, Bulgaria, Switzerland and Liechtenstein are read in full: a missing code comes back as not_allocated. In the other IBAN countries of the {countries} covered, a partial register or a composite table names the bank, and the answer says it cannot rule a code out.',
      },
      {
        title: 'The issuer type',
        body: 'issuer.type tells a bank, a digital bank, an e-money institution and a payment institution apart. That helps spot e-money institutions and virtual IBANs.',
      },
      {
        title: 'SEPA reachability and the EPC VoP register',
        body: 'For every SEPA bank it recognises: the SCT, SCT Inst and SDD schemes from the EPC registers, and its listing in the EPC Verification of Payee register. A bank absent from that register comes back false, which does not prove it ignores requests.',
      },
      {
        title: 'Sanctions, at the level of the bank',
        body: 'POST /v1/iban/compliance compares the bank’s BIC with the OFAC, EU and UN lists, and the country with a fixed list of sanctioned jurisdictions. Never the payee’s name.',
      },
      {
        title: 'A whole supplier file',
        body: 'The file audit takes a CSV or an Excel file with an IBAN column: a free preview says what to correct, the annotated workbook is paid. Through the API, the batch route takes up to 100 IBANs per call.',
      },
    ],
    links: {
      audit: 'Supplier file audit',
      pricing: 'Prices and access',
      iban: 'IBAN formats and registers by country',
    },
  },
  limits: {
    heading: 'What neither of them does',
    intro: 'A bank code allocated in the register can still sit on the wrong account.',
    items: [
      {
        title: 'The name of the account holder',
        body: 'Neither API compares a name with an account. The fields of the SIX answer describe banks, not account holders; IBANforge never answers Match or No Match.',
      },
      {
        title: 'Whether the account exists',
        body: 'An allocated bank code names a bank in the register; it does not prove the account is open. Only the payee’s bank knows.',
      },
      {
        title: 'Verification of Payee in Switzerland',
        body: 'The European Verification of Payee obligation binds payment service providers in EU Member States: the euro area since 9 October 2025, the other Member States from 9 July 2027. It does not bind Swiss banks: our article of 2 September 2026 finds neither an obligation nor a date there, and gives the document behind every statement. Neither SIX nor IBANforge replaces it.',
      },
      {
        title: 'Where the data runs',
        body: 'IBANforge is operated from Switzerland; its API is hosted in the EU, in the Amsterdam region, and its website runs on a server in Switzerland.',
      },
    ],
    vopLink: 'Verification of Payee and Switzerland',
    trustLink: 'Security and trust: hosting and retention',
  },
  when: {
    heading: 'When SIX is enough, when IBANforge helps',
    sixAlone: {
      title: 'SIX alone is enough if…',
      body: 'your file holds only Swiss and Liechtenstein IBANs, you want the official data as close as possible to its daily publication, and your team is ready to join the IBAN check and the bank master itself and to agree access with SIX. For a one-off check by a person, the SIX web page is enough too.',
    },
    ours: {
      title: 'IBANforge helps if…',
      body: 'your file mixes countries, or you want one answer that brings together validation, bank, BIC, redirection, payment rails and source, with a single HTTP contract and a keyless trial. It also helps to check a supplier file in one go, or a QR-bill.',
    },
  },
  table: {
    heading: 'Your question, SIX, IBANforge',
    intro:
      'SIX column: what the documentation of the Swiss Bank Master API describes, read on {date}. IBANforge column: the fields of the API, to read in the answer below.',
    cols: { question: 'Your question', six: 'SIX', ours: 'IBANforge' },
    rows: [
      {
        question: 'Is the Swiss bank code allocated?',
        six: 'The IBAN check answers “invalid IID” for Switzerland and Liechtenstein; the bank master lists the IIDs.',
        ours: 'bank_code_check: not_in_register, not_allocated, authoritative.',
      },
      {
        question: 'Which bank, which BIC?',
        six: 'In the bank master, 11-character BIC, through the IID.',
        ours: 'In the same answer as the validation: bic.code, bic.bank_name, bic.source.',
      },
      {
        question: 'Has an IID been merged?',
        six: 'For a merged IID, the bank master carries a “new IID” field.',
        ours: 'redirected_from and the successor bank, in the same answer.',
      },
      {
        question: 'SIC, euroSIC, instant payments, LSV+?',
        six: 'Fields of every row of the bank master.',
        ours: 'The clearing block of the validation, and GET /v1/ch/clearing/:iid.',
      },
      {
        question: 'QR-IBAN?',
        six: 'Rows of type QR-IID (30000 to 31999) tied to their bank.',
        ours: 'clearing.qr_iid, is_qr_iid on the clearing route, and the QR-bill check.',
      },
      {
        question: 'A German, French or Italian supplier in the same file?',
        six: 'Register of the Swiss financial centre: other countries are not its subject.',
        ours: '{countries} countries, every answer names its source.',
      },
      {
        question: 'Freshness?',
        six: 'Data published daily.',
        ours: 'Re-read every week, dated in as_of.',
      },
      {
        question: 'Access and price?',
        six: 'Access through the portal’s contact; no price published in the description.',
        ours: 'Keyless trial, free key, prices on the pricing page.',
      },
      {
        question: 'The account holder’s name, whether the account exists?',
        six: 'No.',
        ours: 'No.',
      },
    ],
  },
  example: {
    heading: 'The real answer for a Swiss IBAN',
    intro:
      'Example IBAN of the public IBANforge demo, a former Credit Suisse code. The answer below is the API’s own, cut down to the fields that matter here, unaltered.',
    answerTitle: 'CH56 0483 5012 3456 7800 9',
    answerNote:
      'The code 04835 was merged into IID 00230: the SIX register redirects it to UBS Switzerland AG. valid is true because the check digits pass; bank_code_check says what the register makes of it.',
    capturedOn: 'Answer retrieved on {captured}.',
    extract: 'Extract of the answer',
    curlTitle: 'The call, with no key',
    curlNote: 'For production use, take a key.',
    keyLink: 'Prices and access',
    getTitle: 'To open in a browser',
    getNote:
      'This address answers on the example IBAN of Switzerland and gives the time of the answer. It never takes an IBAN: for your own, use the POST call.',
  },
  faq: {
    heading: 'Frequently asked questions',
    items: [
      {
        q: 'Which API should I use to check my suppliers’ IBANs before paying, in an ERP in Switzerland?',
        a: 'For Swiss and Liechtenstein IBANs only, the SIX Swiss Bank Master API is the official source, to be joined with its bank master. If the file also holds foreign suppliers, IBANforge answers in one call for {countries} countries: validation, bank, BIC, source, and allocation of the code where the national register is read. Neither checks the account holder’s name.',
      },
      {
        q: 'Can a Swiss IBAN with correct check digits point to a bank that does not exist?',
        a: 'Yes. The example IBAN of the Swift registry, CH93 0076 2011 6238 5295 7, passes the check digits, and its bank code 00762 is allocated to nobody in the SIX register. IBANforge answers not_allocated; the SIX IBAN check reported an invalid IID (observed on 9 December 2026).',
      },
      {
        q: 'What to do with a merged former IID in the supplier file?',
        a: 'Read the successor bank and the BIC the register returns, keep the old code in redirected_from, and file the difference for review. Do not replace a supplier’s bank details automatically.',
      },
      {
        q: 'Can I try it without an account?',
        a: 'Yes: the demo page for Switzerland opens in a browser, and the validation route has a keyless trial. Limits and prices are on the pricing page.',
      },
    ],
  },
  next: {
    heading: 'Read on',
    retirement: 'End of the SIX IBAN tool: prepare your integration for 2027',
    swissIban: 'Checking a Swiss IBAN: check digits, the SIX IID register, QR-IBAN',
    qrIban: 'Swiss QR-IBAN: account, reference and QR-bill check',
    german: 'The same question for Germany: the Bundesbank',
    alternatives: 'Alternatives, one page per provider',
  },
};
