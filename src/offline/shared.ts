/** Where the service worker leaves the files that another app shared. */
export const SHARED_CACHE = 'dachshot-shared';

/** Takes over files that were shared with the app, if there are any. */
export async function takeShared(): Promise<File[]> {
  if (!new URLSearchParams(location.search).has('shared') || !('caches' in window)) return [];
  history.replaceState(null, '', './');
  const cache = await caches.open(SHARED_CACHE);
  const files: File[] = [];
  for (const request of await cache.keys()) {
    const response = (await cache.match(request))!;
    const { headers } = response;
    const blob = await response.blob();
    files.push(new File([blob], decodeURIComponent(headers.get('X-Name') ?? ''), { type: headers.get('Content-Type') ?? '', lastModified: Number(headers.get('X-Modified')) }));
  }
  await caches.delete(SHARED_CACHE);
  return files;
}
