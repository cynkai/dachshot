import { NO_BARS } from '../core/align.ts';
import { average, type Cover, paintArea, paintCovers } from '../core/cover.ts';
import { betweenLines, cutCosts, pages, split } from '../core/cuts.ts';
import { type Everybody, findEverybody } from '../core/everybody.ts';
import { isBetter, isGood, type Print, type Table, takePrint, type Tried, waysToLay } from '../core/frame.ts';
import { Aligner, type Join, type Landmark, type Layout, type Offset } from '../core/layout.ts';
import { markColor, paintMark } from '../core/mark.ts';
import { commonPhoneWidth, findRests, findSame, isPhone, makePatch, phoneWidth, pick, restsOf, searchable } from '../core/patch.ts';
import { type ByImage, type Patch, type Place, type Plan, type Rect, type Span, turn, type Wipe } from '../core/plan.ts';
import { findMarks } from '../core/scrollbar.ts';
import { inPixels } from '../core/sides.ts';
import { columnGroup, commonWidth, toStrip } from '../core/strip.ts';
import { chooseThumbs, measureThumb, type Thumb } from '../core/thumb.ts';
import { type Margins, NO_MARGINS, type Pixels, type Strip } from '../core/types.ts';
import type { RowWriter } from '../encode/bytes.ts';
import { JPEG_LIMIT, JpegWriter } from '../encode/jpeg.ts';
import { a4Pages, columnRows, longPage, PdfWriter } from '../encode/pdf.ts';
import { PngWriter } from '../encode/png.ts';
import { zip } from '../encode/zip.ts';
import type { Picture, Platform } from './platform.ts';
import type { Arranged, Found, Saved, SavedFile, SaveRequest } from './protocol.ts';

/** Rows that are worked on at a time while saving. */
const BAND = 256;
/** Decoded pictures that are kept: the one that is shown, and those from which the columns at both sides are taken. */
const KEEP_OPEN = 3;
/** So many of them are looked at to find out how large things are on them. */
const MEASURED = 5;
/** The most that are kept, and the rows of a band, when every band shows all of them. */
const MOST_OPEN = 8;
const TALL_BAND = 512;

interface Source {
  blob: Blob;
  width: number;
  height: number;
  landmark: Landmark | null;
  strip: Strip | null;
  /** All that were made, by the way in which the screenshot was laid out and the way round. Trying both directions takes both. */
  strips: Map<string, Strip>;
  /** What is needed to find out where it was cut out of the screen, for both ways round. */
  prints: Map<boolean, Print>;
}

/** The screenshots one way round, and what was found out about them. */
interface Attempt extends Layout, Tried {
  turned: boolean;
  width: number;
  strips: Strip[];
}

export interface Task {
  signal: AbortSignal;
  progress(value: number): void;
}

/** Keeps the added screenshots and does all the heavy work on them. */
export class Engine {
  private readonly platform: Platform;
  private readonly sources = new Map<number, Source>();
  private readonly open = new Map<string, Picture>();
  private width = 0;
  /** Where the screenshots lie if they were cut out by hand. Otherwise, all of them are made equally wide. */
  private table: Table | null = null;
  /** Whether the screenshots are beside each other. Then their rows and columns are swapped. */
  private turned = false;
  private phone: number | null = null;
  private keepOpen = KEEP_OPEN;
  /** The images the aligner knows, in the order of its indices. */
  private ids: number[] = [];
  private aligner: Aligner | null = null;

  constructor(platform: Platform) {
    this.platform = platform;
  }

  ready(): { pixels: boolean } {
    return { pixels: this.platform.canRead() };
  }

  async add(_: Task, id: number, blob: Blob, landmark: Landmark | null = null): Promise<{ width: number; height: number }> {
    const opened = await this.platform.open(blob);
    const { width, height } = opened;
    const source: Source = { blob, width, height, landmark, strip: null, strips: new Map(), prints: new Map() };
    const picture = opened.lay(width, height);
    source.strip = makeStrip(picture);
    source.strips.set(nameOf(width), source.strip);
    picture.close();
    this.sources.set(id, source);
    return { width, height };
  }

  remove(_: Task, ids: number[]): void {
    for (const id of ids) {
      this.sources.delete(id);
      for (const key of [`${id}`, `${id} turned`]) {
        this.open.get(key)?.close();
        this.open.delete(key);
      }
    }
  }

  async arrange(task: Task, ids: number[], turned: boolean | null): Promise<Arranged> {
    this.ids = ids;
    const isOpen = turned === null;
    let found = (await this.attempt(task, turned ?? false, 0, isOpen ? 0.7 : 1))!;
    if (isOpen && ids.length > 1 && found.joins.every((j) => j.confidence === 'none')) {
      const beside = await this.attempt(task, true, 0.7, 1, true);
      if (beside?.joins.some((j) => j.confidence === 'exact')) found = beside;
    }
    this.use(found);
    const { order, joins, duplicates, bars, table } = found;
    const thumbs = await this.thumbs(task, found);
    return {
      turned: this.turned,
      width: this.width,
      rows: Object.fromEntries(ids.map((id) => [id, this.rows(id)])),
      order: order.map((i) => ids[i]),
      joins: joins.map((j) => this.named(j)),
      duplicates: duplicates.map((i) => ids[i]),
      bars: Object.fromEntries(ids.map((id, i) => [id, bars[i]])),
      ...(thumbs && { thumbs }),
      ...(table && { spans: Object.fromEntries(ids.map((id, i) => [id, table.spans[i]])), uneven: table.uneven }),
    };
  }

  /**
   * Arranges the screenshots one way round. If they only may belong together like this, it gives up as
   * soon as nothing speaks for it. Those of different sizes can lie on each other in more than one way.
   * Usually the first one is right.
   */
  private async attempt(task: Task, turned: boolean, from: number, to: number, isDoubtful = false): Promise<Attempt | null> {
    const tables = await this.tables(task, turned, (share) => task.progress(from + share * (to - from) * 0.3));
    const start = tables.length > 1 ? from + (to - from) * 0.3 : from;
    let best: Attempt | null = null;
    for (const [k, table] of tables.entries()) {
      if (table === null && best?.joins.some((j) => j.confidence === 'exact')) break;
      const next = await this.lay(task, turned, table, (share) => task.progress(start + ((k + share) / tables.length) * (to - start)), isDoubtful);
      if (next && (!best || isBetter(next, best))) best = next;
      if (next && isGood(next)) break;
    }
    return best;
  }

  /** The ways to lay out the screenshots. The last one, `null`, makes all of them equally wide. */
  private async tables(task: Task, turned: boolean, progress: (share: number) => void): Promise<(Table | null)[]> {
    const { ids } = this;
    const sizes = new Set(ids.map((id) => `${this.source(id).width} ${this.source(id).height}`));
    if (sizes.size < 2) return [null];
    const prints: Print[] = [];
    for (const [k, id] of ids.entries()) {
      const source = this.source(id);
      const [width, height] = turned ? [source.height, source.width] : [source.width, source.height];
      if (!source.prints.has(turned)) {
        const picture = (await this.platform.open(source.blob)).lay(width, height, turned);
        source.prints.set(turned, takePrint(width, height, (from, to) => picture.read(from, to)));
        picture.close();
      }
      prints.push(source.prints.get(turned)!);
      progress((k + 1) / ids.length);
      await this.platform.pause();
      check(task);
    }
    return [...waysToLay(prints), null];
  }

  private async lay(task: Task, turned: boolean, table: Table | null, progress: (share: number) => void, isDoubtful: boolean): Promise<Attempt | null> {
    const width = table?.width ?? commonWidth(this.ids.map((id) => this.source(id)[turned ? 'height' : 'width']));
    this.lookAt({ turned, width, table });
    const strips: Strip[] = [];
    for (const [k, id] of this.ids.entries()) {
      const source = this.source(id);
      const margins = table?.margins[k];
      const name = nameOf(width, turned, table?.spans[k], margins);
      const known = source.strips.get(name);
      const strip = known ?? makeStrip(await this.picture(id), margins);
      strips.push(strip);
      if (known) continue;
      if (source.strips.size > 3) source.strips.clear();
      source.strips.set(name, strip);
      check(task);
    }
    const aligner = new Aligner(strips, (share) => progress(share * 0.4), turned, this.landmarks());
    if (isDoubtful && !aligner.isRelated()) return null;
    return { ...aligner.arrange((share) => progress(0.4 + share * 0.6)), turned, width, table, strips, aligner };
  }

  /** Finds the scroll bar. Only where there may be one, the screenshots are looked at again, to the pixel. */
  private async thumbs(task: Task, { strips, bars, joins, table }: Attempt): Promise<Record<number, Thumb> | null> {
    // On pictures that were cut out by hand, every one has its edges somewhere else.
    const marks = table ? [] : Object.entries(findMarks(strips, bars, joins));
    const ways: Record<number, Thumb[]> = {};
    for (const [i, list] of marks) {
      const id = this.ids[Number(i)];
      const picture = await this.picture(id);
      const { width: full, height } = picture;
      const pixels = picture.read(0, height);
      ways[id] = measureThumb(list, strips[Number(i)].group, full, (left, width) => ({ width, height, data: columns(pixels, { left, width, full }) }));
      check(task);
    }
    const found = chooseThumbs(ways);
    return Object.keys(found).length > 0 ? found : null;
  }

  /** Where the screenshots are on pages that were watched, in rows as they are compared. */
  private landmarks(): (Landmark | null)[] {
    return this.ids.map((id) => {
      const { landmark, width, height } = this.source(id);
      return landmark && (landmark.turned ?? false) === this.turned ? { ...landmark, y: (landmark.y * this.rows(id)) / (this.turned ? width : height) } : null;
    });
  }

  /** Decides on an attempt. */
  private use(attempt: Attempt): void {
    this.lookAt(attempt);
    this.aligner = attempt.aligner;
    for (const [k, id] of this.ids.entries()) this.source(id).strip = attempt.strips[k];
  }

  /** From here on, the screenshots are seen like this. */
  private lookAt({ turned, width, table }: Pick<Attempt, 'turned' | 'width' | 'table'>): void {
    this.closeAll();
    this.aligner = null;
    this.phone = null;
    this.turned = turned;
    this.width = width;
    this.table = table;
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
    // This opens other screenshots, and only a few are kept open. So it comes first.
    const phone = await this.phoneWidth();
    const picture = await this.upright(id);
    const [across, down] = this.turned ? [y, x] : [x, y];
    const from = Math.max(0, Math.floor(down - phone * 0.7));
    const to = Math.min(picture.height, Math.ceil(down + phone * 0.7));
    const rect = pick({ width: picture.width, height: to - from, data: picture.read(from, to) }, across, down - from, phone);
    return rect && this.facing({ ...rect, y: rect.y + from });
  }

  async people(task: Task, ids: number[], beside: { left: number; right: number }, starts: Record<number, number>): Promise<Everybody> {
    // What is left and right of a chat, and what is above and below it, on a screenshot that is not turned.
    const bars = ids.map((id) => this.arranged().bars[this.index(id)]);
    const ends = { left: Math.max(...bars.map((b) => b.top)), right: Math.max(...bars.map((b) => b.bottom)) };
    const pixels = async (id: number): Promise<Pixels> => {
      const picture = await this.upright(id);
      return { width: picture.width, height: picture.height, data: picture.read(0, picture.height) };
    };
    const views = ids.map((id, k) => ({ image: id, ...(this.turned ? { top: beside.left, bottom: beside.right } : { top: bars[k].top, bottom: bars[k].bottom }), start: starts[id], pixels: () => pixels(id) }));
    const { people, title } = await findEverybody(views, await this.phoneWidth(), this.turned ? ends : beside, async (done) => {
      task.progress(done / ids.length);
      await this.platform.pause();
      check(task);
    });
    const placed = (places: Place[]): Place[] => places.map(({ image, rect }) => ({ image, rect: this.facing(rect) }));
    return { people: people.map((person) => ({ ...person, faces: placed(person.faces), names: placed(person.names) })), title: { ...title, places: placed(title.places) } };
  }

  async search(task: Task, { image, rect: area }: Place, images: number[]): Promise<Found> {
    const picture = await this.upright(image);
    const wanted = this.facing(area);
    const x = Math.max(0, Math.floor(wanted.x));
    const y = Math.max(0, Math.floor(wanted.y));
    const rect = { x, y, w: Math.min(picture.width, Math.ceil(wanted.x + wanted.w)) - x, h: Math.min(picture.height, Math.ceil(wanted.y + wanted.h)) - y };
    if (rect.w < 1 || rect.h < 1) return { places: [], tone: [0, 0, 0] };

    // A little more than the rectangle, because colours are averaged with the rows above and below.
    const top = Math.max(0, rect.y - 2);
    const bottom = Math.min(picture.height, rect.y + rect.h + 2);
    const around = { width: picture.width, height: bottom - top, data: picture.read(top, bottom) };
    const inside = columns(around.data, { left: rect.x, width: rect.w, full: around.width }).subarray((rect.y - top) * rect.w * 4, (rect.y - top + rect.h) * rect.w * 4);
    const places: Place[] = [{ image, rect: this.facing(rect) }];
    const patch = images.length > 0 ? makePatch(around, { ...rect, y: rect.y - top }) : null;
    if (patch) {
      const rests = restsOf(around, { ...rect, y: rect.y - top });
      let done = 0;
      for (const other of images) {
        const p = await this.upright(other);
        const all = searchable({ width: p.width, height: p.height, data: p.read(0, p.height) });
        const bars = this.turned ? NO_BARS : this.arranged().bars[this.index(other)];
        const hits = [...findSame(all, patch), ...findRests(all, rests, rect, bars.top, p.height - bars.bottom)];
        places.push(...hits.filter((hit) => other !== image || !overlaps(hit, rect)).map((hit) => ({ image: other, rect: this.facing(hit) })));
        task.progress(++done / images.length);
        await this.platform.pause();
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

  async save(task: Task, request: SaveRequest): Promise<Saved> {
    const { plan, covers, format, paper, name, profile, note } = request;
    const costs = this.costs(plan);
    const { width, height } = plan;
    const files: SavedFile[] = [];
    this.keepOpen = KEEP_OPEN;
    const starts = cut(costs, request);
    if (plan.turned) return this.saveTurned(task, request, starts);
    if (format === 'pdf') {
      const columns = paper === 'a4-2' ? 2 : 1;
      const layout = paper === 'long' ? longPage(width, height) : a4Pages(width, height, pages(costs, columnRows(width, columns)), columns);
      const writer = new PdfWriter(width, layout);
      await this.render(task, plan, covers, (rgba) => writer.write(rgba));
      return { files: [{ name: `${name}.pdf`, blob: await writer.finish(), height }], archive: null, pages: layout.length };
    }
    const make = (rows: number): RowWriter => (format === 'jpeg' ? new JpegWriter(width, rows, 92, profile) : new PngWriter(width, rows, profile, note));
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

  /** Draws all of it at once. */
  async draw(task: Task, plan: Plan): Promise<Pixels & { data: Uint8ClampedArray }> {
    const [width, height] = plan.turned ? [plan.height, plan.width] : [plan.width, plan.height];
    const data = new Uint8ClampedArray(width * height * 4);
    let at = 0;
    const write = async (rgba: Uint8ClampedArray): Promise<void> => {
      data.set(rgba, at);
      at += rgba.length;
    };
    this.keepOpen = KEEP_OPEN;
    if (plan.turned) await this.renderTurned(task, plan, [], 0, plan.height, write, task.progress);
    else await this.render(task, plan, [], write);
    return { width, height, data };
  }

  /**
   * The same for screenshots that are beside each other. Several files are cut from left to right.
   * Every screenshot is needed again and again, so more of them are kept open than usual.
   */
  private async saveTurned(task: Task, { plan, covers, format, name, profile }: SaveRequest, starts: number[]): Promise<Saved> {
    const files: SavedFile[] = [];
    const pieces = format === 'pdf' ? [0] : starts;
    this.keepOpen = Math.min(MOST_OPEN, plan.slices.length + 2);
    for (const [k, from] of pieces.entries()) {
      const to = pieces[k + 1] ?? plan.height;
      const writer = format === 'pdf' ? new PdfWriter(to - from, longPage(to - from, plan.width)) : format === 'jpeg' ? new JpegWriter(to - from, plan.width, 92, profile) : new PngWriter(to - from, plan.width, profile);
      await this.renderTurned(task, plan, covers, from, to, (rgba) => writer.write(rgba), (share) => task.progress((k + share) / pieces.length));
      const suffix = pieces.length > 1 ? `-${String(k + 1).padStart(String(pieces.length).length, '0')}` : '';
      files.push({ name: `${name}${suffix}.${format === 'jpeg' ? 'jpg' : format}`, blob: await writer.finish(), height: plan.width });
    }
    return { files, archive: files.length > 1 ? await zip(files) : null, pages: files.length };
  }

  /**
   * Produces what is between two rows of a turned plan, from top to bottom as it will be seen. Every
   * band of it runs through all screenshots.
   */
  private async renderTurned(task: Task, plan: Plan, covers: Cover[], from: number, to: number, write: (rgba: Uint8ClampedArray) => Promise<void>, progress: (share: number) => void): Promise<void> {
    const seen = covers.map((c): Cover => ({ ...c, ...turn(c) }));
    const width = to - from;
    for (let top = 0; top < plan.width; top += TALL_BAND) {
      const rows = Math.min(TALL_BAND, plan.width - top);
      const out = new Uint8ClampedArray(width * rows * 4);
      /** Copies columns of a screenshot to the place at which a row of the plan is seen, for all rows from `y0` up to `y1`, or `instead` of them. */
      const show = async (image: number, column: number, count: number, y: number, y0: number, y1: number, repeat = false, instead = -1): Promise<void> => {
        const [first, last] = [Math.max(y, from), Math.min(y + count, to)];
        const [upper, lower] = [Math.max(y0, plan.left + top), Math.min(y1, plan.left + top + rows)];
        if (first >= last || upper >= lower) return;
        const picture = await this.upright(image);
        // A single row can be drawn where another one is.
        const start = instead < 0 ? upper : instead;
        const own = picture.read(start, start + lower - upper);
        paintArea(own, { x: 0, y: start, w: picture.width, h: lower - upper }, seen.filter((c) => c.image === image));
        for (let row = upper; row < lower; row++) {
          const source = (row - upper) * picture.width;
          const target = ((row - plan.left - top) * width + first - from) * 4;
          if (repeat) for (let x = 0; x < last - first; x++) out.set(own.subarray((source + column) * 4, (source + column + 1) * 4), target + x * 4);
          else out.set(own.subarray((source + column + first - y) * 4, (source + column + last - y) * 4), target);
        }
      };
      for (const { image, from: column, to: end, y } of plan.slices) await show(image, column, end - column, y, plan.left, plan.left + plan.width);
      for (const { image, from: column, h, y, x, w, empty } of plan.patches) await show(image, column, h, y, x, x + w, empty);
      for (const { image, from: column, h, y, x, w, empty } of plan.wipes) {
        if (empty !== null) await show(image, empty, h, y, x, x + w, true);
        else for (let row = x; row < x + w; row++) await show(image, column, h, y, row, row + 1, false, x - 1);
      }
      for (const mark of plan.breaks) {
        for (let y = Math.max(mark.y, from); y < Math.min(mark.y + mark.height, to); y++) {
          for (let row = 0; row < rows; row++) out.set([...markColor(plan.width, mark.height, top + row, y - mark.y), 255], (row * width + y - from) * 4);
        }
      }
      await write(out);
      progress((top + rows) / plan.width);
      await this.platform.pause();
      check(task);
    }
  }

  /** Produces the finished picture from top to bottom. */
  private async render(task: Task, plan: Plan, covers: Cover[], write: (rgba: Uint8ClampedArray, y: number) => Promise<void>): Promise<void> {
    const { width, height } = plan;
    const emit = async (rgba: Uint8ClampedArray, y: number): Promise<void> => {
      await write(rgba, y);
      task.progress((y + rgba.length / (width * 4)) / height);
      await this.platform.pause();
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
        for (const wipe of plan.wipes) await this.wipe(rgba, plan, wipe, piece.y + row - from, rows);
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

  /** Removes what the scroll bar has left on rows `y0..y0 + rows` of the finished picture. */
  private async wipe(rgba: Uint8ClampedArray, { full }: Plan, { x, w, y, h, image, empty }: Wipe, y0: number, rows: number): Promise<void> {
    const [first, last] = [Math.max(y, y0), Math.min(y + h, y0 + rows)];
    if (first >= last) return;
    const track = empty === null ? null : (await this.picture(image)).read(empty, empty + 1).slice(x * 4, (x + w) * 4);
    for (let row = first; row < last; row++) {
      const at = ((row - y0) * full + x) * 4;
      if (track) rgba.set(track, at);
      else for (let k = 0; k < w; k++) rgba.copyWithin(at + k * 4, at - 4, at);
    }
  }

  /** How wide a phone would be on which things have the same size as here. One screenshot is enough to tell. */
  private async phoneWidth(): Promise<number> {
    if (this.phone === null) {
      const widths: number[] = [];
      for (const id of this.ids.filter((_, k) => k % Math.ceil(this.ids.length / MEASURED) === 0)) {
        const picture = await this.upright(id);
        const { width, height } = picture;
        widths.push(isPhone(picture) ? width : phoneWidth({ width, height, data: picture.read(0, height) }));
      }
      this.phone = commonPhoneWidth(widths);
    }
    return this.phone;
  }

  /** Turns a rectangle between a screenshot and the way it is seen here, if there is any difference. */
  private facing(rect: Rect): Rect {
    return this.turned ? turn(rect) : rect;
  }

  /** A screenshot that is never turned, for everything that has to do with text. */
  private upright(id: number): Promise<Picture> {
    return this.picture(id, false);
  }

  /** Decodes an image, or takes it from the few that are still open. */
  private async picture(id: number, turned = this.turned): Promise<Picture> {
    const key = turned ? `${id} turned` : `${id}`;
    const known = this.open.get(key);
    this.open.delete(key);
    const picture = known ?? (await this.decode(id, turned));
    this.open.set(key, picture);
    for (const [other, old] of this.open) {
      if (this.open.size <= this.keepOpen) break;
      old.close();
      this.open.delete(other);
    }
    return picture;
  }

  private async decode(id: number, turned: boolean): Promise<Picture> {
    const opened = await this.platform.open(this.source(id).blob);
    const span = this.table?.spans[this.index(id)];
    const area = span && { x: span.left, y: 0, w: span.width, h: this.rows(id) };
    if (turned === this.turned) return opened.lay(this.width, this.rows(id), turned, area, span?.color);
    return opened.lay(this.rows(id), this.width, turned, area && turn(area), span?.color);
  }

  private closeAll(): void {
    for (const picture of this.open.values()) picture.close();
    this.open.clear();
  }

  private rows(id: number): number {
    if (this.table) return this.table.rows[this.index(id)];
    const { width, height } = this.source(id);
    return Math.max(1, Math.round((this.turned ? width / height : height / width) * this.width));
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

/** What the strip of a screenshot depends on, as one word. */
function nameOf(width: number, turned = false, span?: Span, margins?: Margins): string {
  return [width, turned, span?.left, span?.width, ...Object.values(margins ?? {})].join(' ');
}

/** Makes the strip of a picture, or of the part of it that is left without its margins. */
function makeStrip(picture: Picture, margins?: Margins): Strip {
  const { left, right, top, bottom } = margins ?? NO_MARGINS;
  const [full, width, height] = [picture.width, picture.width - left - right, picture.height - top - bottom];
  const group = columnGroup(width);
  const cols = Math.max(1, Math.floor(width / group));
  const data = new Uint8Array(cols * height);
  for (let y = 0; y < height; y += 1024) {
    const rows = Math.min(1024, height - y);
    data.set(toStrip({ width, height: rows, data: columns(picture.read(top + y, top + y + rows), { left, width, full }) }, group).data, y * cols);
  }
  return { cols, rows: height, group, data, margins };
}

/** Leaves out what was cut off at both sides. */
function columns(rgba: Uint8ClampedArray, { left, width, full }: Pick<Plan, 'left' | 'width' | 'full'>): Uint8ClampedArray {
  if (width === full) return rgba;
  const rows = rgba.length / (full * 4);
  const out = new Uint8ClampedArray(rows * width * 4);
  for (let row = 0; row < rows; row++) out.set(rgba.subarray((row * full + left) * 4, (row * full + left + width) * 4), row * width * 4);
  return out;
}

/** Where every file begins. */
function cut(costs: Float32Array, { format, parts, most }: SaveRequest): number[] {
  const limit = format === 'jpeg' ? JPEG_LIMIT - 1000 : Infinity;
  return most ? pages(costs, Math.min(most, limit)) : split(costs, Math.max(parts, Math.ceil(costs.length / limit)));
}

function overlaps(a: Rect, b: Rect): boolean {
  return Math.abs(a.x - b.x) < Math.min(a.w, b.w) * 0.5 && Math.abs(a.y - b.y) < Math.min(a.h, b.h) * 0.5;
}

function check(task: Task): void {
  if (task.signal.aborted) throw new DOMException('Cancelled', 'AbortError');
}
