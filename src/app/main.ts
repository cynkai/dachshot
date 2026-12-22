import './styles.css';
import { App } from './app.ts';
import { LOGO } from './dog.ts';
import { h, icon, svg } from './dom.ts';
import { takeShared } from '../offline/shared.ts';
import { chooseLanguage, detectLanguage, type Language, language, LANGUAGES, t, useLanguage } from './language.ts';
import { toast } from './toast.ts';

const SOURCE = 'https://github.com/cynkai/dachshot';

function isSupported(): boolean {
  return 'CompressionStream' in window && 'OffscreenCanvas' in window && 'throwIfAborted' in AbortSignal.prototype && CSS.supports('selector(:has(a))');
}

function header(onchange: () => void): HTMLElement {
  const select = h(
    'select',
    {
      'aria-label': t.language,
      onchange: () => {
        chooseLanguage(select.value as Language);
        onchange();
      },
    },
    ...Object.entries(LANGUAGES).map(([code, { name }]) => h('option', { value: code, selected: code === language }, name)),
  );
  return h(
    'header',
    { class: 'top' },
    h('p', { class: 'brand' }, svg(LOGO, 'logo'), 'Dachshot'),
    h('div', { class: 'top-tools' }, select, h('a', { href: SOURCE, target: '_blank', rel: 'noopener', 'aria-label': t.source, title: t.source }, icon('source'))),
  );
}

async function start(): Promise<void> {
  useLanguage(detectLanguage());
  if (!isSupported()) {
    document.body.append(header(() => location.reload()), h('main', {}, h('p', { class: 'stopped' }, t.tooOld)));
    return;
  }
  const app = new App();
  const page = h('div', { class: 'page' });
  const draw = (): void => {
    document.title = `Dachshot · ${t.title.replace('\n', ' ')}`;
    page.replaceChildren(header(() => (app.render(), draw())), app.element);
  };
  draw();
  document.body.append(page);
  acceptDrops(app);

  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    void navigator.serviceWorker.register('./sw.js').catch((error: unknown) => console.warn('Not available offline', error));
  }
  const { pixels } = await app.client.call('ready', []);
  if (!pixels) app.element.prepend(h('p', { class: 'stopped' }, t.blocked));
  else await app.addFiles(await takeShared());
}

function acceptDrops(app: App): void {
  let depth = 0;
  const over = (on: boolean): void => {
    depth = on ? depth + 1 : Math.max(0, depth - 1);
    document.body.classList.toggle('dropping', depth > 0);
  };
  const hasFiles = (event: DragEvent): boolean => event.dataTransfer?.types.includes('Files') ?? false;
  addEventListener('dragenter', (event) => hasFiles(event) && over(true));
  addEventListener('dragleave', (event) => hasFiles(event) && over(false));
  addEventListener('dragover', (event) => {
    if (hasFiles(event)) event.preventDefault();
  });
  addEventListener('drop', (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    depth = 0;
    document.body.classList.remove('dropping');
    void app.addFiles([...event.dataTransfer!.files]);
  });
  addEventListener('paste', (event) => {
    const files = [...(event.clipboardData?.files ?? [])];
    if (files.length > 0) void app.addFiles(files);
  });
  addEventListener('keydown', (event) => {
    if (document.querySelector('dialog[open]')) return;
    if (event.key === 'Escape') app.setHiding(false);
    if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'z' || event.target instanceof HTMLInputElement) return;
    event.preventDefault();
    void (event.shiftKey ? app.redo() : app.undo());
  });
}

void start().catch((error: unknown) => {
  console.error(error);
  toast(t.failed);
});
