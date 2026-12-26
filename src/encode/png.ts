import { ascii, concat, crc32, Deflater, type RowWriter } from './bytes.ts';

/** What notes in a PNG are called. */
export const NOTE = 'dachshot';

/** Filters rows the way PNG does and compresses them. PDF files use the same data. */
export class PngRows {
  private readonly width: number;
  private readonly deflater = new Deflater();
  private previous: Uint8Array<ArrayBuffer>;
  private current: Uint8Array<ArrayBuffer>;

  constructor(width: number) {
    this.width = width;
    this.previous = new Uint8Array(width * 3);
    this.current = new Uint8Array(width * 3);
  }

  async write(rgba: Uint8ClampedArray): Promise<void> {
    const { width } = this;
    const stride = width * 3;
    const rows = rgba.length / (width * 4);
    const out = new Uint8Array((stride + 1) * rows);
    for (let row = 0; row < rows; row++) {
      const line = this.current;
      for (let i = 0, p = row * width * 4; i < stride; i += 3, p += 4) {
        line[i] = rgba[p];
        line[i + 1] = rgba[p + 1];
        line[i + 2] = rgba[p + 2];
      }
      filterRow(line, this.previous, out, row * (stride + 1));
      this.current = this.previous;
      this.previous = line;
    }
    await this.deflater.write(out);
  }

  finish(): Promise<Uint8Array<ArrayBuffer>[]> {
    return this.deflater.finish();
  }
}

/**
 * Chooses a filter for one row. Rows of plain colour and text compress best when they are left
 * alone; rows that cross a photo gain from predicting each pixel.
 */
function filterRow(cur: Uint8Array, prev: Uint8Array, out: Uint8Array, at: number): void {
  const n = cur.length;
  let flat = 0;
  let same = 0;
  for (let i = 0; i < n; i++) {
    if (cur[i] === prev[i]) same++;
    if (i >= 3 && cur[i] === cur[i - 3]) flat++;
  }
  if (same === n) {
    out[at] = 2;
    return; // Already filled with zeros, which is the difference to the row above.
  }
  if (flat > n * 0.8) {
    out[at] = 0;
    out.set(cur, at + 1);
    return;
  }
  let sub = 0;
  let up = 0;
  let paeth = 0;
  for (let i = 0; i < n; i++) {
    const v = cur[i];
    const a = i >= 3 ? cur[i - 3] : 0;
    const b = prev[i];
    sub += Math.abs(((v - a) << 24) >> 24);
    up += Math.abs(((v - b) << 24) >> 24);
    paeth += Math.abs(((v - predict(a, b, i >= 3 ? prev[i - 3] : 0)) << 24) >> 24);
  }
  const type = paeth < sub && paeth < up ? 4 : sub < up ? 1 : 2;
  out[at] = type;
  for (let i = 0; i < n; i++) {
    const a = i >= 3 ? cur[i - 3] : 0;
    const b = prev[i];
    out[at + 1 + i] = cur[i] - (type === 1 ? a : type === 2 ? b : predict(a, b, i >= 3 ? prev[i - 3] : 0));
  }
}

function predict(a: number, b: number, c: number): number {
  const pa = Math.abs(b - c);
  const pb = Math.abs(a - c);
  const pc = Math.abs(a + b - 2 * c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

/** Writes a PNG of any height without ever holding the whole picture in memory. */
export class PngWriter implements RowWriter {
  private readonly rows: PngRows;
  private readonly header: Uint8Array<ArrayBuffer>;
  private readonly profile: Uint8Array | null;
  private readonly note: string;

  /** Without a colour profile, the colours are those that every screen knows. The note is for this program itself, in plain letters. */
  constructor(width: number, height: number, profile: Uint8Array | null = null, note = '') {
    this.rows = new PngRows(width);
    this.profile = profile;
    this.note = note;
    this.header = new Uint8Array(13);
    const view = new DataView(this.header.buffer);
    view.setUint32(0, width);
    view.setUint32(4, height);
    this.header.set([8, 2, 0, 0, 0], 8);
  }

  write(rgba: Uint8ClampedArray): Promise<void> {
    return this.rows.write(rgba);
  }

  async finish(): Promise<Blob> {
    const parts: BlobPart[] = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])];
    const add = (type: string, body: Uint8Array<ArrayBuffer>): void => {
      const head = new Uint8Array(8);
      new DataView(head.buffer).setUint32(0, body.length);
      head.set(ascii(type), 4);
      const tail = new Uint8Array(4);
      new DataView(tail.buffer).setUint32(0, crc32(body, crc32(head.subarray(4))));
      parts.push(head, body, tail);
    };
    add('IHDR', this.header);
    if (this.profile) {
      const packed = new Deflater();
      await packed.write(new Uint8Array(this.profile));
      add('iCCP', concat([ascii('screen'), new Uint8Array(2), ...(await packed.finish())]));
    } else add('sRGB', new Uint8Array([0]));
    if (this.note) add('tEXt', concat([ascii(NOTE), new Uint8Array(1), ascii(this.note)]));
    for (const chunk of await this.rows.finish()) add('IDAT', chunk);
    add('IEND', new Uint8Array(0));
    return new Blob(parts, { type: 'image/png' });
  }
}
