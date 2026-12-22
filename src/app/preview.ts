import type { Cover } from '../core/cover.ts';
import { SOLID, tileColor, tileSize } from '../core/cover.ts';
import { paintMark } from '../core/mark.ts';
import { type Edge, locate, type Patch, patchAt, type Place, type Plan, type Rect, sliceAt } from '../core/plan.ts';
import { type CutEvents, cutLayer } from './cut-layer.ts';
import { h, icon } from './dom.ts';
import { t } from './language.ts';
import { type Doc, joinKey, type Shot } from './model.ts';

interface PreviewEvents extends CutEvents {
  openJoin(position: number): void;
  /** Somebody wants to know about a part that was taken out. */
  openCut(cut: number): void;
  tapCover(cover: Cover): void;
  tapSpot(place: Place, x: number, y: number): void;
  /** There was nothing at all in that place. */
  tapNothing(): void;
  select(places: Place[]): void;
  /** A row was pointed at while cutting. */
  cutAt(y: number): void;
}

/** What a tap on the picture does: nothing, hiding something, or placing a line at which it is cut. */
export type Mode = 'look' | 'hide' | 'cut';

/** Distance a finger or mouse may move and still count as a tap. */
const TAP = 7;

const percent = (part: number, whole: number): string => `${(part / whole) * 100}%`;

/** Shows the finished picture. The browser draws the original files, only shifted and clipped. */
export class Preview {
  readonly element = h('div', { class: 'strip' });
  /** One element for every run of rows. Cutting out something in the middle makes two runs of one screenshot. */
  private readonly slices = new Map<string, HTMLElement>();
  /** The same for columns that do not scroll. */
  private readonly patches = new Map<string, HTMLElement>();
  private readonly events: PreviewEvents;
  private doc: Doc | null = null;
  private plan: Plan | null = null;
  private covers: Cover[] = [];
  private mode: Mode = 'look';
  private start: { x: number; y: number; id: number } | null = null;
  private selection: HTMLElement | null = null;

  constructor(events: PreviewEvents) {
    this.events = events;
    const { element } = this;
    element.addEventListener('pointerdown', (e) => this.down(e));
    element.addEventListener('pointermove', (e) => this.move(e));
    element.addEventListener('pointerup', (e) => this.up(e));
    element.addEventListener('pointercancel', () => this.reset());
    element.addEventListener('dragstart', (e) => e.preventDefault());
  }

  update(doc: Doc, plan: Plan, covers: Cover[], shots: Map<number, Shot>, mode: Mode, lines: Edge[]): void {
    const hold = this.hold();
    this.doc = doc;
    this.plan = plan;
    this.covers = covers;
    this.mode = mode;
    const { element } = this;
    element.dataset.mode = mode;
    element.setAttribute('role', 'group');
    element.setAttribute('aria-label', t.result);
    element.style.setProperty('aspect-ratio', `${plan.width} / ${plan.height}`);

    const used = new Set<string>();
    const parts: { y: number; node: HTMLElement }[] = plan.slices.map(({ image, from, to, y }, k) => {
      let key = `${image}`;
      while (used.has(key)) key += '+';
      used.add(key);
      let slice = this.slices.get(key);
      if (!slice) {
        const lazy = plan.slices.length > 12;
        slice = h('div', { class: 'slice' }, h('img', { src: shots.get(image)!.url, alt: '', draggable: 'false', decoding: 'async', loading: lazy ? 'lazy' : 'eager', width: doc.width, height: doc.rows[image] }));
        this.slices.set(key, slice);
      }
      // Two extra rows hide the hairline that rounding would leave above the next piece.
      const extra = k < plan.slices.length - 1 ? 2 : 0;
      const shown = to - from + extra;
      slice.style.setProperty('top', percent(y, plan.height));
      slice.style.setProperty('height', percent(shown, plan.height));
      const [picture, ...old] = [...slice.children] as HTMLElement[];
      picture.style.setProperty('width', percent(plan.full, plan.width));
      picture.style.setProperty('transform', `translate(-${percent(plan.left, plan.full)}, -${percent(from, doc.rows[image])})`);
      old.forEach((node) => node.remove());
      slice.append(...coverElements(covers, image, { x: plan.left, y: from, w: plan.width, h: shown }));
      return { y, node: slice };
    });
    const patches = this.patchElements(doc, plan, covers, shots);
    for (const mark of plan.breaks) {
      const canvas = markElement(plan.width, mark.height);
      canvas.style.setProperty('top', percent(mark.y, plan.height));
      canvas.style.setProperty('height', percent(mark.height, plan.height));
      parts.push({ y: mark.y, node: canvas });
    }
    for (const key of this.slices.keys()) if (!used.has(key)) this.slices.delete(key);
    parts.sort((a, b) => a.y - b.y);
    const layer = mode === 'cut' ? cutLayer(element, plan, doc.trim, lines.map((edge) => locate(edge, plan, doc)), this.events) : [...this.joinButtons(doc, plan), ...this.cutButtons(plan)];
    const focused = element.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.side : undefined;
    element.replaceChildren(...parts.map((p) => p.node), ...patches, ...layer);
    if (focused) element.querySelector<HTMLElement>(`[data-side="${focused}"]`)?.focus({ preventScroll: true });
    hold();
  }

  /** Pieces of columns that do not scroll, which are drawn over the slices. */
  private patchElements(doc: Doc, plan: Plan, covers: Cover[], shots: Map<number, Shot>): HTMLElement[] {
    const used = new Set<string>();
    const nodes = plan.patches.map((patch) => {
      const { image, x, w, y, h: height, from, empty } = patch;
      let key = `${image} ${x} ${w} ${empty ? from : ''}`;
      while (used.has(key)) key += '+';
      used.add(key);
      let node = this.patches.get(key);
      if (!node) {
        const { url } = shots.get(image)!;
        node = h('div', { class: 'slice patch' }, empty ? emptyRow(url, doc.width, patch) : h('img', { src: url, alt: '', draggable: 'false', decoding: 'async', width: doc.width, height: doc.rows[image] }));
        this.patches.set(key, node);
      }
      // Like the slices, a piece reaches a little below the next one.
      const shown = height + (y + height < plan.height ? 2 : 0);
      node.style.setProperty('left', percent(x - plan.left, plan.width));
      node.style.setProperty('width', percent(w, plan.width));
      node.style.setProperty('top', percent(y, plan.height));
      node.style.setProperty('height', percent(shown, plan.height));
      const [picture, ...old] = [...node.children] as HTMLElement[];
      old.forEach((o) => o.remove());
      if (empty) return node;
      picture.style.setProperty('width', percent(plan.full, w));
      picture.style.setProperty('transform', `translate(-${percent(x, plan.full)}, -${percent(from, doc.rows[image])})`);
      node.append(...coverElements(covers, image, { x, y: from, w, h: shown }));
      return node;
    });
    for (const key of this.patches.keys()) if (!used.has(key)) this.patches.delete(key);
    return nodes;
  }

  /** Remembers what is in the middle of the screen. The function that comes back puts it there again. */
  private hold(): () => void {
    const { doc, plan, element } = this;
    const middle = innerHeight / 2;
    const box = element.getBoundingClientRect();
    if (!doc || !plan || !element.isConnected || box.top > middle || box.bottom < middle) return () => {};
    const y = ((middle - box.top) / box.height) * plan.height;
    const slice = sliceAt(plan, y) ?? plan.slices[0];
    const edge = { image: slice.image, row: y - slice.y + slice.from };
    return () => {
      if (!this.doc!.order.includes(edge.image)) return;
      const now = element.getBoundingClientRect();
      const at = now.top + (locate(edge, this.plan!, this.doc!) / this.plan!.height) * now.height;
      if (Math.abs(at - middle) > 1) scrollBy({ top: at - middle, behavior: 'instant' });
    };
  }

  private cutButtons(plan: Plan): HTMLElement[] {
    return plan.breaks.flatMap(({ y, height, cut }) => {
      if (cut === undefined) return [];
      const node = h('button', { type: 'button', class: 'join join-cut', 'aria-label': t.cutHere, title: t.cutHere, onclick: () => this.events.openCut(cut) }, icon('cut'));
      node.style.setProperty('top', percent(y + height / 2, plan.height));
      return [node];
    });
  }

  /** Where a join is on the page, for scrolling to it. */
  joinElement(position: number): HTMLElement | null {
    return this.element.querySelector(`[data-join="${position}"]`);
  }

  private joinButtons(doc: Doc, plan: Plan): HTMLElement[] {
    return doc.joins.flatMap((join, k) => {
      const seam = plan.seams[k];
      if (seam === null) return [];
      const gap = plan.breaks.find((b) => b.cut === undefined && b.y === seam);
      const y = join.confidence === 'none' && gap ? gap.y + gap.height / 2 : seam;
      const state = join.confidence === 'exact' ? 'exact' : doc.approved.includes(joinKey(join)) ? 'approved' : join.confidence;
      const label = t.openJoin(k + 1, k + 2);
      const node = h('button', { type: 'button', class: `join join-${state}`, 'data-join': k, 'aria-label': label, title: label, onclick: () => this.events.openJoin(k) }, state === 'exact' ? null : icon(state === 'approved' ? 'check' : state === 'none' ? 'gap' : 'question'));
      node.style.setProperty('top', percent(y, plan.height));
      return [node];
    });
  }

  /** The place in the finished picture at which an event happened. */
  private at(event: PointerEvent): { x: number; y: number } {
    const box = this.element.getBoundingClientRect();
    const plan = this.plan!;
    const clamp = (v: number, most: number): number => Math.max(0, Math.min(most, v));
    return {
      x: clamp(((event.clientX - box.left) / box.width) * plan.width, plan.width),
      y: clamp(((event.clientY - box.top) / box.height) * plan.height, plan.height - 1),
    };
  }

  private down(event: PointerEvent): void {
    if (this.mode === 'look' || event.button !== 0 || (event.target as Element).closest('button, .cut-line, .side-grip')) return;
    this.start = { x: event.clientX, y: event.clientY, id: event.pointerId };
  }

  private move(event: PointerEvent): void {
    const { start, element } = this;
    if (!start || event.pointerId !== start.id || this.mode !== 'hide') return;
    if (!this.selection) {
      if (Math.hypot(event.clientX - start.x, event.clientY - start.y) < TAP) return;
      this.selection = h('div', { class: 'selection' });
      element.append(this.selection);
      element.setPointerCapture(event.pointerId);
    }
    const box = element.getBoundingClientRect();
    const [x0, x1] = [start.x, event.clientX].map((x) => Math.max(0, Math.min(box.width, x - box.left))).sort((a, b) => a - b);
    const [y0, y1] = [start.y, event.clientY].map((y) => Math.max(0, Math.min(box.height, y - box.top))).sort((a, b) => a - b);
    const { style } = this.selection;
    style.setProperty('left', `${x0}px`);
    style.setProperty('top', `${y0}px`);
    style.setProperty('width', `${x1 - x0}px`);
    style.setProperty('height', `${y1 - y0}px`);
  }

  private up(event: PointerEvent): void {
    const { start, plan } = this;
    if (!start || !plan || event.pointerId !== start.id) return;
    const drawn = this.selection !== null;
    this.reset();
    const end = this.at(event);
    if (this.mode === 'cut') {
      if (Math.hypot(event.clientX - start.x, event.clientY - start.y) < TAP) this.events.cutAt(end.y);
      return;
    }
    if (!drawn) {
      const patch = patchAt(plan, end.x, end.y);
      if (patch?.empty) {
        this.events.tapNothing();
        return;
      }
      const piece = patch ?? sliceAt(plan, end.y);
      if (!piece) return;
      const [x, y] = [end.x + plan.left, end.y - piece.y + piece.from];
      const cover = this.covers.find((c) => c.image === piece.image && x >= c.x && x < c.x + c.w && y >= c.y && y < c.y + c.h);
      if (cover) this.events.tapCover(cover);
      else this.events.tapSpot({ image: piece.image, rect: { x, y, w: 0, h: 0 } }, event.clientX, event.clientY);
      return;
    }
    const from = this.at({ clientX: start.x, clientY: start.y } as PointerEvent);
    const rect = { x: Math.min(from.x, end.x), y: Math.min(from.y, end.y), w: Math.abs(from.x - end.x), h: Math.abs(from.y - end.y) };
    this.events.select(placesIn(plan, rect));
  }

  private reset(): void {
    this.start = null;
    this.selection?.remove();
    this.selection = null;
  }
}

/** Translates an area of the finished picture into areas of the screenshots it is made of. */
export function placesIn(plan: Plan, area: Rect): Place[] {
  const [left, right] = [area.x + plan.left, area.x + plan.left + area.w];
  const part = (image: number, x0: number, x1: number, top: number, bottom: number, shift: number): Place[] =>
    bottom - top < 1 || x1 - x0 < 1 ? [] : [{ image, rect: { x: Math.round(x0), y: Math.round(top + shift), w: Math.round(x1 - x0), h: Math.round(bottom - top) } }];
  const slices = plan.slices.flatMap(({ image, from, to, y }) => {
    const [top, bottom] = [Math.max(area.y, y), Math.min(area.y + area.h, y + to - from)];
    // What is below a column that is drawn over the slice was not meant.
    const over = plan.patches.filter((p) => p.y < bottom && p.y + p.h > top);
    const x0 = Math.max(left, ...over.filter((p) => p.x === 0).map((p) => p.w));
    const x1 = Math.min(right, ...over.filter((p) => p.x > 0).map((p) => p.x));
    return part(image, x0, x1, top, bottom, from - y);
  });
  const patches = plan.patches.flatMap((p) => (p.empty ? [] : part(p.image, Math.max(left, p.x), Math.min(right, p.x + p.w), Math.max(area.y, p.y), Math.min(area.y + area.h, p.y + p.h), p.from - p.y)));
  return [...slices, ...patches];
}

/** Everything that is hidden within an area of a screenshot, placed in an element that shows this area. */
function coverElements(covers: Cover[], image: number, area: Rect): HTMLElement[] {
  return covers
    .filter((c) => c.image === image && c.y < area.y + area.h && c.y + c.h > area.y && c.x < area.x + area.w && c.x + c.w > area.x)
    .map((cover) => {
      const node = coverElement(cover);
      node.style.setProperty('left', percent(cover.x - area.x, area.w));
      node.style.setProperty('width', percent(cover.w, area.w));
      node.style.setProperty('top', percent(cover.y - area.y, area.h));
      node.style.setProperty('height', percent(cover.h, area.h));
      return node;
    });
}

/** One row of a screenshot, which the browser draws out to any height. */
function emptyRow(url: string, full: number, { x, w, from }: Patch): HTMLCanvasElement {
  const canvas = h('canvas', { width: w, height: 1 });
  const image = new Image();
  image.src = url;
  void image.decode().then(
    () => {
      const scale = image.naturalWidth / full;
      canvas.getContext('2d')!.drawImage(image, x * scale, from * scale, w * scale, 1, 0, 0, w, 1);
    },
    () => {},
  );
  return canvas;
}

function coverElement(cover: Cover): HTMLElement {
  if (cover.style === 'solid') {
    const node = h('div', { class: 'cover' });
    node.style.setProperty('background', `rgb(${SOLID.join(' ')})`);
    return node;
  }
  const tile = tileSize(cover);
  const columns = Math.ceil(cover.w / tile);
  const rows = Math.ceil(cover.h / tile);
  const canvas = h('canvas', { class: 'tiles', width: columns, height: rows });
  const context = canvas.getContext('2d')!;
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      context.fillStyle = `rgb(${tileColor(cover, column, row).join(' ')})`;
      context.fillRect(column, row, 1, 1);
    }
  }
  // Tiles at the right and bottom are cut off, so the canvas is a little larger than the cover.
  canvas.style.setProperty('width', percent(columns * tile, cover.w));
  canvas.style.setProperty('height', percent(rows * tile, cover.h));
  return h('div', { class: 'cover' }, canvas);
}

function markElement(width: number, height: number): HTMLElement {
  const scale = Math.min(1, 900 / width);
  const w = Math.round(width * scale);
  const rows = Math.max(8, Math.round(height * scale));
  const canvas = h('canvas', { class: 'mark', width: w, height: rows, role: 'img', 'aria-label': t.missingHere });
  const context = canvas.getContext('2d')!;
  const pixels = context.createImageData(w, rows);
  paintMark(pixels.data, w, rows, 0, rows);
  context.putImageData(pixels, 0, 0);
  return canvas;
}
