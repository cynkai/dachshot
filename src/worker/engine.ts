import { average, type Cover, paintCovers } from '../core/cover.ts';
import { betweenLines, cutCosts, pages, split } from '../core/cuts.ts';
import { Aligner, type Join, type Offset } from '../core/layout.ts';
import { paintMark } from '../core/mark.ts';
import { findSame, makePatch, phoneWidth, pick, searchable } from '../core/patch.ts';
import { type Found as Person, People } from '../core/people.ts';
import type { ByImage, Patch, Place, Plan, Rect } from '../core/plan.ts';
import { inPixels } from '../core/sides.ts';
import { columnGroup, commonWidth, toStrip } from '../core/strip.ts';
import type { Strip } from '../core/types.ts';
import type { RowWriter } from '../encode/bytes.ts';
import { JPEG_LIMIT, JpegWriter } from '../encode/jpeg.ts';
import { a4Pages, columnRows, longPage, PdfWriter } from '../encode/pdf.ts';
import { PngWriter } from '../encode/png.ts';
import { zip } from '../encode/zip.ts';
import { canReadPixels, Picture } from './picture.ts';
import type { Arranged, Found, Saved, SavedFile, SaveRequest } from './protocol.ts';

/** Rows that are worked on at a time while saving. */
const BAND = 256;
/** Decoded pictures that are kept: the one that is shown, and those from which the columns at both sides are taken. */
const KEEP_OPEN = 3;

interface Source {
  blob: Blob;
  width: number;
  height: number;
  strip: Strip | null;
  /** Width for which the strip was made. */
  stripWidth: number;
}

export interface Task {
  signal: AbortSignal;
  progress(value: number): void;
}

/** Keeps the added screenshots and does all the heavy work on them. */
export class Engine {
  private readonly sources = new Map<number, Source>();
  private readonly open = new Map<number, Picture>();
  private width = 0;
  private phone: number | null = null;
  /** The images the aligner knows, in the order of its indices. */
  private ids: number[] = [];
  private aligner: Aligner | null = null;

  ready(): { pixels: boolean } {
    return { pixels: canReadPixels() };
  }

  async add(_: Task, id: number, blob: Blob): Promise<{ width: number; height: number }> {
    const bitmap = await createImageBitmap(blob);
    const { width, height } = bitmap;
    const source: Source = { blob, width, height, strip: null, stripWidth: 0 };
    const picture = new Picture(bitmap, width, height);
    source.strip = makeStrip(picture);
    source.stripWidth = width;
    picture.close();
    this.sources.set(id, source);
    return { width, height };
  }

  remove(_: Task, ids: number[]): void {
    for (const id of ids) {
      this.sources.delete(id);
      this.open.get(id)?.close();
      this.open.delete(id);
    }
  }

  async arrange(task: Task, ids: number[]): Promise<Arranged> {
    this.closeAll();
    this.aligner = null;
    this.phone = null;
    this.ids = ids;
    this.width = commonWidth(ids.map((id) => this.source(id).width));
    for (const id of ids) {
      const source = this.source(id);
      if (source.strip && source.stripWidth === this.width) continue;
      source.strip = makeStrip(await this.picture(id));
      source.stripWidth = this.width;
      check(task);
    }
    const aligner = new Aligner(ids.map((id) => this.source(id).strip!), (share) => task.progress(share * 0.4));
    const layout = aligner.arrange((share) => task.progress(0.4 + share * 0.6));
    this.aligner = aligner;
    return {
      width: this.width,
      rows: Object.fromEntries(ids.map((id) => [id, this.rows(id)])),
      order: layout.order.map((i) => ids[i]),
      joins: layout.joins.map((j) => this.named(j)),
      duplicates: layout.duplicates.map((i) => ids[i]),
      bars: Object.fromEntries(ids.map((id, i) => [id, layout.bars[i]])),
    };
  }

  stitch(_: Task, order: number[], offsets: Offset[]): Join[] {
    return this.arranged().stitch(order.map((id) => this.index(id)), offsets).map((j) => this.named(j));
  }

  agreement(_: Task, upper: number, lower: number, offset: number): number {
    return this.arranged().check(this.index(upper), this.index(lower), offset).purity;
  }

  snap(_: Task, upper: number, lower: number, offset: number): number {
    const reach = Math.max(8, Math.round(this.width / 60));
    let best = offset;
    let bestScore = 0;
    for (let d = Math.max(1, offset - reach); d <= offset + reach; d++) {
      const m = this.arranged().check(this.index(upper), this.index(lower), d);
      if (m.purity > 0.7 && m.score > bestScore) {
        best = d;
        bestScore = m.score;
      }
    }
    return best;
  }

  async pick(_: Task, id: number, x: number, y: number): Promise<Rect | null> {
    const picture = await this.picture(id);
    const phone = await this.phoneWidth(id);
    const reach = phone * 0.7;
    const from = Math.max(0, Math.floor(y - reach));
    const to = Math.min(picture.height, Math.ceil(y + reach));
    const rect = pick({ width: picture.width, height: to - from, data: picture.read(from, to) }, x, y - from, phone);
    return rect && { ...rect, y: rect.y + from };
  }

  async people(task: Task, ids: number[], { left, right }: { left: number; right: number }): Promise<Person[]> {
    const pixels = async (id: number): Promise<{ width: number; height: number; data: Uint8ClampedArray }> => {
      const { width: full, height } = await this.picture(id);
      const width = full - left - right;
      return { width, height, data: columns((await this.picture(id)).read(0, height), { left, width, full }) };
    };
    // A few screenshots are enough to learn where the pictures stand.
    const some = ids.filter((_, k) => k % Math.ceil(ids.length / 8) === 0);
    const people = new People(await this.phoneWidth(ids[0]));
    for (const id of some) people.look(await pixels(id));
    for (const [k, id] of ids.entries()) {
      const { top, bottom } = this.arranged().bars[this.index(id)];
      people.add(id, await pixels(id), top, this.rows(id) - bottom);
      task.progress((k + 1) / ids.length);
      await pause();
      check(task);
    }
    const moved = (places: Place[]): Place[] => places.map(({ image, rect }) => ({ image, rect: { ...rect, x: rect.x + left } }));
    return people.groups().map((person) => ({ ...person, faces: moved(person.faces), names: moved(person.names) }));
  }

  async search(task: Task, { image, rect: wanted }: Place, images: number[]): Promise<Found> {
    const picture = await this.picture(image);
    const x = Math.max(0, Math.floor(wanted.x));
    const y = Math.max(0, Math.floor(wanted.y));
    const rect = { x, y, w: Math.min(picture.width, Math.ceil(wanted.x + wanted.w)) - x, h: Math.min(picture.height, Math.ceil(wanted.y + wanted.h)) - y };
    if (rect.w < 1 || rect.h < 1) return { places: [], tone: [0, 0, 0] };

    // A little more than the rectangle, because colours are averaged with the rows above and below.
    const top = Math.max(0, rect.y - 2);
    const bottom = Math.min(picture.height, rect.y + rect.h + 2);
    const around = { width: picture.width, height: bottom - top, data: picture.read(top, bottom) };
    const inside = new Uint8ClampedArray(rect.w * rect.h * 4);
    for (let row = 0; row < rect.h; row++) {
      const from = ((rect.y - top + row) * around.width + rect.x) * 4;
      inside.set(around.data.subarray(from, from + rect.w * 4), row * rect.w * 4);
    }
    const places: Place[] = [{ image, rect }];
    const patch = images.length > 0 ? makePatch(around, { ...rect, y: rect.y - top }) : null;
    if (patch) {
      let done = 0;
      for (const other of images) {
        const p = await this.picture(other);
        const hits = findSame(searchable({ width: p.width, height: p.height, data: p.read(0, p.height) }), patch);
        places.push(...hits.filter((hit) => other !== image || !overlaps(hit, rect)).map((hit) => ({ image: other, rect: hit })));
        task.progress(++done / images.length);
        await pause();
        check(task);
      }
    }
    return { places, tone: average(inside) };
  }

  between(_: Task, plan: Plan, y: number): number {
    return betweenLines(this.costs(plan), Math.round(y), Math.round(this.width * 0.12));
  }

  private costs(plan: Plan): Float32Array {
    const strips: ByImage<Strip> = {};
    for (const { image } of plan.slices) strips[image] = this.source(image).strip!;
    return cutCosts(plan, strips);
  }

  async save(task: Task, { plan, covers, format, parts, paper, name }: SaveRequest): Promise<Saved> {
    const costs = this.costs(plan);
    const { width, height } = plan;
    const files: SavedFile[] = [];
    if (format === 'pdf') {
      const columns = paper === 'a4-2' ? 2 : 1;
      const layout = paper === 'long' ? longPage(width, height) : a4Pages(width, height, pages(costs, columnRows(width, columns)), columns);
      const writer = new PdfWriter(width, layout);
      await this.render(task, plan, covers, (rgba) => writer.write(rgba));
      return { files: [{ name: `${name}.pdf`, blob: await writer.finish(), height }], archive: null, pages: layout.length };
    }
    const most = format === 'jpeg' ? JPEG_LIMIT - 1000 : Infinity;
    const starts = split(costs, Math.max(parts, Math.ceil(height / most)));
    const make = (rows: number): RowWriter => (format === 'jpeg' ? new JpegWriter(width, rows, 92) : new PngWriter(width, rows));
    let part = 0;
    let writer = make((starts[1] ?? height) - starts[0]);
    await this.render(task, plan, covers, async (rgba, y) => {
      for (let at = 0; at < rgba.length; ) {
        const end = starts[part + 1] ?? height;
        const take = Math.min(end - y, (rgba.length - at) / (width * 4));
        await writer.write(rgba.subarray(at, at + take * width * 4));
        at += take * width * 4;
        y += take;
        if (y < end) continue;
        const suffix = starts.length > 1 ? `-${String(part + 1).padStart(String(starts.length).length, '0')}` : '';
        files.push({ name: `${name}${suffix}.${format === 'jpeg' ? 'jpg' : 'png'}`, blob: await writer.finish(), height: end - starts[part] });
        part++;
        if (part < starts.length) writer = make((starts[part + 1] ?? height) - starts[part]);
      }
    });
    return { files, archive: files.length > 1 ? await zip(files) : null, pages: files.length };
  }

  /** Produces the finished picture from top to bottom. */
  private async render(task: Task, plan: Plan, covers: Cover[], write: (rgba: Uint8ClampedArray, y: number) => Promise<void>): Promise<void> {
    const { width, height } = plan;
    const emit = async (rgba: Uint8ClampedArray, y: number): Promise<void> => {
      await write(rgba, y);
      task.progress((y + rgba.length / (width * 4)) / height);
      await pause();
      check(task);
    };
    const pieces = [...plan.slices.map((slice) => ({ slice, y: slice.y })), ...plan.breaks.map((mark) => ({ mark, y: mark.y }))].sort((a, b) => a.y - b.y);
    for (const piece of pieces) {
      if ('mark' in piece) {
        const rgba = new Uint8ClampedArray(width * piece.mark.height * 4);
        paintMark(rgba, width, piece.mark.height, 0, piece.mark.height);
        await emit(rgba, piece.y);
        continue;
      }
      const { image, from, to } = piece.slice;
      const picture = await this.picture(image);
      for (let row = from; row < to; row += BAND) {
        const rows = Math.min(BAND, to - row);
        const rgba = picture.read(row, row + rows);
        paintCovers(rgba, plan, covers, piece.y + row - from, rows);
        for (const patch of plan.patches) await this.patch(rgba, plan, covers, patch, piece.y + row - from, rows);
        await emit(columns(rgba, plan), piece.y + row - from);
      }
    }
  }

  /** Draws a piece of a column that does not scroll over rows `y0..y0 + rows` of the finished picture. */
  private async patch(rgba: Uint8ClampedArray, { full }: Plan, covers: Cover[], { x, w, y, h, image, from, empty }: Patch, y0: number, rows: number): Promise<void> {
    const [first, last] = [Math.max(y, y0), Math.min(y + h, y0 + rows)];
    if (first >= last) return;
    const start = empty ? from : from + first - y;
    const count = empty ? 1 : last - first;
    const own = (await this.picture(image)).read(start, start + count);
    paintCovers(own, { full, slices: [{ image, from: start, to: start + count, y: 0 }] }, covers, 0, count);
    for (let row = first; row < last; row++) {
      const source = (empty ? 0 : row - first) * full + x;
      rgba.set(own.subarray(source * 4, (source + w) * 4), ((row - y0) * full + x) * 4);
    }
  }

  /** How wide a phone would be on which things have the same size as here. One screenshot is enough to tell. */
  private async phoneWidth(id: number): Promise<number> {
    if (this.phone === null) {
      const picture = await this.picture(id);
      const { width, height } = picture;
      this.phone = phoneWidth({ width, height, data: picture.read(0, height) });
    }
    return this.phone;
  }

  /** Decodes an image, or takes it from the few that are still open. */
  private async picture(id: number): Promise<Picture> {
    const known = this.open.get(id);
    this.open.delete(id);
    const picture = known ?? new Picture(await createImageBitmap(this.source(id).blob), this.width, this.rows(id));
    this.open.set(id, picture);
    for (const [other, old] of this.open) {
      if (this.open.size <= KEEP_OPEN) break;
      old.close();
      this.open.delete(other);
    }
    return picture;
  }

  private closeAll(): void {
    for (const picture of this.open.values()) picture.close();
    this.open.clear();
  }

  private rows(id: number): number {
    const { width, height } = this.source(id);
    return Math.max(1, Math.round((height * this.width) / width));
  }

  private source(id: number): Source {
    const source = this.sources.get(id);
    if (!source) throw new Error(`Unknown image ${id}`);
    return source;
  }

  private arranged(): Aligner {
    if (!this.aligner) throw new Error('Nothing has been arranged yet');
    return this.aligner;
  }

  private index(id: number): number {
    return this.ids.indexOf(id);
  }

  private named(join: Join): Join {
    const upper = this.ids[join.upper];
    return { ...join, upper, lower: this.ids[join.lower], still: inPixels(join.still, this.source(upper).strip!, this.width) };
  }
}

function makeStrip(picture: Picture): Strip {
  const { width, height } = picture;
  const group = columnGroup(width);
  const cols = Math.max(1, Math.floor(width / group));
  const data = new Uint8Array(cols * height);
  for (let y = 0; y < height; y += 1024) {
    const rows = Math.min(1024, height - y);
    data.set(toStrip({ width, height: rows, data: picture.read(y, y + rows) }, group).data, y * cols);
  }
  return { cols, rows: height, group, data };
}

/** Leaves out what was cut off at both sides. */
function columns(rgba: Uint8ClampedArray, { left, width, full }: Pick<Plan, 'left' | 'width' | 'full'>): Uint8ClampedArray {
  if (width === full) return rgba;
  const rows = rgba.length / (full * 4);
  const out = new Uint8ClampedArray(rows * width * 4);
  for (let row = 0; row < rows; row++) out.set(rgba.subarray((row * full + left) * 4, (row * full + left + width) * 4), row * width * 4);
  return out;
}

function overlaps(a: Rect, b: Rect): boolean {
  return Math.abs(a.x - b.x) < Math.min(a.w, b.w) * 0.5 && Math.abs(a.y - b.y) < Math.min(a.h, b.h) * 0.5;
}

function check(task: Task): void {
  if (task.signal.aborted) throw new DOMException('Cancelled', 'AbortError');
}

/** Lets waiting messages in, such as a request to stop. */
function pause(): Promise<void> {
  return new Promise((resolve) => {
    channel.port1.addEventListener('message', () => resolve(), { once: true });
    channel.port2.postMessage(0);
  });
}
const channel = new MessageChannel();
channel.port1.start();
