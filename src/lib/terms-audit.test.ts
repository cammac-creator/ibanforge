import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PAID_TTL_HOURS } from './audit-jobs.js';

/**
 * Les conditions (§3, version 1.13) promettent une durée pour télécharger le
 * rapport payé d'un audit de fichier. La durée se décide dans le code : si elle
 * change d'un côté sans l'autre, un client lit une promesse fausse.
 */
const LEGAL = join(import.meta.dirname, '..', '..', 'frontend', 'content', 'legal');

describe('the file audit clause of the terms', () => {
  it.each([
    ['terms.mdx', /^- \*\*File audit\*\* .*can be downloaded for (\d+) hours/m],
    ['de/terms.mdx', /^- \*\*Datei-Audit:\*\* .*kann (\d+) Stunden lang heruntergeladen werden/m],
  ])('%s gives the retention the code applies after payment', (file, clause) => {
    const found = clause.exec(readFileSync(join(LEGAL, file), 'utf8'));
    expect(Number(found?.[1])).toBe(PAID_TTL_HOURS);
  });
});
