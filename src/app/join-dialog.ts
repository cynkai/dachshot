import type { App } from './app.ts';
import { button, h, openDialog } from './dom.ts';
import { language, words } from './language.ts';
import { joinKey, openJoins, spanOf } from './model.ts';

/** Shows where two screenshots meet and lets the user move the lower one. */
export function openJoinDialog(app: App, position: number): void {
  const doc = app.doc!;
  const { turned } = doc;
  const t = words(turned);
  const original = doc.joins[position];
  const { upper, lower } = original;
  let join = original;
  /** Where the lower picture was last put. The join follows as soon as the worker has answered. */
  let target = original.offset;
  let settled = Promise.resolve();
  /** Offset while the picture is being moved, before the join is worked out again. */
  let moving: number | null = null;
  let checks = 0;
  let steps = 0;

  const picture = (id: number, name: string): HTMLImageElement => h('img', { src: app.shots.get(id)!.url, alt: '', class: name, draggable: 'false' });
  const above = picture(upper, 'meet-upper');
  const below = picture(lower, 'meet-lower');
  // Laid half transparent over the upper picture. Where the two do not fit, everything looks doubled.
  const shared = picture(lower, 'meet-shared');
  const view = h('div', { class: 'meet', tabindex: 0, role: 'group', 'aria-label': t.joinView }, above, shared, below, h('div', { class: 'meet-line', 'aria-hidden': 'true' }));
  const state = h('p', { class: 'join-state' });
  const agreement = h('p', { class: 'join-agreement', 'aria-live': 'polite' });
  const another = button(t.another, { onclick: () => void tryAnother() });
  const apart = button(t.apart, { onclick: () => void place(null) });
  const accept = button(t.looksRight, { class: 'primary', icon: 'check', onclick: () => void finish() });

  const dialog = openDialog(t.joinTitle(position + 1, position + 2), t.close, [
    state,
    view,
    h('div', { class: 'meet-tools' }, button(t.up, { icon: 'up', quiet: true, class: 'round', onclick: () => void nudge(-1) }), agreement, button(t.down, { icon: 'down', quiet: true, class: 'round', onclick: () => void nudge(1) })),
    h('p', { class: 'hint' }, t.joinDrag),
    h('footer', {}, another, apart, accept),
  ]);
  dialog.classList.add('join-dialog');
  view.toggleAttribute('data-turned', turned);

  const offsets = [...new Set([...(original.confidence === 'none' ? [] : [original.offset]), ...original.alternatives])];
  const limit = doc.rows[upper] - 1;

  function draw(): void {
    const [along, across] = turned ? [view.clientWidth, view.clientHeight] : [view.clientHeight, view.clientWidth];
    const scale = across / doc.width;
    const offset = moving ?? join.offset;
    const isApart = moving === null && join.confidence === 'none';
    const top = along / 2 - join.seam * scale;
    /** Shows rows `from` up to `to` of one picture, with its first row at `y` of the upper one. */
    const show = (image: HTMLElement, rows: number, y: number, from: number, to: number): void => {
      const [start, end] = [from, Math.max(0, rows - Math.max(from, to))].map((n) => `${n * scale}px`);
      const { left, width } = spanOf(doc, image === above ? upper : lower);
      image.style.setProperty(turned ? 'height' : 'width', `${width * scale}px`);
      image.style.setProperty('transform', `translate(${(turned ? [top + y * scale, left * scale] : [left * scale, top + y * scale]).map((n) => `${n}px`).join(', ')})`);
      image.style.setProperty('clip-path', turned ? `inset(0 ${end} 0 ${start})` : `inset(${start} 0 ${end})`);
    };
    // Bars would only be in the way of each other's content.
    const end = isApart ? join.seam : doc.rows[upper] - doc.bars[upper].bottom;
    const alone = isApart ? join.seam - join.offset : Math.max(doc.bars[lower].top, end - offset);
    show(above, doc.rows[upper], 0, 0, end);
    show(shared, doc.rows[lower], offset, doc.bars[lower].top, alone);
    show(below, doc.rows[lower], offset, alone, doc.rows[lower]);
    view.classList.toggle('apart', isApart);

    const approved = doc.approved.includes(joinKey(join));
    state.textContent = join.confidence === 'exact' ? t.joinExact : join.confidence === 'none' ? whatIsMissing() : approved ? t.joinApproved : t.joinCheck;
    state.className = `join-state state-${join.confidence === 'check' && approved ? 'approved' : join.confidence}`;
    another.disabled = offsets.filter((o) => o !== join.offset || join.confidence === 'none').length === 0;
    apart.disabled = isApart;
    accept.lastElementChild!.textContent = isApart ? t.nothingMissing : t.looksRight;
    void showAgreement(offset, isApart);
  }

  /** How much is missing can only be said if a scroll bar can be seen. */
  function whatIsMissing(): string {
    const screens = (join.missing ?? 0) / (doc.rows[upper] - doc.bars[upper].top - doc.bars[upper].bottom);
    return screens < 0.1 ? t.joinNone : t.joinMissing(new Intl.NumberFormat(language, { maximumFractionDigits: 1 }).format(screens));
  }

  async function showAgreement(offset: number, isApart: boolean): Promise<void> {
    const check = ++checks;
    if (isApart) {
      agreement.textContent = '';
      return;
    }
    const share = await app.client.call('agreement', [upper, lower, offset]);
    if (check === checks) agreement.textContent = t.agreement(Math.max(0, Math.round(share * 100)));
  }

  function place(offset: number | null): Promise<void> {
    const step = ++steps;
    if (offset !== null) target = offset;
    const answer = app.client.call('stitch', [[upper, lower], [offset]]);
    settled = answer.then(([next]) => {
      if (step !== steps) return;
      join = next;
      target = next.offset;
      moving = null;
      draw();
    });
    return settled;
  }

  function nudge(by: number): Promise<void> {
    return place(clamp(target + by));
  }

  async function tryAnother(): Promise<void> {
    // Always the one after the present, so that they come round again and again.
    const present = join.confidence === 'none' ? -1 : offsets.indexOf(target);
    await place(offsets[(present + 1) % offsets.length]);
  }

  async function finish(): Promise<void> {
    accept.disabled = true;
    await settled;
    await app.setJoin(position, join.confidence === 'none' ? null : join.offset);
    dialog.close();
    const next = openJoins(app.doc!)[0];
    if (next !== undefined) app.showJoin(next);
  }

  function clamp(offset: number): number {
    return Math.max(1, Math.min(limit, Math.round(offset)));
  }

  /** Where a finger is, in the direction in which the screenshots follow each other. */
  const along = (event: PointerEvent): number => (turned ? event.clientX : event.clientY);
  let grab: { at: number; offset: number } | null = null;
  view.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    grab = { at: along(event), offset: target };
    view.setPointerCapture(event.pointerId);
  });
  view.addEventListener('pointermove', (event) => {
    if (!grab) return;
    moving = clamp(grab.offset + ((along(event) - grab.at) * doc.width) / (turned ? view.clientHeight : view.clientWidth));
    draw();
  });
  const release = (): void => {
    if (!grab) return;
    grab = null;
    if (moving === null) return;
    target = moving;
    const step = ++steps;
    // Close to a clear match, the picture jumps into place by itself.
    settled = app.client.call('snap', [upper, lower, target]).then((offset) => (step === steps ? place(offset) : undefined));
  };
  view.addEventListener('pointerup', release);
  view.addEventListener('pointercancel', release);
  view.addEventListener('keydown', (event) => {
    const by = { [turned ? 'ArrowLeft' : 'ArrowUp']: -1, [turned ? 'ArrowRight' : 'ArrowDown']: 1, PageUp: -20, PageDown: 20 }[event.key];
    if (by === undefined) return;
    event.preventDefault();
    void nudge(by);
  });
  const resize = new ResizeObserver(draw);
  resize.observe(view);
  dialog.addEventListener('close', () => resize.disconnect());
  draw();
}
