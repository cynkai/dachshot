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
 * that, `look` is asked for the screen at a time in between.
 */
export async function chooseMoments(frames: AsyncIterable<Frame>, look: (time: number) => Promise<Strip>): Promise<Moments> {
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

  const times: number[] = [];
  let still = 0;
  for (const { looks, samples } of scenes) {
    if (samples.length > 1) {
      const strips = samples.map((s) => s.strip);
      times.push(...choose(looks, measureBars(strips, fixedMasks(strips))));
    } else if (looks[looks.length - 1].time - looks[0].time >= 1) still++;
  }
  return { times, still };
}

function begin(time: number, strip: Strip): Scene {
  return { looks: [{ time, y: 0, marked: markedRows(strip) }], last: strip, samples: [{ y: 0, strip }], heading: 1 };
}

function extend(scene: Scene, time: number, y: number, strip: Strip): void {
  const { looks, samples } = scene;
  const moved = y - looks[looks.length - 1].y;
  if (moved !== 0) scene.heading = Math.sign(moved);
  looks.push({ time, y, marked: markedRows(strip) });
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
  const confidence = grade(result, aligner.images[0], aligner.images[1], true);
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

/** Picks the looks that cover everything the scene showed, preferring those at which the page stood still. */
function choose(looks: Look[], bars: Bars): number[] {
  const rows = looks[0].marked.length;
  const height = rows - bars.top - bars.bottom;
  const views = looks.map((look, k) => {
    // Pulled beyond its end, a page shows an empty area. That is not worth a picture.
    const first = look.marked.indexOf(1, bars.top);
    const last = look.marked.lastIndexOf(1, rows - bars.bottom - 1);
    const rests = (other: Look | undefined): boolean => other === undefined || Math.abs(other.y - look.y) <= 1;
    return {
      time: look.time,
      y: look.y,
      top: look.y + (first < 0 ? rows : first),
      end: look.y + (last < 0 ? 0 : last),
      // A page at rest is sharper, because video needs a moment to catch up after a movement.
      rests: rests(looks[k - 1]) && rests(looks[k + 1]),
    };
  });
  type View = (typeof views)[number];
  const best = (list: View[]): View => list.reduce((a, b) => (Number(b.rests) - Number(a.rests) || b.y - a.y || b.time - a.time) > 0 ? b : a);

  const start = Math.min(...views.map((v) => v.top));
  const end = Math.max(...views.map((v) => v.end));
  let current = best(views.filter((v) => v.top <= start + 2));
  const times = [current.time];
  while (current.end < end - 2) {
    const below = views.filter((v) => v.y > current.y + 1);
    if (below.length === 0) break;
    const near = below.filter((v) => v.y <= current.y + height * (v.rests ? RESTING_STEP : MOVING_STEP));
    const finishing = near.filter((v) => v.end >= end - 2);
    // Not too small a step just because the page happened to rest there.
    const far = near.filter((v) => v.y >= current.y + height * 0.25);
    current = finishing.length > 0 ? best(finishing) : near.length > 0 ? best(far.length > 0 ? far : near) : below.reduce((a, b) => (b.y < a.y ? b : a));
    times.push(current.time);
  }
  return times;
}
