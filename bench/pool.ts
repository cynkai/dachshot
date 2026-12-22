import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';

/** Runs `file` once per job across several threads. Each worker answers every message with one result. */
export async function runPool<J, R>(file: string, jobs: J[], threads = Math.max(1, Math.min(7, availableParallelism() - 2))): Promise<R[]> {
  const results: R[] = new Array(jobs.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(threads, jobs.length) }, async () => {
      const worker = new Worker(file);
      try {
        while (next < jobs.length) {
          const index = next++;
          results[index] = await new Promise<R>((resolve, reject) => {
            worker.removeAllListeners();
            worker.once('message', resolve);
            worker.once('error', reject);
            worker.postMessage(jobs[index]);
          });
        }
      } finally {
        await worker.terminate();
      }
    }),
  );
  return results;
}
