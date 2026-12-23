import type { Api, Cancel, Method, Request, Response } from '../worker/protocol.ts';
import EngineWorker from '../worker/worker.ts?worker&inline';

interface Pending {
  resolve(value: unknown): void;
  reject(error: Error): void;
  progress?: (value: number) => void;
}

export interface CallOptions {
  signal?: AbortSignal;
  progress?: (value: number) => void;
  /** What goes over to the worker instead of being copied. */
  transfer?: Transferable[];
}

/** Talks to the worker as if it were a set of async functions. */
export class Client {
  private readonly worker = new EngineWorker();
  private readonly pending = new Map<number, Pending>();
  private next = 1;
  private broken: Error | null = null;

  constructor() {
    this.worker.addEventListener('message', (event: MessageEvent<Response>) => this.receive(event.data));
    this.worker.addEventListener('error', (event) => {
      // The worker is gone, usually because the device ran out of memory.
      this.broken = new Error(event.message || 'The worker stopped');
      for (const p of this.pending.values()) p.reject(this.broken);
      this.pending.clear();
    });
  }

  call<M extends Method>(method: M, args: Parameters<Api[M]>, { signal, progress, transfer = [] }: CallOptions = {}): ReturnType<Api[M]> {
    const id = this.next++;
    const result = new Promise<unknown>((resolve, reject) => {
      if (this.broken) throw this.broken;
      signal?.throwIfAborted();
      this.pending.set(id, { resolve, reject, progress });
      const stop = (): void => {
        if (!this.pending.delete(id)) return;
        // The worker may need a moment to stop. Nobody has to wait for that.
        this.worker.postMessage({ cancel: id } satisfies Cancel);
        reject(signal!.reason as Error);
      };
      signal?.addEventListener('abort', stop, { once: true });
      this.worker.postMessage({ id, method, args } satisfies Request, transfer);
    });
    return result as ReturnType<Api[M]>;
  }

  private receive(response: Response): void {
    const pending = this.pending.get(response.id);
    if (!pending) return;
    if (response.type === 'progress') {
      pending.progress?.(response.value);
      return;
    }
    this.pending.delete(response.id);
    if (response.type === 'done') pending.resolve(response.value);
    else pending.reject(response.aborted ? new DOMException('Cancelled', 'AbortError') : new Error(response.message));
  }
}
