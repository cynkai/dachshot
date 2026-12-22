import type { App } from './app.ts';
import { button, h, openDialog } from './dom.ts';
import { t, words } from './language.ts';

/** Lists the screenshots so that they can be moved and removed. */
export function openOrderDialog(app: App): void {
  const direction = h('fieldset', { class: 'choices choices-direction' });
  const list = h('ol', { class: 'shots' });
  const leftOut = h('div', {});
  const dialog = openDialog(t.order, t.close, [direction, h('p', { class: 'hint' }, t.orderHint), list, leftOut], () => app.off(draw));
  dialog.classList.add('order-dialog');

  function draw(): void {
    const { doc } = app;
    if (!doc || doc.order.length === 0) {
      dialog.close();
      return;
    }
    const focused = (document.activeElement as HTMLElement | null)?.dataset.key;
    dialog.toggleAttribute('data-turned', doc.turned);
    const text = words(doc.turned);
    direction.hidden = doc.order.length < 2;
    direction.replaceChildren(
      h('legend', {}, t.direction),
      ...[false, true].map((turned) => {
        const choice = h('input', { type: 'radio', name: 'direction', checked: doc.turned === turned, onchange: () => void app.turn(turned) });
        choice.dataset.key = `direction-${turned}`;
        return h('label', {}, choice, h('span', {}, turned ? t.beside : t.below));
      }),
    );
    list.replaceChildren(
      ...doc.order.map((id, k) => {
        const act = (name: 'earlier' | 'later' | 'remove', run: () => Promise<void>, disabled = false): HTMLButtonElement => {
          const symbol = name === 'earlier' ? 'up' : name === 'later' ? 'down' : 'remove';
          const node = button(`${text[name]}: ${t.shot(k + 1)}`, { icon: symbol, quiet: true, class: `round ${name}`, disabled, onclick: () => void run() });
          node.dataset.key = `${name}-${id}`;
          return node;
        };
        return h(
          'li',
          {},
          thumbnail(app, id),
          h('strong', {}, String(k + 1)),
          h('div', { class: 'shot-tools' }, act('earlier', () => app.move(id, -1), k === 0), act('later', () => app.move(id, 1), k === doc.order.length - 1), act('remove', () => app.remove(id))),
        );
      }),
    );
    leftOut.replaceChildren(
      ...(doc.duplicates.length > 0
        ? [h('h3', {}, t.leftOut), h('p', { class: 'hint' }, t.duplicates(doc.duplicates.length)), h('ol', { class: 'shots' }, ...doc.duplicates.map((id) => h('li', {}, thumbnail(app, id), button(t.putBack, { onclick: () => void app.putBack(id) }))))]
        : []),
    );
    if (focused) dialog.querySelector<HTMLElement>(`[data-key="${focused}"]:not(:disabled)`)?.focus();
  }

  app.on(draw);
  draw();
}

function thumbnail(app: App, id: number): HTMLElement {
  return h('div', { class: 'thumbnail' }, h('img', { src: app.shots.get(id)!.url, alt: '', loading: 'lazy', decoding: 'async' }));
}
