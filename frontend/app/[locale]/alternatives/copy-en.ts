import type { AlternativesCopy } from './copy';

// One sentence per line where a figure appears: the prose guards of the API
// repository read this file line by line and sentence by sentence.
export const COPY_EN: AlternativesCopy = {
  ogLocale: 'en_US',
  breadcrumbHome: 'Home',
  breadcrumbIndex: 'Alternatives',
  eyebrow: 'Side by side',
  disclosure:
    'We sell IBANforge, so read this page with that in mind. Every fact about {name} comes from its public pages, read on {readOn} and linked at the bottom. If something is wrong or a price has changed, write to support@ibanforge.com and we will correct it.',
  labels: {
    strengths: 'What {name} does well',
    theirPrices: '{name} prices',
    readOn: 'As its pages showed them on {readOn}.',
    ourPricesNote: 'Current prices, the same as on the pricing page.',
    allPrices: 'All prices and the cost calculator',
    calculation: 'Calculation',
    betterFor: 'When {name} is the better choice',
    sources: 'Sources, read on {readOn}',
    next: 'Go further',
    compare: 'Full comparison',
    compareBody: 'IBANforge, AbstractAPI, iban.com, IBANAPI and open-source libraries in one table.',
    api: 'IBAN validation API',
    apiBody: 'What one call checks, and the first call in curl, Python and JavaScript.',
    sandbox: 'Sandbox',
    sandboxBody: 'The real API in your browser, with example IBANs.',
  },
  ours: {
    heading: 'What IBANforge does differently',
    items: [
      'The bank code is checked against a complete national register in Germany (Deutsche Bundesbank, file read in {deAsOf}), Switzerland and Liechtenstein (SIX BankMaster, valid from {chAsOf}), Austria, Belgium, Slovakia, the Czech Republic and Bulgaria. When the register is available, an absent code returns not_allocated with authoritative: true. An unavailable source stays inconclusive.',
      'When a register entry or BIC is resolved, the response reports the available provenance and dates. Read the status, source and authoritative: an absence in a composite map or partial list does not establish that a code does not exist.',
      'National checks complement the IBAN checksum according to the country and available method. An unsupported check does not validate the account number; the response distinguishes these states.',
      'A hosted MCP transport and the ibanforge-mcp package for integration. x402 can pay for a call in USDC on Base if the client configures it; SDKs do not buy credits automatically.',
      'A keyless trial of 25 validations a week on POST /v1/iban/validate, to try it before taking a key.',
    ],
    limitsHeading: 'What IBANforge does not do',
    limits: [
      'Verify the account holder’s name. Use a dedicated Verification of Payee service or your payment service provider.',
      'Guarantee a successful transfer from a bank’s presence in a register. Missing data or an unavailable source needs review.',
      'Confirm that a specific account exists, is open or belongs to your supplier.',
    ],
    pricesHeading: 'IBANforge prices',
    free: [
      'Keyless trial: 25 validations a week on POST /v1/iban/validate.',
      'Free key: 200 requests a month once claimed with an e-mail address, on every endpoint, no card.',
    ],
    paid: [
      'Pro: $29 a month for 10,000 requests, cancel anytime.',
      'Credit packs that never expire: 1,000 credits for $4, 5,000 for $20, 25,000 for $80.',
      'x402: $0.005 per validation and $0.002 per IBAN in a batch, in USDC on Base, no account.',
    ],
  },
  index: {
    meta: {
      title: 'IBAN API alternatives: IBANAPI, iban.com, AbstractAPI, openiban',
      description:
        'Alternatives to IBANAPI, iban.com, AbstractAPI, openiban and the closed Bankers Almanac Validate portal: what each does well, what differs, dated sources.',
    },
    h1: 'Alternatives to IBAN validation APIs',
    lead:
      'One page per provider people compare us with: what it does well, what IBANforge does differently, both price lists with the day they were read, and when the other one is the better choice.',
    cardCta: 'Read the comparison',
    compareLine: 'All of them in one table, with the open-source libraries:',
    germanyLine: 'Mostly checking German IBANs?',
    germanyLink: 'The answer for Germany, with the Bundesbank register',
  },
  fromCompare: {
    heading: 'One page per provider',
    body: 'IBANAPI, iban.com, AbstractAPI, openiban and the closed Bankers Almanac Validate portal, each next to IBANforge: strengths, prices or sources, and when to choose which.',
  },
  vendors: {
    ibanapi: {
      meta: {
        title: 'IBANAPI alternative: prices and differences, side by side',
        description:
          'Looking for an IBANAPI alternative? What IBANAPI does well, what IBANforge does differently (national registers, MCP, x402) and both price lists, dated.',
      },
      h1: 'An alternative to IBANAPI',
      lead:
        'IBANAPI is an IBAN validation API with a free plan and a self-hosted option. If you are weighing it against IBANforge, here is what each one does, with the prices of both.',
      summary: 'A free plan that renews, a self-hosted engine, prepaid credits tied to a period.',
      strengths: [
        'A free plan with no card required: 100 basic credits and 20 bank-lookup credits per 30 days, and the free plan renews automatically.',
        'A self-hosted version: IBANAPI states that its validation engine can run inside your own infrastructure, with no per-request calls.',
        'For some countries, IBANAPI announces a check of the domestic account number itself.',
        'IBANAPI announces 90 countries, with bank names and BIC codes sourced from central bank registries. It resolves the bank code inside the IBAN against its own registry, built from central banks, SEPA data and manual review, and returns the BIC where available.',
      ],
      prices: [
        'Free: $0 for 30 days, with 100 basic credits and 20 bank-lookup credits.',
        'Professional: $15 for 60 days, with 2,000 basic credits and 400 bank-lookup credits.',
        'Business: $40 for 180 days, with 7,000 basic credits and 1,500 bank-lookup credits.',
        'Enterprise: $115 for 365 days, with 30,000 basic credits and 5,000 bank-lookup credits.',
        'Every validation uses 1 basic credit; a call that also resolves bank details uses 1 bank-lookup credit as well. Credits are tied to the plan’s period.',
      ],
      calculation:
        'For 2,000 validations with bank data, from the published prices: at IBANforge, $8 in prepaid credits (two packs of 1,000) that never expire. At IBANAPI, the smallest single plan with 2,000 bank lookups is Enterprise, $115 for 365 days, which includes 5,000. Repeat purchases of a smaller plan are not compared here.',
      betterFor: [
        'You want to run the validation engine inside your own infrastructure.',
        'You need the domestic account number checked in countries where IBANAPI announces it and IBANforge does not.',
      ],
      note:
        'What a bank code missing from IBANAPI’s registry means (allocated to nobody, or simply not listed) is not stated on the pages we read.',
    },
    'iban-com': {
      meta: {
        title: 'iban.com alternative: IBAN Suite prices and differences',
        description:
          'Looking for an iban.com alternative? What IBAN Suite does well (SWIFT-licensed BIC data, Verification of Payee), what IBANforge does differently, prices dated.',
      },
      h1: 'An alternative to iban.com',
      lead:
        'iban.com sells IBAN Suite, a validation and bank-data service under an annual licence, and a separate Verification of Payee service. If you are weighing it against IBANforge, here is what each one does, with the prices of both.',
      summary: 'SWIFT-licensed BIC data, Verification of Payee, UK sort codes, annual licences.',
      strengths: [
        'IBAN Suite identifies the BIC and the bank details behind an IBAN, with BIC data licensed from S.W.I.F.T., and announces SEPA reachability and scheme support.',
        'Bank Account Verification (BAV), which iban.com also calls Verification of Payee, checks the account holder’s name and answers Match, No Match, Close Match or Unavailable, in 21 listed countries.',
        'SORTware, a separate service for UK and Irish sort codes and account numbers.',
        'Published terms, privacy policy, DPA and SLA, and a stated rate limit of 15 requests per second per IP address and per key.',
        'A free trial by online sign-up: 100 queries, active one month. Licences can be bought online, or by invoice through the sales team.',
      ],
      prices: [
        'IBAN Suite, per year: Professional €530 for 2,000 lookups, Business €1,450 for 20,000, Corporate €2,350 for 50,000, Enterprise €4,150 unlimited.',
        'Licences run for one year at least, and VAT is not included.',
        'BAV (Verification of Payee), per package: 2,500 verifications for €2,000, 10,000 for €7,000, 20,000 for €12,000, 50,000 for €25,000.',
        'SORTware: €2,800 a year, unlimited.',
      ],
      calculation:
        'For 2,000 validations with bank data, from the published prices: at IBANforge, $8 in prepaid credits (two packs of 1,000) that never expire. At iban.com, the Professional licence includes 2,000 lookups a year for €530, excluding VAT.',
      betterFor: [
        'You need to check the account holder’s name (Verification of Payee). IBANforge does not: it checks the bank behind the IBAN, not the person.',
        'You validate UK or Irish sort codes and account numbers.',
        'You want BIC data under a SWIFT licence, and an annual contract that can be paid by invoice.',
      ],
      note:
        'iban.de, which says its IBAN and BIC services are powered by iban.com, names in its legal notice the company that iban.com’s terms name as licensor. It lists €420 to €3,800 a year for a one-year term, and a free trial of 100 queries active one month.',
    },
    abstractapi: {
      meta: {
        title: 'AbstractAPI IBAN alternative: prices and differences',
        description:
          'Looking for an AbstractAPI alternative for IBAN validation? What each one returns, the plans of both with their dates, and when AbstractAPI is the better choice.',
      },
      h1: 'An alternative to AbstractAPI for IBANs',
      lead:
        'AbstractAPI’s IBAN Validation API answers whether an IBAN is valid. If you are weighing it against IBANforge, here is what each one returns, with the plans of both.',
      summary: 'A validity boolean, high request rates, an Enterprise plan with an SLA.',
      strengths: [
        'A short answer that is easy to wire in: the documented response carries the IBAN and is_valid.',
        'High request rates: 25 requests per second on Standard, 100 on the higher tiers.',
        'An Enterprise plan, on quote, whose card lists a 99.99% uptime SLA.',
        'A free plan of 100 requests, at 1 request per second.',
      ],
      prices: [
        'Standard, billed annually (the view shown by default): $63 a month for 60,000 requests a year.',
        'Standard, billed monthly: $69 a month for 5,000 requests a month.',
        'Higher tiers: $182 a month billed annually for 240,000 requests a year, or $199 a month for 20,000 a month.',
        'Then $457 a month billed annually for 600,000 requests a year, or $499 a month for 50,000 a month.',
        'Free: 100 requests, at 1 request per second.',
      ],
      calculation:
        'The two answers do not cover the same ground: AbstractAPI documents no BIC or bank name in its response, while IBANforge names the bank and its BIC. For volume alone, from the published prices: 5,000 validations cost $69 for a month at AbstractAPI (Standard, billed monthly) and $20 at IBANforge (one pack of 5,000 credits, no expiry).',
      betterFor: [
        'You only need to know whether an IBAN is well formed, at a high rate of single calls: Standard lists 25 requests per second. IBANforge accepts 100 requests a minute per IP address, with up to 100 IBANs in one batch call.',
        'You want an Enterprise plan whose card lists a 99.99% uptime SLA.',
      ],
    },
    'bankers-almanac-validate': {
      meta: {
        title: 'Bankers Almanac Validate Lite alternative for IBAN and BIC',
        description:
          'The Bankers Almanac Validate Lite & Plus portal has closed. What its owner offers now, and what IBANforge covers of it: IBAN checks, bank name and BIC.',
      },
      h1: 'An alternative to Bankers Almanac Validate Lite and Plus',
      lead:
        'The Validate Lite & Plus portal of LexisNexis Risk Solutions is closed: its page says it was retired as of June 30. If you used it to check IBANs and find the bank and its BIC, IBANforge does that part online, paid by card, with no contract. It is not a replacement for the rest: US routing numbers and account formats outside IBAN are not covered.',
      summary: 'A self-service portal closed on June 30, an Enterprise product that continues.',
      strengths: [
        'The Enterprise product goes on: its page announces banking data across 195 countries and 65,000+ institutions, through an API or a portal.',
        'It fills in IBAN, BIC, ABA routing numbers, bank and national clearing codes, and guides users through each country’s format.',
        'Payment controls, alerts and sanctions screening are set up without code, according to the same page.',
        'For former users of the closed portal, two ways are offered: ask for access to the upcoming replacement, or move to the Enterprise solution with the help of its team.',
      ],
      prices: [
        'Lite & Plus: no longer sold. The page of the closed portal gives no price for the replacement, announced as available soon.',
        'Enterprise: the product page shows no public price; it offers a contact.',
      ],
      betterFor: [
        'You check payment details outside the IBAN countries, US routing numbers included.',
        'You want one supplier for a whole payment operation, with controls, screening and an account team.',
        'You prefer to wait for the replacement its owner has announced.',
      ],
      note:
        'IBANforge is not affiliated with LexisNexis Risk Solutions. Bankers Almanac and Validate are its names, used here only to say which service closed and whose pages were read. Its page gives the day, June 30, without the year.',
    },
    openiban: {
      meta: {
        title: 'openiban alternative: bank and BIC beyond seven countries',
        description:
          'Looking for an openiban alternative? What openiban does well, what its public pages and repository show, with dates, and how the call changes when you move.',
      },
      h1: 'An alternative to openiban',
      lead:
        'In short: openiban.com is free, and its page lists bank data for seven countries, marked “not guaranteed”. IBANforge names the bank and its BIC, with the source, in 89 IBAN countries, from $4 for 1,000 validations, with a first try without a key. Below: what each one does, what openiban’s public pages and repository show, and how the call changes.',
      summary: 'A free public service, open-source code, bank data for seven countries, a GET call.',
      strengths: [
        'A free, public service: its page calls it a free and public IBAN validation and calculation web service, and its examples call it with no key.',
        'Open-source code: its page links the goiban-service source for a copy you host yourself, and the repository carries the MIT licence.',
        'A short, documented answer: valid, messages, iban, bankData and checkResults, with an optional bank-code check and BIC lookup that its page marks “not guaranteed”.',
        'Bank-code validation and BIC lookup for Belgium, Germany, the Netherlands, Luxembourg, Switzerland, Austria and Liechtenstein, the countries its page lists.',
        'A statement of what its check means: valid means the IBAN is technically correct for its country, and even a technically valid IBAN may still carry a crafted bank code or account number.',
        'No personal data stored and no request logs written, according to its page, which says everything works in memory.',
        'Calls from a browser: its page says it allows cross-domain access and shows a call written for JavaScript in a page.',
        'A calculation endpoint, in beta, that builds an IBAN from a country, a bank code and an account number.',
      ],
      prices: [
        'Free: the examples on its page call it with no key.',
        'Open-source code under the MIT licence, for a copy you host yourself.',
      ],
      betterFor: [
        'You want a free service that a page calls straight from the browser, with no key to look after.',
        'You host the service yourself: its source is open and can run on your own servers.',
        'You use its calculation endpoint, in beta, which this page does not cover.',
      ],
      note:
        'IBANforge is not affiliated with openiban or apilayer. “openiban” is the name of their service: this page uses it only to say whose public pages were read.',
      migration: {
        statusHeading: 'What its public pages and repository show, as read on {readOn}',
        status: [
          'The newest note on openiban.com is “Openiban is back online”, dated 25 July 2019. The latest note about BIC data, “Updated BIC data for DE, LU, NL, BE, CH”, is dated 24 January 2018. The page footer reads © 2019 apilayer.',
          'Its source repository, apilayer/goiban-service on GitHub, was archived by its owner on 20 June 2024 and is read-only. The last commit dates from 5 August 2019.',
          'The first line of that repository’s README reads “Openiban is going to be revived, stay tuned!”.',
          'These are facts about its public pages and repository. They say nothing about how the service performs today.',
        ],
        othersHeading: 'Another replacement exists',
        others: [
          'A compatible replacement exists: iban.pizza, an open-source server (MIT licence) whose page, read on {readOn}, says it serves the openiban.com routes unchanged, so that an existing client only changes its base URL. Read its page and licence yourself: this page does not rate it, and IBANforge is not affiliated with it.',
          'If changing the address is all you need, that may be the shortest move. This page covers the other one, a move to IBANforge, where the call itself changes.',
        ],
        forWhoHeading: 'When IBANforge is the better choice',
        forWho: [
          'You want registers read at the source, with their date in each answer: when a register entry or BIC is resolved, the response reports the available provenance and dates.',
          'You want a field that says a bank code is not allocated: when the national register is available, an absent code returns not_allocated with authoritative: true, and an unavailable source stays inconclusive.',
          'You work with Switzerland: SIX clearing data, the link between IID and QR-IID where available, and a check of Swiss QR-bill text.',
          'You want a key and a quota announced in advance (the prices are above), and a person reading the support mail at support@ibanforge.com.',
        ],
        forWhoLinks: ['Sources of the data', 'Security and trust'],
        heading: 'Moving from openiban to IBANforge',
        intro:
          'The move is one call. This page covers the validation call only, GET /validate/IBAN_NUMBER on openiban.com: its list of countries and its calculation endpoint are not covered. IBANforge accepts spaces in an IBAN and normalizes it.',
        requestHeading: 'The call',
        requestHead: ['', 'openiban.com', 'IBANforge'],
        requestRows: [
          ['Method and address', 'GET https://openiban.com/validate/IBAN_NUMBER', 'POST https://api.ibanforge.com/v1/iban/validate'],
          ['Where the IBAN goes', 'In the path of the address.', 'In the JSON body, in a field named iban.'],
          [
            'Options',
            'getBIC=true and validateBankCode=true, as its page documents them (“not guaranteed”).',
            'None to switch on: the bank-code verdict and the BIC lookup come with the answer, and say when they could not be made.',
          ],
          [
            'Key',
            'None in the examples on its page.',
            'A key in the Authorization header, kept on your server. The keyless trial and the free key are in the price block above.',
          ],
          [
            'Invalid IBAN',
            'valid: false, with the reason in messages.',
            'A normal answer with valid: false, an error code and an error_detail sentence. Other statuses are about the request itself.',
          ],
        ],
        fieldsHeading: 'Where each field of the answer goes',
        fieldsHead: ['openiban field', 'IBANforge field', 'Note'],
        fieldsRows: [
          ['valid', 'valid', 'The IBAN itself: structure, length and checksum. The bank code is in bank_code_check.'],
          ['messages', 'error, error_detail', 'Only on an invalid IBAN. A valid answer has no list of messages: read bank_code_check.'],
          ['iban', 'iban', 'The IBAN as normalized. formatted gives it in groups of four.'],
          ['bankData.bankCode', 'bban.bank_code and bank_code_check.value', 'The bank code taken from the BBAN.'],
          ['bankData.name', 'bic.bank_name and bank_code_check.institution.name', 'The institution block is there where a register names the holder.'],
          ['bankData.zip', 'bank_code_check.institution.post_code', 'null where the register publishes no postal code. Not the bic.address block, which comes from GLEIF.'],
          ['bankData.city', 'bank_code_check.institution.town', 'bic.city is the city of the BIC entry.'],
          ['bankData.bic', 'bic.code', 'bic.source, bic.as_of, bic.basis and bic.authoritative say where the BIC comes from.'],
          [
            'checkResults.bankCode (true or false)',
            'bank_code_check.status, reason and authoritative; checks.bank_code',
            'A yes or no becomes a verdict with its basis. Only not_allocated with authoritative: true says a code does not exist: read the three fields together.',
          ],
        ],
        fieldsLinks: ['How to read a validation answer', 'How to read a Dutch answer'],
        differencesHeading: 'What changes besides the call',
        differences: [
          'The key stays on your server. The API answers browsers only for the origins on its own list, so a browser on another site cannot read its answers: call it from your backend and keep the key there. openiban’s page, by contrast, says it allows cross-domain access.',
          'The IBAN travels in the body of a POST, not in the address of a GET.',
          'The answer says how far to trust it: status, reason, authoritative and as_of tell a verdict of a national register from a lookup in a composite map. openiban’s checkResults.bankCode is a true or false.',
        ],
        snippetsHeading: 'The same call, before and after',
        beforeLabel: 'Before: openiban.com',
        afterLabel: 'After: IBANforge',
        snippetsNote:
          'Replace YOUR_API_KEY with your key and run the call from your server. To see a real answer first, open https://api.ibanforge.com/v1/demo/DE: it validates an example IBAN on the spot, with no key and no quota.',
        coverageHeading: 'What the free and paid tiers cover',
        coverageIntro: 'The same figures as the price block above and the pricing page:',
      },
    },
  },
};
