import type { Cover } from '../core/cover.ts';
import { SOLID, tileColor, tileSize } from '../core/cover.ts';
import { markColor } from '../core/mark.ts';
import { type Edge, locate, patchAt, type Place, type Plan, type Rect, sliceAt, turn } from '../core/plan.ts';
import { type CutEvents, cutLayer } from './cut-layer.ts';
import { h, icon } from './dom.ts';
import { t } from './language.ts';
import { type Doc, joinKey, type Shot, spanOf } from './model.ts';

interface PreviewEvents extends CutEvents {
  openJoin(position: number): void;
  /** Somebody wants to know about a part that was taken out. */
  openCut(cut: number): void;
  tapCover(cover: Cover): void;
  tapSpot(place: Place): void;
  /** There was nothing at all in that place. */
  tapNothing(): void;
  select(places: Place[]): void;
  /** A row was pointed at while cutting. */
  cutAt(y: number): void;
  /** Somebody begins to point at the picture with the keyboard. */
  aim(): void;
}

/** What a tap on the picture does: nothing, hiding something, or placing a line at which it is cut. */
export type Mode = 'look' | 'hide' | 'cut';

/** Distance a finger or mouse may move and still count as a tap. */
const TAP = 7;
/** Distance that an arrow key moves what it points at. */
const STEP = 8;

const percent = (part: number, whole: number): string => `${(part / whole) * 100}%`;

/** Puts an element to where an area of the finished picture is seen. */
export function put(node: HTMLElement, area: Partial<Rect>, plan: Pick<Plan, 'width' | 'height' | 'turned'>): void {
  const { x = 0, y = 0, w = plan.width, h: rows = plan.height } = area;
  const [along, across] = [
    [percent(y, plan.height), percent(rows, plan.height)],
    [percent(x, plan.width), percent(w, plan.width)],
  ];
  const [[left, width], [top, height]] = plan.turned ? [along, across] : [across, along];
  for (const [name, value] of Object.entries({ left, width, top, height })) node.style.setProperty(name, value);
}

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
  /** Where the keyboard points at in the finished picture, and where an area begins that is being selected with it. */
  private aim: { x: number; y: number; from: { x: number; y: number } | null } | null = null;

  constructor(events: PreviewEvents) {
    this.events = events;
    const { element } = this;
    element.addEventListener('pointerdown', (e) => this.down(e));
    element.addEventListener('pointermove', (e) => this.move(e));
    element.addEventListener('pointerup', (e) => this.up(e));
    element.addEventListener('pointercancel', () => this.reset());
    element.addEventListener('dragstart', (e) => e.preventDefault());
    element.addEventListener('keydown', (e) => this.key(e));
    element.addEventListener('focus', () => element.matches(':focus-visible') && this.startAim());
    element.addEventListener('blur', () => this.stopAim());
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
    element.toggleAttribute('data-turned', plan.turned);
    element.style.setProperty('--shape', String(plan.turned ? plan.height / plan.width : plan.width / plan.height));

    const used = new Set<string>();
    const parts: { y: number; node: HTMLElement }[] = plan.slices.map(({ image, from, to, y }, k) => {
      let key = `${image}`;
      while (used.has(key)) key += '+';
      used.add(key);
      let slice = this.slices.get(key);
      if (!slice) {
        const lazy = plan.slices.length > 12;
        slice = h('div', { class: 'slice' }, h('img', { src: shots.get(image)!.url, alt: '', draggable: 'false', decoding: 'async', loading: lazy ? 'lazy' : 'eager' }));
        this.slices.set(key, slice);
      }
      // Two extra rows hide the hairline that rounding would leave above the next piece.
      const extra = k < plan.slices.length - 1 ? 2 : 0;
      const shown = to - from + extra;
      put(slice, { y, h: shown }, plan);
      fill(slice, doc, image, { x: plan.left, y: from, w: plan.width, h: shown }, covers);
      return { y, node: slice };
    });
    const patches = this.patchElements(doc, plan, covers, shots);
    for (const mark of plan.breaks) {
      const canvas = markElement(plan.width, mark.height, plan.turned);
      put(canvas, { y: mark.y, h: mark.height }, plan);
      parts.push({ y: mark.y, node: canvas });
    }
    for (const key of this.slices.keys()) if (!used.has(key)) this.slices.delete(key);
    parts.sort((a, b) => a.y - b.y);
    const layer = mode === 'cut' ? cutLayer(element, plan, doc.trim, lines.map((edge) => locate(edge, plan, doc)), this.events) : [...this.joinButtons(doc, plan), ...this.cutButtons(plan)];
    const focused = element.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.side : undefined;
    element.replaceChildren(...parts.map((p) => p.node), ...patches, ...layer);
    if (focused) element.querySelector<HTMLElement>(`[data-side="${focused}"]`)?.focus({ preventScroll: true });
    if (mode === 'look') element.removeAttribute('tabindex');
    else element.tabIndex = 0;
    hold();
    if (mode === 'look') this.stopAim();
    else this.drawAim();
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
        node = h('div', { class: 'slice patch' }, empty ? stretched(url, doc, image, { x, y: from, w, h: 1 }) : h('img', { src: url, alt: '', draggable: 'false', decoding: 'async' }));
        this.patches.set(key, node);
      }
      // Like the slices, a piece reaches a little below the next one.
      const shown = height + (y + height < plan.height ? 2 : 0);
      put(node, { x: x - plan.left, w, y, h: shown }, plan);
      if (!empty) fill(node, doc, image, { x, y: from, w, h: shown }, covers);
      return node;
    });
    // The scroll bar would be there again and again.
    for (const { image, x, w, y, h: height, from, empty } of plan.wipes) {
      const area = empty === null ? { x: x - 1, y: from, w: 1, h: height } : { x, y: empty, w, h: 1 };
      const key = `wipe ${image} ${Object.values(area).join(' ')} ${y}`;
      used.add(key);
      const node = this.patches.get(key) ?? h('div', { class: 'slice patch' }, stretched(shots.get(image)!.url, doc, image, area));
      this.patches.set(key, node);
      put(node, { x: x - plan.left, w, y, h: height }, plan);
      nodes.push(node);
    }
    for (const key of this.patches.keys()) if (!used.has(key)) this.patches.delete(key);
    return nodes;
  }

  /** Remembers what is in the middle of the screen. The function that comes back puts it there again. */
  private hold(): () => void {
    const { doc, plan, element } = this;
    const middle = innerHeight / 2;
    const box = element.getBoundingClientRect();
    if (!doc || !plan || plan.turned || !element.isConnected || box.top > middle || box.bottom < middle) return () => {};
    const y = ((middle - box.top) / box.height) * plan.height;
    const slice = sliceAt(plan, y) ?? plan.slices[0];
    const edge = { image: slice.image, row: y - slice.y + slice.from };
    return () => {
      if (this.plan!.turned || !this.doc!.order.includes(edge.image)) return;
      const now = element.getBoundingClientRect();
      const at = now.top + (locate(edge, this.plan!, this.doc!) / this.plan!.height) * now.height;
      if (Math.abs(at - middle) > 1) scrollBy({ top: at - middle, behavior: 'instant' });
    };
  }

  private cutButtons(plan: Plan): HTMLElement[] {
    return plan.breaks.flatMap(({ y, height, cut }) => {
      if (cut === undefined) return [];
      const node = h('button', { type: 'button', class: 'join join-cut', 'aria-label': t.cutHere, title: t.cutHere, onclick: () => this.events.openCut(cut) }, icon('cut'));
      node.style.setProperty(plan.turned ? 'left' : 'top', percent(y + height / 2, plan.height));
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
      node.style.setProperty(plan.turned ? 'left' : 'top', percent(y, plan.height));
      return [node];
    });
  }

  /** The place in the finished picture at which an event happened. */
  private at(event: { clientX: number; clientY: number }): { x: number; y: number } {
    const box = this.element.getBoundingClientRect();
    const plan = this.plan!;
    const clamp = (v: number, most: number): number => Math.max(0, Math.min(most, v));
    const [right, down] = [(event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height];
    const [across, along] = plan.turned ? [down, right] : [right, down];
    return { x: clamp(across * plan.width, plan.width), y: clamp(along * plan.height, plan.height - 1) };
  }

  private down(event: PointerEvent): void {
    this.stopAim();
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
    if (drawn) this.events.select(placesIn(plan, between(this.at({ clientX: start.x, clientY: start.y }), end)));
    else this.tap(end);
  }

  /** Hides what is in a place, or offers to show it again. */
  private tap(at: { x: number; y: number }): void {
    const plan = this.plan!;
    const patch = patchAt(plan, at.x, at.y);
    if (patch?.empty) {
      this.events.tapNothing();
      return;
    }
    const piece = patch ?? sliceAt(plan, at.y);
    if (!piece) return;
    const [x, y] = [at.x + plan.left, at.y - piece.y + piece.from];
    const cover = this.covers.find((c) => c.image === piece.image && x >= c.x && x < c.x + c.w && y >= c.y && y < c.y + c.h);
    if (cover) this.events.tapCover(cover);
    else this.events.tapSpot({ image: piece.image, rect: { x, y, w: 0, h: 0 } });
  }

  // ---- The same with the keyboard

  /** Points at the middle of what can be seen of the picture. From there, the arrow keys go on. */
  startAim(): void {
    if (this.aim || this.mode === 'look') return;
    const box = this.element.getBoundingClientRect();
    const middle = (from: number, to: number, end: number): number => (Math.max(0, from) + Math.min(end, to)) / 2;
    this.aim = { ...this.at({ clientX: middle(box.left, box.right, innerWidth), clientY: middle(box.top, box.bottom, innerHeight) }), from: null };
    this.element.focus({ preventScroll: true });
    this.drawAim();
    this.events.aim();
  }

  private stopAim(): void {
    this.aim = null;
    this.drawAim();
  }

  private drawAim(): void {
    const { aim, plan, element } = this;
    element.querySelectorAll('.aim').forEach((node) => node.remove());
    if (!aim || !plan) return;
    [aim.x, aim.y] = [Math.min(aim.x, plan.width - 1), Math.min(aim.y, plan.height - 1)];
    const point = h('div', { class: 'aim' });
    // A cut goes from one side to the other.
    put(point, this.mode === 'cut' ? { y: aim.y, h: 0 } : { x: aim.x, y: aim.y, w: 0, h: 0 }, plan);
    if (aim.from) {
      const area = h('div', { class: 'aim selection' });
      put(area, between(aim.from, aim), plan);
      element.append(area);
    }
    element.append(point);
  }

  private key(event: KeyboardEvent): void {
    const { aim, plan, element, mode } = this;
    if (!aim || !plan || event.target !== element || event.ctrlKey || event.metaKey || event.altKey) return;
    const page = innerHeight * 0.6;
    const by = ({ ArrowLeft: [-STEP, 0], ArrowRight: [STEP, 0], ArrowUp: [0, -STEP], ArrowDown: [0, STEP], PageUp: [0, -page], PageDown: [0, page] } as Record<string, [number, number]>)[event.key];
    if (by) {
      const box = element.getBoundingClientRect();
      const [right, down] = [by[0] / box.width, by[1] / box.height];
      const [across, along] = plan.turned ? [down, right] : [right, down];
      aim.from = event.shiftKey && mode === 'hide' ? (aim.from ?? { x: aim.x, y: aim.y }) : null;
      aim.x = Math.max(0, Math.min(plan.width - 1, aim.x + across * plan.width));
      aim.y = Math.max(0, Math.min(plan.height - 1, aim.y + along * plan.height));
      this.drawAim();
      element.querySelector('.aim:last-child')!.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
    } else if (event.key === 'Enter' || event.key === ' ') {
      const { from } = aim;
      aim.from = null;
      this.drawAim();
      if (mode === 'cut') this.events.cutAt(aim.y);
      else if (from) this.events.select(placesIn(plan, between(from, aim)));
      else this.tap(aim);
    } else if (event.key === 'Escape' && aim.from) {
      aim.from = null;
      this.drawAim();
      event.stopPropagation();
    } else return;
    event.preventDefault();
  }

  private reset(): void {
    this.start = null;
    this.selection?.remove();
    this.selection = null;
  }
}

/** The area between two corners. */
function between(a: { x: number; y: number }, b: { x: number; y: number }): Rect {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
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

/** Moves the picture in an element so that it shows an area of the screenshot, and lays over it what is hidden there. */
function fill(node: HTMLElement, doc: Doc, image: number, area: Rect, covers: Cover[]): void {
  // The screenshot itself is never turned, so this works with what one sees of it.
  const look = (rect: Rect): Rect => (doc.turned ? turn(rect) : rect);
  const span = spanOf(doc, image);
  const [seen, whole] = [look(area), look({ x: span.left, y: 0, w: span.width, h: doc.rows[image] })];
  const [picture, ...old] = [...node.children] as HTMLImageElement[];
  old.forEach((cover) => cover.remove());
  [picture.width, picture.height] = [whole.w, whole.h];
  picture.style.setProperty('width', percent(whole.w, seen.w));
  picture.style.setProperty('transform', `translate(${percent(whole.x - seen.x, whole.w)}, ${percent(whole.y - seen.y, whole.h)})`);
  // Only one that was cut out by hand can end before the others do.
  const color = doc.spans?.[image].color;
  if (color) node.style.setProperty('background', `rgb(${color.join(' ')})`);
  else node.style.removeProperty('background');
  for (const cover of covers) {
    const { x, y, w, h } = look(cover);
    if (cover.image !== image || y >= seen.y + seen.h || y + h <= seen.y || x >= seen.x + seen.w || x + w <= seen.x) continue;
    const element = coverElement({ ...cover, x, y, w, h });
    put(element, { x: x - seen.x, y: y - seen.y, w, h }, { width: seen.w, height: seen.h, turned: false });
    node.append(element);
  }
}

/** One row or one column of a screenshot, which the browser draws out to any height or width. */
function stretched(url: string, doc: Doc, id: number, rect: Rect): HTMLCanvasElement {
  const span = spanOf(doc, id);
  const area = { ...rect, x: rect.x - span.left };
  const seen = doc.turned ? turn(area) : area;
  const canvas = h('canvas', { width: seen.w, height: seen.h });
  const image = new Image();
  image.src = url;
  void image.decode().then(
    () => {
      const scale = image.naturalWidth / (doc.turned ? doc.rows[id] : span.width);
      canvas.getContext('2d')!.drawImage(image, seen.x * scale, seen.y * scale, Math.max(1, seen.w * scale), Math.max(1, seen.h * scale), 0, 0, seen.w, seen.h);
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

function markElement(width: number, height: number, turned: boolean): HTMLElement {
  const scale = Math.min(1, 900 / width);
  const [long, short] = [Math.round(width * scale), Math.max(8, Math.round(height * scale))];
  const canvas = h('canvas', { class: 'mark', width: turned ? short : long, height: turned ? long : short, role: 'img', 'aria-label': t.missingHere });
  const context = canvas.getContext('2d')!;
  const pixels = context.createImageData(canvas.width, canvas.height);
  for (let y = 0, p = 0; y < canvas.height; y++) for (let x = 0; x < canvas.width; x++, p += 4) pixels.data.set([...markColor(long, short, turned ? y : x, turned ? x : y), 255], p);
  context.putImageData(pixels, 0, 0);
  return canvas;
}
