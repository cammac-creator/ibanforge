import { Worker } from 'node:worker_threads';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import Database from 'better-sqlite3';
import { checkpointStatsWal, closeAll, getStatsDB } from './db.js';
import { recordOperation } from './stats.js';
import { createStatsReader, type StatsReader } from './stats-offload.js';
import { STATS_READERS, type StatsReaderName } from './stats-readers.js';

/**
 * Le fil de lecture, le vrai : le même `stats-worker.ts` qu'en production, chargé par
 * tsx puisque les essais partent des sources. Une base par fichier d'essai
 * (test/hermetic-stats.ts), héritée par le fil avec l'environnement.
 */
const spawn = (): Worker =>
  new Worker(new URL('./stats-worker.ts', import.meta.url), { execArgv: ['--import', 'tsx'] });

const NOW = new Date();
const ARGS: { [N in StatsReaderName]: Parameters<(typeof STATS_READERS)[N]> } = {
  getActivation: [30],
  getBotProfiles: [90, 1],
  getBusinessFunnel: [30],
  getClientProfiles: [90, NOW],
  getCohortFootprint: [],
  getErrorStats: [30],
  getHourlyStats: [30],
  getMcpSourceFamilies: [30],
  getMcpToolStats: [30],
  getPatternStats: [30],
  getSourceStats: [30],
  getStats: [],
  getStatsHistory: [30],
  getStatusByPath: [30],
  readBusinessSummary: [30],
  readScannerBreakdown: [30, 'empreinte-inventee'],
  readScanners: [30, 50],
};

/** Ce que la route enverrait, sans les champs qui portent l'heure du calcul. */
const served = (value: unknown): unknown =>
  JSON.parse(
    JSON.stringify(value, (k, v: unknown) =>
      ['generated_at', 'hours_since', 'observed_until'].includes(k) ? undefined : v,
    ),
  );

let reader: StatsReader;

beforeAll(() => {
  const db = getStatsDB();
  db.prepare(
    `INSERT INTO api_keys (key_hash, key_prefix, email) VALUES ('h-alpha', 'ifk_alpha000', 'acme@example.com')`,
  ).run();
  recordOperation('iban_validate', 'CH', true, 0);
  recordOperation('bic_lookup', 'DE', false, 0);
  for (const [status, key, ip] of [
    [200, 'ifk_alpha000', 'empreinte-inventee'],
    [402, null, 'empreinte-inventee'],
    [404, null, 'autre-empreinte'],
  ] as const) {
    db.prepare(
      `INSERT INTO request_log (method, path, status, response_ms, hour, day_of_week, client_kind, ip_hash, user_agent, key_prefix)
       VALUES ('GET', '/v1/iban/validate', ?, 12, 10, 2, 'api', ?, 'essai/1.0', ?)`,
    ).run(status, ip, key);
  }
  reader = createStatsReader(spawn);
});

afterAll(async () => {
  await reader.stop();
  closeAll();
});

describe('le fil de lecture des statistiques', () => {
  it.each(Object.keys(STATS_READERS) as StatsReaderName[])(
    '%s rend la même réponse que sur le fil principal, base en lecture seule',
    async (name) => {
      const call = reader.read as (n: StatsReaderName, ...a: unknown[]) => Promise<unknown>;
      const inline = STATS_READERS[name] as (...a: unknown[]) => unknown;
      expect(served(await call(name, ...ARGS[name]))).toEqual(served(inline(...ARGS[name])));
    },
    30_000,
  );

  it('voit une écriture faite après son ouverture', async () => {
    const before = (await reader.read('getStats')).total_operations;
    recordOperation('iban_validate', 'AT', true, 0);
    expect((await reader.read('getStats')).total_operations).toBe(before + 1);
  });

  it('laisse le fil principal répondre pendant une lecture', async () => {
    // Un fil occupé une seconde : la boucle principale, elle, continue de battre.
    const busy = createStatsReader(
      () =>
        new Worker(
          `const { parentPort } = require('node:worker_threads');
           parentPort.on('message', ({ id }) => {
             const end = Date.now() + 1000; while (Date.now() < end);
             parentPort.postMessage({ id, value: 'lu' });
           });
           parentPort.postMessage({ ready: true });`,
          { eval: true },
        ),
    );
    let beats = 0;
    const timer = setInterval(() => beats++, 20);
    expect(await busy.read('getStats')).toBe('lu');
    clearInterval(timer);
    await busy.stop();
    expect(beats).toBeGreaterThan(10);
  });
});

describe('quand le fil manque', () => {
  const quiet = () => vi.spyOn(console, 'error').mockImplementation(() => {});

  it('ne démarre pas : la lecture se fait sur place, et le fil n’est pas relancé à chaque appel', async () => {
    const log = quiet();
    const create = vi.fn(() => new Worker('throw new Error("absent")', { eval: true }));
    const broken = createStatsReader(create);
    expect((await broken.read('getStats')).total_operations).toBeGreaterThan(0);
    expect((await broken.read('getStats')).total_operations).toBeGreaterThan(0);
    expect(create).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('non démarré'));
    log.mockRestore();
  });

  it('meurt pendant une lecture : elle échoue, la suivante repart d’un fil neuf', async () => {
    const log = quiet();
    let n = 0;
    const flaky = createStatsReader(() =>
      ++n === 1
        ? new Worker(
            `const { parentPort } = require('node:worker_threads');
             parentPort.on('message', () => process.exit(3));
             parentPort.postMessage({ ready: true });`,
            { eval: true },
          )
        : spawn(),
    );
    await expect(flaky.read('getStats')).rejects.toThrow('stats reader stopped');
    expect((await flaky.read('getStats')).total_operations).toBeGreaterThan(0);
    await flaky.stop();
    log.mockRestore();
  });

  it('ne rend jamais la main : la lecture échoue au délai, sans bloquer la suite', async () => {
    const log = quiet();
    const stuck = createStatsReader(
      () =>
        new Worker(
          `const { parentPort } = require('node:worker_threads');
           parentPort.on('message', () => { for (;;); });
           parentPort.postMessage({ ready: true });`,
          { eval: true },
        ),
      400,
    );
    await expect(stuck.read('getStats')).rejects.toThrow('dépasse 400 ms');
    log.mockRestore();
  });

  it('le délai compte la lecture, pas son attente en file', async () => {
    const slow = createStatsReader(
      () =>
        new Worker(
          `const { parentPort } = require('node:worker_threads');
           parentPort.on('message', ({ id }) => setTimeout(() => parentPort.postMessage({ id, value: id }), 250));
           parentPort.postMessage({ ready: true });`,
          { eval: true },
        ),
      600,
    );
    const all = await Promise.all([1, 2, 3, 4].map(() => slow.read('getStats')));
    expect(all).toEqual([1, 2, 3, 4]);
    await slow.stop();
  });

  it('un lecteur en cours ne fait pas attendre l’entretien du journal WAL', () => {
    recordOperation('iban_validate', 'BE', true, 0);
    const other = new Database(process.env.STATS_DB_PATH as string, { readonly: true });
    other.exec('BEGIN');
    other.prepare('SELECT COUNT(*) FROM operations').get();
    recordOperation('iban_validate', 'BE', true, 0);
    const t = Date.now();
    expect(checkpointStatsWal()).toBe(false);
    expect(Date.now() - t).toBeLessThan(1000);
    other.close();
    expect(checkpointStatsWal()).toBe(true);
    expect(getStatsDB().pragma('busy_timeout', { simple: true })).toBe(5000);
  });

  it('une erreur de lecture revient telle quelle, le fil reste en service', async () => {
    const call = reader.read as (n: string) => Promise<unknown>;
    await expect(call('inconnue')).rejects.toThrow();
    expect((await reader.read('getStats')).total_operations).toBeGreaterThan(0);
  });
});
