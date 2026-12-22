import { Aligner, grade } from './layout.ts';
import { type Bars, fixedMasks, measureBars } from './signature.ts';
import type { Strip } from './types.ts';

/** The time between two frames is halved until they overlap, but not below this. */
const SHORTEST = 0.034;
/** Longest way to the next picture, in screens: when the page rests there, and when it is still moving. */
const RESTING_STEP = 0.78;
const MOVING_STEP = 0.6;
/** Screens that are kept to find out where the bars are. */
const SAMPLES = 10;
/** Seconds between two frames, and where to look for a picture whose time is wrong: mostly it is the next frame but one. */
const FRAME = 1 / 60;
const FRAMES_OFF = [0, 1, 2, 3, 4, 6, 9, 13, 19, 28, 40];
/** Part of the screen by which a picture may be off at most, and by how much it may be off without looking for a better one. */
const TOLERANCE = 0.05;
const NEAR = 0.01;
/** Rows by which it may be off where the page begins or ends, and stood still. */
const EXACT = 2;
/** Part of the screen by which two pictures may be apart so that one can tell which of them is further down. */
const REACH = 0.4;
/** Seconds that a page has to stay after a jump, so that it counts as something that was looked at. */
const REST = 0.25;
/** The clock at the top and the line at the bottom of a phone are the same in every app. So these parts of the height say nothing. */
const STATUS = 0.07;
const GESTURE = 0.035;

/** The screen at one second of the recording. A small copy of it is enough. */
export interface Frame {
  time: number;
  strip: Strip;
}

interface Look {
  time: number;
  /** Row of the page at the top of the screen, counted from where the scene began. */
  y: number;
  /** For every row of the screen, whether there is anything on it. */
  marked: Uint8Array;
  /** Mean brightness of every row, by which the screen is recognised. */
  light: Uint8Array;
}

/** A stretch of the recording in which the page can be followed without a break. */
interface Scene {
  looks: Look[];
  last: Strip;
  samples: { y: number; strip: Strip }[];
  /** Direction of the latest movement: 1 when the page was scrolled down, -1 when up. */
  heading: number;
}

export interface Moments {
  /** Seconds, sorted from the top of the page to the bottom. */
  times: number[];
  /** Scenes of some length that were left out, because nothing was scrolled in them. */
  still: number;
}

/**
 * Chooses the moments of a screen recording that show the whole page in as few pictures as sensible.
 * `frames` runs through the recording a few times per second. Where the page moves too fast for
 * that, `look` is asked for the screen at a time in between. In the end, `take` is asked for the
 * picture of every chosen moment, together with the share that is done. It returns the screen that it
 * got, because browsers can be wrong about the time of a picture that they showed while playing fast.
 * With `strict`, this gives up when the first or the last picture is not exactly what was seen there.
 */
export async function chooseMoments(
  frames: AsyncIterable<Frame>,
  look: (time: number) => Promise<Strip>,
  take: (time: number, share: number) => Promise<Strip> = look,
  strict = false,
): Promise<Moments> {
  const scenes: Scene[] = [];
  let scene: Scene | undefined;

  const follow = async ({ time, strip }: Frame): Promise<void> => {
    if (!scene) {
      scene = begin(time, strip);
      scenes.push(scene);
      return;
    }
    const before = scene.looks[scene.looks.length - 1];
    if (time <= before.time) return;
    const close = time - before.time <= SHORTEST;
    const moved = movement(scene.last, strip, close);
    if (moved !== null) {
      extend(scene, time, before.y + moved, strip);
      return;
    }
    // A scene of a single look is most likely a transition between apps. There is nothing to follow.
    if (!close && (scene.looks.length > 1 || scenes.length === 1)) {
      const middle = (before.time + time) / 2;
      await follow({ time: middle, strip: await look(middle) });
      await follow({ time, strip });
      return;
    }
    const next = begin(time, strip);
    // Whoever scrolls up and loses the thread comes out further up.
    scenes.splice(scenes.indexOf(scene) + (scene.heading < 0 ? 0 : 1), 0, next);
    next.heading = scene.heading;
    scene = next;
  };
  for await (const frame of frames) await follow(frame);

  const measured = scenes.map(({ samples }) => {
    const strips = samples.map((s) => s.strip);
    return strips.length > 1 ? measureBars(strips, fixedMasks(strips)) : null;
  });
  const used: { looks: Look[]; bars: Bars }[] = [];
  let still = 0;
  for (const [k, one] of scenes.entries()) {
    const rest = one.looks[one.looks.length - 1].time - one.looks[0].time;
    let bars = measured[k];
    // A page can also jump, for example to the latest message. Then nothing has to be scrolled any more.
    if (!bars && (rest >= REST || one === scene)) bars = measured.find((other, n) => other && isSameApp(one.last, scenes[n].last, other)) ?? null;
    if (bars) used.push({ looks: one.looks, bars });
    else if (rest >= 1) still++;
  }

  const times: number[] = [];
  for (const [k, { looks, bars }] of used.entries()) {
    const chosen = choose(looks, bars);
    for (const [n, { look: one, rest }] of chosen.entries()) {
      const share = (k + (n + 1) / chosen.length) / used.length;
      const isEnd = n === 0 || n === chosen.length - 1;
      const most = strict && isEnd && rest > 0 ? EXACT : one.light.length * TOLERANCE;
      times.push(await find(one, bars, isEnd, most, look, (time) => take(time, share)));
    }
  }
  return { times, still };
}

/** Whether a screen has the same title and the same buttons around its content as another one, whose bars are known. */
function isSameApp(a: Strip, b: Strip, bars: Bars): boolean {
  if (a.rows !== b.rows || a.cols !== b.cols) return false;
  const { cols, rows } = a;
  let detail = 0;
  let changed = 0;
  for (const [from, to] of [[Math.ceil(rows * STATUS), bars.top], [rows - bars.bottom, Math.floor(rows * (1 - GESTURE))]]) {
    for (let i = from * cols; i < to * cols - 1; i++) {
      if (Math.abs(b.data[i + 1] - b.data[i]) <= 24) continue;
      detail++;
      if (Math.abs(a.data[i] - b.data[i]) > 24) changed++;
    }
  }
  return detail > cols / 4 && changed < detail * 0.1;
}

/**
 * Takes the picture of a chosen look, if need be some frames later or earlier. Between two others a
 * few rows do not matter. At both ends of the page nothing else shows what is missing. It must not be
 * off by more than `most` rows.
 */
async function find(wanted: Look, bars: Bars, isEnd: boolean, most: number, look: (time: number) => Promise<Strip>, take: (time: number) => Promise<Strip>): Promise<number> {
  const enough = isEnd ? 0 : wanted.light.length * NEAR;
  const timeOf = (frame: number): number => Math.max(0, wanted.time + FRAME * frame);
  const offIn = (strip: Strip): number | null => rowsBetween(wanted.light, rowLight(strip), bars);
  /** Rows by which the page is further down than wanted, for every frame that was looked at. */
  const seen = new Map<number, number>();
  const probe = async (frame: number): Promise<boolean> => {
    let off = offIn(await look(timeOf(frame)));
    // In the end, the picture itself counts.
    if (off !== null && Math.abs(off) <= enough) off = offIn(await take(timeOf(frame)));
    if (off === null) return false;
    seen.set(frame, off);
    return Math.abs(off) <= enough;
  };
  for (const step of FRAMES_OFF) {
    for (const side of step === 0 ? [0] : [1, -1]) {
      let far = step * side;
      if (await probe(far)) return timeOf(far);
      // Has the page passed the place since the last frame on this side? Then it is somewhere in between.
      let near = side * FRAMES_OFF[FRAMES_OFF.indexOf(step) - 1];
      while (Math.abs(far - near) > 1 && (seen.get(near) ?? 0) * (seen.get(far) ?? 0) < 0) {
        const middle = Math.round((near + far) / 2);
        if (await probe(middle)) return timeOf(middle);
        if ((seen.get(middle) ?? 0) * seen.get(far)! < 0) near = middle;
        else far = middle;
      }
    }
  }
  // The page may have passed that place between two frames. Then the closest one has to do.
  const [closest] = [...seen].sort(([, a], [, b]) => Math.abs(a) - Math.abs(b));
  const off = closest ? offIn(await take(timeOf(closest[0]))) : null;
  if (off === null || Math.abs(off) > most) throw new Error('The recording did not show the same picture again');
  return timeOf(closest[0]);
}

function begin(time: number, strip: Strip): Scene {
  return { looks: [lookAt(time, 0, strip)], last: strip, samples: [{ y: 0, strip }], heading: 1 };
}

function lookAt(time: number, y: number, strip: Strip): Look {
  return { time, y, marked: markedRows(strip), light: rowLight(strip) };
}

function extend(scene: Scene, time: number, y: number, strip: Strip): void {
  const { looks, samples } = scene;
  const moved = y - looks[looks.length - 1].y;
  if (moved !== 0) scene.heading = Math.sign(moved);
  looks.push(lookAt(time, y, strip));
  scene.last = strip;
  const nearest = Math.min(...samples.map((s) => Math.abs(s.y - y)));
  if (samples.length < SAMPLES && nearest > strip.rows * 0.04) samples.push({ y, strip });
}

/** Rows by which the page moved between two looks, or `null` when that cannot be told. */
function movement(a: Strip, b: Strip, settle: boolean): number | null {
  if (a.rows !== b.rows || a.cols !== b.cols) return null;
  if (isSame(a, b)) return 0;
  const aligner = new Aligner([a, b]);
  const result = aligner.match(0, 1);
  // There is no time to come to another picture that looks the same.
  const confidence = grade({ ...result, isPicture: false }, aligner.images[0], aligner.images[1], true);
  // Looking again in between gives a better answer than a weak match, as long as there is something in between.
  return confidence === 'exact' || (confidence === 'check' && settle) ? result.best!.offset : null;
}

/** True when the page did not move. A blinking cursor or a new clock time may still differ. */
function isSame(a: Strip, b: Strip): boolean {
  const { cols } = a;
  let detail = 0;
  let changed = 0;
  for (let i = 0; i < a.data.length - 1; i++) {
    if ((i + 1) % cols === 0) continue;
    const step = a.data[i + 1] - a.data[i];
    if (step <= 24 && step >= -24) continue;
    detail++;
    const d = a.data[i] - b.data[i];
    if (d > 24 || d < -24) changed++;
  }
  if (detail > cols / 4) return changed < detail * 0.08;
  // Hardly anything on the screen: compare all of it.
  let differs = 0;
  for (let i = 0; i < a.data.length; i++) if (Math.abs(a.data[i] - b.data[i]) > 24) differs++;
  return differs < a.data.length * 0.001;
}

function rowLight({ cols, rows, data }: Strip): Uint8Array {
  const light = new Uint8Array(rows);
  for (let y = 0; y < rows; y++) {
    let sum = 0;
    for (let i = y * cols, stop = i + cols; i < stop; i++) sum += data[i];
    light[y] = sum / cols;
  }
  return light;
}

/** By how many rows screen `b` is further down the page than screen `a`, or `null` when they do not show the same part of it. */
function rowsBetween(a: Uint8Array, b: Uint8Array, bars: Bars): number | null {
  const [top, end] = [bars.top, a.length - bars.bottom];
  const reach = Math.round((end - top) * REACH);
  let least = Infinity;
  let moved = 0;
  for (let rows = 0; rows <= reach && least > 0; rows++) {
    for (const by of [rows, -rows]) {
      let apart = 0;
      const [from, to] = [Math.max(top, top + by), Math.min(end, end + by)];
      for (let y = from; y < to; y++) apart += Math.abs(a[y] - b[y - by]);
      if (apart / (to - from) < least) [least, moved] = [apart / (to - from), by];
    }
  }
  // As a measure: what a movement by three rows would do to this screen.
  let threeRows = 0;
  for (let y = top; y < end - 3; y++) threeRows += Math.abs(a[y] - a[y + 3]);
  return least <= (threeRows / (end - top)) * 0.6 + 0.5 ? moved : null;
}

function markedRows({ cols, rows, data }: Strip): Uint8Array {
  const marked = new Uint8Array(rows);
  const margin = Math.round(cols * 0.04);
  for (let y = 0; y < rows; y++) {
    let steps = 0;
    for (let i = y * cols + margin, stop = (y + 1) * cols - margin - 1; i < stop; i++) {
      const d = data[i + 1] - data[i];
      if (d > 24 || d < -24) steps++;
    }
    if (steps > 1) marked[y] = 1;
  }
  return marked;
}

/** Picks the looks that cover everything the scene showed, preferring those at which the page stood still, and says for how long it did. */
function choose(looks: Look[], bars: Bars): { look: Look; rest: number }[] {
  const rows = looks[0].marked.length;
  const height = rows - bars.top - bars.bottom;
  const rests = restsOf(looks);
  const views = looks.map((look, k) => {
    // Pulled beyond its end, a page shows an empty area. That is not worth a picture.
    const first = look.marked.indexOf(1, bars.top);
    const last = look.marked.lastIndexOf(1, rows - bars.bottom - 1);
    return {
      look,
      y: look.y,
      top: look.y + (first < 0 ? rows : first),
      end: look.y + (last < 0 ? 0 : last),
      rest: rests[k],
    };
  });
  type View = (typeof views)[number];
  const pick = (list: View[], order: (a: View, b: View) => number): View => list.reduce((a, b) => (order(a, b) < 0 ? b : a));
  // At both ends, the page is where it belongs when it stays there. It can be pulled further, but not for long.
  const steadiest = (list: View[]): View => pick(list, (a, b) => a.rest - b.rest || a.look.time - b.look.time);
  // In between, a page at rest is sharper, because video needs a moment to catch up after a movement.
  const farthest = (list: View[]): View => pick(list, (a, b) => Number(a.rest > 0) - Number(b.rest > 0) || a.y - b.y || a.look.time - b.look.time);

  const start = Math.min(...views.map((v) => v.top));
  const end = Math.max(...views.map((v) => v.end));
  let current = steadiest(views.filter((v) => v.top <= start + 2));
  const chosen = [current];
  while (current.end < end - 2) {
    const below = views.filter((v) => v.y > current.y + 1);
    if (below.length === 0) break;
    const near = below.filter((v) => v.y <= current.y + height * (v.rest > 0 ? RESTING_STEP : MOVING_STEP));
    // When nothing is that near, the next look has to do, or one a few rows further down where the page came to rest.
    const next = Math.min(...below.map((v) => v.y));
    const possible = near.length > 0 ? near : below.filter((v) => v.y <= next + height * TOLERANCE);
    const finishing = possible.filter((v) => v.end >= end - 2);
    // Not too small a step just because the page happened to rest there.
    const far = possible.filter((v) => v.y >= current.y + height * 0.25);
    current = finishing.length > 0 ? steadiest(finishing) : farthest(far.length > 0 ? far : possible);
    chosen.push(current);
  }
  return chosen;
}

/** For every look, how many seconds the page stood still around it. */
function restsOf(looks: Look[]): number[] {
  const rests: number[] = [];
  for (let k = 0; k < looks.length; ) {
    let end = k;
    while (end + 1 < looks.length && Math.abs(looks[end + 1].y - looks[end].y) <= 1) end++;
    const rest = looks[end].time - looks[k].time;
    // The first picture of a rest may still be blurred by the movement.
    for (let i = k; i <= end; i++) rests.push(i > k ? rest : 0);
    k = end + 1;
  }
  return rests;
}
