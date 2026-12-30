import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { claimKey, generateApiKey, rotateApiKey, validateApiKey } from './api-keys.js';
import { closeAll, getStatsDB } from './db.js';
import { purgeLineageFacts } from './lineage-facts.js';
import { purgeSignupAttribution, recordSignupAttribution } from './signup-attribution.js';
import { purgeWebEvents, recordWebEvent } from './web-events.js';

/**
 * Ce que la politique de confidentialité 1.17 promet, tenu par le code : la provenance
 * d'une demande de clé part douze mois après le dernier usage d'une clé éteinte, ou avec
 * l'adresse sur demande ; les clics partent après 90 jours. Fixtures inventées.
 */
const RUN = Date.now();
let n = 0;

function key(source = 'campagne-inventee') {
  const email = `p117-${RUN}-${++n}@alpha.example.net`;
  const made = generateApiKey(email, undefined, source)!;
  const hash = validateApiKey(made.api_key).keyHash as string;
  recordSignupAttribution(made.key_prefix, source, {
    landing: '/docs',
    referrer: 'moteur.example.net',
    utm_source: 'essai',
  });
  return { email, hash, prefix: made.key_prefix };
}

/** Vieillit une clé : naissance, provenance et dernier usage. */
function age(k: { hash: string; prefix: string }, months: number, lastUse = months): void {
  const db = getStatsDB();
  const at = `-${months} months`;
  db.prepare("UPDATE api_keys SET created_at = datetime('now', ?) WHERE key_hash = ?").run(
    at,
    k.hash,
  );
  db.prepare(
    "UPDATE signup_attribution SET created_at = datetime('now', ?) WHERE key_prefix = ?",
  ).run(at, k.prefix);
  db.prepare(
    `UPDATE lineage_facts SET birth_at = datetime('now', ?), last_success_at = datetime('now', ?)
      WHERE lineage_hash = ?`,
  ).run(at, `-${lastUse} months`, k.hash);
}
const off = (k: { hash: string }) =>
  getStatsDB().prepare('UPDATE api_keys SET active = 0 WHERE key_hash = ?').run(k.hash);
const origin = (k: { prefix: string }) =>
  getStatsDB().prepare('SELECT * FROM signup_attribution WHERE key_prefix = ?').get(k.prefix);
const source = (k: { hash: string }) =>
  (
    getStatsDB().prepare('SELECT source FROM api_keys WHERE key_hash = ?').get(k.hash) as
      { source: string | null } | undefined
  )?.source;
const facts = (k: { hash: string }) =>
  getStatsDB().prepare('SELECT * FROM lineage_facts WHERE lineage_hash = ?').get(k.hash);

afterAll(() => closeAll());

describe('la provenance d’une demande de clé (politique 1.17)', () => {
  it('part douze mois après le dernier usage d’une clé éteinte, et pas avant', () => {
    const extinct = key();
    const active = key();
    const recent = key();
    const door = key('site-docs');
    for (const k of [extinct, active, door]) age(k, 14);
    age(recent, 14, 3);
    for (const k of [extinct, recent, door]) off(k);

    purgeLineageFacts(12);
    purgeSignupAttribution(12);

    expect(origin(extinct)).toBeUndefined();
    expect(facts(extinct)).toBeUndefined();
    expect(source(extinct)).toBeNull();
    // Encore active, ou utilisée il y a trois mois : tout reste.
    for (const k of [active, recent]) {
      expect(origin(k)).toBeDefined();
      expect(source(k)).toBe('campagne-inventee');
    }
    // Une porte dit comment la clé est née, pas d'où venait la personne.
    expect(origin(door)).toBeUndefined();
    expect(source(door)).toBe('site-docs');
  });

  it('reste tant qu’une clé de la même lignée est active (rotation)', () => {
    const old = key();
    const next = key();
    age(old, 14);
    off(old);
    getStatsDB()
      .prepare('UPDATE api_keys SET lineage_hash = ? WHERE key_hash = ?')
      .run(old.hash, next.hash);
    purgeLineageFacts(12);
    purgeSignupAttribution(12);
    expect(origin(old)).toBeDefined();
  });

  it('part avec l’adresse quand la personne demande l’oubli, sans toucher le voisin', () => {
    const mine = key();
    const theirs = key();
    execFileSync(
      process.execPath,
      [resolve(__dirname, '../../scripts/forget-customer.cjs'), mine.email, '--execute'],
      { env: process.env, encoding: 'utf8' },
    );
    expect(origin(mine)).toBeUndefined();
    expect(facts(mine)).toBeUndefined();
    expect(source(mine)).toBeUndefined();
    expect(origin(theirs)).toBeDefined();
    expect(facts(theirs)).toBeDefined();
  });
});

describe('une clé née anonyme, tournée, puis réclamée', () => {
  it('perd sa provenance sur tous ses préfixes, et la migration ne la recrée pas', () => {
    const born = generateApiKey(null, undefined, 'campagne-inventee')!;
    recordSignupAttribution(born.key_prefix, 'campagne-inventee', { landing: '/docs' });
    const next = rotateApiKey(born.api_key)!;
    const nextHash = validateApiKey(next.api_key).keyHash as string;
    const email = `p117-${RUN}-reclamee@alpha.example.net`;
    claimKey(nextHash, 'email_code', { email });
    expect(origin({ prefix: born.key_prefix })).toBeDefined();

    execFileSync(
      process.execPath,
      [resolve(__dirname, '../../scripts/forget-customer.cjs'), email, '--execute'],
      { env: process.env, encoding: 'utf8' },
    );
    expect(origin({ prefix: born.key_prefix })).toBeUndefined();
    expect(source({ hash: born.key_hash })).toBeNull();
    closeAll();
    const again = facts({ hash: born.key_hash }) as Record<string, unknown> | undefined;
    expect(again?.entry_landing ?? null).toBeNull();
    expect(again?.birth_source ?? null).toBeNull();
  });
});

describe('les clics comptés (politique 1.17)', () => {
  it('partent après 90 jours, sans attendre d’autres clics', () => {
    const db = getStatsDB();
    const click = (name: string) =>
      recordWebEvent({ name, page: '/', locale: 'en', referrer: null, viewport: null });
    click('cta:vieux');
    db.prepare("UPDATE web_events SET created_at = datetime('now', '-91 days')").run();
    click('cta:neuf');
    expect(purgeWebEvents()).toBe(1);
    expect(db.prepare('SELECT name FROM web_events').all()).toEqual([{ name: 'cta:neuf' }]);
  });
});

describe('l’entretien', () => {
  it('passe au démarrage et chaque jour, la provenance après les faits de lignée', () => {
    const index = readFileSync(resolve(__dirname, '../index.ts'), 'utf8');
    const order = [
      ...index.matchAll(/^\s+(purgeLineageFacts|purgeSignupAttribution|purgeWebEvents)\(/gm),
    ].map((m) => m[1]);
    const once = ['purgeLineageFacts', 'purgeSignupAttribution', 'purgeWebEvents'];
    expect(order).toEqual([...once, ...once]);
  });
});
