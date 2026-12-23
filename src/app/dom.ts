type Child = Node | string | null | undefined | false;
type Handler = (event: never) => void;
type Props = Record<string, string | number | boolean | Handler | undefined>;

/** Creates an element. `on…` props become listeners, everything else an attribute. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (typeof value === 'function') element.addEventListener(name.slice(2), value as EventListener);
    else if (value === true) element.setAttribute(name, '');
    else if (value !== false && value !== undefined) element.setAttribute(name, String(value));
  }
  element.append(...children.filter((c): c is Node | string => c !== null && c !== undefined && c !== false));
  return element;
}

/** Creates an SVG element from its markup. Only ever called with constant strings. */
export function svg(markup: string, className = ''): SVGSVGElement {
  const parsed = new DOMParser().parseFromString(markup, 'image/svg+xml').documentElement as unknown as SVGSVGElement;
  const element = document.importNode(parsed, true);
  if (className) element.setAttribute('class', className);
  element.setAttribute('aria-hidden', 'true');
  return element;
}

const PATHS = {
  add: 'M12 5v14M5 12h14',
  window: 'M4 5h16v14H4zM4 9h16M12 11.500v5M12 16.500l-2.200-2.200M12 16.500l2.200-2.200',
  hide: 'M4 4l16 16M10.6 6.2A9.8 9.8 0 0 1 12 6c5 0 8.5 4 9.5 6-.4.9-1.300 2.200-2.600 3.400M6.500 7.800C4.500 9 3.100 10.900 2.500 12c1 2 4.500 6 9.500 6 1.400 0 2.700-.3 3.900-.8M9.900 10a3 3 0 0 0 4.200 4.200',
  people: 'M9 11a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7zM2.500 19.500c0-3.300 2.900-5.500 6.500-5.500s6.500 2.200 6.500 5.500M16 4.300a3.500 3.500 0 0 1 0 6.400M18 14.400c2.200.8 3.500 2.700 3.500 5.100',
  order: 'M8 5v14M8 5L4.500 8.500M8 5l3.500 3.500M16 19V5M16 19l3.500-3.500M16 19l-3.500-3.500',
  cut: 'M6 9.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5zM6 19.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5zM8.100 8.400L20 17M8.100 15.600L20 7',
  check: 'M5 12.500l4.500 4.500L19 7.500',
  question: 'M9 9.200a3 3 0 1 1 4.300 2.700c-.9.500-1.300 1-1.300 2.100M12 17.400v.1',
  gap: 'M4 9l2.700 2.500L9.300 9l2.700 2.500L14.700 9l2.600 2.500L20 9M4 14.500l2.700 2.500 2.600-2.500 2.700 2.500 2.700-2.500 2.600 2.500 2.700-2.500',
  save: 'M12 4v11M12 15l-4.500-4.500M12 15l4.500-4.500M5 19.500h14',
  undo: 'M9 14L4.500 9.500 9 5M4.500 9.500H14a5.500 5.500 0 0 1 0 11h-3',
  redo: 'M15 14l4.500-4.500L15 5M19.500 9.500H10a5.500 5.500 0 0 0 0 11h3',
  restart: 'M5 12a7 7 0 1 0 2.300-5.200M5 4.500V8h3.500',
  close: 'M6 6l12 12M18 6L6 18',
  up: 'M12 19V5M12 5l-6 6M12 5l6 6',
  down: 'M12 5v14M12 19l-6-6M12 19l6-6',
  remove: 'M5 7h14M10 7V4.500h4V7M7 7l.8 12.500h8.400L17 7M10.500 10.500v5.500M13.500 10.500v5.500',
  share: 'M12 15V4M12 4L8 8M12 4l4 4M6 11.500H5v8.500h14v-8.500h-1',
  copy: 'M9 9h10.500v10.500H9zM15 9V4.500H4.500V15H9',
  source: 'M9 8l-4.500 4L9 16M15 8l4.500 4-4.500 4',
  star: 'M12 4.500l2.300 4.900 5.200.7-3.800 3.700.9 5.300-4.600-2.500-4.600 2.500.9-5.300-3.800-3.700 5.200-.7z',
  home: 'M4 11.500L12 4.500l8 7M6.500 10v9.500h11V10M10 19.500V14h4v5.500',
  lock: 'M6.500 11h11v8.500h-11zM8.500 11V8a3.500 3.500 0 0 1 7 0v3',
};
export type Icon = keyof typeof PATHS;

export function icon(name: Icon): SVGSVGElement {
  return svg(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${PATHS[name]}"/></svg>`, 'icon');
}

export function button(label: string, options: { icon?: Icon; class?: string; onclick: () => void; quiet?: boolean; disabled?: boolean }): HTMLButtonElement {
  return h(
    'button',
    { type: 'button', class: options.class, onclick: () => options.onclick(), disabled: options.disabled, 'aria-label': options.quiet ? label : undefined, title: options.quiet ? label : undefined },
    options.icon && icon(options.icon),
    !options.quiet && h('span', {}, label),
  );
}

/** Opens a dialog that closes on Escape, on a tap outside and through its close button. */
export function openDialog(title: string, closeLabel: string, content: Node[], onclose: () => void = () => {}): HTMLDialogElement {
  const heading = h('h2', { id: 'dialog-title' }, title);
  const dialog = h('dialog', { 'aria-labelledby': 'dialog-title', tabindex: -1 }, h('header', {}, heading, button(closeLabel, { icon: 'close', quiet: true, class: 'round', onclick: () => dialog.close() })), ...content);
  // For events, the edge of the dialog and the area around it are the same element. What counts is
  // where the press began: dragging may well end outside.
  let outside = false;
  dialog.addEventListener('pointerdown', ({ clientX: x, clientY: y }) => {
    const box = dialog.getBoundingClientRect();
    outside = x < box.left || x > box.right || y < box.top || y > box.bottom;
  });
  dialog.addEventListener('click', (event) => {
    if (outside && event.target === dialog) dialog.close();
  });
  dialog.addEventListener('close', () => {
    dialog.remove();
    onclose();
  });
  document.body.append(dialog);
  dialog.showModal();
  // Otherwise the button that closes it is marked as if somebody was about to press it.
  dialog.focus({ preventScroll: true });
  return dialog;
}
