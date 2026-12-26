import { inflateSync } from 'node:zlib';
import type { Pixels } from '../core/types.ts';
import { NOTE } from '../encode/png.ts';

/** What a file shows, and the colour profile that it names. Phones with better screens use one of their own. */
export interface Decoded extends Pixels {
  data: Uint8ClampedArray;
  profile: Uint8Array | null;
  /** What this program has written into the file about it. */
  note?: string;
}

/** Samples per pixel for every kind of PNG. */
const SAMPLES: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
/** The first pixel, and the way to the next one, of the seven pictures of which an interlaced one consists. */
const PASSES = [
  [0, 0, 8, 8],
  [4, 0, 8, 8],
  [0, 4, 4, 8],
  [2, 0, 4, 4],
  [0, 2, 2, 4],
  [1, 0, 2, 2],
  [0, 1, 1, 2],
];

/** Reads any PNG. If it is animated, only the first picture of it. */
export function readPng(file: Uint8Array): Decoded {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  let [width, height, depth, color, isInterlaced] = [0, 0, 0, 0, false];
  let [palette, clear, profile]: (Uint8Array | null)[] = [null, null, null];
  let note: string | undefined;
  const packed: Uint8Array[] = [];
  for (let at = 8; at + 12 <= file.length; ) {
    const length = view.getUint32(at);
    const type = String.fromCharCode(...file.subarray(at + 4, at + 8));
    const body = file.subarray(at + 8, at + 8 + length);
    if (type === 'IHDR') {
      [width, height] = [view.getUint32(at + 8), view.getUint32(at + 12)];
      [depth, color] = [body[8], body[9]];
      isInterlaced = body[12] === 1;
    } else if (type === 'PLTE') palette = body;
    else if (type === 'tRNS') clear = body;
    else if (type === 'iCCP') profile = new Uint8Array(inflateSync(body.subarray(body.indexOf(0) + 2)));
    else if (type === 'tEXt' && String.fromCharCode(...body.subarray(0, NOTE.length + 1)) === `${NOTE}\0`) note = String.fromCharCode(...body.subarray(NOTE.length + 1, NOTE.length + 1001));
    else if (type === 'IDAT') packed.push(body);
    else if (type === 'IEND') break;
    at += length + 12;
  }
  const samples = SAMPLES[color];
  if (!width || !height || !samples || packed.length === 0) throw new Error('This PNG is damaged');
  const raw = inflateSync(Buffer.concat(packed));
  const data = new Uint8ClampedArray(width * height * 4);
  const bits = samples * depth;
  let at = 0;
  for (const [x0, y0, dx, dy] of isInterlaced ? PASSES : [[0, 0, 1, 1]]) {
    const [cols, rows] = [Math.ceil((width - x0) / dx), Math.ceil((height - y0) / dy)];
    if (cols <= 0 || rows <= 0) continue;
    const stride = Math.ceil((cols * bits) / 8);
    if (raw.length < at + (stride + 1) * rows) throw new Error('This PNG ends too early');
    let above: Uint8Array = new Uint8Array(stride);
    for (let row = 0; row < rows; row++) {
      const line = raw.subarray(at + 1, at + 1 + stride);
      unfilter(raw[at], line, above, Math.max(1, bits >> 3));
      const start = ((y0 + row * dy) * width + x0) * 4;
      if (depth === 8 && samples >= 3 && dx === 1 && !clear) copy(line, samples, data, start);
      else spread(line, cols, { depth, color, samples, palette, clear }, data, start, dx * 4);
      above = line;
      at += stride + 1;
    }
  }
  return { width, height, data, profile, ...(note && { note }) };
}

/** Undoes what was done to a row so that it could be packed better. `step` is how many bytes a pixel takes. */
function unfilter(type: number, line: Uint8Array, above: Uint8Array, step: number): void {
  const { length } = line;
  if (type === 1) for (let i = step; i < length; i++) line[i] += line[i - step];
  else if (type === 2) for (let i = 0; i < length; i++) line[i] += above[i];
  else if (type === 3) for (let i = 0; i < length; i++) line[i] += ((i < step ? 0 : line[i - step]) + above[i]) >> 1;
  else if (type === 4) {
    for (let i = 0; i < length; i++) {
      const [a, b, c] = i < step ? [0, above[i], 0] : [line[i - step], above[i], above[i - step]];
      const [pa, pb, pc] = [Math.abs(b - c), Math.abs(a - c), Math.abs(a + b - 2 * c)];
      line[i] += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
    }
  }
}

/** The kind that nearly all screenshots are. */
function copy(line: Uint8Array, samples: number, out: Uint8ClampedArray, at: number): void {
  if (samples === 4) {
    out.set(line, at);
    return;
  }
  for (let i = 0; i < line.length; i += 3, at += 4) {
    out[at] = line[i];
    out[at + 1] = line[i + 1];
    out[at + 2] = line[i + 2];
    out[at + 3] = 255;
  }
}

interface Kind {
  depth: number;
  color: number;
  samples: number;
  palette: Uint8Array | null;
  /** Which colour is see-through, or how see-through every colour of the palette is. */
  clear: Uint8Array | null;
}

function spread(line: Uint8Array, cols: number, { depth, color, samples, palette, clear }: Kind, out: Uint8ClampedArray, at: number, step: number): void {
  const most = 2 ** depth - 1;
  const sample = (n: number): number => {
    if (depth === 8) return line[n];
    if (depth === 16) return (line[n * 2] << 8) | line[n * 2 + 1];
    return (line[(n * depth) >> 3] >> (8 - depth - ((n * depth) & 7))) & most;
  };
  const scaled = (value: number): number => (depth === 16 ? value >> 8 : (value * 255) / most);
  const hidden = clear && color !== 3 ? Array.from({ length: samples }, (_, k) => (clear[k * 2] << 8) | clear[k * 2 + 1]) : null;
  for (let x = 0; x < cols; x++, at += step) {
    const own = Array.from({ length: samples }, (_, k) => sample(x * samples + k));
    if (color === 3) {
      for (let k = 0; k < 3; k++) out[at + k] = palette?.[own[0] * 3 + k] ?? 0;
      out[at + 3] = clear?.[own[0]] ?? 255;
      continue;
    }
    for (let k = 0; k < 3; k++) out[at + k] = scaled(own[color === 2 || color === 6 ? k : 0]);
    out[at + 3] = color === 4 || color === 6 ? scaled(own[samples - 1]) : hidden?.every((value, k) => value === own[k]) ? 0 : 255;
  }
}
