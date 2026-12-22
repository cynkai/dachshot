import type { Cover } from '../core/cover.ts';
import { SOLID, tileColor, tileSize } from '../core/cover.ts';
import { paintMark } from '../core/mark.ts';
import { type Place, type Plan, type Rect, sliceAt } from '../core/plan.ts';
import { h, icon } from './dom.ts';
import { t } from './language.ts';
import { type Doc, joinKey, type Shot } from './model.ts';

interface PreviewEvents {
  openJoin(position: number): void;
  tapCover(cover: Cover): void;
  tapSpot(place: Place, x: number, y: number): void;
  select(places: Place[]): void;
}

/** Distance a finger or mouse may move and still count as a tap. */
const TAP = 7;

const percent = (part: number, whole: number): string => `${(part / whole) * 100}%`;

/** Shows the finished picture. The browser draws the original files, only shifted and clipped. */
export class Preview {
  readonly element = h('div', { class: 'strip' });
  private readonly slices = new Map<number, HTMLElement>();
  private readonly events: PreviewEvents;
  private plan: Plan | null = null;
  private covers: Cover[] = [];
  private hiding = false;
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

  update(doc: Doc, plan: Plan, covers: Cover[], shots: Map<number, Shot>, hiding: boolean): void {
    this.plan = plan;
    this.covers = covers;
    this.hiding = hiding;
    const { element } = this;
    element.classList.toggle('hiding', hiding);
    element.setAttribute('role', 'group');
    element.setAttribute('aria-label', t.result);
    element.style.setProperty('aspect-ratio', `${plan.width} / ${plan.height}`);

    for (const [id, slice] of this.slices) {
      if (plan.slices.some((s) => s.image === id)) continue;
      slice.remove();
      this.slices.delete(id);
    }
    const parts: { y: number; node: HTMLElement }[] = plan.slices.map(({ image, from, to, y }, k) => {
      let slice = this.slices.get(image);
      if (!slice) {
        const lazy = plan.slices.length > 12;
        slice = h('div', { class: 'slice' }, h('img', { src: shots.get(image)!.url, alt: '', draggable: 'false', decoding: 'async', loading: lazy ? 'lazy' : 'eager', width: doc.width, height: doc.rows[image] }));
        this.slices.set(image, slice);
      }
      // Two extra rows hide the hairline that rounding would leave above the next piece.
      const extra = k < plan.slices.length - 1 ? 2 : 0;
      const shown = to - from + extra;
      slice.style.setProperty('top', percent(y, plan.height));
      slice.style.setProperty('height', percent(shown, plan.height));
      const [picture, ...old] = [...slice.children] as HTMLElement[];
      picture.style.setProperty('transform', `translateY(-${percent(from, doc.rows[image])})`);
      old.forEach((node) => node.remove());
      for (const cover of covers) {
        if (cover.image !== image || cover.y >= to + extra || cover.y + cover.h <= from) continue;
        const node = coverElement(cover);
        node.style.setProperty('left', percent(cover.x, plan.width));
        node.style.setProperty('width', percent(cover.w, plan.width));
        node.style.setProperty('top', percent(cover.y - from, shown));
        node.style.setProperty('height', percent(cover.h, shown));
        slice.append(node);
      }
      return { y, node: slice };
    });
    for (const mark of plan.breaks) {
      const canvas = markElement(plan.width, mark.height);
      canvas.style.setProperty('top', percent(mark.y, plan.height));
      canvas.style.setProperty('height', percent(mark.height, plan.height));
      parts.push({ y: mark.y, node: canvas });
    }
    parts.sort((a, b) => a.y - b.y);
    element.replaceChildren(...parts.map((p) => p.node), ...this.joinButtons(doc, plan));
  }

  /** Where a join is on the page, for scrolling to it. */
  joinElement(position: number): HTMLElement | null {
    return this.element.querySelector(`[data-join="${position}"]`);
  }

  private joinButtons(doc: Doc, plan: Plan): HTMLElement[] {
    return doc.joins.map((join, k) => {
      const gap = plan.breaks.find((b) => {
        const upper = plan.slices.find((s) => s.image === join.upper);
        return upper !== undefined && b.y === upper.y + upper.to - upper.from;
      });
      const lower = plan.slices.find((s) => s.image === join.lower);
      const y = join.confidence === 'none' && gap ? gap.y + gap.height / 2 : (lower?.y ?? 0);
      const state = join.confidence === 'exact' ? 'exact' : doc.approved.includes(joinKey(join)) ? 'approved' : join.confidence;
      const label = t.openJoin(k + 1, k + 2);
      const node = h('button', { type: 'button', class: `join join-${state}`, 'data-join': k, 'aria-label': label, title: label, onclick: () => this.events.openJoin(k) }, state === 'exact' ? null : icon(state === 'approved' ? 'check' : state === 'none' ? 'gap' : 'question'));
      node.style.setProperty('top', percent(y, plan.height));
      return node;
    });
  }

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
    if (!this.hiding || event.button !== 0 || (event.target as Element).closest('button')) return;
    this.start = { x: event.clientX, y: event.clientY, id: event.pointerId };
  }

  private move(event: PointerEvent): void {
    const { start, element } = this;
    if (!start || event.pointerId !== start.id) return;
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
    if (!drawn) {
      const slice = sliceAt(plan, end.y);
      if (!slice) return;
      const y = end.y - slice.y + slice.from;
      const cover = this.covers.find((c) => c.image === slice.image && end.x >= c.x && end.x < c.x + c.w && y >= c.y && y < c.y + c.h);
      if (cover) this.events.tapCover(cover);
      else this.events.tapSpot({ image: slice.image, rect: { x: end.x, y, w: 0, h: 0 } }, event.clientX, event.clientY);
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
  return plan.slices.flatMap(({ image, from, to, y }) => {
    const top = Math.max(area.y, y);
    const bottom = Math.min(area.y + area.h, y + to - from);
    if (bottom - top < 1 || area.w < 1) return [];
    return [{ image, rect: { x: Math.round(area.x), y: Math.round(top - y + from), w: Math.round(area.w), h: Math.round(bottom - top) } }];
  });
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
