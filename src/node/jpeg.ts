import type { Decoded } from './png.ts';

/** The order in which the 64 waves of a block are written. */
const ZIGZAG = [
  0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38,
  31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63,
];
/** Codes up to this length are found with a single look. Hardly any is longer. */
const SHORT = 9;

/** One of the three colours. The two that say which hue it is are often half as large. */
interface Component {
  id: number;
  h: number;
  v: number;
  /** Which table says how exact its waves are. The table itself can come later in the file. */
  table: number;
  quant: Uint16Array | null;
  /** Blocks that are kept, also those that are only there to fill the last group. */
  cols: number;
  rows: number;
  /** 64 numbers for every block. */
  waves: Int16Array;
  dc: Codes | null;
  ac: Codes | null;
  before: number;
}

interface Codes {
  /** For every start of a code: its length, and what it stands for. */
  quick: Uint16Array;
  /** The largest code of every length, and where its values begin. */
  most: Int32Array;
  start: Int32Array;
  values: Uint8Array;
}

/** Reads a JPEG as phones and messengers write it, also one that gets clearer step by step. */
export function readJpeg(file: Uint8Array): Decoded {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const quants: Uint16Array[] = [];
  const codes: { dc: Codes[]; ac: Codes[] } = { dc: [], ac: [] };
  const profile: Uint8Array[] = [];
  let components: Component[] = [];
  let [width, height, interval, isGradual, isRgb] = [0, 0, 0, false, false];
  let [widest, tallest] = [1, 1];
  let at = 2;
  while (at + 4 <= file.length) {
    if (file[at] !== 0xff) {
      at++;
      continue;
    }
    const marker = file[at + 1];
    // Fillers, and those that stand alone.
    if (marker === 0xff || marker === 0 || (marker >= 0xd0 && marker <= 0xd8)) {
      at += marker === 0xff ? 1 : 2;
      continue;
    }
    if (marker === 0xd9) break;
    const length = view.getUint16(at + 2);
    const body = file.subarray(at + 4, at + 2 + length);
    at += 2 + length;
    if (marker === 0xdb) {
      for (let i = 0; i < body.length; ) {
        const [isWide, id] = [body[i] >> 4 > 0, body[i] & 15];
        i++;
        quants[id] = Uint16Array.from({ length: 64 }, (_, k) => (isWide ? (body[i + k * 2] << 8) | body[i + k * 2 + 1] : body[i + k]));
        i += isWide ? 128 : 64;
      }
    } else if (marker === 0xc4) {
      for (let i = 0; i < body.length; ) {
        const counts = body.subarray(i + 1, i + 17);
        const total = counts.reduce((sum, n) => sum + n, 0);
        codes[body[i] >> 4 ? 'ac' : 'dc'][body[i] & 15] = codesOf(counts, body.subarray(i + 17, i + 17 + total));
        i += 17 + total;
      }
    } else if (marker === 0xdd) interval = (body[0] << 8) | body[1];
    else if (marker === 0xe2 && String.fromCharCode(...body.subarray(0, 11)) === 'ICC_PROFILE') profile[body[12] - 1] = body.subarray(14);
    else if (marker === 0xee && String.fromCharCode(...body.subarray(0, 5)) === 'Adobe') isRgb = body[11] === 0;
    else if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      isGradual = marker === 0xc2;
      [height, width] = [(body[1] << 8) | body[2], (body[3] << 8) | body[4]];
      if (body[0] !== 8 || (body[5] !== 1 && body[5] !== 3) || !width || !height) throw new Error('This kind of JPEG cannot be read');
      const parts = Array.from({ length: body[5] }, (_, k) => body.subarray(6 + k * 3, 9 + k * 3));
      [widest, tallest] = [Math.max(...parts.map((p) => p[1] >> 4)), Math.max(...parts.map((p) => p[1] & 15))];
      components = parts.map(([id, factor, quant]): Component => {
        const [h, v] = parts.length === 1 ? [1, 1] : [factor >> 4, factor & 15];
        if (parts.length === 1) [widest, tallest] = [1, 1];
        const [cols, rows] = [Math.ceil(width / 8 / widest) * h, Math.ceil(height / 8 / tallest) * v];
        return { id, h, v, table: quant, quant: null, cols, rows, waves: new Int16Array(cols * rows * 64), dc: null, ac: null, before: 0 };
      });
    } else if (marker > 0xc2 && marker < 0xd0 && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) throw new Error('This kind of JPEG cannot be read');
    else if (marker === 0xda) {
      const parts = Array.from({ length: body[0] }, (_, k) => {
        const component = components.find(({ id }) => id === body[1 + k * 2])!;
        component.quant ??= quants[component.table];
        component.dc = codes.dc[body[2 + k * 2] >> 4] ?? null;
        component.ac = codes.ac[body[2 + k * 2] & 15] ?? null;
        return component;
      });
      const [from, to, bits] = body.subarray(1 + body[0] * 2);
      at = readScan(file, at, parts, { from, to, high: bits >> 4, low: bits & 15, isGradual, interval, width, height, widest, tallest });
    }
  }
  if (components.length === 0 || components.some(({ quant }) => !quant)) throw new Error('This JPEG is damaged');
  return { width, height, data: paint(components, width, height, widest, tallest, isRgb), profile: profile.length > 0 ? new Uint8Array(Buffer.concat(profile)) : null };
}

function codesOf(counts: Uint8Array, values: Uint8Array): Codes {
  const [quick, most, start] = [new Uint16Array(1 << SHORT), new Int32Array(18).fill(-1), new Int32Array(18)];
  let [code, k] = [0, 0];
  for (let length = 1; length <= 16; length++) {
    start[length] = k - code;
    for (let n = 0; n < counts[length - 1]; n++, k++, code++) {
      if (length > SHORT) continue;
      const first = code << (SHORT - length);
      quick.fill((length << 8) | values[k], first, first + (1 << (SHORT - length)));
    }
    if (counts[length - 1] > 0) most[length] = code - 1;
    code <<= 1;
  }
  return { quick, most, start, values };
}

interface Scan {
  from: number;
  to: number;
  high: number;
  low: number;
  isGradual: boolean;
  interval: number;
  width: number;
  height: number;
  widest: number;
  tallest: number;
}

/** Reads everything up to the next marker, and returns where that is. */
function readScan(file: Uint8Array, at: number, components: Component[], { from, to, high, low, isGradual, interval, width, height, widest, tallest }: Scan): number {
  let [bits, count, run] = [0, 0, 0];
  let isOver = false;

  const fill = (): void => {
    while (count <= 16) {
      let byte = 0;
      if (!isOver) {
        byte = file[at] ?? 0;
        if (byte === 0xff && file[at + 1] !== 0) isOver = true;
        else if (at >= file.length) isOver = true;
        else at += byte === 0xff ? 2 : 1;
        if (isOver) byte = 0;
      }
      bits = ((bits << 8) | byte) & 0xffffff;
      count += 8;
    }
  };
  const take = (n: number): number => {
    if (n === 0) return 0;
    if (count < n) fill();
    count -= n;
    return (bits >> count) & ((1 << n) - 1);
  };
  const code = ({ quick, most, start, values }: Codes): number => {
    if (count < 16) fill();
    const found = quick[(bits >> (count - SHORT)) & ((1 << SHORT) - 1)];
    if (found) {
      count -= found >> 8;
      return found & 255;
    }
    for (let length = SHORT + 1; length <= 16; length++) {
      const value = (bits >> (count - length)) & ((1 << length) - 1);
      if (value > most[length]) continue;
      count -= length;
      return values[start[length] + value];
    }
    throw new Error('This JPEG is damaged');
  };
  /** A number of `n` bits. Those that begin with a zero are negative. */
  const signed = (n: number): number => {
    const value = take(n);
    return n > 0 && value < 1 << (n - 1) ? value - (1 << n) + 1 : value;
  };

  const whole = (c: Component, block: number): void => {
    c.waves[block] = (c.before += signed(code(c.dc!))) as number;
    for (let k = 1; k < 64; k++) {
      const both = code(c.ac!);
      const [zeros, size] = [both >> 4, both & 15];
      if (size === 0) {
        if (zeros < 15) return;
        k += 15;
        continue;
      }
      k += zeros;
      c.waves[block + ZIGZAG[k & 63]] = signed(size);
    }
  };
  const firstDc = (c: Component, block: number): void => {
    c.waves[block] = (c.before += signed(code(c.dc!))) << low;
  };
  const moreDc = (c: Component, block: number): void => {
    if (take(1)) c.waves[block] |= 1 << low;
  };
  const firstAc = (c: Component, block: number): void => {
    if (run > 0) {
      run--;
      return;
    }
    for (let k = from; k <= to; k++) {
      const both = code(c.ac!);
      const [zeros, size] = [both >> 4, both & 15];
      if (size === 0) {
        if (zeros < 15) {
          run = (1 << zeros) - 1 + take(zeros);
          return;
        }
        k += 15;
        continue;
      }
      k += zeros;
      c.waves[block + ZIGZAG[k & 63]] = signed(size) * (1 << low);
    }
  };
  const moreAc = (c: Component, block: number): void => {
    const { waves } = c;
    const by = 1 << low;
    /** Makes a wave that is there already one bit more exact. */
    const refine = (i: number): void => {
      if (take(1) && (waves[i] & by) === 0) waves[i] += waves[i] > 0 ? by : -by;
    };
    let k = from;
    if (run === 0) {
      for (; k <= to; k++) {
        const both = code(c.ac!);
        let zeros = both >> 4;
        let value = 0;
        if ((both & 15) === 0) {
          if (zeros < 15) {
            run = (1 << zeros) + take(zeros);
            break;
          }
        } else value = take(1) ? by : -by;
        for (; k <= to; k++) {
          const i = block + ZIGZAG[k];
          if (waves[i] !== 0) refine(i);
          else if (zeros-- === 0) {
            if (value) waves[i] = value;
            break;
          }
        }
      }
    }
    if (run > 0) {
      for (; k <= to; k++) if (waves[block + ZIGZAG[k]] !== 0) refine(block + ZIGZAG[k]);
      run--;
    }
  };

  const read = !isGradual ? whole : from === 0 ? (high === 0 ? firstDc : moreDc) : high === 0 ? firstAc : moreAc;
  const [single] = components;
  const isSingle = components.length === 1;
  // With a single colour, blocks that only fill the last group are left out.
  const [cols, rows] = isSingle
    ? [Math.ceil(Math.ceil((width * single.h) / widest) / 8), Math.ceil(Math.ceil((height * single.v) / tallest) / 8)]
    : [Math.ceil(width / 8 / widest), Math.ceil(height / 8 / tallest)];
  for (const c of components) c.before = 0;
  for (let n = 0; n < cols * rows; n++) {
    if (interval > 0 && n > 0 && n % interval === 0) {
      [bits, count, run, isOver] = [0, 0, 0, false];
      for (const c of components) c.before = 0;
      while (at < file.length && !(file[at] === 0xff && file[at + 1] >= 0xd0 && file[at + 1] <= 0xd7)) {
        if (file[at] === 0xff && file[at + 1] !== 0 && file[at + 1] !== 0xff) return at;
        at++;
      }
      at += 2;
    }
    const [col, row] = [n % cols, Math.floor(n / cols)];
    if (isSingle) read(single, (row * single.cols + col) * 64);
    else for (const c of components) for (let y = 0; y < c.v; y++) for (let x = 0; x < c.h; x++) read(c, ((row * c.v + y) * c.cols + col * c.h + x) * 64);
  }
  while (at < file.length && !(file[at] === 0xff && file[at + 1] !== 0 && !(file[at + 1] >= 0xd0 && file[at + 1] <= 0xd7))) at++;
  return at;
}

const COS = Float32Array.from({ length: 64 }, (_, i) => Math.cos((((i >> 3) * 2 + 1) * (i & 7) * Math.PI) / 16) * ((i & 7) === 0 ? Math.SQRT1_2 : 1) * 0.5);

/** Turns waves back into brightness, 8 x 8 pixels at a time. */
function planeOf({ cols, rows, quant, waves }: Component): Uint8ClampedArray {
  const stride = cols * 8;
  const out = new Uint8ClampedArray(stride * rows * 8);
  const natural = new Uint16Array(64);
  for (let k = 0; k < 64; k++) natural[ZIGZAG[k]] = quant![k];
  const half = new Float32Array(64);
  for (let block = 0; block < cols * rows; block++) {
    const base = block * 64;
    const start = Math.floor(block / cols) * 8 * stride + (block % cols) * 8;
    let isFlat = true;
    for (let k = 1; k < 64 && isFlat; k++) isFlat = waves[base + k] === 0;
    if (isFlat) {
      const value = Math.round((waves[base] * natural[0]) / 8 + 128);
      for (let y = 0; y < 8; y++) out.fill(value, start + y * stride, start + y * stride + 8);
      continue;
    }
    for (let v = 0; v < 8; v++) {
      for (let x = 0; x < 8; x++) {
        let sum = 0;
        for (let u = 0; u < 8; u++) if (waves[base + v * 8 + u] !== 0) sum += waves[base + v * 8 + u] * natural[v * 8 + u] * COS[x * 8 + u];
        half[v * 8 + x] = sum;
      }
    }
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        let sum = 128;
        for (let v = 0; v < 8; v++) sum += half[v * 8 + x] * COS[y * 8 + v];
        out[start + y * stride + x] = sum;
      }
    }
  }
  return out;
}

/** Puts the colours together. The smaller ones are stretched, with soft steps in between. */
function paint(components: Component[], width: number, height: number, widest: number, tallest: number, isRgb: boolean): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4);
  const planes = components.map((c) => ({ plane: planeOf(c), stride: c.cols * 8, w: Math.ceil((width * c.h) / widest), h: Math.ceil((height * c.v) / tallest), sx: c.h / widest, sy: c.v / tallest }));
  const lines = planes.map(() => new Float32Array(width));
  for (let y = 0; y < height; y++) {
    for (const [k, { plane, stride, w, h, sx, sy }] of planes.entries()) {
      const line = lines[k];
      if (sx === 1 && sy === 1) {
        for (let x = 0; x < width; x++) line[x] = plane[y * stride + x];
        continue;
      }
      const v = Math.max(0, Math.min(h - 1, (y + 0.5) * sy - 0.5));
      const [y0, fy] = [Math.floor(v), v % 1];
      const [upper, lower] = [y0 * stride, Math.min(h - 1, y0 + 1) * stride];
      for (let x = 0; x < width; x++) {
        const u = Math.max(0, Math.min(w - 1, (x + 0.5) * sx - 0.5));
        const x0 = Math.floor(u);
        const [x1, fx] = [Math.min(w - 1, x0 + 1), u - x0];
        line[x] = (plane[upper + x0] * (1 - fx) + plane[upper + x1] * fx) * (1 - fy) + (plane[lower + x0] * (1 - fx) + plane[lower + x1] * fx) * fy;
      }
    }
    const [a, b, c] = lines;
    for (let x = 0, p = y * width * 4; x < width; x++, p += 4) {
      if (!b) data[p] = data[p + 1] = data[p + 2] = a[x];
      else if (isRgb) [data[p], data[p + 1], data[p + 2]] = [a[x], b[x], c[x]];
      else {
        data[p] = a[x] + 1.402 * (c[x] - 128);
        data[p + 1] = a[x] - 0.344136 * (b[x] - 128) - 0.714136 * (c[x] - 128);
        data[p + 2] = a[x] + 1.772 * (b[x] - 128);
      }
      data[p + 3] = 255;
    }
  }
  return data;
}
