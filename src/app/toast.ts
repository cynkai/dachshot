import { h } from './dom.ts';

export interface ToastAction {
  label: string;
  run: () => void;
}

const area = h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' });
let timer = 0;

/** Shows a short message with up to two things to do about it. A new message replaces the old one. */
export function toast(text: string, actions: ToastAction[] = [], stay = false): void {
  window.clearTimeout(timer);
  // An open dialog covers everything outside of it.
  (document.querySelector('dialog[open]') ?? document.body).append(area);
  area.replaceChildren(
    h(
      'div',
      { class: 'toast' },
      h('p', {}, text),
      actions.length > 0 &&
        h(
          'div',
          { class: 'toast-actions' },
          ...actions.map(({ label, run }) =>
            h(
              'button',
              {
                type: 'button',
                onclick: () => {
                  area.replaceChildren();
                  run();
                },
              },
              label,
            ),
          ),
        ),
    ),
  );
  if (!stay) timer = window.setTimeout(() => area.replaceChildren(), actions.length ? 9000 : 4500);
}

export function clearToast(): void {
  window.clearTimeout(timer);
  area.replaceChildren();
}
