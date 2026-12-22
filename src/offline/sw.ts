/**
 * Keeps a copy of the app for use without a connection, and receives what other apps share with it.
 * This file must not import anything: not every browser can load modules in a service worker.
 */

/** The same name as in shared.ts. */
const SHARED_CACHE = 'dachshot-shared';

/** Filled in by the build. The version changes whenever one of the files does. */
declare const __VERSION__: string;
declare const __FILES__: string[];

const CACHE = `dachshot-${__VERSION__}`;

/** Only what is used here. The types for pages and for service workers do not mix. */
interface WorkerEvent extends Event {
  waitUntil(work: Promise<unknown>): void;
}
interface FetchEvent extends WorkerEvent {
  request: Request;
  respondWith(response: Promise<Response>): void;
}
const scope = self as unknown as { addEventListener(type: string, listener: (event: FetchEvent) => void): void };

scope.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(__FILES__.map((file) => new Request(file, { cache: 'reload' })))));
});

scope.addEventListener('activate', (event) => {
  const outdated = async (): Promise<void> => {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name.startsWith('dachshot-') && name !== CACHE && name !== SHARED_CACHE).map((name) => caches.delete(name)));
  };
  event.waitUntil(outdated());
});

scope.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (url.origin !== location.origin) return;
  if (request.method === 'POST' && url.pathname.endsWith('/share')) event.respondWith(receive(request));
  else if (request.method === 'GET') event.respondWith(answer(request));
});

async function answer(request: Request): Promise<Response> {
  const cache = await caches.open(CACHE);
  // Servers say `Vary: Origin`, and a page asks with another origin than this worker did. There is only one of each file.
  const known = await cache.match(request, { ignoreVary: true, ignoreSearch: request.mode === 'navigate' });
  if (known) return known;
  return (request.mode === 'navigate' && (await cache.match('./', { ignoreVary: true }))) || fetch(request);
}

/** Puts shared pictures where the page finds them, and opens the page. */
async function receive(request: Request): Promise<Response> {
  const form = await request.formData();
  const files = form.getAll('files').filter((entry) => entry instanceof File);
  await caches.delete(SHARED_CACHE);
  const cache = await caches.open(SHARED_CACHE);
  await Promise.all(files.map((file, k) => cache.put(`shared/${k}`, new Response(file, { headers: { 'Content-Type': file.type, 'X-Name': encodeURIComponent(file.name), 'X-Modified': String(file.lastModified) } }))));
  return Response.redirect('./?shared', 303);
}

export {};
