/**
 * Lire les statistiques sans figer l'API (30.12.2026).
 *
 * SQLite est synchrone et le service tient en un seul processus : une lecture du
 * tableau de bord arrêtait tout le monde le temps de son calcul. Mesuré en
 * production ce jour-là, `/health` attendait plusieurs secondes derrière `/stats`,
 * et davantage encore derrière les profils des robots. La veille hebdomadaire, qui
 * lance ses lectures ensemble, dépassait son délai et n'envoyait plus rien.
 *
 * Les lectures partent donc dans un fil à part, qui a sa propre connexion, en
 * lecture seule : le mode WAL laisse lire pendant que le fil principal écrit. Aucun
 * changement de schéma, aucune réponse changée.
 *
 * - Le fil démarre à la première lecture et reste ouvert ; il ne retient pas l'arrêt.
 * - S'il ne DÉMARRE pas, la lecture se fait sur le fil principal, comme avant, et la
 *   cause est écrite au journal ; nouvel essai dix minutes plus tard.
 * - S'il meurt PENDANT une lecture, celle-ci échoue (500 de la route) et le suivant
 *   repart d'un fil neuf : la rejouer sur le fil principal y ferait la même panne.
 * - Depuis les sources TypeScript (développement, essais), tout se lit sur place.
 */
import { Worker } from 'node:worker_threads';
import type { StatsReaderName, StatsReaders } from './stats-readers.js';
import type { StatsReadReply, StatsReadRequest } from './stats-worker.js';

const READ_TIMEOUT_MS = 60_000;
const RESTART_AFTER_MS = 10 * 60_000;

type Result<N extends StatsReaderName> = ReturnType<StatsReaders[N]>;
type Args<N extends StatsReaderName> = Parameters<StatsReaders[N]>;

export interface StatsReader {
  read<N extends StatsReaderName>(name: N, ...args: Args<N>): Promise<Result<N>>;
  stop(): Promise<void>;
}

interface Pending {
  request: StatsReadRequest;
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

async function readInline(name: StatsReaderName, args: unknown[]): Promise<unknown> {
  const { STATS_READERS } = await import('./stats-readers.js');
  return (STATS_READERS[name] as (...a: unknown[]) => unknown)(...args);
}

/** `spawn` rend un fil neuf ; `null` : toujours lire sur place. */
export function createStatsReader(
  spawn: (() => Worker) | null,
  timeoutMs = READ_TIMEOUT_MS,
): StatsReader {
  let worker: Worker | null = null;
  let ready = false;
  let retryAt = 0;
  let nextId = 1;
  const pending = new Map<number, Pending>();

  function lost(from: Worker, cause: string, wanted = false): void {
    if (from !== worker) return;
    const wasReady = ready;
    worker = null;
    ready = false;
    if (!wasReady) retryAt = Date.now() + RESTART_AFTER_MS;
    if (!wanted) {
      console.error(
        `[stats] fil de lecture ${wasReady ? 'arrêté' : 'non démarré, lecture sur place'} : ${cause}`,
      );
    }
    const waiting = [...pending.values()];
    pending.clear();
    for (const p of waiting) {
      clearTimeout(p.timer);
      if (wasReady) p.reject(new Error(`stats reader stopped: ${cause}`));
      else readInline(p.request.name, p.request.args).then(p.resolve, p.reject);
    }
  }

  function start(create: () => Worker): Worker {
    const w = create();
    worker = w;
    ready = false;
    w.unref();
    w.on('message', (reply: StatsReadReply) => {
      if (w !== worker) return;
      if ('ready' in reply) {
        ready = true;
        return;
      }
      const p = pending.get(reply.id);
      if (!p) return;
      pending.delete(reply.id);
      clearTimeout(p.timer);
      if ('error' in reply) p.reject(new Error(reply.error));
      else p.resolve(reply.value);
    });
    w.on('error', (err) => lost(w, err instanceof Error ? err.message : String(err)));
    w.on('exit', (code) => lost(w, `exit ${code}`));
    return w;
  }

  function send(target: Worker, name: StatsReaderName, args: unknown[]): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const request: StatsReadRequest = { id: nextId++, name, args };
      // Une lecture qui n'en finit pas garderait le fil pour elle : on l'arrête, et
      // toutes les lectures en attente échouent avec elle.
      const timer = setTimeout(() => {
        lost(target, `${name} dépasse ${timeoutMs} ms`);
        void target.terminate();
      }, timeoutMs);
      pending.set(request.id, { request, resolve, reject, timer });
      target.postMessage(request);
    });
  }

  return {
    async read<N extends StatsReaderName>(name: N, ...args: Args<N>): Promise<Result<N>> {
      let target = worker;
      if (!target && spawn && Date.now() >= retryAt) {
        try {
          target = start(spawn);
        } catch (err) {
          retryAt = Date.now() + RESTART_AFTER_MS;
          console.error(
            '[stats] fil de lecture non démarré, lecture sur place :',
            err instanceof Error ? err.message : String(err),
          );
        }
      }
      return (target ? send(target, name, args) : readInline(name, args)) as Promise<Result<N>>;
    },
    async stop() {
      const w = worker;
      if (!w) return;
      ready = true;
      lost(w, 'arrêt demandé', true);
      await w.terminate();
    },
  };
}

const compiled = import.meta.url.endsWith('.js');

const shared = createStatsReader(
  compiled
    ? () =>
        new Worker(new URL('./stats-worker.js', import.meta.url), {
          resourceLimits: { maxOldGenerationSizeMb: 256 },
        })
    : null,
);

/** La lecture `name`, calculée hors du fil principal. */
export const readStats: StatsReader['read'] = shared.read;
