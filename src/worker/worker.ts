import { Engine, type Task } from './engine.ts';
import { browser } from './picture.ts';
import type { Cancel, Request, Response } from './protocol.ts';
import { watch } from './watch.ts';

/** The part of the worker's global scope that is used here. The types for pages and for workers do not mix. */
interface Scope {
  postMessage(message: Response): void;
  addEventListener(type: 'message', listener: (event: MessageEvent<Request | Cancel>) => void): void;
}

const scope = self as unknown as Scope;
const engine = new Engine(browser);
const waiting = new Map<number, AbortController>();
let last: Promise<void> = Promise.resolve();

scope.addEventListener('message', (event) => {
  const message = event.data;
  if ('cancel' in message) {
    waiting.get(message.cancel)?.abort();
    return;
  }
  const controller = new AbortController();
  waiting.set(message.id, controller);
  // One at a time: two tasks must not fight over the few pictures that are held in memory.
  last = last.then(() => run(message, controller.signal));
});

async function run({ id, method, args }: Request, signal: AbortSignal): Promise<void> {
  const reply = (response: Response): void => scope.postMessage(response);
  let reported = 0;
  const task: Task = {
    signal,
    progress: (value) => {
      if (value - reported < 0.01 && value < 1) return;
      reported = value;
      reply({ id, type: 'progress', value });
    },
  };
  try {
    signal.throwIfAborted();
    // Only a browser can look into other windows, so the engine knows nothing about that.
    const call = (method === 'watch' ? (_: Task, port: MessagePort, name: string) => watch(port, name) : engine[method]) as (task: Task, ...args: unknown[]) => unknown;
    reply({ id, type: 'done', value: await call.call(engine, task, ...args) });
  } catch (error) {
    reply({ id, type: 'failed', message: error instanceof Error ? error.message : String(error), aborted: signal.aborted });
  } finally {
    waiting.delete(id);
  }
}
