import { SOURCE } from '../about.ts';
import type { Saved, SaveRequest } from '../worker/protocol.ts';
import type { App } from './app.ts';
import { button, h, icon, openDialog } from './dom.ts';
import { language, t, words } from './language.ts';
import { columnsOf, coversOf, openJoins, planOf } from './model.ts';
import { toast } from './toast.ts';

/** Kept while the page is open, so that saving twice does not mean choosing twice. */
const choice: { format: SaveRequest['format']; parts: number; paper: SaveRequest['paper'] | null } = { format: 'png', parts: 1, paper: null };

/** Lets the user choose a format. The file is made in the background, so that saving is instant. */
export function openSaveDialog(app: App): void {
  let running: AbortController | null = null;
  let saved: Saved | null = null;

  const options = h('div', { class: 'options' });
  const state = h('div', { class: 'save-state', role: 'status' });
  const actions = h('footer', {});
  const dialog = openDialog(t.save, t.close, [options, state, actions], () => {
    running?.abort();
    app.off(restart);
  });
  dialog.classList.add('save-dialog');

  const first = app.doc!.order[0];
  // Two phone screenshots fit side by side on paper, at about the size they have on the phone.
  const shape = app.doc!.rows[first] / app.doc!.width;
  choice.paper ??= shape > 1.5 && shape < 2.6 ? 'a4-2' : 'a4-1';

  function change(next: Partial<typeof choice>): void {
    Object.assign(choice, next);
    drawOptions();
    restart();
  }

  function radios<T extends string>(legend: string, name: string, current: T, entries: { value: T; label: string; note?: string }[], pick: (value: T) => void): HTMLElement {
    return h(
      'fieldset',
      { class: `choices choices-${name}` },
      h('legend', {}, legend),
      ...entries.map(({ value, label, note }) =>
        h('label', {}, h('input', { type: 'radio', name, value, checked: value === current, onchange: () => pick(value) }), h('span', {}, label), note !== undefined && h('small', {}, note)),
      ),
    );
  }

  function drawOptions(): void {
    const { doc } = app;
    if (!doc) return;
    const focused = document.activeElement instanceof HTMLInputElement ? document.activeElement : null;
    const toggle = (key: keyof typeof doc.options, label: string): HTMLElement =>
      h('label', {}, h('input', { type: 'checkbox', name: key, checked: doc.options[key], onchange: (event: Event) => app.setOption(key, (event.target as HTMLInputElement).checked) }), h('span', {}, label));
    const gaps = planOf({ ...doc, options: { ...doc.options, marks: true } }).breaks.length > 0;
    const beside = columnsOf(doc);
    const text = words(doc.turned);
    const toggles = [
      // A line of a pixel or two at the edge of the screen is no bar that anybody would miss.
      doc.bars[doc.order[0]].top > doc.width * 0.01 && toggle('topBar', text.topBar),
      doc.bars[doc.order[doc.order.length - 1]].bottom > doc.width * 0.01 && toggle('bottomBar', text.bottomBar),
      (beside.left > doc.trim.left || beside.right > doc.trim.right) && toggle('columns', text.columns),
      gaps && toggle('marks', t.marks),
    ].filter((n) => n !== false);
    const count = h('output', {}, t.images(choice.parts));
    options.replaceChildren(
      radios(
        t.format,
        'format',
        choice.format,
        [
          { value: 'png', label: 'PNG', note: t.png },
          { value: 'jpeg', label: 'JPEG', note: t.jpeg },
          { value: 'pdf', label: 'PDF', note: t.pdf },
        ],
        (format) => change({ format }),
      ),
      choice.format === 'pdf' && doc.turned
        ? ''
        : choice.format === 'pdf'
        ? radios(
            t.paper,
            'paper',
            choice.paper!,
            [
              { value: 'a4-2', label: t.twoColumns },
              { value: 'a4-1', label: t.oneColumn },
              { value: 'long', label: t.longPage },
            ],
            (paper) => change({ paper }),
          )
        : h(
            'div',
            { class: 'stepper', role: 'group', 'aria-label': t.parts },
            h('span', {}, t.parts),
            button(t.fewer, { quiet: true, class: 'round minus', disabled: choice.parts <= 1, onclick: () => change({ parts: choice.parts - 1 }) }),
            count,
            button(t.more, { icon: 'add', quiet: true, class: 'round plus', disabled: choice.parts >= 30, onclick: () => change({ parts: choice.parts + 1 }) }),
          ),
      ...(toggles.length > 0 ? [h('fieldset', { class: 'choices choices-include' }, h('legend', {}, t.include), ...toggles)] : []),
    );
    if (focused) options.querySelector<HTMLElement>(`input[name="${focused.name}"]${focused.type === 'radio' ? ':checked' : ''}`)?.focus();
  }

  function drawActions(): void {
    const files = saved?.files.map((f) => new File([f.blob], f.name, { type: f.blob.type })) ?? [];
    const canShare = files.length > 0 && navigator.canShare?.({ files });
    const touch = matchMedia('(pointer: coarse)').matches;
    const canCopy = choice.format === 'png' && files.length <= 1 && 'ClipboardItem' in window && Boolean(navigator.clipboard?.write as unknown);
    const share = canShare && button(t.share, { icon: 'share', class: touch ? 'primary' : '', onclick: () => void navigator.share({ files }).then(thank, ignoreAbort) });
    const download = button(t.download, { icon: 'save', class: touch && canShare ? '' : 'primary', disabled: !saved, onclick: () => saveFile() });
    const copy = canCopy && button(t.copy, { icon: 'copy', disabled: !saved, onclick: () => void copyImage() });
    actions.replaceChildren(...[copy, touch ? download : share, touch ? share : download].filter((n): n is HTMLButtonElement => Boolean(n)));
  }

  function saveFile(): void {
    if (!saved) return;
    const url = URL.createObjectURL(saved.archive ?? saved.files[0].blob);
    const name = saved.archive ? saved.files[0].name.replace(/-\d+\.\w+$/, '.zip') : saved.files[0].name;
    h('a', { href: url, download: name }).click();
    // Safari may still be reading a large file after the dialog has been closed.
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    thank();
  }

  /** One quiet line, once somebody has what they came for. */
  function thank(): void {
    if (state.querySelector('.thanks')) return;
    state.append(h('p', { class: 'hint thanks' }, h('a', { href: SOURCE, target: '_blank', rel: 'noopener' }, icon('star'), h('span', {}, t.star))));
  }

  async function copyImage(): Promise<void> {
    if (!saved) return;
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': saved.files[0].blob })]);
      toast(t.copied);
      thank();
    } catch {
      toast(t.failed);
    }
  }

  function describe(): void {
    const { doc } = app;
    if (!doc || !saved) return;
    const plan = planOf(doc);
    const bytes = saved.files.reduce((n, f) => n + f.blob.size, 0);
    const size = new Intl.NumberFormat(language, { style: 'unit', unit: bytes < 1e6 ? 'kilobyte' : 'megabyte', maximumFractionDigits: bytes < 1e6 ? 0 : 1 }).format(bytes / (bytes < 1e6 ? 1e3 : 1e6));
    const amount = choice.format === 'pdf' ? t.pages(saved.pages) : saved.files.length > 1 ? t.images(saved.files.length) : plan.turned ? t.size(plan.height, plan.width) : t.size(plan.width, plan.height);
    const open = openJoins(doc).length;
    // More than about four screens. Messengers limit the longer side, so the text gets tiny.
    const isTall = choice.format !== 'pdf' && !plan.turned && plan.height / saved.files.length > plan.width * 8;
    state.replaceChildren(
      h('p', { class: 'file' }, `${amount} · ${size}`),
      ...(isTall ? [h('p', { class: 'hint' }, t.messengerHint)] : []),
      ...(open > 0
        ? [
            h(
              'p',
              { class: 'warning' },
              icon('question'),
              h('span', {}, t.unchecked(open)),
              button(t.look, {
                onclick: () => {
                  dialog.close();
                  app.showJoin(openJoins(app.doc!)[0]);
                },
              }),
            ),
          ]
        : []),
    );
  }

  function restart(): void {
    running?.abort();
    saved = null;
    drawActions();
    const controller = new AbortController();
    running = controller;
    void make(controller.signal);
  }

  async function make(signal: AbortSignal): Promise<void> {
    const { doc } = app;
    if (!doc) return;
    const bar = h('progress', { max: 1, value: 0, 'aria-label': t.preparing });
    state.replaceChildren(h('p', { class: 'file' }, t.preparing), bar);
    const request: SaveRequest = { plan: planOf(doc), covers: coversOf(doc), format: choice.format, parts: choice.parts, paper: choice.paper!, name: fileName() };
    try {
      const result = await app.client.call('save', [request], { signal, progress: (value) => bar.setAttribute('value', String(value)) });
      if (signal.aborted) return;
      saved = result;
      describe();
      drawActions();
    } catch (error) {
      if (signal.aborted) return;
      console.error(error);
      state.replaceChildren(h('p', { class: 'warning' }, t.failed));
    }
  }

  app.on(restart);
  drawOptions();
  restart();
}

/** For example `dachshot-20261222-0918`. */
function fileName(): string {
  const now = new Date();
  const two = (n: number): string => String(n).padStart(2, '0');
  return `dachshot-${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}`;
}

function ignoreAbort(error: Error): void {
  // Closing the share sheet without choosing anything counts as an error.
  if (error.name !== 'AbortError') toast(t.failed);
}
