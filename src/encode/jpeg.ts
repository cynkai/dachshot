import { ascii, type RowWriter } from './bytes.ts';

/** Tallest and widest picture the format can describe. */
export const JPEG_LIMIT = 65535;
/** Bytes of a colour profile that fit into one part of the file. */
const PROFILE_PART = 65000;

// Order in which the 64 coefficients of a block are stored.
const ZIGZAG = [
  0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28,
  35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63,
];

// Tables from Annex K of the standard (ITU-T T.81).
const LUMA = [
  16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, 87, 80, 62,
  18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99,
];
const CHROMA = [
  17, 18, 24, 47, 99, 99, 99, 99, 18, 21, 26, 66, 99, 99, 99, 99, 24, 26, 56, 99, 99, 99, 99, 99, 47, 66, 99, 99, 99, 99, 99, 99,
  99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99,
];

interface Huffman {
  /** Number of codes of each length from 1 to 16. */
  counts: number[];
  symbols: number[];
}

const DC_LUMA: Huffman = { counts: [0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0], symbols: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] };
const DC_CHROMA: Huffman = { counts: [0, 3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0], symbols: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] };
const AC_LUMA = acTable(
  [0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 125],
  '01020300041105122131410613516107227114328191a1082342b1c11552d1f02433627282',
);
const AC_CHROMA = acTable(
  [0, 2, 1, 2, 4, 4, 3, 4, 7, 5, 4, 4, 0, 1, 2, 119],
  '000102031104052131061241510761711322328108144291a1b1c109233352f0156272d10a162434e125f1',
);

/** The common symbols come first, in the order given. The standard lists all others in ascending order. */
function acTable(counts: number[], common: string): Huffman {
  const first = common.match(/../g)!.map((h) => parseInt(h, 16));
  const all = [0x00, 0xf0];
  for (let zeros = 0; zeros < 16; zeros++) for (let bits = 1; bits <= 10; bits++) all.push((zeros << 4) | bits);
  return { counts, symbols: [...first, ...all.filter((s) => !first.includes(s)).sort((a, b) => a - b)] };
}

/** Code and length for every symbol, packed as `code << 5 | length`. */
function codes({ counts, symbols }: Huffman): Uint32Array {
  const table = new Uint32Array(256);
  let code = 0;
  let k = 0;
  counts.forEach((count, i) => {
    for (let n = 0; n < count; n++) table[symbols[k++]] = (code++ << 5) | (i + 1);
    code <<= 1;
  });
  return table;
}

/** Writes a JPEG row by row. Colour is kept at full resolution, because coloured text blurs otherwise. */
export class JpegWriter implements RowWriter {
  private readonly width: number;
  private readonly chunks: Uint8Array<ArrayBuffer>[] = [];
  private out = new Uint8Array(1 << 16);
  private size = 0;
  private bits = 0;
  private bitCount = 0;

  private readonly divisors: [Float32Array, Float32Array];
  private readonly dc = [codes(DC_LUMA), codes(DC_CHROMA)];
  private readonly ac = [codes(AC_LUMA), codes(AC_CHROMA)];
  private readonly last = [0, 0, 0];

  /** Up to eight rows waiting for their block row to fill up. */
  private readonly pending: Uint8ClampedArray;
  private waiting = 0;
  private readonly block = [new Float32Array(64), new Float32Array(64), new Float32Array(64)];
  private readonly levels = new Int32Array(64);

  /** Without a colour profile, the colours are those that every screen knows. */
  constructor(width: number, height: number, quality = 90, profile: Uint8Array | null = null) {
    if (width > JPEG_LIMIT || height > JPEG_LIMIT) throw new RangeError('Too large for a JPEG');
    this.width = width;
    this.pending = new Uint8ClampedArray(width * 4 * 8);
    const scale = quality < 50 ? 5000 / quality : 200 - quality * 2;
    const quant = [LUMA, CHROMA].map((t) => t.map((q) => Math.min(255, Math.max(1, Math.floor((q * scale + 50) / 100)))));
    // The fast transform below leaves each coefficient scaled. That is undone together with the quantisation.
    const factor = [1, 1.387039845, 1.306562965, 1.175875602, 1, 0.785694958, 0.5411961, 0.275899379];
    this.divisors = quant.map((t) => Float32Array.from(t, (q, i) => 1 / (q * factor[i >> 3] * factor[i & 7] * 8))) as [Float32Array, Float32Array];
    this.header(height, quant, profile);
  }

  async write(rgba: Uint8ClampedArray): Promise<void> {
    const stride = this.width * 4;
    for (let at = 0; at < rgba.length; ) {
      const take = Math.min(8 - this.waiting, (rgba.length - at) / stride);
      this.pending.set(rgba.subarray(at, at + take * stride), this.waiting * stride);
      this.waiting += take;
      at += take * stride;
      if (this.waiting === 8) this.encodeBlocks();
    }
  }

  async finish(): Promise<Blob> {
    if (this.waiting > 0) {
      // The last block row is filled up by repeating the last row.
      const stride = this.width * 4;
      const last = this.pending.slice((this.waiting - 1) * stride, this.waiting * stride);
      for (let row = this.waiting; row < 8; row++) this.pending.set(last, row * stride);
      this.encodeBlocks();
    }
    if (this.bitCount > 0) this.put((1 << (8 - this.bitCount)) - 1, 8 - this.bitCount);
    this.bytes(0xff, 0xd9);
    this.chunks.push(this.out.slice(0, this.size));
    return new Blob(this.chunks, { type: 'image/jpeg' });
  }

  private encodeBlocks(): void {
    const { width, pending } = this;
    const [Y, U, V] = this.block;
    this.waiting = 0;
    for (let x0 = 0; x0 < width; x0 += 8) {
      this.reserve(2048);
      for (let row = 0; row < 8; row++) {
        for (let col = 0; col < 8; col++) {
          const p = (row * width + Math.min(width - 1, x0 + col)) * 4;
          const r = pending[p];
          const g = pending[p + 1];
          const b = pending[p + 2];
          const i = row * 8 + col;
          Y[i] = 0.299 * r + 0.587 * g + 0.114 * b - 128;
          U[i] = -0.168736 * r - 0.331264 * g + 0.5 * b;
          V[i] = 0.5 * r - 0.418688 * g - 0.081312 * b;
        }
      }
      this.encodeBlock(Y, 0, 0);
      this.encodeBlock(U, 1, 1);
      this.encodeBlock(V, 2, 1);
    }
  }

  private encodeBlock(block: Float32Array, component: number, table: 0 | 1): void {
    transform(block);
    const { levels } = this;
    const divisor = this.divisors[table];
    let end = 0;
    for (let k = 0; k < 64; k++) {
      const i = ZIGZAG[k];
      const v = Math.round(block[i] * divisor[i]);
      levels[k] = v;
      if (v !== 0) end = k;
    }
    const difference = levels[0] - this.last[component];
    this.last[component] = levels[0];
    this.value(this.dc[table], 0, difference);
    const ac = this.ac[table];
    let zeros = 0;
    for (let k = 1; k <= end; k++) {
      if (levels[k] === 0) {
        zeros++;
        continue;
      }
      for (; zeros >= 16; zeros -= 16) this.put(ac[0xf0] >> 5, ac[0xf0] & 31);
      this.value(ac, zeros << 4, levels[k]);
      zeros = 0;
    }
    if (end < 63) this.put(ac[0] >> 5, ac[0] & 31);
  }

  /** Writes the code for `prefix | number of bits`, followed by the bits of the value itself. */
  private value(table: Uint32Array, prefix: number, v: number): void {
    const length = v === 0 ? 0 : 32 - Math.clz32(Math.abs(v));
    const code = table[prefix | length];
    this.put(code >> 5, code & 31);
    if (length > 0) this.put(v < 0 ? v + (1 << length) - 1 : v, length);
  }

  private put(value: number, length: number): void {
    this.bits = (this.bits << length) | value;
    this.bitCount += length;
    while (this.bitCount >= 8) {
      const byte = (this.bits >> (this.bitCount - 8)) & 255;
      this.out[this.size++] = byte;
      if (byte === 255) this.out[this.size++] = 0;
      this.bitCount -= 8;
    }
    this.bits &= (1 << this.bitCount) - 1;
  }

  private reserve(space: number): void {
    if (this.size + space <= this.out.length) return;
    this.chunks.push(this.out.slice(0, this.size));
    this.size = 0;
  }

  private bytes(...values: number[]): void {
    this.reserve(values.length);
    this.out.set(values, this.size);
    this.size += values.length;
  }

  private header(height: number, quant: number[][], profile: Uint8Array | null): void {
    const { width } = this;
    this.bytes(0xff, 0xd8);
    this.bytes(0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0);
    const parts = Math.ceil((profile?.length ?? 0) / PROFILE_PART);
    for (let k = 0; k < parts; k++) {
      const part = profile!.subarray(k * PROFILE_PART, (k + 1) * PROFILE_PART);
      const length = part.length + 16;
      this.bytes(0xff, 0xe2, length >> 8, length & 255, ...ascii('ICC_PROFILE'), 0, k + 1, parts);
      for (const byte of part) this.bytes(byte);
    }
    quant.forEach((table, n) => this.bytes(0xff, 0xdb, 0, 67, n, ...ZIGZAG.map((i) => table[i])));
    this.bytes(0xff, 0xc0, 0, 17, 8, height >> 8, height & 255, width >> 8, width & 255, 3, 1, 0x11, 0, 2, 0x11, 1, 3, 0x11, 1);
    [DC_LUMA, AC_LUMA, DC_CHROMA, AC_CHROMA].forEach((h, n) => {
      const length = 19 + h.symbols.length;
      this.bytes(0xff, 0xc4, length >> 8, length & 255, [0x00, 0x10, 0x01, 0x11][n], ...h.counts, ...h.symbols);
    });
    this.bytes(0xff, 0xda, 0, 12, 3, 1, 0x00, 2, 0x11, 3, 0x11, 0, 63, 0);
  }
}

/** Fast forward cosine transform by Arai, Agui and Nakajima, in place. */
function transform(d: Float32Array): void {
  for (let i = 0; i < 64; i += 8) pass(d, i, 1);
  for (let i = 0; i < 8; i++) pass(d, i, 8);
}

function pass(d: Float32Array, i: number, s: number): void {
  const d0 = d[i];
  const d1 = d[i + s];
  const d2 = d[i + 2 * s];
  const d3 = d[i + 3 * s];
  const d4 = d[i + 4 * s];
  const d5 = d[i + 5 * s];
  const d6 = d[i + 6 * s];
  const d7 = d[i + 7 * s];
  const t0 = d0 + d7;
  const t7 = d0 - d7;
  const t1 = d1 + d6;
  const t6 = d1 - d6;
  const t2 = d2 + d5;
  const t5 = d2 - d5;
  const t3 = d3 + d4;
  const t4 = d3 - d4;

  const e0 = t0 + t3;
  const e3 = t0 - t3;
  const e1 = t1 + t2;
  const e2 = t1 - t2;
  d[i] = e0 + e1;
  d[i + 4 * s] = e0 - e1;
  const z1 = (e2 + e3) * 0.707106781;
  d[i + 2 * s] = e3 + z1;
  d[i + 6 * s] = e3 - z1;

  const o0 = t4 + t5;
  const o1 = t5 + t6;
  const o2 = t6 + t7;
  const z5 = (o0 - o2) * 0.382683433;
  const z2 = 0.5411961 * o0 + z5;
  const z4 = 1.306562965 * o2 + z5;
  const z3 = o1 * 0.707106781;
  const z11 = t7 + z3;
  const z13 = t7 - z3;
  d[i + 5 * s] = z13 + z2;
  d[i + 3 * s] = z13 - z2;
  d[i + s] = z11 + z4;
  d[i + 7 * s] = z11 - z4;
}
