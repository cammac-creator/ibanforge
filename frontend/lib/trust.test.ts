import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import en from '@/messages/en.json';
import de from '@/messages/de.json';
import fr from '@/messages/fr.json';
import { DPF_CHECKED_ON, OPERATOR_ADDRESS_LINES, TRUST_PROCESSORS } from './trust';

/**
 * The "Security and trust" page (/trust) summarises the contractual texts. A
 * summary that drifts from its documents is worse than no summary: an EU
 * buyer's review compares the two line by line. These checks hold the page to
 * the DPA (Annex II), the Privacy Policy (§3) and the Legal Notice.
 */

const LEGAL = join(process.cwd(), 'content', 'legal');
const read = (rel: string) => readFileSync(join(LEGAL, rel), 'utf8');

/** The data rows of the markdown table that follows `heading`. */
function tableRows(doc: string, heading: string): string[] {
  const start = doc.indexOf(heading);
  expect(start, heading).toBeGreaterThanOrEqual(0);
  const lines = doc.slice(start).split('\n');
  const first = lines.findIndex((l) => l.startsWith('|'));
  const table: string[] = [];
  for (const line of lines.slice(first)) {
    if (!line.startsWith('|')) break;
    table.push(line);
  }
  // Header and separator rows are not processors.
  return table.slice(2);
}

describe('the sub-processors of the trust page', () => {
  it.each([
    ['dpa.mdx', '## Annex II'],
    ['de/dpa.mdx', '## Anhang II'],
  ])('match Annex II of %s, register entry by register entry', (rel, heading) => {
    const doc = read(rel);
    const rows = tableRows(doc, heading);
    expect(rows).toHaveLength(TRUST_PROCESSORS.length);
    for (const { key, dpf, basis } of TRUST_PROCESSORS) {
      // Every register entry of the page is in the annex, cell for cell.
      if (dpf !== null) {
        expect(new URL(dpf).hostname, key).toBe('www.dataprivacyframework.gov');
        expect(rows.some((r) => r.includes(`(${dpf})`)), `${key} ${dpf}`).toBe(true);
      }
      if (key === 'anthropic' && basis !== null) {
        expect(rows.some((r) => r.includes(`(${basis})`)), key).toBe(true);
      }
    }
  });

  it.each([
    ['privacy.mdx', '## 3. Processors we use'],
    ['de/privacy.mdx', '## 3. Unsere Auftragsverarbeiter'],
  ])('are the processors listed in §3 of %s', (rel, heading) => {
    expect(tableRows(read(rel), heading)).toHaveLength(TRUST_PROCESSORS.length);
  });

  it('carry a name, a role, a region, an answer on IBANs and a basis in every language', () => {
    for (const catalogue of [en, de, fr]) {
      for (const { key } of TRUST_PROCESSORS) {
        const row = catalogue.legal.trust.processors.rows[key];
        for (const field of ['name', 'role', 'region', 'ibans', 'basis'] as const) {
          expect(row[field].length, `${key}.${field}`).toBeGreaterThan(1);
        }
      }
    }
  });

  it('announce the sorting of incoming e-mail with the same date in the policy and on the page', () => {
    // Privacy Policy 1.10: the sorting starts 30 days after its announcement (§8).
    // A page that kept the old role, or another date, would contradict the policy.
    const anthropicRow = (rel: string, heading: string) =>
      tableRows(read(rel), heading).find((r) => r.includes('Anthropic PBC')) ?? '';
    const enRow = anthropicRow('privacy.mdx', '## 3. Processors we use');
    const deRow = anthropicRow('de/privacy.mdx', '## 3. Unsere Auftragsverarbeiter');
    expect(enRow).toMatch(/From December 12, 2026: sorting of incoming e-mail/);
    expect(deRow).toMatch(/Ab dem 12\. Dezember 2026: Sortieren eingehender E-Mails/);
    expect(en.legal.trust.processors.rows.anthropic.role).toMatch(/From December 12, 2026: sorting/);
    expect(de.legal.trust.processors.rows.anthropic.role).toMatch(/Ab dem 12\. Dezember 2026: Sortieren/);
    expect(fr.legal.trust.processors.rows.anthropic.role).toMatch(/Dès le 12 décembre 2026 : tri/);
    // The summary and the draft are for the operator; none of the texts says a reply leaves on its own.
    expect(enRow).toMatch(/sends any reply himself/);
    expect(deRow).toMatch(/versendet er selbst/);
    // The revision note carries the same two dates: the announcement and, 30 days later, the effect.
    expect(read('privacy.mdx')).toContain(
      '*Revision 1.10 (announced on November 12, 2026; the sorting it describes takes effect on December 12, 2026):',
    );
    expect(read('de/privacy.mdx')).toContain(
      '*Änderung 1.10 (angekündigt am 12. November 2026; das darin beschriebene Sortieren gilt ab dem 12. Dezember 2026):',
    );
  });

  it('describe what Anthropic is used for the same way in the policy, the DPA and on the page', () => {
    // Privacy Policy 1.11 and DPA 1.8: the DPA still said only "drafting of correspondence,
    // triggered by the operator" while the policy described more, and none of the texts named
    // the drafts the API has prepared on a schedule. A buyer compares the three line by line.
    // This holds the same elements present in each text; it does not compare them word for word.
    const anthropicRow = (rel: string, heading: string) =>
      tableRows(read(rel), heading).find((r) => r.includes('Anthropic PBC')) ?? '';
    for (const row of [
      anthropicRow('privacy.mdx', '## 3. Processors we use'),
      anthropicRow('dpa.mdx', '## Annex II'),
    ]) {
      expect(row).toMatch(/a summary and a draft reply are also prepared for the operator/);
      expect(row).toMatch(/From December 12, 2026: sorting of incoming e-mail/);
      expect(row).toMatch(/Prepared by the API on a schedule, as drafts the model neither sends nor posts/);
      expect(row).toMatch(/a reply to a public discussion thread/);
    }
    for (const row of [
      anthropicRow('de/privacy.mdx', '## 3. Unsere Auftragsverarbeiter'),
      anthropicRow('de/dpa.mdx', '## Anhang II'),
    ]) {
      expect(row).toMatch(/eine Zusammenfassung und ein Antwortentwurf erstellt/);
      expect(row).toMatch(/Ab dem 12\. Dezember 2026: Sortieren eingehender E-Mails/);
      expect(row).toMatch(/Von der API nach einem Zeitplan erstellt, als Entwürfe, die das Modell weder versendet noch veröffentlicht/);
      expect(row).toMatch(/Antwort auf einen öffentlichen Diskussionsbeitrag/);
    }
    // Privacy Policy 1.12: the description of the organisation behind a key, read from the
    // public text of the website at the domain of its address. DPA 1.9 brought the same
    // description into Annex II; the block "Privacy Policy 1.15 and DPA 1.9" below holds it.
    expect(anthropicRow('privacy.mdx', '## 3. Processors we use')).toMatch(
      /a short description of the organisation behind a key requested with an address at a domain that is neither a mailbox provider's nor a disposable or unroutable one/,
    );
    expect(anthropicRow('de/privacy.mdx', '## 3. Unsere Auftragsverarbeiter')).toMatch(
      /eine kurze Beschreibung der Organisation hinter einem Schlüssel, der mit einer Adresse angefordert wurde, deren Domain nicht die eines Postfachanbieters ist/,
    );
    expect(en.legal.trust.processors.rows.anthropic.role).toMatch(
      /a short description of the organisation behind a key/,
    );
    expect(de.legal.trust.processors.rows.anthropic.role).toMatch(
      /eine kurze Beschreibung der Organisation hinter einem Schlüssel/,
    );
    expect(fr.legal.trust.processors.rows.anthropic.role).toMatch(
      /une courte description de l'organisation derrière une clé/,
    );
    // What the policy says of the address: the API does not hand it over. Never "the model
    // is never given the address": a site can publish its owner's address, and the mask the
    // API applies to the text of a page (src/lib/prospect-radar.ts) is a pattern, not a proof.
    expect(read('privacy.mdx')).toMatch(/The API does not give the model the e-mail address of the key\./);
    expect(read('de/privacy.mdx')).toMatch(
      /Die API gibt dem Modell die E-Mail-Adresse des Schlüssels nicht\./,
    );
    for (const rel of ['privacy.mdx', 'de/privacy.mdx']) {
      expect(read(rel), rel).not.toMatch(/never given the e-mail address|erhält die E-Mail-Adresse nie/);
    }
    expect(en.legal.trust.processors.rows.anthropic.role).toMatch(/Prepared by the API on a schedule/);
    expect(de.legal.trust.processors.rows.anthropic.role).toMatch(/Von der API nach einem Zeitplan erstellt/);
    expect(fr.legal.trust.processors.rows.anthropic.role).toMatch(/Préparés par l'API à intervalles réguliers/);
    // An IBAN its author published in a public thread can reach the model with a draft
    // reply: outside the revision notes, which keep the history, no text may say that the
    // API never sends Anthropic "an IBAN", only that it never sends a submitted one.
    const inForce = (rel: string) =>
      read(rel)
        .split('\n')
        .filter((line) => !/^\*(Revision|Änderung) /.test(line))
        .join('\n');
    for (const rel of ['privacy.mdx', 'dpa.mdx', 'de/privacy.mdx', 'de/dpa.mdx']) {
      expect(inForce(rel), rel).not.toMatch(/never sends (?:it|Anthropic) an IBAN|sendet ihm nie eine IBAN/);
    }
    expect(de.legal.trust.processors.rows.anthropic.ibans).not.toMatch(/nie eine IBAN/);
    expect(fr.legal.trust.processors.rows.anthropic.ibans).not.toMatch(/jamais d'IBAN/);
  });

  it('date the register check the same way as the DPA', () => {
    expect(DPF_CHECKED_ON).toBe('2026-10-05');
    expect(en.legal.trust.processors.sub).toContain('October 5, 2026');
    expect(read('dpa.mdx')).toContain('on October 5, 2026');
    expect(de.legal.trust.processors.sub).toContain('5. Oktober 2026');
    expect(read('de/dpa.mdx')).toContain('am 5. Oktober 2026');
  });

  it('never call the EU card processor itself certified', () => {
    // The register entry is Stripe, LLC, the US affiliate; the processor is
    // Stripe Payments Europe, in the EU.
    expect(en.legal.trust.processors.rows.stripe.basis).toMatch(/Established in the EU/);
    expect(en.legal.trust.processors.rows.stripe.basis).toMatch(/Stripe, LLC/);
  });
});

describe('the operator and the promises the page repeats', () => {
  it('prints the address of the Legal Notice', () => {
    for (const rel of ['imprint.mdx', 'de/imprint.mdx']) {
      for (const line of OPERATOR_ADDRESS_LINES) {
        expect(read(rel), `${rel}: ${line}`).toContain(line);
      }
    }
  });

  it('repeats the Terms and the Privacy Policy, not more', () => {
    expect(read('terms.mdx')).toContain('at least six months before it stops');
    expect(read('terms.mdx')).toContain('at least 30 days\' notice for a free key');
    expect(read('privacy.mdx')).toContain('Yes, **7 days**, then deleted by Railway');
    expect(read('privacy.mdx')).toContain('at most the **first 4 characters**');
    expect(en.legal.trust.retention.rows['1'].keep).toContain('first 4 characters');
    expect(en.legal.trust.retention.rows['3'].keep).toContain('7 days');
    // The one-time view of a fresh key is said next to the hashing, as in DPA 4.2.
    expect(read('dpa.mdx')).toContain('after 7 days at the latest');
    expect(en.legal.trust.security.keys).toContain('after 7 days at the latest');
  });

  it('declare the backups, the audit right and the e-mail notice the same way everywhere', () => {
    const dpa = read('dpa.mdx');
    const dpaDe = read('de/dpa.mdx');
    const privacy = read('privacy.mdx');
    const privacyDe = read('de/privacy.mdx');
    // Backups: nightly at Infomaniak for 30 days, monthly copies on the
    // operator's computer, the last three kept; a deleted address ages out of
    // them within 90 days. The restore cannot leave an erased address out,
    // so nothing may promise that it does; nothing calls the copies encrypted.
    for (const text of [dpa, privacy]) {
      expect(text).toContain('backed up every night to a server of Infomaniak in Switzerland');
      expect(text).toContain('monthly copies, the last three kept');
      expect(text).toContain('age out within 90 days');
      expect(text).not.toMatch(/never restored|encrypted backup|backups? (?:are|is) encrypted/i);
    }
    for (const text of [dpaDe, privacyDe]) {
      expect(text).toContain('jede Nacht auf einen Server von Infomaniak in der Schweiz gesichert');
      expect(text).toContain('von denen die letzten drei aufbewahrt werden');
      expect(text).toContain('innerhalb von 90 Tagen aus');
    }
    expect(dpa).toContain('**4.8** **Backup:**');
    expect(dpa).toContain('The restore is tested.');
    expect(dpaDe).toContain('**4.8** **Sicherung:**');
    // Infomaniak's role says it in all four tables and on the page.
    for (const [rel, heading] of [
      ['dpa.mdx', '## Annex II'],
      ['de/dpa.mdx', '## Anhang II'],
      ['privacy.mdx', '## 3. Processors we use'],
      ['de/privacy.mdx', '## 3. Unsere Auftragsverarbeiter'],
    ] as const) {
      const row = tableRows(read(rel), heading).find((r) => r.includes('Infomaniak'));
      expect(row, rel).toMatch(/backup of the account state|Sicherung des Kontostands/);
    }
    expect(en.legal.trust.processors.rows.infomaniak.role).toContain('nightly backup');
    expect(en.legal.trust.retention.rows['5'].keep).toContain('age out within 90 days');
    expect(en.legal.trust.retention.rows['7'].keep).toContain('the last three kept');
    // Audit and inspection, and the e-mail before a new sub-processor.
    expect(dpa).toContain('may carry out an audit, including an inspection, once per calendar year at most');
    expect(dpa).not.toContain('on-site audits are replaced');
    expect(dpaDe).toContain('eine Prüfung einschließlich einer Inspektion durchführen');
    expect(dpa).toContain('(keys without an address: the changelog only)');
    expect(dpaDe).toContain('(Schlüssel ohne Adresse: nur über das Changelog)');
    expect(en.legal.trust.processors.changes).toContain('by e-mail to the address of each active key');
    expect(en.legal.trust.documents.dpaNote).toContain('including an inspection');
  });

  it('is written without long dashes in German and French', () => {
    for (const catalogue of [de, fr]) {
      expect(JSON.stringify(catalogue.legal.trust)).not.toContain('—');
      expect(JSON.stringify(catalogue.legal.translation)).not.toContain('—');
    }
  });

  it('describes the CI and the data refreshes as the workflow files run them', () => {
    // The sentence on tests is checkable by anyone in the public repository,
    // so it must stay true of the files: ci.yml on pull requests and pushes to
    // main (the robots push with GITHUB_TOKEN, which triggers no other
    // workflow, hence "the operator"), the BIC, Czech and Italian refreshes
    // (and the weekly Swiss clearing re-read, since 29.10.2026) behind
    // `npm run test` and the quality diff, the compliance refresh behind its
    // claims test only.
    const wf = (name: string) =>
      readFileSync(join(process.cwd(), '..', '.github', 'workflows', name), 'utf8');
    const ci = wf('ci.yml');
    expect(ci).toMatch(/push:\s*\n\s*branches: \[main\]/);
    expect(ci).toMatch(/pull_request:\s*\n\s*branches: \[main\]/);
    expect(ci).toMatch(/\n {2}docker:/);
    for (const name of [
      'refresh-bic.yml',
      'refresh-cz-register.yml',
      'refresh-it-register.yml',
      'refresh-ch-clearing.yml',
      'refresh-de-register.yml',
    ]) {
      const w = wf(name);
      expect(w, name).toContain('npm run test');
      expect(w, name).toContain('scripts/refresh-diff.ts');
      expect(w.indexOf('npm run test'), name).toBeLessThan(w.indexOf('git push'));
    }
    const compliance = wf('refresh-compliance.yml');
    expect(compliance).toContain('src/routes/sanctions-claims.test.ts');
    expect(compliance).not.toContain('npm run test');
    expect(en.legal.trust.security.tests).toContain('the operator pushes');
    expect(en.legal.trust.security.tests).toContain('the weekly compliance refresh checks');
  });

  it('is linked from the Legal Notice in both languages', () => {
    expect(read('imprint.mdx')).toContain('](/trust)');
    expect(read('de/imprint.mdx')).toContain('](/de/trust)');
  });
});

describe('le site après son déménagement en Suisse', () => {
  const LEGAL_TEXTS = [
    'privacy.mdx',
    'de/privacy.mdx',
    'dpa.mdx',
    'de/dpa.mdx',
    'imprint.mdx',
    'de/imprint.mdx',
  ];
  // Les notes conservent l’historique ; le texte en vigueur ne doit plus
  // nommer l’ancien hébergeur ni attribuer une ville au serveur.
  const inForce = (rel: string) =>
    read(rel)
      .split('\n')
      .filter((line) => !/^\*(Revision|Änderung) /.test(line))
      .join('\n');

  it.each(LEGAL_TEXTS)('%s ne nomme plus Vercel ni Francfort', (rel) => {
    expect(inForce(rel)).not.toMatch(/Vercel|Frankfurt|global (?:CDN|network)|globale[sn]? (?:CDN|Netz)/);
  });

  it.each(LEGAL_TEXTS)('%s ne donne aucune ville pour le serveur du site', (rel) => {
    expect(inForce(rel)).not.toMatch(/Geneva|Genf|Genève/);
  });

  it('retire Vercel et Francfort de la page confiance dans les trois langues', () => {
    for (const catalogue of [en, de, fr]) {
      expect(JSON.stringify(catalogue.legal.trust)).not.toMatch(/Vercel|Frankfurt|Francfort|fra1|x-vercel/);
    }
  });
});

describe('Privacy Policy 1.13: the anonymous totals name the data source', () => {
  // Claude-Alain's decision of 19 November 2026: the parenthesis of the
  // "Aggregated statistics" line, word for word, and a note that says why the
  // revision applies at once. The counter it describes is answer_sources_daily
  // (src/lib/answer-sources.ts): a day, a country, a family of source, a number.
  it('names the data source in the line of the aggregated statistics, in both languages', () => {
    // Revision 1.14 added "and website page" to the same parenthesis: the data source stays in it.
    expect(read('privacy.mdx')).toContain('daily counts by endpoint, country, data source');
    expect(read('de/privacy.mdx')).toContain('tägliche Zählungen nach Endpunkt, Land, Datenquelle');
    for (const rel of ['privacy.mdx', 'de/privacy.mdx']) {
      expect(read(rel), rel).not.toMatch(/endpoint\/country|nach Endpunkt und Land/);
    }
  });

  it('keeps its revision 1.13 note, dated November 19, 2026, which applied immediately', () => {
    const enDoc = read('privacy.mdx');
    const deDoc = read('de/privacy.mdx');
    expect(enDoc).toContain('*Revision 1.13 (November 19, 2026):');
    expect(enDoc).toMatch(/These counts carry no key, no IP address, no time of day and no IBAN/);
    expect(enDoc).toMatch(/so this revision applies immediately\.\*/);
    expect(deDoc).toContain('*Änderung 1.13 (19. November 2026):');
    expect(deDoc).toMatch(/keinen Schlüssel, keine IP-Adresse, keine Uhrzeit und keine IBAN/);
    expect(deDoc).toMatch(/die Änderung gilt daher sofort\.\*/);
  });
});

describe('Privacy Policy 1.14: the website counts page views', () => {
  // Claude-Alain's decision of 10 November 2026 ("Compter les visites par page, sans cookie : oui.
  // Une phrase s'ajoute à la politique de confidentialité") and of 19 November 2026. The counter is
  // page_views_daily (src/lib/page-views.ts): a day, a page template, a language, a number; the
  // browser reports to the site and only the total reaches the API.
  it('names the website page in the aggregated statistics line, in both languages', () => {
    expect(read('privacy.mdx')).toContain(
      '| **Aggregated statistics** (daily counts by endpoint, country, data source and website page — no personal data) |',
    );
    expect(read('de/privacy.mdx')).toContain(
      '| **Aggregierte Statistiken** (tägliche Zählungen nach Endpunkt, Land, Datenquelle und Seite der Website, ohne personenbezogene Daten) |',
    );
  });

  it('says in section 6 that page views are counted without cookies or identifiers', () => {
    expect(read('privacy.mdx')).toContain(
      'The website counts page views per page and per day, without cookies or identifiers; only a page type, a language, a day and a number are kept.',
    );
    expect(read('de/privacy.mdx')).toContain(
      'Die Website zählt Seitenaufrufe pro Seite und Tag, ohne Cookies oder Kennungen; gespeichert werden nur eine Seitenart, eine Sprache, ein Tag und eine Zahl.',
    );
  });

  it('is revision 1.14, dated November 20, 2026, and applies immediately', () => {
    const enDoc = read('privacy.mdx');
    const deDoc = read('de/privacy.mdx');
    // The `updated:` header and the version line moved to revision 1.15 (block below).
    expect(enDoc).toContain('*Revision 1.14 (November 20, 2026):');
    expect(enDoc).toMatch(/no cookie, no identifier, no IP address, no user agent, no time of day and no referring site/);
    expect(enDoc).toMatch(/so this revision applies immediately\.\*/);
    expect(deDoc).toContain('*Änderung 1.14 (20. November 2026):');
    expect(deDoc).toMatch(/kein Cookie, keine Kennung, keine IP-Adresse, keinen User-Agent, keine Uhrzeit und keine verweisende Website/);
    expect(deDoc).toMatch(/die Änderung gilt daher sofort\.\*/);
  });

  it('leaves the DPA alone', () => {
    expect(read('dpa.mdx')).not.toMatch(/page view|website page/i);
  });
});

describe("Privacy Policy 1.15 and DPA 1.9: the description of a customer's organisation, said in full", () => {
  // Claude-Alain's three choices of 19 November 2026 on "Fiches, trois restes", applied on
  // 24 November 2026: (1) « Continuer, et l'écrire »: the website a key's software names in its
  // user-agent is read the same way when the address names no organisation's domain
  // (src/lib/prospect-radar-server.ts, enrichClientCompanies); (2) « Aligner, comme ce matin »:
  // the DPA's Annex II says what the policy says, announced in the changelog, no e-mail;
  // (3) « Les écrire dans la politique »: addresses and IBANs masked before the model
  // (maskIdentifiers, src/lib/prospect-radar.ts) and the description deleted with the address
  // (scripts/forget-customer.cjs, company_profiles).
  const anthropicRow = (rel: string, heading: string) =>
    tableRows(read(rel), heading).find((r) => r.includes('Anthropic PBC')) ?? '';
  const row = (rel: string, label: string) =>
    read(rel)
      .split('\n')
      .find((l) => l.startsWith(`| **${label}**`)) ?? '';

  it('says the three things in section 1, in both languages', () => {
    const enMail = row('privacy.mdx', 'Email address');
    expect(enMail).toMatch(
      /the website that the software calling the API with that key names in its own user-agent, if it names one, is read in the same way\./,
    );
    expect(enMail).toMatch(
      /If the pages read show an e-mail address or an IBAN in its usual written form, the API masks it before the model reads the text\./,
    );
    expect(enMail).toMatch(
      /When you ask for your e-mail address to be deleted, this description is deleted with it\./,
    );
    const deMail = row('de/privacy.mdx', 'E-Mail-Adresse');
    expect(deMail).toMatch(
      /in ihrem eigenen User-Agent nennt, sofern sie eine nennt, auf dieselbe Weise gelesen\./,
    );
    expect(deMail).toMatch(
      /in ihrer üblichen Schreibweise, macht die API sie unkenntlich, bevor das Modell den Text liest\./,
    );
    expect(deMail).toMatch(
      /Verlangen Sie die Löschung Ihrer E-Mail-Adresse, wird diese Beschreibung mit ihr gelöscht\./,
    );
    // The mask is a pattern, not a proof: no text promises that the model never sees an address.
    for (const rel of ['privacy.mdx', 'de/privacy.mdx', 'dpa.mdx', 'de/dpa.mdx']) {
      expect(read(rel), rel).not.toMatch(
        /never (?:sees|reads|receives) an? (?:e-mail )?address|nie eine (?:E-Mail-)?Adresse/,
      );
    }
  });

  it("uses the criterion of the code: a disposable or unroutable domain is not an organisation's", () => {
    // enrichClientCompanies probes the site of the address's domain only when that domain is
    // neither a mailbox provider's nor a disposable, unroutable or `.invalid` one; every other
    // address goes to the user-agent. Each text must draw the line at the same place.
    expect(row('privacy.mdx', 'Email address')).toMatch(
      /When the address is at an organisation's own domain \(neither a mailbox provider's, nor a disposable or unroutable one\)/,
    );
    expect(row('de/privacy.mdx', 'E-Mail-Adresse')).toMatch(
      /Lautet die Adresse auf die eigene Domain einer Organisation \(weder die eines Postfachanbieters noch eine Wegwerf- oder nicht zustellbare Domain\)/,
    );
    for (const r of [
      anthropicRow('privacy.mdx', '## 3. Processors we use'),
      anthropicRow('dpa.mdx', '## Annex II'),
    ]) {
      expect(r).toMatch(
        /a domain that is neither a mailbox provider's nor a disposable or unroutable one/,
      );
    }
    for (const r of [
      anthropicRow('de/privacy.mdx', '## 3. Unsere Auftragsverarbeiter'),
      anthropicRow('de/dpa.mdx', '## Anhang II'),
    ]) {
      expect(r).toMatch(
        /nicht die eines Postfachanbieters ist und keine Wegwerf- oder nicht zustellbare Domain/,
      );
    }
    expect(en.legal.trust.processors.rows.anthropic.role).toMatch(
      /nor a disposable or unroutable one/,
    );
    expect(de.legal.trust.processors.rows.anthropic.role).toMatch(
      /noch eine Wegwerf- oder nicht zustellbare Domain/,
    );
    expect(fr.legal.trust.processors.rows.anthropic.role).toMatch(
      /ni un domaine jetable ou non routable/,
    );
  });

  it('never promises the mask without its reservation: it is a pattern, not a proof', () => {
    // maskIdentifiers (src/lib/prospect-radar.ts) misses "name (at) domain": every text that
    // promises the mask says "in their usual written form", in its language.
    const promises: Array<[string, string, RegExp]> = [
      ['privacy.mdx', 'masks it before the model', /in its usual written form, the API masks it/],
      [
        'de/privacy.mdx',
        'macht die API sie unkenntlich',
        /in ihrer üblichen Schreibweise, macht die API sie unkenntlich/,
      ],
      ['dpa.mdx', 'are masked', /in their usual written form are masked/],
      [
        'de/dpa.mdx',
        'unkenntlich gemacht',
        /in ihrer üblichen Schreibweise (?:zeigen, werden )?unkenntlich gemacht/,
      ],
    ];
    for (const [rel, word, reserved] of promises) {
      const lines = read(rel)
        .split('\n')
        .filter((l) => l.includes(word) && /IBAN/.test(l) && /(?:user-agent|User-Agent)/.test(l));
      expect(lines.length, rel).toBeGreaterThan(0);
      for (const l of lines) expect(l, rel).toMatch(reserved);
    }
    for (const r of [
      anthropicRow('privacy.mdx', '## 3. Processors we use'),
      anthropicRow('dpa.mdx', '## Annex II'),
    ]) {
      expect(r).not.toMatch(/with e-mail addresses and IBANs masked/);
    }
  });

  it('names the new use of the user-agent in the request metadata row', () => {
    expect(row('privacy.mdx', 'Request metadata')).toMatch(
      /finding the website that the software calling the API names in its user-agent \(row above\)/,
    );
    expect(row('de/privacy.mdx', 'Anfrage-Metadaten')).toMatch(
      /das Auffinden der Website, welche die aufrufende Software in ihrem User-Agent nennt \(Zeile darüber\)/,
    );
  });

  it('says in section 4 that the description leaves with the address', () => {
    expect(read('privacy.mdx')).toMatch(
      /deleted from the live record on request, together with the description of the organisation behind the key \(section 1\)/,
    );
    expect(read('de/privacy.mdx')).toMatch(
      /auf Antrag aus dem aktiven Datenbestand gelöscht, zusammen mit der Beschreibung der Organisation hinter dem Schlüssel \(Ziffer 1\)/,
    );
  });

  it('describes the same description in the policy, the DPA and on the trust page', () => {
    for (const r of [
      anthropicRow('privacy.mdx', '## 3. Processors we use'),
      anthropicRow('dpa.mdx', '## Annex II'),
    ]) {
      expect(r).toMatch(
        /a short description of the organisation behind a key requested with an address at a domain that is neither a mailbox provider's nor a disposable or unroutable one/,
      );
      expect(r).toMatch(
        /behind the website that the software calling the API names in its user-agent/,
      );
      expect(r).toMatch(
        /in which e-mail addresses and IBANs in their usual written form are masked/,
      );
    }
    for (const r of [
      anthropicRow('de/privacy.mdx', '## 3. Unsere Auftragsverarbeiter'),
      anthropicRow('de/dpa.mdx', '## Anhang II'),
    ]) {
      expect(r).toMatch(/eine kurze Beschreibung der Organisation hinter einem Schlüssel/);
      expect(r).toMatch(
        /hinter der Website, welche die aufrufende Software in ihrem User-Agent nennt/,
      );
      expect(r).toMatch(
        /in dem E-Mail-Adressen und IBAN in ihrer üblichen Schreibweise unkenntlich gemacht sind/,
      );
    }
    expect(en.legal.trust.processors.rows.anthropic.role).toMatch(
      /the website that the software calling the API names in its user-agent; e-mail addresses and IBANs written in their usual form on these pages are masked/,
    );
    expect(de.legal.trust.processors.rows.anthropic.role).toMatch(
      /welche die aufrufende Software in ihrem User-Agent nennt; E-Mail-Adressen und IBAN in ihrer üblichen Schreibweise werden auf diesen Seiten unkenntlich gemacht/,
    );
    expect(fr.legal.trust.processors.rows.anthropic.role).toMatch(
      /du site que le logiciel qui appelle l'API nomme dans son user-agent ; les adresses de courriel et IBAN écrits sous leur forme habituelle sur ces pages sont masqués/,
    );
    // Clause 5 names the description among Anthropic's roles.
    expect(read('dpa.mdx')).toMatch(
      /Anthropic: AI-assisted drafting, summaries of incoming e-mail, short descriptions of the organisation behind a key/,
    );
    expect(read('de/dpa.mdx')).toMatch(
      /Anthropic: KI-gestützte Entwürfe, Zusammenfassungen eingehender E-Mails, kurze Beschreibungen der Organisation hinter einem Schlüssel/,
    );
  });

  it('is policy revision 1.15 and DPA revision 1.9, dated November 24, 2026, applying immediately without e-mail', () => {
    // The `updated:` headers belong to the revisions in force, so they are checked here only:
    // the next revision moves these lines, not a test of a past revision.
    const enDoc = read('privacy.mdx');
    const deDoc = read('de/privacy.mdx');
    // The `updated:` header and the version line moved to revision 1.16 (block below).
    expect(enDoc).toContain('*Revision 1.15 (November 24, 2026):');
    expect(enDoc).toMatch(/starts nothing new, so it applies immediately\.\*/);
    expect(deDoc).toContain('*Änderung 1.15 (24. November 2026):');
    expect(deDoc).toMatch(/führt nichts Neues ein; sie gilt daher sofort\.\*/);
    const enDpa = read('dpa.mdx');
    const deDpa = read('de/dpa.mdx');
    // The DPA's `updated:` header and version line moved to revision 1.10 (block below).
    expect(enDpa).toContain('*Revision 1.9 (November 24, 2026):');
    expect(enDpa).toMatch(
      /No sub-processor is added, so the notice by e-mail that Clause 5 provides for a new sub-processor does not apply/,
    );
    expect(deDpa).toContain('*Änderung 1.9 (24. November 2026):');
    expect(deDpa).toMatch(/Es kommt kein Unterauftragsverarbeiter hinzu/);
  });
});

describe('Privacy Policy 1.16: the additional alert addresses a key holder may add', () => {
  // Claude-Alain's request of 27 November 2026: alerts sent to more than one address, set by the
  // customer on the account page (src/lib/quota-alerts.ts). The policy says so before it goes live.
  it('names the additional alert addresses in section 1 and their retention in section 4', () => {
    const enDoc = read('privacy.mdx');
    const deDoc = read('de/privacy.mdx');
    expect(enDoc).toMatch(/\| \*\*Additional alert addresses\*\* \(optional, added by a key holder on the account page\)/);
    expect(enDoc).toMatch(/receives nothing until it confirms a code sent to it/);
    expect(enDoc).toMatch(/- Additional alert addresses: until the key holder removes them, until the key no longer has a monthly allowance \(end of a subscription\), or 30 days after the key is revoked or deleted; an address that never confirms its code is deleted within two days\./);
    expect(deDoc).toMatch(/\| \*\*Zusätzliche Adressen für Warnhinweise\*\*/);
    expect(deDoc).toMatch(/- Zusätzliche Adressen für Warnhinweise: bis der Schlüsselinhaber sie entfernt, bis der Schlüssel keine monatliche Zuteilung mehr hat \(Ende eines Abonnements\), oder 30 Tage nachdem der Schlüssel widerrufen oder gelöscht wurde; eine Adresse, die ihren Code nie bestätigt, wird innerhalb von zwei Tagen gelöscht\./);
  });

  it('keeps policy revision 1.16, dated November 27, 2026, applying immediately', () => {
    const enDoc = read('privacy.mdx');
    const deDoc = read('de/privacy.mdx');
    expect(enDoc).toContain('*Revision 1.16 (November 27, 2026):');
    expect(enDoc).toMatch(/so this revision applies immediately\.\*/);
    expect(deDoc).toContain('*Änderung 1.16 (27. November 2026):');
    expect(deDoc).toMatch(/die Änderung gilt daher sofort\.\*/);
  });

  // Claude-Alain's agreement of 30 December 2026 ("oui immédiatement"): the origin of a key request,
  // the counted clicks and what the tab keeps were in the code and not in the policy. The durations
  // are held by src/lib/privacy-1-17.test.ts.
  it('keeps policy revision 1.17, dated December 30, 2026: origin of a key request, counted clicks, browser storage', () => {
    const enDoc = read('privacy.mdx');
    const deDoc = read('de/privacy.mdx');
    // The `updated:` header and the version line moved to revision 1.18 (block below).
    expect(enDoc).toContain('*Revision 1.17 (December 30, 2026):');
    expect(deDoc).toContain('*Änderung 1.17 (30. Dezember 2026):');
    expect(enDoc).toMatch(/only shortens how long data are kept, so it applies immediately\.\*/);
    expect(deDoc).toMatch(/verkürzt nur die Aufbewahrung; sie gilt daher sofort\.\*/);
    expect(enDoc).toMatch(/\| \*\*Where a key request comes from\*\* .*at most \*\*12 months\*\* after the last use of a key that is no longer active/);
    expect(deDoc).toMatch(/\| \*\*Woher eine Schlüsselanfrage kommt\*\* .*höchstens \*\*12 Monate\*\* nach der letzten Nutzung eines nicht mehr aktiven Schlüssels/);
    expect(enDoc).toMatch(/- Counted clicks on the website \(section 6\): \*\*90 days\*\*, then automatically deleted\./);
    expect(deDoc).toMatch(/- Gezählte Klicks auf der Website \(Ziffer 6\): \*\*90 Tage\*\*, danach automatisch gelöscht\./);
    expect(enDoc).toMatch(/Nothing is sent if your browser asks not to be tracked\./);
    expect(deDoc).toMatch(/Nichts wird gesendet, wenn Ihr Browser verlangt, nicht verfolgt zu werden\./);
    expect(enDoc).toMatch(/stay in your browser until you close the tab\./);
    expect(deDoc).toMatch(/bleiben in Ihrem Browser, bis Sie den Tab schließen\./);
  });

  // Claude-Alain's go of 30 December 2026: the backups hold the origin of a key request
  // (`api_keys.source` and `lineage_facts`, both in PAID_STATE_TABLES), and the list of their
  // contents did not say so; the door a key was born through outlives the 12 months.
  it('is policy revision 1.18 and DPA revision 1.10, dated December 30, 2026: the origin of a key request in the backups', () => {
    const enDoc = read('privacy.mdx');
    const deDoc = read('de/privacy.mdx');
    const enDpa = read('dpa.mdx');
    const deDpa = read('de/dpa.mdx');
    for (const doc of [enDoc, deDoc, enDpa, deDpa]) expect(doc).toContain('updated: "2026-12-30"');
    expect(enDoc).toContain('**Last updated: December 30, 2026 · Version 1.18**');
    expect(deDoc).toContain('**Stand: 30. Dezember 2026 · Version 1.18**');
    expect(enDpa).toContain('**Last updated: December 30, 2026 · Version 1.10**');
    expect(deDpa).toContain('**Stand: 30. Dezember 2026 · Version 1.10**');
    // The list of what the backups hold, in the four texts and on the page.
    for (const doc of [enDoc, enDpa]) {
      expect(doc).toMatch(/The account state covers the API keys \(as hashes\) and the e-mail addresses attached to them, the origin of the key request/);
    }
    for (const doc of [deDoc, deDpa]) {
      expect(doc).toMatch(/Der Kontostand umfasst die API-Schlüssel \(als Hashwerte\) und die mit ihnen verbundenen E-Mail-Adressen, die Herkunft der Schlüsselanfrage/);
    }
    expect(en.legal.trust.retention.rows['7'].what).toContain('origin of the key request');
    expect(de.legal.trust.retention.rows['7'].what).toContain('Herkunft der Schlüsselanfrage');
    expect(fr.legal.trust.retention.rows['7'].what).toContain('provenance de la demande de clé');
    // The exception to the 12 months, in sections 1 and 4 and on the page.
    expect(enDoc.match(/stays with the record of the key, without a fixed limit/g)).toHaveLength(3);
    expect(deDoc.match(/ohne feste Frist beim Datensatz des Schlüssels/g)).toHaveLength(3);
    expect(en.legal.trust.retention.rows['6'].keep).toMatch(/at most 12 months .* stays with the record of the key until you ask/);
    expect(de.legal.trust.retention.rows['6'].keep).toMatch(/höchstens 12 Monate .* bleibt beim Datensatz des Schlüssels, bis Sie/);
    expect(fr.legal.trust.retention.rows['6'].keep).toMatch(/12 mois au plus .* jusqu'à ce que vous demandiez/);
  });

  // Claude-Alain's decision of 27 November 2026, confirmed on 28 November: a subscription's allowance
  // starts over on the renewal day. The terms say so in both languages, with the 30 days' notice of §9
  // (in force on December 28, 2026), and no longer promise the 1st to subscribers.
  it('keeps terms revision 1.12, dated November 28, 2026, in force on December 28: the Pro allowance starts over on the renewal day', () => {
    const enDoc = read('terms.mdx');
    const deDoc = read('de/terms.mdx');
    expect(enDoc).toContain('Version 1.12 (November 28, 2026): §3 now states');
    expect(enDoc).toMatch(/Version 1\.12 applies from December 28, 2026, 30 days after its publication \(§9\), to every customer; nothing changes for any key before that date\. Version 1\.11 \(October 5, 2026\)/);
    expect(enDoc).not.toMatch(/only adds to what subscribers receive/);
    expect(enDoc).toMatch(/a monthly allowance that starts over on the renewal day of the subscription/);
    expect(enDoc).not.toMatch(/allowance that resets on the 1st/);
    expect(deDoc).toContain('Version 1.12 (28. November 2026): Ziffer 3 nennt nun');
    expect(deDoc).toMatch(/Version 1\.12 gilt ab dem 28\. Dezember 2026, 30 Tage nach ihrer Veröffentlichung \(Ziffer 9\), für jeden Kunden; vor diesem Datum ändert sich für keinen Schlüssel etwas\. Version 1\.11 \(5\. Oktober 2026\)/);
    expect(deDoc).toMatch(/das am Erneuerungstag des Abonnements neu beginnt/);
    expect(deDoc).not.toMatch(/das am 1\. zurückgesetzt wird/);
    expect(deDoc).not.toMatch(/fügt dem, was Abonnenten erhalten, nur etwas hinzu/);
    // The free tier keeps the 1st.
    expect(enDoc).toMatch(/Quotas reset on the 1st of each month, except where the allowance was granted against a payment/);
  });

  // Claude-Alain's decision of 24 December 2026. The terms said an anonymous key carries "no personal
  // data at all", while the privacy policy says its creation is recorded with the salted IP hash and
  // the user-agent; and the file audit, sold on /audit, had no refund rule.
  it('is terms revision 1.13, dated December 30, 2026: what a key records, and the file audit clause', () => {
    const enDoc = read('terms.mdx');
    const deDoc = read('de/terms.mdx');
    expect(enDoc).toContain('updated: "2026-12-30"');
    expect(enDoc).toContain('**Last updated: December 30, 2026 · Version 1.13.**');
    expect(deDoc).toContain('updated: "2026-12-30"');
    expect(deDoc).toContain('**Stand: 30. Dezember 2026 · Version 1.13.**');
    // §9: a new limit on refunds binds an earlier customer 30 days after publication, not before.
    expect(enDoc).toMatch(/from January 29, 2027 \(30 days after publication\), to customers who accepted an earlier version \(§9\)/);
    expect(deDoc).toMatch(/ab dem 29\. Januar 2027 \(30 Tage nach Veröffentlichung\) für Kunden, die eine frühere Fassung akzeptiert haben \(Ziffer 9\)/);
    // What only benefits the customer waits for nobody.
    expect(enDoc).toMatch(/the correction of §2 and the refund of an audit that cannot be delivered apply immediately to everyone\./);
    expect(deDoc).toMatch(/die Berichtigung von Ziffer 2 und die Erstattung eines Audits, das nicht geliefert werden kann, gelten sofort für alle\./);

    const enBody = enDoc.slice(enDoc.indexOf('## 1.'));
    const deBody = deDoc.slice(deDoc.indexOf('## 1.'));
    expect(enBody).not.toMatch(/no personal data/);
    expect(deBody).not.toMatch(/keine personenbezogenen Daten/);
    // The user-agent is stored as sent, only the IP address is hashed: the order of the words says so.
    expect(enBody).toMatch(/Its creation is recorded with the user-agent and a salted hash of the IP address/);
    expect(deBody).toMatch(/Seine Erstellung wird mit dem User-Agent und einem gesalzenen Hashwert der IP-Adresse festgehalten/);
    expect(read('privacy.mdx')).toMatch(/records of key creation, claim and revocation, with the salted IP hash and user-agent recorded for them/);
    expect(enBody).toMatch(/- \*\*File audit\*\* .*If the workbook cannot be delivered, the payment is refunded in full\. Once the workbook has been delivered, the payment is not refunded, except where the law requires it\./);
    expect(deBody).toMatch(/- \*\*Datei-Audit:\*\* .*wird die Zahlung vollständig erstattet\. Nach der Lieferung der Arbeitsmappe wird die Zahlung nicht erstattet, außer wo das Gesetz es verlangt\./);
  });
});
