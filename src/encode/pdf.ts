import { ascii } from './bytes.ts';
import { PngRows } from './png.ts';

/** One piece of the long picture, placed on a page. Lengths are in points, measured from the bottom left. */
export interface Placed {
  /** Height in pixels. */
  rows: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PdfPage {
  width: number;
  height: number;
  pieces: Placed[];
}

const A4 = { width: 595.28, height: 841.89 };
const MARGIN = 34;
const GUTTER = 16;
const FOOTER = 14;
/** Largest page side that PDF readers have to support. */
const PAGE_LIMIT = 14400;

/** Rows of the picture that fit into one column of an A4 page. */
export function columnRows(width: number, columns: number): number {
  const w = (A4.width - 2 * MARGIN - (columns - 1) * GUTTER) / columns;
  return Math.floor(((A4.height - 2 * MARGIN - FOOTER) / w) * width);
}

/** Fills A4 pages column by column. `starts` holds the first row of every piece. */
export function a4Pages(width: number, height: number, starts: number[], columns: number): PdfPage[] {
  const w = (A4.width - 2 * MARGIN - (columns - 1) * GUTTER) / columns;
  const result: PdfPage[] = [];
  starts.forEach((from, k) => {
    const rows = (starts[k + 1] ?? height) - from;
    const column = k % columns;
    if (column === 0) result.push({ ...A4, pieces: [] });
    const h = (rows / width) * w;
    result[result.length - 1].pieces.push({ rows, x: MARGIN + column * (w + GUTTER), y: A4.height - MARGIN - h, w, h });
  });
  return result;
}

/** One page as tall as the picture itself. */
export function longPage(width: number, height: number): PdfPage[] {
  const scale = Math.min(0.5, PAGE_LIMIT / height, PAGE_LIMIT / width);
  const w = width * scale;
  const h = height * scale;
  return [{ width: w, height: h, pieces: [{ rows: height, x: 0, y: 0, w, h }] }];
}

/** Writes a PDF with lossless pictures. Rows arrive from top to bottom and are cut into pieces here. */
export class PdfWriter {
  private readonly width: number;
  private readonly pages: PdfPage[];
  private readonly parts: BlobPart[] = [];
  private readonly offsets: number[] = [];
  private size = 0;
  private readonly rows: number[];
  private piece = 0;
  private filled = 0;
  private current: PngRows;

  constructor(width: number, pages: PdfPage[]) {
    this.width = width;
    this.pages = pages;
    this.rows = pages.flatMap((p) => p.pieces.map((q) => q.rows));
    this.current = new PngRows(width);
    // The second line marks the file as binary for programs that guess.
    this.add(ascii('%PDF-1.5\n%\xe2\xe3\xcf\xd3\n'));
  }

  async write(rgba: Uint8ClampedArray): Promise<void> {
    const stride = this.width * 4;
    for (let at = 0; at < rgba.length; ) {
      const take = Math.min(this.rows[this.piece] - this.filled, (rgba.length - at) / stride);
      await this.current.write(rgba.subarray(at, at + take * stride));
      at += take * stride;
      this.filled += take;
      if (this.filled === this.rows[this.piece]) await this.closePiece();
    }
  }

  async finish(): Promise<Blob> {
    const images = this.rows.length;
    const font = images + 1;
    const tree = images + 2;
    const first = images + 3;
    this.object(font, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
    this.object(tree, `<< /Type /Pages /Count ${this.pages.length} /Kids [${this.pages.map((_, i) => `${first + i * 2} 0 R`).join(' ')}] >>`);
    let image = 1;
    this.pages.forEach((page, i) => {
      const names = page.pieces.map((_, k) => `/I${image + k} ${image + k} 0 R`).join(' ');
      let content = page.pieces.map((p, k) => `q ${num(p.w)} 0 0 ${num(p.h)} ${num(p.x)} ${num(p.y)} cm /I${image + k} Do Q`).join('\n');
      if (this.pages.length > 1) {
        const label = `${i + 1} / ${this.pages.length}`;
        content += `\nBT 0.45 g /F 8 Tf ${num(page.width / 2 - label.length * 2)} ${num(MARGIN * 0.6)} Td (${label}) Tj ET`;
      }
      image += page.pieces.length;
      this.object(
        first + i * 2,
        `<< /Type /Page /Parent ${tree} 0 R /MediaBox [0 0 ${num(page.width)} ${num(page.height)}] /Contents ${first + i * 2 + 1} 0 R ` +
          `/Resources << /Font << /F ${font} 0 R >> /XObject << ${names} >> >> >>`,
      );
      this.object(first + i * 2 + 1, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
    });
    const catalog = first + this.pages.length * 2;
    this.object(catalog, `<< /Type /Catalog /Pages ${tree} 0 R >>`);
    const start = this.size;
    const entries = Array.from({ length: catalog }, (_, i) => `${String(this.offsets[i + 1]).padStart(10, '0')} 00000 n \n`);
    this.add(ascii(`xref\n0 ${catalog + 1}\n0000000000 65535 f \n${entries.join('')}trailer\n<< /Size ${catalog + 1} /Root ${catalog} 0 R >>\nstartxref\n${start}\n%%EOF\n`));
    return new Blob(this.parts, { type: 'application/pdf' });
  }

  private async closePiece(): Promise<void> {
    const chunks = await this.current.finish();
    const length = chunks.reduce((n, c) => n + c.length, 0);
    this.piece++;
    this.offsets[this.piece] = this.size;
    this.add(
      ascii(
        `${this.piece} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${this.width} /Height ${this.filled} /ColorSpace /DeviceRGB /BitsPerComponent 8 ` +
          `/Filter /FlateDecode /DecodeParms << /Predictor 15 /Colors 3 /BitsPerComponent 8 /Columns ${this.width} >> /Length ${length} >>\nstream\n`,
      ),
    );
    for (const chunk of chunks) this.add(chunk);
    this.add(ascii('\nendstream\nendobj\n'));
    this.filled = 0;
    if (this.piece < this.rows.length) this.current = new PngRows(this.width);
  }

  private object(id: number, body: string): void {
    this.offsets[id] = this.size;
    this.add(ascii(`${id} 0 obj\n${body}\nendobj\n`));
  }

  private add(bytes: Uint8Array): void {
    this.parts.push(bytes as Uint8Array<ArrayBuffer>);
    this.size += bytes.length;
  }
}

function num(v: number): string {
  return String(Math.round(v * 100) / 100);
}
