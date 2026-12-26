import { existsSync } from 'node:fs';
import { basename } from 'node:path';
import { addressOf, number, outputOf, pageOptions, save, type Values } from './arguments.ts';
import { type Change, compareTwo, type Comparison, type Place } from './compare.ts';
import { Progress } from './dog.ts';
import { doubtsOf, isAll, isRefused } from './doubts.ts';
import { lookOf } from './look.ts';
import { capturePage, type PageOptions } from './page.ts';
import { type LongImage, pixelsOf } from './stitch.ts';

/** One of the two that are compared. */
interface One {
  /** What somebody has called it. */
  name: string;
  /** The address, or `null` if it is a picture already. */
  address: string | null;
  picture: Awaited<ReturnType<typeof pixelsOf>> | LongImage | null;
}

/** Compares two pages or pictures of them, and says what is different. `isSame` is only true if nothing has changed for certain. */
export async function diff(given: string[], values: Values): Promise<{ text: string; isSame: boolean }> {
  if (given.length !== 2) throw new Error('A diff needs two pages, or pictures of them: dachshot diff before.png http://localhost:3000');
  const both = given.map((name): One => {
    const address = addressOf(name);
    if (!address && !existsSync(name)) throw new Error(`There is no ${name}${/^[\w-]+(\.[\w-]+)+(\/|$)/.test(name) ? `. If that is a web page: https://${name}` : ''}`);
    return { name, address, picture: null };
  });
  const output = outputOf(values, 'changes');
  const progress = new Progress(process.stderr, !values.json);
  try {
    for (const one of both) if (!one.address) one.picture = await pixelsOf(one.name, one.name);
    const options = windowFor(both, values);
    const pages = both.filter(({ address }) => address);
    if (pages.length > 0) progress.say(pages.length > 1 ? 'Opening both pages' : `Opening ${pages[0].address}`);
    await photograph(pages, options, progress);
    progress.say('Comparing');
    const [before, after] = both.map(({ picture }) => picture!);
    const scale = number(values, 'scale');
    let found = await compareTwo(before, after, scale);
    // What is different may only be a clock, or the next picture in a row.
    const last = pages.at(-1);
    if (found.changes.length > 0 && last) {
      progress.say('Looking once more');
      const again: One = { ...last, picture: null };
      await photograph([again], options, progress);
      found = await compareTwo(before, after, scale, { picture: again.picture!, isBefore: last === both[0] });
    }
    progress.reach(0.95);
    let saved: Saved | null = null;
    if (found.changes.length > 0) {
      progress.say('Saving');
      const { width, height } = await found.picture();
      saved = { files: await save(await found.picture(), values, output), width, height };
    }
    progress.reach(1);
    const photos = pages.map(({ picture }) => picture as LongImage);
    const isSame = !saved && photos.every((photo) => isAll(photo) && !photo.goesOn);
    return { isSame, text: values.json ? JSON.stringify(report(saved, found, photos), null, 2) : describe(saved, found, photos).join('\n') };
  } finally {
    progress.end();
  }
}

/** If one of the two is a picture already, the other one is opened in a window like the one that it was taken in. */
function windowFor(both: One[], values: Values): PageOptions {
  const options = pageOptions(values);
  const hosts = new Set(both.flatMap(({ address }) => (address ? [new URL(address).hostname] : [])));
  if (hosts.size > 1 && Object.keys(options.cookies!).length > 0) throw new Error('A cookie is for one site only, and these are two. Photograph the one that needs it first: dachshot https://… --cookie … -o before.png');
  const picture = both.find(({ address }) => !address)?.picture;
  if (!picture || !('data' in picture)) return options;
  const look = lookOf(picture.note);
  const scale = options.scale ?? look?.scale ?? (options.phone ? 3 : 1);
  return { ...options, scale, width: options.width ?? look?.width ?? Math.round(picture.width / scale), height: options.height ?? look?.height, phone: options.phone ?? look?.phone, dark: options.dark ?? look?.dark };
}

/** Photographs all of them at the same time. If one of them fails, the others are not needed any more. */
async function photograph(pages: One[], options: PageOptions, progress: Progress): Promise<void> {
  const stop = new AbortController();
  const shares = pages.map(() => 0);
  const counts = pages.map(() => 0);
  const failed: unknown[] = [];
  await Promise.all(pages.map(async (page, k) => {
    try {
      page.picture = await capturePage(page.address!, {
        ...options,
        signal: stop.signal,
        onProgress: (share) => {
          shares[k] = share;
          progress.reach((shares.reduce((sum, one) => sum + one, 0) / pages.length) * 0.6);
        },
        onScreenshot: (count) => {
          counts[k] = count;
          progress.say(`Screenshot ${counts.join(' and ')}`);
        },
      });
    } catch (error) {
      failed.push(error);
      stop.abort();
    }
  }));
  if (failed.length > 0) throw failed[0];
}

/** The picture that shows what has changed. If nothing has, there is none. */
interface Saved {
  files: string[];
  width: number;
  height: number;
}

function report(saved: Saved | null, { changes, slight, unsteady }: Comparison, photos: LongImage[]): object {
  const refused = photos.find(isRefused);
  return {
    files: [],
    ...saved,
    changed: changes.length > 0,
    certain: photos.every(isAll),
    ...(refused && { status: refused.status }),
    ...(photos.some(({ goesOn }) => goesOn) && { goesOn: true }),
    changes,
    ...(slight > 0 && { slight }),
    ...(unsteady.length > 0 && { unsteady }),
  };
}

/** More places than this are not listed one by one if nobody can do anything about them. */
const FEW = 5;

function describe(saved: Saved | null, { changes, slight, unsteady }: Comparison, photos: LongImage[]): string[] {
  const lines: string[] = [];
  const places = (n: number): string => (n === 1 ? '1 place is' : `${count(n)} places are`);
  if (saved) {
    const { files, width, height } = saved;
    const where = files.length > 1 ? `${files[0]} to ${basename(files.at(-1)!)}` : files[0];
    lines.push(`${where}  ${count(width)} x ${count(height)}, ${changes.length === 1 ? '1 change' : `${count(changes.length)} changes`}. Everything else is the same`);
    const wide = String(changes.length).length;
    for (const [k, change] of changes.entries()) lines.push(`  ${String(k + 1).padStart(wide)}  ${change.kind.padEnd(7)}  ${placeOf(change)}`);
  } else lines.push(slight > 0 ? 'Nothing has changed that anybody could see' : 'Nothing has changed');
  if (slight > 0) lines.push(`${places(slight)} drawn a part of a pixel further, or in almost the same color`);
  if (unsteady.length > 0) {
    const more = unsteady.length - FEW;
    lines.push(`Left out, because it changes by itself: ${unsteady.slice(0, FEW).map(sizeOf).join(' / ')}${more > 0 ? `, and ${count(more)} more` : ''}`);
  }
  for (const photo of photos) for (const doubt of doubtsOf(photo)) if (!lines.includes(doubt)) lines.push(doubt);
  if (photos.some(({ isCertain }) => !isCertain)) lines.push('A page could not be joined for certain, so a part of it may be missing');
  if (photos.some(({ goesOn }) => goesOn)) lines.push('A page may go on. With --most <n>, more screenshots are taken');
  return lines;
}

const count = (n: number): string => n.toLocaleString('en');
const sizeOf = ({ x, y, width, height }: Place): string => `${count(width)} x ${count(height)} at ${count(x)}, ${count(y)}`;

/** Where it is on the second picture, and where it was on the first one if that is somewhere else. */
function placeOf({ before, after }: Change): string {
  if (!before || !after) return sizeOf((after ?? before)!);
  const isAlike = before.width === after.width && before.height === after.height && before.x === after.x && before.y === after.y;
  return isAlike ? sizeOf(after) : `${sizeOf(after)}, before ${sizeOf(before)}`;
}
