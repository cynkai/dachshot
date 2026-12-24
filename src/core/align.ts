import { fftOfSize } from './fft.ts';
import { type Bars, comparedColumns, type Prepared, REACH, type Spectrum } from './signature.ts';
import type { Match, PairResult } from './types.ts';

/** Brightness steps weaker than this are ignored as noise. */
const NOISE = 10;
/** Stronger steps count no more than this, so a few harsh edges cannot decide on their own. */
const CLAMP = 60;
/** Squared strength of a typical text edge. Detail is counted in these. */
const TEXT_EDGE = 40 * 40;
/** Detail counted per row is capped so one long divider line cannot outvote real text. */
const ROW_CAP = 20;
/** Agreement at which a row counts neither for nor against an offset. */
const BREAK_EVEN = 0.5;
/** Most that one row can count against an offset, so a playing GIF does not hide a good match. */
const ROW_LOSS = 8;

/** Scratch space for `verify`, reused because it runs thousands of times. */
let gains = new Float32Array(4096);
let details = new Float32Array(4096);
let agreements = new Float32Array(4096);

export const NO_BARS: Bars = { top: 0, bottom: 0, softTop: 0, softBottom: 0 };

/** Agreement that proves nothing for this pair, because the screenshots repeat themselves that much. */
export function breakEven(a: Prepared, b: Prepared): number {
  return Math.max(BREAK_EVEN, repeats(a, b));
}

/** Agreement that is nothing special for two screenshots that are full of the same lines. Beyond the limit, nothing would be left to tell them apart. */
export const repeats = (a: Prepared, b: Prepared): number => Math.min(0.85, Math.max(a.repetition, b.repetition) + 0.08);

/**
 * Lists offsets at which B could continue A. This only has to include the right one:
 * `verify` decides.
 */
export function candidates(a: Prepared, b: Prepared): number[] {
  const list = [...sharedRows(a, b, 16), ...correlate(a.full, b.full, 14), ...correlate(a.tail, b.head, 10), ...correlate(a.head, b.tail, 10)];
  return [...new Set(list)];
}

/** Votes for offsets using row segments that are identical in both screenshots. */
function sharedRows(a: Prepared, b: Prepared, limit: number): number[] {
  const votes = new Float32Array(a.strip.rows + b.strip.rows);
  let i = 0;
  let j = 0;
  while (i < a.keys.length && j < b.keys.length) {
    const key = a.keys[i];
    if (key < b.keys[j]) i++;
    else if (key > b.keys[j]) j++;
    else {
      let ie = i;
      let je = j;
      while (ie < a.keys.length && a.keys[ie] === key) ie++;
      while (je < b.keys.length && b.keys[je] === key) je++;
      // A segment that appears everywhere says little about where the images meet.
      if (ie - i <= 24 && je - j <= 24) {
        const weight = 1 / Math.max(ie - i, je - j);
        for (let p = i; p < ie; p++) for (let q = j; q < je; q++) votes[a.keyRows[p] - b.keyRows[q] + b.strip.rows] += weight;
      }
      i = ie;
      j = je;
    }
  }
  return peaks(votes, limit, 1, 3).map((d) => d - b.strip.rows);
}

function correlate(a: Spectrum, b: Spectrum, limit: number): number[] {
  const { first, strength } = correlation(a, b);
  return peaks(strength, limit, 3, 0).map((d) => d + first + a.start - b.start);
}

/** How well the detail of two windows agrees at every offset, from `first` on. */
function correlation(a: Spectrum, b: Spectrum): { first: number; strength: Float32Array } {
  const n = a.size;
  if (b.size !== n) throw new Error('Screenshots were prepared for different sizes');
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  for (let k = 0; k < a.re.length; k++) {
    const ar = a.re[k];
    const ai = a.im[k];
    const br = b.re[k];
    const bi = b.im[k];
    for (let i = 0; i < n; i++) {
      re[i] += ar[i] * br[i] + ai[i] * bi[i];
      im[i] += ai[i] * br[i] - ar[i] * bi[i];
    }
  }
  fftOfSize(n).transform(re, im, true);

  const smallest = Math.max(24, Math.round(Math.min(a.rows, b.rows) * 0.02));
  const first = -(b.rows - smallest);
  const last = a.rows - smallest;
  if (last < first) return { first, strength: new Float32Array(0) };
  const strength = new Float32Array(last - first + 1);
  for (let d = first; d <= last; d++) {
    const from = Math.max(0, d);
    const to = Math.min(a.rows, b.rows + d);
    const detail = Math.min(a.energy[to] - a.energy[from], b.energy[to - d] - b.energy[from - d]);
    strength[d - first] = re[d < 0 ? d + n : d] / Math.sqrt(detail + 60);
  }
  return { first, strength };
}

/**
 * A quick guess at how likely two screenshots are to belong together. It says what is worth comparing
 * first, and nothing more: screens that look alike can score high without sharing anything.
 */
export function affinity(a: Prepared, b: Prepared): number {
  const { strength } = correlation(a.full, b.full);
  let top = 0;
  let power = 0;
  for (const v of strength) {
    top = Math.max(top, v);
    power += v * v;
  }
  const peak = power > 0 ? top / Math.sqrt(power / strength.length) : 0;
  return peak + 2 * Math.log2(1 + commonRows(a, b));
}

function commonRows({ keys: a }: Prepared, { keys: b }: Prepared): number {
  let count = 0;
  for (let i = 0, j = 0; i < a.length && j < b.length; ) {
    if (a[i] < b[j]) i++;
    else if (a[i] > b[j]) j++;
    else {
      count++;
      i++;
      j++;
    }
  }
  return count;
}

/** Indices of the largest values, at least `spacing + 1` apart. */
function peaks(values: Float32Array, limit: number, spacing: number, floor: number): number[] {
  const picked: number[] = [];
  const work = values.slice();
  while (picked.length < limit) {
    let index = -1;
    let best = floor;
    for (let i = 0; i < work.length; i++) {
      if (work[i] > best) {
        best = work[i];
        index = i;
      }
    }
    if (index < 0) break;
    picked.push(index);
    work.fill(0, Math.max(0, index - spacing), index + spacing + 1);
  }
  return picked;
}

/**
 * Compares two screenshots row by row at one offset.
 *
 * Only vertical brightness steps are compared: the sides of a photo or a bubble look the same at
 * every offset and would prove nothing. Agreement is a correlation, so a tint or mild compression
 * does not hurt. `step` above 1 looks at fewer rows, which is enough to discard bad offsets.
 *
 * `loose` forgives disagreement at an end where one of the two is known to have a bar of its own.
 */
export function verify(a: Prepared, b: Prepared, offset: number, bars: Bars = NO_BARS, step = 1, loose = false): Match {
  const { cols } = a.strip;
  const A = a.strip.data;
  const B = b.strip.data;
  const [IA, IB] = [a.ignored, b.ignored];
  const [x0, x1] = comparedColumns(cols);
  const reach = REACH * cols;
  const from = Math.max(0, offset) + bars.top;
  const to = Math.min(a.strip.rows, b.strip.rows + offset) - bars.bottom - REACH;
  const even = breakEven(a, b);

  if (gains.length < to - from) [gains, details, agreements] = [gains, details, agreements].map(() => new Float32Array((to - from) * 2));

  let detailSum = 0;
  let agreeSum = 0;
  let sameSum = 0;
  let score = 0;
  let run = 0;
  let runStart = from;
  let runDetail = 0;
  let runAgree = 0;
  let best = 0;
  let bestFrom = from;
  let bestTo = from;
  let bestDetail = 0;
  let bestAgree = 0;

  for (let y = from; y < to; y += step) {
    gains[y - from] = 0;
    details[y - from] = 0;
    let i = y * cols + x0;
    let j = (y - offset) * cols + x0;
    let shared = 0;
    let energy = 0;
    let differs = 0;
    for (let x = x0; x < x1; x++, i++, j++) {
      const va = A[i];
      const vb = B[j];
      let ga = A[i + reach] - va;
      let gb = B[j + reach] - vb;
      if (ga <= NOISE && ga >= -NOISE && gb <= NOISE && gb >= -NOISE) continue;
      if (IA[i] || IB[j]) continue;
      if (va - vb > 2 || vb - va > 2) differs++;
      if (ga > CLAMP) ga = CLAMP;
      else if (ga < -CLAMP) ga = -CLAMP;
      if (gb > CLAMP) gb = CLAMP;
      else if (gb < -CLAMP) gb = -CLAMP;
      shared += ga * gb;
      energy += ga * ga + gb * gb;
    }
    if (energy === 0) continue;
    let detail = energy / (2 * TEXT_EDGE);
    if (detail > ROW_CAP) detail = ROW_CAP;
    const agreement = (2 * shared) / energy;
    // Identical rows count double: chance does not make them.
    const same = differs === 0 ? detail : 0;
    const gain = Math.max(-ROW_LOSS, (detail * (agreement - even)) / (1 - even)) + same;
    gains[y - from] = gain;
    details[y - from] = detail;
    agreements[y - from] = agreement;
    detailSum += detail;
    agreeSum += detail * agreement;
    sameSum += same;
    score += gain;
    if (run <= 0) {
      if (gain <= 0) continue;
      run = 0;
      runStart = y;
      runDetail = 0;
      runAgree = 0;
    }
    run += gain;
    runDetail += detail;
    runAgree += detail * agreement;
    if (run > best) {
      best = run;
      bestFrom = runStart;
      bestTo = y + 1;
      bestDetail = runDetail;
      bestAgree = runAgree;
    }
  }

  let openFrom = from + bars.softTop - bars.top;
  let openTo = to - (bars.softBottom - bars.bottom);
  if (loose) {
    // Everything is worked out again without the part beyond the stretch that agrees.
    const [upper, lower] = offset < 0 ? [b, a] : [a, b];
    const [start, stop] = [lower.odd.top ? bestFrom : from, upper.odd.bottom ? bestTo : to];
    [openFrom, openTo] = [Math.max(openFrom, start), Math.min(openTo, stop)];
    [detailSum, agreeSum, score] = [0, 0, 0];
    for (let y = from; y < to; y += step) {
      if (y < start || y >= stop || details[y - from] === 0) continue;
      detailSum += details[y - from];
      agreeSum += details[y - from] * agreements[y - from];
      score += gains[y - from];
    }
  }
  let stray = 0;
  for (let y = from; y < to; y += step) {
    if (y >= bestFrom && y < bestTo) continue;
    if (y >= openFrom && y < openTo && gains[y - from] < 0) stray -= gains[y - from];
  }
  return {
    offset,
    from: bestFrom,
    to: bestTo,
    evidence: Math.max(0, agreeSum) * step,
    purity: detailSum > 0 ? agreeSum / detailSum : 0,
    identical: detailSum > 0 ? sameSum / detailSum : 0,
    score: score * step,
    runPurity: bestDetail > 0 ? bestAgree / bestDetail : 0,
    runScore: best * step,
    stray: stray * step,
  };
}

/**
 * How well a screenshot matches a shifted copy of itself, 0..1. Tables and lists score high, which
 * means a moderate match with another screenshot is worth little.
 */
export function measureRepetition(p: Prepared, bars: Bars = NO_BARS): number {
  return Math.max(0, ...p.periods.map((d) => verify(p, p, d, bars, 3).purity));
}

/** Offsets that are all looked at if it is known between which two the right one is. More than that would take too long. */
const NARROW = 160;

/** Lists the offsets that fit two screenshots, best first. If `range` is given, the right one is known to be in between. */
export function matchPair(a: Prepared, b: Prepared, bars: Bars = NO_BARS, loose = false, range: [number, number] = [-Infinity, Infinity]): PairResult {
  const even = breakEven(a, b);
  const look = (offset: number, step = 1): Match => verify(a, b, offset, bars, step, loose);
  const best = (list: Match[]): Match[] => list.sort((p, q) => plausibility(q, even) - plausibility(p, even));
  const [from, to] = [Math.ceil(range[0]), Math.floor(range[1])];
  const isNarrow = to - from <= NARROW;
  const offsets = isNarrow ? Array.from({ length: Math.max(0, to - from + 1) }, (_, k) => from + k) : candidates(a, b).filter((offset) => offset >= from && offset <= to);
  const rough = best(offsets.map((d) => look(d, 5))).slice(0, 6);
  const exact: Match[] = [];
  for (const r of rough) {
    let top = look(r.offset);
    // Compressed or resized screenshots can put the peak a pixel off.
    for (const dir of [-1, 1]) {
      for (let next = look(top.offset + dir); next.score > top.score; next = look(top.offset + dir)) top = next;
    }
    if (top.evidence > 0 && !exact.some((m) => Math.abs(m.offset - top.offset) <= 2)) exact.push(top);
  }
  best(exact);
  const [first] = exact;
  const result: PairResult = { best: first ?? null, others: exact.slice(1), loose };
  if (!first || !isConvincing(first, even, a.strip.rows)) return result;
  const { isPicture, worth } = weigh(a, b, first, bars, loose);
  // The same picture cannot be there a second time right beside itself.
  return { ...result, worth, isPicture: isPicture && !isNarrow, repeated: isCutOff(a, b, first, bars) || isRepeated(a, b, first, isNarrow ? exact.map(({ offset }) => offset) : offsets) };
}

/** Whether two screenshots agree so well at one offset that only a coincidence could explain it otherwise. `even` is the agreement that proves nothing. */
export function isConvincing({ from, to, runPurity, runScore, stray }: Match, even: number, rows: number): boolean {
  // One repeated message can match perfectly by accident, so it also takes some height.
  return runPurity > even + (1 - even) * 0.6 && runScore > WORTH && stray < runScore * 0.1 && to - from >= rows * 0.05;
}

/** More empty rows than this part of the screen are between two different things. */
const SPACE = 0.004;
/** Anything that goes on for longer than this part of the screen without an empty row is no text, but a picture. */
const PICTURE = 0.08;
/** A picture has a lot of detail, but proves no more than a few lines of text do. */
const WORTH = 1200;
/** About two lines of text. */
const LITTLE = 400;
/** So many lines of text that are not the same say that a picture is there twice, and what one of them loses at least. */
const WRITTEN = 2;
const DIFFERENT = 50;

/**
 * What the stretch is worth in which two screenshots agree. The same photo or sticker can be there
 * twice, with something else below it each time. It has so much detail that this would hardly count.
 */
export function weigh(a: Prepared, b: Prepared, { offset, from, to }: Match, bars: Bars, loose = false): Pick<PairResult, 'isPicture' | 'worth'> {
  // This leaves behind what every row says.
  verify(a, b, offset, bars, 1, loose);
  const start = Math.max(0, offset) + bars.top;
  const space = Math.max(3, Math.round(a.strip.rows * SPACE));
  const blocks: { from: number; to: number; score: number }[] = [];
  for (let y = from; y < to; y++) {
    if (details[y - start] < 0.3) continue;
    let block = blocks[blocks.length - 1];
    if (!block || y - block.to >= space) blocks.push((block = { from: y, to: y, score: 0 }));
    block.to = y + 1;
    block.score += gains[y - start];
  }
  if (blocks.length === 0) return {};
  const largest = blocks.reduce((most, block) => (block.score > most.score ? block : most));
  const rest = blocks.reduce((sum, block) => sum + (block === largest ? 0 : Math.max(0, block.score)), 0);
  // Around the same picture, there are the same lines and buttons every time. What somebody has written tells the two apart.
  const others = blocks.filter((block) => block.score < -DIFFERENT).length;
  const isPicture = largest.to - largest.from > a.strip.rows * PICTURE && (rest < LITTLE || others >= WRITTEN);
  return { isPicture, worth: rest + Math.min(largest.score, WORTH) };
}

/** What two screenshots have in common has to agree from one bar to the other if it is no more than this part of the screen. */
const BRIEF = 0.2;
/** Part of the screen, or rows, on which something else can be seen there after all. Many bars end with a line or a shadow. */
const RIM = 0.004;
const RIM_ROWS = 3;
/** Part of the width that something else takes at least, and by how many brightness steps it differs. */
const WIDE = 0.05;
const OTHER = 16;

/**
 * Whether two screenshots that have little in common show something else right before or after it. In a chat, somebody
 * says "ok" and "lol" more than once. But what comes next is not the same every time.
 */
export function isCutOff(a: Prepared, b: Prepared, { offset, from, to }: Match, bars: Bars): boolean {
  const { cols, rows, data } = a.strip;
  const [first, last] = [Math.max(0, offset) + bars.top, Math.min(rows, b.strip.rows + offset) - bars.bottom];
  if (last - first > rows * BRIEF) return false;
  const [x0, x1] = comparedColumns(cols);
  const isOther = (y: number): boolean => {
    let count = 0;
    for (let x = x0, i = y * cols + x0, j = (y - offset) * cols + x0; x < x1; x++, i++, j++) {
      if (Math.abs(data[i] - b.strip.data[j]) > OTHER && !a.ignored[i] && !b.ignored[j]) count++;
    }
    return count >= (x1 - x0) * WIDE;
  };
  const countOthers = (start: number, end: number): number => {
    let count = 0;
    for (let y = start; y < end; y++) if (isOther(y)) count++;
    return count;
  };
  return Math.max(countOthers(first, from), countOthers(to, last)) > Math.max(RIM_ROWS, rows * RIM);
}

/** Longer stretches than this, as a part of the screen, are never there twice by accident. */
const SHORT = 0.3;
/** How well the same stretch may fit elsewhere, compared with the place where it fits best. */
const TWICE = 0.6;

/**
 * Whether the stretch in which two screenshots agree is on one of them a second time. Whenever somebody
 * writes something, it begins with the same picture and the same name, and that can be all there is to
 * see at the end of one screenshot and at the start of another one.
 */
function isRepeated(a: Prepared, b: Prepared, { offset, from, to, runScore }: Match, offsets: number[]): boolean {
  if (runScore <= 0 || to - from > Math.min(a.strip.rows, b.strip.rows) * SHORT) return false;
  const fits = (other: number, start: number, end: number): boolean => {
    const [first, last] = [Math.max(0, other), Math.min(a.strip.rows, b.strip.rows + other) - REACH];
    const [top, bottom] = [Math.max(0, start - first), Math.max(0, last - end)];
    return start < last && end > first && verify(a, b, other, { top, bottom, softTop: top, softBottom: bottom }, 4).score > runScore * TWICE;
  };
  return offsets.some((other) => Math.abs(other - offset) > 3 && (fits(other, from, to) || fits(other, from - offset + other, to - offset + other)));
}

/**
 * Orders offsets by how believable they are. A short overlap that agrees completely beats a long one
 * that agrees in parts, which is what tables and photos posted twice look like.
 */
function plausibility(m: Match, even: number): number {
  if (m.score <= 0) return m.score;
  const agreement = Math.max(0.05, (m.purity - even) / (1 - even));
  return Math.max(0, m.score - 2 * m.stray) * agreement ** 3;
}
