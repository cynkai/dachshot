import { h, svg } from './dom.ts';

export const HEAD = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 172">
  <path class="ear" d="M82 34C54 30 30 58 24 96c-4 28 4 54 24 55 20 1 34-24 40-60z"/>
  <path class="ear" d="M158 34c28-4 52 24 58 62 4 28-4 54-24 55-20 1-34-24-40-60z"/>
  <path class="fur" d="M120 16c-32 0-52 22-52 54 0 24 9 38 18 54 9 17 19 34 34 34s25-17 34-34c9-16 18-30 18-54 0-32-20-54-52-54z"/>
  <ellipse class="tan" cx="100" cy="54" rx="7" ry="4.500"/><ellipse class="tan" cx="140" cy="54" rx="7" ry="4.500"/>
  <path class="tan" d="M120 88c-15 0-25 14-26 31-1 20 11 37 26 37s27-17 26-37c-1-17-11-31-26-31z"/>
  <g class="eyes"><ellipse class="dark" cx="97" cy="74" rx="7" ry="8.500"/><ellipse class="dark" cx="143" cy="74" rx="7" ry="8.500"/>
  <circle class="light" cx="99.500" cy="70.500" r="2.500"/><circle class="light" cx="145.500" cy="70.500" r="2.500"/></g>
  <path class="dark" d="M120 101c9 0 15 4 15 9 0 7-8 12-15 12s-15-5-15-12c0-5 6-9 15-9z"/>
  <path class="line" d="M120 122v8m0 0c-3 7-13 8-16 1m16-1c3 7 13 8 16 1"/>
</svg>`;

export const REAR = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 62">
  <path class="tail" d="M232-16c32 12 58-6 52-50"/>
  <path class="tan" d="M42 0h40v30c0 14-9 22-20 22s-20-8-20-22z"/><path class="tan" d="M158 0h40v30c0 14-9 22-20 22s-20-8-20-22z"/>
  <path class="line" d="M56 38v12m12-12v12M172 38v12m12-12v12"/>
</svg>`;

export const PAW = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 64"><path class="tan" d="M8 24C8 10 14 2 24 2s16 8 16 22v20c0 11-7 18-16 18S8 55 8 44z"/><path class="line" d="M18 46v13m12-13v13"/></svg>`;

const TAIL = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-10 -4 72 108"><path class="tail" d="M8 88C36 80 54 52 44 10"/></svg>`;

/** The dog. Its body is whatever is passed in, and it is as long as that needs to be. With something wide, it stands on all fours. */
export function dog(body: HTMLElement, onAllFours = false): HTMLElement {
  if (onAllFours) {
    const feet = ['front', 'front other', 'back', 'back other'].map((name) => svg(PAW, `foot ${name}`));
    return h('div', { class: 'dog on-all-fours' }, h('div', { class: 'dog-body' }, svg(TAIL, 'dog-tail'), ...feet, svg(HEAD, 'dog-head'), body));
  }
  return h(
    'div',
    { class: 'dog' },
    svg(HEAD, 'dog-head'),
    h('div', { class: 'dog-body' }, h('div', { class: 'collar', 'aria-hidden': 'true' }), svg(PAW, 'paw paw-left'), svg(PAW, 'paw paw-right'), body),
    svg(REAR, 'dog-rear'),
  );
}

/** Lets the dog grow from its present length to the full one. */
export function stretch(element: HTMLElement, before: number): void {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const timing = { duration: 900, easing: 'cubic-bezier(0.2, 0.9, 0.25, 1)' };
  if (element.classList.contains('on-all-fours')) {
    element.querySelector('.dog-body')!.animate([{ clipPath: 'inset(-90px 80% -90px -90px)' }, { clipPath: 'inset(-90px)' }], timing);
    return;
  }
  const missing = element.offsetHeight - before;
  if (missing <= 0) return;
  element.querySelector('.dog-body')!.animate([{ clipPath: `inset(-80px -80px ${missing}px)` }, { clipPath: 'inset(-80px -80px 0)' }], timing);
  element.querySelector('.dog-rear')!.animate([{ transform: `translateY(${-missing}px)` }, { transform: 'none' }], timing);
}

export const LOGO = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <path class="ear" d="M20 14C11 13 4 22 3 33c-1 9 2 16 8 16s10-8 11-19z"/><path class="ear" d="M44 14c9-1 16 8 17 19 1 9-2 16-8 16s-10-8-11-19z"/>
  <path class="fur" d="M32 6c-11 0-18 8-18 19 0 9 3 14 6 19 3 6 6 13 12 13s9-7 12-13c3-5 6-10 6-19C50 14 43 6 32 6z"/>
  <path class="tan" d="M32 31c-6 0-9 6-9 12s4 13 9 13 9-7 9-13-3-12-9-12z"/>
  <ellipse class="dark" cx="24" cy="26" rx="3" ry="3.600"/><ellipse class="dark" cx="40" cy="26" rx="3" ry="3.600"/>
  <path class="dark" d="M32 35c4 0 6 1.800 6 4s-3 5-6 5-6-2.800-6-5 2-4 6-4z"/>
</svg>`;
