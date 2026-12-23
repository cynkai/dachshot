import type { Landmark } from '../core/layout.ts';
import type { ByImage } from '../core/plan.ts';
import type { Doc, Shot } from './model.ts';

/**
 * Keeps a copy of the pictures and of what was done with them on this device. Phones throw pages away
 * in the background, and anybody can hit reload by mistake. The copy is encrypted, and the key is in
 * the session storage, which only this tab can read and which goes when the tab does.
 */

/** Has to change whenever the next version could not read what this one has kept. */
const FORMAT = 1;
/** One cache for every tab. The service worker removes everything whose name begins with `dachshot-`. */
const PREFIX = 'kept-by-dachshot-';
/** Where the session storage says how to open the copy. */
const TICKET = 'dachshot-work';
/** A page that breaks down whenever it brings something back must not try that forever. */
const MOST_TRIES = 2;
const DAY = 86_400_000;

interface Ticket {
  name: string;
  key: string;
  /** How often it has been tried to bring this back without coming to an end. */
  tries: number;
}

interface Content {
  format: number;
  doc: Doc;
  /** The kind of every picture. */
  types: ByImage<string>;
  /** What is known about pictures of a page that was watched. */
  landmarks?: ByImage<Landmark>;
}

interface Box {
  name: string;
  cache: Cache;
  key: CryptoKey;
}

export interface Kept {
  doc: Doc;
  files: Pick<Shot, 'id' | 'blob' | 'landmark'>[];
}

export class Keeper {
  private box: Box | null = null;
  /** Pictures that are in the box already. */
  private readonly stored = new Set<number>();
  /** What has to be written next. Whatever came before does not matter any more. */
  private next: { doc: Doc | null; shots: ReadonlyMap<number, Shot> } | null = null;
  private running: Promise<void> | null = null;
  private works = 'caches' in window && 'subtle' in crypto && 'locks' in navigator;

  /** Whether this tab was working on something before the page was loaded again. */
  get hasWork(): boolean {
    return this.works && readTicket() !== null;
  }

  /** Whether everything would still be there if the page was loaded again now. Waits until all of it is written. */
  async isSafe(): Promise<boolean> {
    await this.running;
    return this.works;
  }

  /** Opens what was kept. The attempt counts as failed until `done` is called. */
  async load(): Promise<Kept | null> {
    const ticket = readTicket();
    if (!ticket) return null;
    // A tab that was duplicated starts with the ticket of the other one.
    if (!(await hold(ticket.name))) {
      writeTicket(null);
      return null;
    }
    this.box = await openBox(ticket);
    if (ticket.tries >= MOST_TRIES) throw new Error('This has failed too often');
    writeTicket({ ...ticket, tries: ticket.tries + 1 });
    const { format, doc, types, landmarks } = JSON.parse(new TextDecoder().decode(await take(this.box, 'doc'))) as Content;
    if (format !== FORMAT) throw new Error('This is from another version');
    const files: Kept['files'] = [];
    for (const id of doc.ids) {
      files.push({ id, blob: new Blob([await take(this.box, id)], { type: types[id] }), landmark: landmarks?.[id] });
      this.stored.add(id);
    }
    return { doc, files };
  }

  done(): void {
    const ticket = readTicket();
    if (ticket) writeTicket({ ...ticket, tries: 0 });
  }

  /** Keeps this instead of whatever was kept before, or nothing at all. */
  save(doc: Doc | null, shots: ReadonlyMap<number, Shot>): void {
    if (!this.works) return;
    this.next = { doc, shots };
    this.running ??= this.write();
  }

  private async write(): Promise<void> {
    try {
      for (let now = this.next; now; now = this.next) {
        this.next = null;
        if (now.doc) await this.put(now.doc, now.shots);
        else await this.drop();
      }
    } catch (error) {
      // Some private windows allow none of this, and a device can be full. But everything fails as well
      // when the page is just being left. In that case it will not be here any more to clear up.
      console.warn('Your work is not kept', error);
      this.works = false;
      setTimeout(() => void this.drop().catch(() => {}), 2000);
    } finally {
      this.running = null;
    }
  }

  /** At every moment, all pictures that the document in the box needs are in there, too. */
  private async put(doc: Doc, shots: ReadonlyMap<number, Shot>): Promise<void> {
    this.box ??= await makeBox();
    const types: ByImage<string> = {};
    const landmarks: ByImage<Landmark> = {};
    for (const id of doc.ids) {
      const { blob, landmark } = shots.get(id)!;
      types[id] = blob.type;
      if (landmark) landmarks[id] = landmark;
      if (this.stored.has(id)) continue;
      await give(this.box, id, await blob.arrayBuffer());
      this.stored.add(id);
      if (this.next) return;
    }
    await give(this.box, 'doc', new TextEncoder().encode(JSON.stringify({ format: FORMAT, doc, types, landmarks } satisfies Content)));
    for (const id of this.stored) {
      if (doc.ids.includes(id)) continue;
      await this.box.cache.delete(addressOf(id));
      this.stored.delete(id);
    }
  }

  /** Removes everything that this tab has kept. */
  async drop(): Promise<void> {
    const name = this.box?.name;
    this.box = null;
    this.stored.clear();
    writeTicket(null);
    if (name) await caches.delete(name);
  }

  /** Removes what closed tabs have left behind. A tab that is only asleep may still come back, so it gets a day. */
  async tidy(): Promise<void> {
    if (!this.works) return;
    const { held = [] } = await navigator.locks.query();
    for (const name of await caches.keys()) {
      if (!name.startsWith(PREFIX) || held.some((lock) => lock.name === name)) continue;
      const doc = await (await caches.open(name)).match(addressOf('doc'));
      if (Date.now() - Number(doc?.headers.get('X-Time') ?? 0) > DAY) await caches.delete(name);
    }
  }
}

/** Everything in a cache needs an address. The same one, whatever the language of the page is. */
const addressOf = (entry: number | 'doc'): string => `/${entry}`;

/** The first bytes of every entry are random, so that the same picture never looks the same. */
const SALT = 12;

async function give({ cache, key }: Box, entry: number | 'doc', data: BufferSource): Promise<void> {
  const iv = crypto.getRandomValues(new Uint8Array(SALT));
  const secret = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, data);
  await cache.put(addressOf(entry), new Response(new Blob([iv, secret]), { headers: { 'X-Time': String(Date.now()) } }));
}

async function take({ cache, key }: Box, entry: number | 'doc'): Promise<ArrayBuffer> {
  const response = await cache.match(addressOf(entry));
  if (!response) throw new Error(`Nothing is left of ${entry}`);
  const all = await response.arrayBuffer();
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(all, 0, SALT) }, key, new Uint8Array(all, SALT));
}

async function makeBox(): Promise<Box> {
  const [id, key] = [16, 32].map((length) => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(length)))));
  const ticket: Ticket = { name: `${PREFIX}${id}`, key, tries: 0 };
  await hold(ticket.name);
  const box = await openBox(ticket);
  writeTicket(ticket);
  return box;
}

async function openBox({ name, key }: Ticket): Promise<Box> {
  const raw = Uint8Array.from(atob(key), (letter) => letter.charCodeAt(0));
  return { name, key: await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']), cache: await caches.open(name) };
}

/** Shows other tabs that this one is alive. A page that is being loaded again may need a moment to let go. */
function hold(name: string): Promise<boolean> {
  return new Promise((resolve) => {
    const forever = (): Promise<void> => {
      resolve(true);
      return new Promise(() => {});
    };
    navigator.locks.request(name, { signal: AbortSignal.timeout(3000) }, forever).catch(() => resolve(false));
  });
}

function readTicket(): Ticket | null {
  try {
    return JSON.parse(sessionStorage.getItem(TICKET) ?? 'null') as Ticket | null;
  } catch {
    return null;
  }
}

/** Throws where the browser does not let the page remember anything. */
function writeTicket(ticket: Ticket | null): void {
  if (ticket) sessionStorage.setItem(TICKET, JSON.stringify(ticket));
  else sessionStorage.removeItem(TICKET);
}
