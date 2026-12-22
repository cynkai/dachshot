import type { Plan, Trim } from '../core/plan.ts';
import { h, icon } from './dom.ts';
import { words } from './language.ts';

export interface CutEvents {
  moveLine(line: number, y: number): void;
  removeLine(line: number): void;
  setSides(left: number, right: number): void;
}

/** Narrowest picture that the handles at the sides leave. */
const LEAST = 0.3;

const percent = (part: number, whole: number): string => `${(part / whole) * 100}%`;
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/** What lies over the picture while it is being cut: up to two lines across it, and a handle at each side. */
export function cutLayer(strip: HTMLElement, plan: Plan, trim: Trim, lines: number[], events: CutEvents): HTMLElement[] {
  const text = words(plan.turned);
  // Along the picture, and across it. Side by side, screenshots follow each other to the right.
  const [start, length, breadth] = plan.turned ? ['left', 'width', 'height'] : ['top', 'height', 'width'];
  const [[back, on], [inward, outward]] = plan.turned ? [['ArrowLeft', 'ArrowRight'], ['ArrowDown', 'ArrowUp']] : [['ArrowUp', 'ArrowDown'], ['ArrowRight', 'ArrowLeft']];
  /** Where a finger is, as shares of the whole picture. */
  const share = (event: PointerEvent): { along: number; across: number } => {
    const box = strip.getBoundingClientRect();
    const [right, down] = [(event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height];
    return plan.turned ? { along: right, across: down } : { along: down, across: right };
  };
  const range = h('div', { class: 'cut-range' });
  const at = [...lines];
  const shade = (): void => {
    const [from, to] = [...at].sort((a, b) => a - b);
    range.style.setProperty(start, percent(from, plan.height));
    range.style.setProperty(length, percent(to - from, plan.height));
  };
  if (at.length === 2) shade();
  return [...(at.length === 2 ? [range] : []), ...at.map((_, k) => line(k)), side('left'), side('right')];

  function line(k: number): HTMLElement {
    const node = h('div', { class: 'cut-line', role: 'slider', tabindex: 0, 'aria-orientation': plan.turned ? 'horizontal' : 'vertical', 'aria-label': text.cutLine, 'aria-valuemin': 0, 'aria-valuemax': plan.height }, h('span', { class: 'cut-grip' }, icon('cut')));
    const place = (y: number): void => {
      at[k] = clamp(Math.round(y), 1, plan.height - 1);
      node.style.setProperty(start, percent(at[k], plan.height));
      node.setAttribute('aria-valuenow', String(at[k]));
      if (at.length === 2) shade();
    };
    place(at[k]);
    let grabbed = 0;
    drag(node, (event, isFirst) => {
      const y = share(event).along * plan.height;
      if (isFirst) grabbed = y - at[k];
      place(y - grabbed);
    }, () => events.moveLine(k, at[k]));
    node.addEventListener('keydown', (event) => {
      const by = { [back]: -1, [on]: 1, PageUp: -40, PageDown: 40 }[event.key];
      if (event.key === 'Delete' || event.key === 'Backspace') events.removeLine(k);
      else if (by !== undefined) {
        place(at[k] + by);
        events.moveLine(k, at[k]);
      } else return;
      event.preventDefault();
    });
    return node;
  }

  function side(which: 'left' | 'right'): HTMLElement {
    const other = which === 'left' ? 'right' : 'left';
    const most = plan.full * (1 - LEAST) - trim[other];
    let cut = trim[which];
    const grip = h('div', { class: 'side-grip', 'data-side': which, role: 'slider', tabindex: 0, 'aria-orientation': plan.turned ? 'vertical' : 'horizontal', 'aria-label': which === 'left' ? text.leftSide : text.rightSide, 'aria-valuemin': 0, 'aria-valuemax': Math.round(most) });
    const node = h('div', { class: `side side-${which}` }, grip);
    const place = (columns: number): void => {
      cut = clamp(Math.round(columns), 0, Math.round(most));
      node.style.setProperty(breadth, percent(cut, plan.full));
      grip.setAttribute('aria-valuenow', String(cut));
    };
    const done = (): void => events.setSides(which === 'left' ? cut : trim.left, which === 'right' ? cut : trim.right);
    place(cut);
    let grabbed = 0;
    drag(grip, (event, isFirst) => {
      const { across } = share(event);
      const x = (which === 'left' ? across : 1 - across) * plan.full;
      if (isFirst) grabbed = x - cut;
      place(x - grabbed);
    }, done);
    grip.addEventListener('keydown', (event) => {
      const direction = which === 'left' ? 1 : -1;
      const by = { [outward]: -direction, [inward]: direction }[event.key];
      if (by === undefined) return;
      event.preventDefault();
      place(cut + by * Math.max(1, Math.round(plan.full / 200)));
    });
    // Holding a key down counts as one change.
    grip.addEventListener('keyup', () => {
      if (cut !== trim[which]) done();
    });
    return node;
  }
}

/** Follows one finger or the mouse from where it is pressed until it is let go. */
function drag(node: HTMLElement, move: (event: PointerEvent, start: boolean) => void, done: () => void): void {
  let pointer: number | null = null;
  node.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    pointer = event.pointerId;
    node.setPointerCapture(pointer);
    move(event, true);
  });
  node.addEventListener('pointermove', (event) => {
    if (event.pointerId === pointer) move(event, false);
  });
  const release = (event: PointerEvent): void => {
    if (event.pointerId !== pointer) return;
    pointer = null;
    done();
  };
  node.addEventListener('pointerup', release);
  node.addEventListener('pointercancel', release);
}
