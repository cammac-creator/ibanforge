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
 * - S'il meurt PENDANT une lecture, celle-ci échoue (500 de la route) et la suivante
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

interface Waiting {
  name: StatsReaderName;
  args: unknown[];
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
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
  // Une lecture à la fois : le délai compte la lecture, pas son attente en file, et une
  // panne n'emporte que la lecture en cours.
  const queue: Waiting[] = [];
  let current: { id: number; read: Waiting; timer: NodeJS.Timeout } | null = null;

  function takeCurrent(): Waiting | null {
    if (!current) return null;
    clearTimeout(current.timer);
    const { read } = current;
    current = null;
    return read;
  }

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
    const read = takeCurrent();
    if (read) {
      if (wasReady) read.reject(new Error(`stats reader stopped: ${cause}`));
      else queue.unshift(read);
    }
    next();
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
      if (reply.id !== current?.id) return;
      const read = takeCurrent();
      if ('error' in reply) read?.reject(new Error(reply.error));
      else read?.resolve(reply.value);
      next();
    });
    w.on('error', (err) => lost(w, err instanceof Error ? err.message : String(err)));
    w.on('exit', (code) => lost(w, `exit ${code}`));
    return w;
  }

  /** Le fil en service, ou un neuf ; `null` quand il faut lire sur place. */
  function available(): Worker | null {
    if (worker || !spawn || Date.now() < retryAt) return worker;
    try {
      return start(spawn);
    } catch (err) {
      retryAt = Date.now() + RESTART_AFTER_MS;
      console.error(
        '[stats] fil de lecture non démarré, lecture sur place :',
        err instanceof Error ? err.message : String(err),
      );
      return null;
    }
  }

  function next(): void {
    while (!current && queue.length > 0) {
      const target = available();
      const read = queue.shift() as Waiting;
      if (!target) {
        readInline(read.name, read.args).then(read.resolve, read.reject);
        continue;
      }
      const id = nextId++;
      const timer = setTimeout(() => {
        lost(target, `${read.name} dépasse ${timeoutMs} ms`);
        void target.terminate();
      }, timeoutMs);
      current = { id, read, timer };
      target.postMessage({ id, name: read.name, args: read.args } satisfies StatsReadRequest);
    }
  }

  return {
    read<N extends StatsReaderName>(name: N, ...args: Args<N>): Promise<Result<N>> {
      return new Promise<unknown>((resolve, reject) => {
        queue.push({ name, args, resolve, reject });
        next();
      }) as Promise<Result<N>>;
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
