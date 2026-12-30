/**
 * Le fil de lecture des statistiques. Lancé par `stats-offload.ts`, jamais importé.
 *
 * `useStatsReaderConnection()` passe AVANT toute lecture : ce fil n'ouvre
 * `stats.sqlite` qu'en lecture seule et ne joue jamais la migration.
 */
import { parentPort } from 'node:worker_threads';
import { useStatsReaderConnection } from './db.js';
import { STATS_READERS, type StatsReaderName } from './stats-readers.js';

export interface StatsReadRequest {
  id: number;
  name: StatsReaderName;
  args: unknown[];
}
export type StatsReadReply = { ready: true } | { id: number; value: unknown } | StatsReadFailure;
export interface StatsReadFailure {
  id: number;
  error: string;
}

useStatsReaderConnection();

parentPort?.on('message', ({ id, name, args }: StatsReadRequest) => {
  let reply: StatsReadReply;
  try {
    const read = STATS_READERS[name] as (...a: unknown[]) => unknown;
    reply = { id, value: read(...args) };
  } catch (err) {
    reply = { id, error: err instanceof Error ? err.message : String(err) };
  }
  parentPort?.postMessage(reply);
});
parentPort?.postMessage({ ready: true } satisfies StatsReadReply);
