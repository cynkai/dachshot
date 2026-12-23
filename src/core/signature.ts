import { fftOfSize, nextPowerOfTwo } from './fft.ts';
import type { Strip } from './types.ts';

/** Vertical distance over which brightness is compared, in rows. */
export const REACH = 3;
/** Luminance steps smaller than this are treated as blank. */
export const EDGE = 12;
const STEP = 8;
const STEP_CAP = 48;
const BINS = 24;
/** Share of the screen looked at when two screenshots may only just overlap. */
const END_SHARE = 0.35;
const KEY_SEGMENTS = 5;
/** Finer vertical detail than this many cycles per row is lost when a messenger resizes an image. */
const DETAIL_LIMIT = 0.18;

/** Whitened spectra of the row signature for one window of rows. */
export interface Spectrum {
  start: number;
  rows: number;
  size: number;
  re: Float32Array[];
  im: Float32Array[];
  /** Prefix sums of signature energy, `rows + 1` entries, scaled so an average row counts as 1. */
  energy: Float64Array;
}

/** Everything the aligner needs to know about one screenshot. */
export interface Prepared {
  strip: Strip;
  /** 1 where the pixel stays put while the rest of the screen scrolls. */
  fixed: Uint8Array;
  /** 1 where comparing with the row `REACH` further down would touch something fixed. */
  ignored: Uint8Array;
  full: Spectrum;
  head: Spectrum;
  tail: Spectrum;
  /** Hashes of detailed row segments in ascending order, with the row each one came from. */
  keys: Uint32Array;
  keyRows: Uint32Array;
  /** Shifts at which this screenshot looks most like itself, in rows. */
  periods: number[];
  /** Agreement that it reaches with a copy of itself shifted by one of those, 0..1. */
  repetition: number;
  /** Ends of the screen at which it lacks the bar of the others, so it has one that nobody else shows. */
  odd: { top: boolean; bottom: boolean };
}

/**
 * Finds what does not scroll: status bar, title, input box, wallpaper, floating buttons.
 * A pixel counts as fixed when most screenshots show the same edge in the same place.
 */
export function fixedMasks(strips: Strip[], content?: Range, turned = false): Uint8Array[] {
  const masks = strips.map((s) => new Uint8Array(s.data.length));
  const groups = new Map<number, number[]>();
  strips.forEach((s, i) => {
    const list = groups.get(s.rows);
    // The same screen twice has everything in the same place, which says nothing about what scrolls.
    const twin = list?.find((other) => isSameScreen(strips[other], s, turned));
    if (twin !== undefined) masks[i] = masks[twin];
    else if (list) list.push(i);
    else groups.set(s.rows, [i]);
  });
  for (const members of groups.values()) {
    if (members.length < 2) continue;
    const most = members.length <= 3 ? members.length : Math.ceil(Math.min(members.length, SAMPLE) * 0.6);
    markFixed(strips, members, most, masks);
    // Message bubbles cover much of a wallpaper, so few screenshots show any one spot of it.
    if (members.length >= 3 && hasWallpaper(strips, members, masks, content)) markFixed(strips, members, 2, masks);
  }
  return masks;
}

/** True when nothing differs but the clock, and perhaps something as small as a blinking cursor. */
export function isSameScreen(a: Strip, b: Strip, turned = false): boolean {
  const { cols, rows } = a;
  const [first, x1] = comparedColumns(cols);
  // The clock at the top may go on.
  const [x0, y0] = turned ? [Math.max(first, Math.floor(cols * 0.07)), 0] : [first, Math.floor(rows * 0.07)];
  let [left, right, top] = [cols, 0, rows];
  for (let y = y0; y < rows; y++) {
    for (let x = x0, i = y * cols + x0; x < x1; x++, i++) {
      const d = a.data[i] - b.data[i];
      if (d <= 40 && d >= -40) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      if (right - left > cols * 0.2 || y - top > rows * 0.05) return false;
    }
  }
  return true;
}

/** So many screenshots are enough to find out what stays in its place. */
export const SAMPLE = 12;

/** Marks edges that at least `need` of the sampled screenshots share with a reference screenshot. */
function markFixed(strips: Strip[], members: number[], need: number, masks: Uint8Array[]): void {
  const sample = spread(members, SAMPLE);
  const { cols, rows } = strips[members[0]];
  const refs = need === sample.length ? [sample[0]] : spread(sample, 3);
  for (const r of refs) {
    const ref = strips[r].data;
    const layer = new Uint8Array(cols * rows);
    for (let y = 0; y < rows - 1; y++) {
      for (let x = 0; x < cols - 1; x++) {
        const i = y * cols + x;
        const gx = ref[i + 1] - ref[i];
        const gy = ref[i + cols] - ref[i];
        if (gx <= EDGE && gx >= -EDGE && gy <= EDGE && gy >= -EDGE) continue;
        let votes = 0;
        for (const s of sample) if (sameEdge(strips[s].data, i, cols, gx, gy)) votes++;
        if (votes >= need) layer[i] = 1;
      }
    }
    for (const m of members) {
      const data = strips[m].data;
      const mask = masks[m];
      for (let i = 0; i < layer.length - cols; i++) {
        if (layer[i] && sameEdge(data, i, cols, ref[i + 1] - ref[i], ref[i + cols] - ref[i])) mask[i] = 1;
      }
    }
  }
}

/**
 * True when fixed detail also shows up all over the middle of the screen, where content scrolls. Lines
 * that run along with the content do not count: they look fixed however far one scrolls.
 */
export function hasWallpaper(strips: Strip[], members: number[], masks: Uint8Array[], content?: Range): boolean {
  const { cols, rows } = strips[members[0]];
  const [x0, x1] = content ?? [0, cols];
  const bands = new Uint8Array(16);
  const from = Math.floor(rows * 0.25);
  const band = Math.ceil((rows * 0.5) / bands.length);
  for (const m of spread(members, 3)) {
    for (let k = 0; k < bands.length; k++) {
      let fixed = 0;
      for (let y = from + k * band; y < Math.min(rows - 1, from + (k + 1) * band); y++) {
        for (let i = y * cols + x0; i < y * cols + x1; i++) if (masks[m][i] && Math.abs(strips[m].data[i + cols] - strips[m].data[i]) > EDGE) fixed++;
      }
      if (fixed > (x1 - x0) * 0.25) bands[k] = 1;
    }
  }
  return bands.reduce((s, v) => s + v, 0) >= bands.length * 0.75;
}

/** Heights in rows, measured from the top and from the bottom of the screen. */
export interface Bars {
  /** Areas through which no content scrolls. */
  top: number;
  bottom: number;
  /** The same, but reaching to the end of see-through or floating bars that content passes under. */
  softTop: number;
  softBottom: number;
}

/**
 * Measures the bars from movement: whatever changes between screenshots is content, and bars are
 * the rows at either end where nothing does. A ticking clock changes too, but only in a narrow spot,
 * so activity is judged by how much of the width it covers.
 */
export function measureBars(strips: Strip[], fixed: Uint8Array[], content: Range = comparedColumns(strips[0]?.cols ?? 0)): Bars {
  if (strips.length < 2) return { top: 0, bottom: 0, softTop: 0, softBottom: 0 };
  const rows = Math.min(...strips.map((s) => s.rows));
  const top = new Uint32Array(rows);
  const bottom = new Uint32Array(rows);
  const stillTop = new Uint16Array(rows);
  const stillBottom = new Uint16Array(rows);
  strips.forEach((s, n) => {
    const [x0, x1] = s.cols === strips[0].cols ? content : comparedColumns(s.cols);
    const perBin = (x1 - x0) / BINS;
    for (let y = 0; y < s.rows - 1; y++) {
      if (y >= rows && s.rows - 1 - y >= rows) continue;
      let bins = 0;
      let still = 0;
      for (let x = x0; x < x1; x++) {
        const i = y * s.cols + x;
        if (fixed[n][i]) {
          still++;
          continue;
        }
        const v = s.data[i];
        const gx = s.data[i + 1] - v;
        const gy = s.data[i + s.cols] - v;
        if (gx > 24 || gx < -24 || gy > 24 || gy < -24) bins |= 1 << Math.floor((x - x0) / perBin);
      }
      if (y < rows) {
        top[y] |= bins;
        if (still >= 3) stillTop[y]++;
      }
      if (s.rows - 1 - y < rows) {
        bottom[s.rows - 1 - y] |= bins;
        if (still >= 3) stillBottom[s.rows - 1 - y]++;
      }
    }
  });
  const hardTop = quietRows(top, TALLEST_TOP);
  const hardBottom = quietRows(bottom, TALLEST);
  return {
    top: hardTop,
    bottom: hardBottom,
    softTop: Math.max(hardTop, coveredRows(top, stillTop, strips.length)),
    softBottom: Math.max(hardBottom, coveredRows(bottom, stillBottom, strips.length)),
  };
}

/** Part of the screen that a bar can cover. At the bottom, a keyboard together with an input box takes about half. */
const TALLEST = 0.55;
const TALLEST_TOP = 0.3;

/**
 * Measures the bars of every single screenshot. A keyboard is often open on a few of them only, and
 * browsers hide their address bar while somebody scrolls. So each one is compared with all others:
 * what two of them show at the same end of the screen does not scroll. Rows that belong to such a bar
 * are marked as fixed.
 */
export function ownBars(strips: Strip[], fixed: Uint8Array[], shared: Bars, content: Range = comparedColumns(strips[0]?.cols ?? 0)): { own: Bars[]; odd: Prepared['odd'][] } {
  const own = strips.map(() => ({ ...shared }));
  const wallpaper = strips.length > 1 && hasWallpaper(strips, [...strips.keys()], fixed, content);
  /** What every two of them have in common at both ends. */
  const common: { i: number; j: number; top: number; bottom: number }[] = [];
  strips.forEach((a, i) => {
    for (let j = 0; j < i; j++) {
      const b = strips[j];
      if (a.cols !== b.cols || fixed[i] === fixed[j]) continue;
      // Pictures of different heights have the same bars at their ends as well, but no wallpaper in the same place.
      const known = wallpaper && a.rows === b.rows ? fixed[i] : null;
      const range = a.cols === strips[0].cols ? content : comparedColumns(a.cols);
      const top = commonRows(a, b, range, known, true, shared.top);
      const bottom = commonRows(a, b, range, known, false, shared.bottom);
      common.push({ i, j, top, bottom });
      for (const bars of [own[i], own[j]]) {
        bars.top = Math.max(bars.top, top);
        bars.bottom = Math.max(bars.bottom, bottom);
      }
    }
  });
  own.forEach((bars, i) => {
    const { cols, rows } = strips[i];
    bars.softTop = Math.max(bars.softTop, bars.top);
    bars.softBottom = Math.max(bars.softBottom, bars.bottom);
    if (bars.top === shared.top && bars.bottom === shared.bottom) return;
    // Copies of a screenshot share their mask, so it must not be changed in place.
    fixed[i] = fixed[i].slice().fill(1, 0, bars.top * cols).fill(1, (rows - bars.bottom) * cols);
  });
  const lacks = (image: number, end: 'top' | 'bottom'): boolean => {
    const [mine, theirs] = [true, false].map((own) => Math.max(0, ...common.filter((c) => (c.i === image || c.j === image) === own).map((c) => c[end])));
    const least = strips[image].rows * 0.02;
    // Of only two, nobody can tell which one is the odd one.
    return mine < least && (strips.length === 2 || theirs >= least);
  };
  return { own, odd: strips.map((_, i) => ({ top: lacks(i, 'top'), bottom: lacks(i, 'bottom') })) };
}

/**
 * Rows at one end of the screen in which two screenshots show the same. A wallpaper, which is the same
 * everywhere, can be left out. Two chats can happen to show the same name next to the input box. So
 * more than the first `least` rows only count if there is a line across the whole screen in them, as
 * every bar has one where it ends.
 */
function commonRows(a: Strip, b: Strip, [x0, x1]: Range, wallpaper: Uint8Array | null, atTop: boolean, least: number): number {
  const { cols } = a;
  const limit = Math.floor(Math.min(a.rows, b.rows) * TALLEST);
  /** What has to be added to a place on the first one to get the same distance from the end on the second one. */
  const apart = atTop ? 0 : (b.rows - a.rows) * cols;
  let score = 0;
  let best = 0;
  let height = 0;
  let crossed = false;
  for (let h = 0; h < limit && score > best - 400; h++) {
    const start = (atTop ? h : a.rows - 2 - h) * cols;
    let same = 0;
    let differs = 0;
    let line = 0;
    for (let i = start + x0, j = i + apart; i < start + x1; i++, j++) {
      // Only steps from one row to the next. The sides of bubbles and photos are in the same place wherever one looks.
      const ga = a.data[i + cols] - a.data[i];
      const gb = b.data[j + cols] - b.data[j];
      if (Math.abs(ga) > 4 && Math.abs(ga - gb) <= 10 && ga > 0 === gb > 0) line++;
      if (ga <= 24 && ga >= -24 && gb <= 24 && gb >= -24) continue;
      if (wallpaper?.[i]) continue;
      if (Math.abs(ga - gb) <= 10) same++;
      else differs++;
    }
    // The line at which the known bar ends does not count for more.
    if (h > least + 2 && line > (x1 - x0) * 0.6) crossed = true;
    score += Math.min(same, 40) - Math.min(differs, 40) * 1.5;
    if (score > best && (h < least || crossed)) {
      best = score;
      height = h + 1;
    }
  }
  // If they never differ, the two were taken at the same place, or scrolled by whole rows of a table.
  return best > 60 && height < limit * 0.98 ? height : 0;
}

/** Finds the inner end of a floating bar: rows with fixed detail where little of the content shows. */
function coveredRows(activity: Uint32Array, still: Uint16Array, images: number): number {
  const reach = Math.floor(activity.length * 0.16);
  const padding = Math.round(activity.length * 0.015);
  for (let y = reach; y >= 0; y--) if (still[y] >= images * 0.6 && bitCount(activity[y]) <= 8) return y + 1 + padding;
  return 0;
}

/** What ticks in a bar, such as a clock and the number of new messages, takes up no more than this part of the height. */
const TICKING = 0.05;

/** Counts the rows before content starts. Each entry holds one bit per horizontal bin with movement. */
function quietRows(activity: Uint32Array, tallest: number): number {
  const limit = Math.floor(activity.length * tallest);
  const pause = Math.max(6, Math.round(activity.length * 0.01));
  let y = 0;
  let ticking = 0;
  while (y < limit) {
    if (activity[y] === 0) {
      y++;
      continue;
    }
    // Take in the whole block of activity, up to the next pause.
    let seen = 0;
    let end = y;
    for (let quiet = 0; end < limit && quiet < pause; end++) {
      seen |= activity[end];
      quiet = activity[end] === 0 ? quiet + 1 : 0;
      if (activity[end] !== 0) ticking++;
    }
    if (bitCount(seen) > 9) return y;
    // Short lines do not cover much of a wide screen either, but there are more of them. So this was content all along.
    if (ticking > activity.length * TICKING) return 0;
    y = end;
  }
  return 0;
}

function bitCount(v: number): number {
  let n = 0;
  for (let x = v; x; x &= x - 1) n++;
  return n;
}

function sameEdge(data: Uint8Array, i: number, cols: number, gx: number, gy: number): boolean {
  const dx = data[i + 1] - data[i] - gx;
  const dy = data[i + cols] - data[i] - gy;
  return dx <= 10 && dx >= -10 && dy <= 10 && dy >= -10;
}

export function spread(items: number[], count: number): number[] {
  if (items.length <= count) return items;
  return Array.from({ length: count }, (_, i) => items[Math.round((i * (items.length - 1)) / (count - 1))]);
}

/** The first column and the one after the last. */
export type Range = [from: number, to: number];

/** Columns that are compared. The right edge is left out because scroll bars live there. */
export function comparedColumns(cols: number): Range {
  return [Math.floor(cols * 0.01), Math.max(1, Math.floor(cols * 0.97) - 1)];
}

/** Summarises a screenshot so that it can be compared with many others quickly. */
export function prepare(strip: Strip, fixed: Uint8Array, maxRows: number): Prepared {
  const features = rowFeatures(strip, fixed);
  const end = Math.max(2, Math.round(maxRows * END_SHARE));
  const { rows } = strip;
  return {
    strip,
    fixed,
    ignored: reachesFixed(fixed, strip.cols),
    full: spectrum(features, 0, rows, nextPowerOfTwo(maxRows * 2)),
    head: spectrum(features, 0, Math.min(end, rows), nextPowerOfTwo(end * 2)),
    tail: spectrum(features, Math.max(0, rows - end), rows, nextPowerOfTwo(end * 2)),
    ...rowKeys(strip, fixed),
    periods: selfSimilarShifts(features, rows, nextPowerOfTwo(maxRows * 2)),
    repetition: 0,
    odd: { top: false, bottom: false },
  };
}

function reachesFixed(fixed: Uint8Array, cols: number): Uint8Array {
  const ignored = fixed.slice();
  for (let k = 1; k <= REACH; k++) for (let i = 0, j = k * cols; j < fixed.length; i++, j++) ignored[i] |= fixed[j];
  return ignored;
}

/** Signed brightness steps between a row and the next one, summed per horizontal bin. */
function rowFeatures(strip: Strip, fixed: Uint8Array): Float32Array[] {
  const { cols, rows, data } = strip;
  const [x0, x1] = comparedColumns(cols);
  const edges = Array.from({ length: BINS + 1 }, (_, k) => x0 + Math.floor((k * (x1 - x0)) / BINS));
  const features = Array.from({ length: BINS }, () => new Float32Array(rows));
  for (let y = 0; y < rows - 1; y++) {
    for (let k = 0; k < BINS; k++) {
      let sum = 0;
      for (let i = y * cols + edges[k], stop = y * cols + edges[k + 1]; i < stop; i++) {
        if (fixed[i]) continue;
        const g = data[i + cols] - data[i];
        if (g > STEP) sum += g > STEP_CAP ? STEP_CAP : g;
        else if (g < -STEP) sum -= g < -STEP_CAP ? STEP_CAP : -g;
      }
      features[k][y] = sum < 0 ? -Math.sqrt(-sum) : Math.sqrt(sum);
    }
  }
  return features;
}

function spectrum(features: Float32Array[], start: number, stop: number, size: number): Spectrum {
  const rows = stop - start;
  const energy = new Float64Array(rows + 1);
  for (let y = 0; y < rows; y++) {
    let e = 0;
    for (const f of features) e += f[start + y] * f[start + y];
    energy[y + 1] = energy[y] + e;
  }
  const mean = energy[rows] / rows || 1;
  for (let y = 0; y <= rows; y++) energy[y] /= mean;

  const fft = fftOfSize(size);
  const lowPass = Float32Array.from({ length: size }, (_, j) => Math.exp(-(((j < size / 2 ? j : size - j) / size / DETAIL_LIMIT) ** 2)));
  const re: Float32Array[] = [];
  const im: Float32Array[] = [];
  for (let k = 0; k < features.length; k += 2) {
    const r = new Float32Array(size);
    const i = new Float32Array(size);
    r.set(features[k].subarray(start, stop));
    i.set(features[k + 1].subarray(start, stop));
    fft.transform(r, i);
    // Whitening: every frequency gets the same say, so evenly spaced lines cannot drown out the rest.
    for (let j = 0; j < size; j++) {
      const m = Math.hypot(r[j], i[j]);
      const w = m > 1e-6 ? lowPass[j] / m : 0;
      r[j] *= w;
      i[j] *= w;
    }
    re.push(r);
    im.push(i);
  }
  return { start, rows, size, re, im, energy };
}

/** Finds the spacing of repeating content such as table rows from the autocorrelation. */
function selfSimilarShifts(features: Float32Array[], rows: number, size: number): number[] {
  const fft = fftOfSize(size);
  const power = new Float64Array(size);
  for (let k = 0; k < features.length; k += 2) {
    const r = new Float32Array(size);
    const i = new Float32Array(size);
    r.set(features[k]);
    i.set(features[k + 1]);
    fft.transform(r, i);
    for (let j = 0; j < size; j++) power[j] += r[j] * r[j] + i[j] * i[j];
  }
  fft.transform(power, new Float64Array(size), true);
  const found: number[] = [];
  const last = Math.floor(rows * 0.6);
  const strength = Float64Array.from({ length: last }, (_, d) => (d < 16 ? 0 : power[d] / (rows - d)));
  while (found.length < 6) {
    let index = 0;
    for (let d = 1; d < last; d++) if (strength[d] > strength[index]) index = d;
    if (strength[index] <= 0) break;
    found.push(index);
    strength.fill(0, Math.max(0, index - 6), index + 7);
  }
  return found;
}

/** Hashes pieces of every detailed row. Untouched screenshots repeat these exactly where they overlap. */
function rowKeys(strip: Strip, fixed: Uint8Array): { keys: Uint32Array; keyRows: Uint32Array } {
  const { cols, rows, data } = strip;
  const [x0, x1] = comparedColumns(cols);
  const found: number[] = [];
  for (let y = 0; y < rows - 1; y++) {
    for (let k = 0; k < KEY_SEGMENTS; k++) {
      const from = y * cols + x0 + Math.floor((k * (x1 - x0)) / KEY_SEGMENTS);
      const stop = y * cols + x0 + Math.floor(((k + 1) * (x1 - x0)) / KEY_SEGMENTS);
      let hash = 2166136261 ^ k;
      let edges = 0;
      for (let i = from; i < stop; i++) {
        const v = data[i];
        const g = data[i + 1] - v;
        if ((g > EDGE || g < -EDGE) && !fixed[i]) edges++;
        hash = Math.imul(hash ^ v, 16777619);
        hash = Math.imul(hash ^ data[i + cols], 16777619);
      }
      if (edges >= 5) found.push((hash >>> 0) * 65536 + y);
    }
  }
  const sorted = Float64Array.from(found).sort();
  const keys = new Uint32Array(sorted.length);
  const keyRows = new Uint32Array(sorted.length);
  for (let i = 0; i < sorted.length; i++) {
    const hash = Math.floor(sorted[i] / 65536);
    keys[i] = hash;
    keyRows[i] = sorted[i] - hash * 65536;
  }
  return { keys, keyRows };
}
