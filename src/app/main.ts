import './styles.css';
import { App } from './app.ts';
import { LOGO } from './dog.ts';
import { h, icon, svg } from './dom.ts';
import { takeShared } from '../offline/shared.ts';
import { detectLanguage, type Language, language, languageFor, LANGUAGES, rememberLanguage, t, useLanguage } from './language.ts';
import { toast } from './toast.ts';

const SOURCE = 'https://github.com/cynkai/dachshot';

function isSupported(): boolean {
  return 'CompressionStream' in window && 'OffscreenCanvas' in window && 'throwIfAborted' in AbortSignal.prototype && CSS.supports('selector(:has(a))');
}

/** The folder of the English page. All others are one further down. */
const root = new URL('./', document.querySelector<HTMLLinkElement>('link[rel=manifest]')!.href);
const addressOf = (code: Language): string => new URL(code === 'en' ? './' : `${code}/`, root).href;
/** The language in which the page around the app is written. */
const pageLanguage = languageFor(document.documentElement.lang) ?? 'en';

function header(choose: (next: Language) => void): HTMLElement {
  const select = h('select', { 'aria-label': t.language, onchange: () => choose(select.value as Language) }, ...Object.entries(LANGUAGES).map(([code, { name }]) => h('option', { value: code, selected: code === language }, name)));
  return h(
    'header',
    { class: 'top' },
    h('p', { class: 'brand' }, svg(LOGO, 'logo'), 'Dachshot'),
    h('div', { class: 'top-tools' }, select, h('a', { href: SOURCE, target: '_blank', rel: 'noopener', 'aria-label': t.source, title: t.source }, icon('source'))),
  );
}

async function start(): Promise<void> {
  const shared = await takeShared();
  const asked = languageFor(new URLSearchParams(location.search).get('lang') ?? '');
  const wanted = asked ?? (pageLanguage === 'en' ? detectLanguage() : pageLanguage);
  if (import.meta.env.PROD && wanted !== pageLanguage && shared.length === 0) {
    // The English page sends people on to the one in their language, unless the address says that they want English.
    location.replace(addressOf(wanted) + (wanted === 'en' ? '?lang=en' : ''));
    return;
  }
  await useLanguage(wanted);
  const page = h('div', { class: 'page' });
  document.body.prepend(page);
  if (!isSupported()) {
    page.append(header((next) => void useLanguage(next).then(() => location.reload())), h('main', {}, h('p', { class: 'stopped' }, t.tooOld)));
    return;
  }
  const app = new App();
  const draw = (): void => {
    if (language !== pageLanguage) document.title = `Dachshot · ${t.title.replace('\n', ' ')}`;
    const guide = document.querySelector<HTMLElement>('.guide');
    if (guide) guide.hidden = language !== pageLanguage;
    page.replaceChildren(header((next) => void choose(next)), app.element);
  };
  const choose = async (next: Language): Promise<void> => {
    rememberLanguage(next);
    if (import.meta.env.PROD && !app.doc) {
      location.assign(addressOf(next));
      return;
    }
    // Leaving now would lose the pictures. So only the app changes, and the address for the next visit.
    await useLanguage(next);
    if (import.meta.env.PROD) history.replaceState(null, '', addressOf(next));
    app.render();
    draw();
  };
  draw();
  acceptDrops(app);

  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    void navigator.serviceWorker.register(new URL('sw.js', root)).catch((error: unknown) => console.warn('Not available offline', error));
  }
  const { pixels } = await app.client.call('ready', []);
  if (!pixels) app.element.prepend(h('p', { class: 'stopped' }, t.blocked));
  else await app.addFiles(shared);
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
    if (event.key === 'Escape') app.setMode('look');
    if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'z' || event.target instanceof HTMLInputElement) return;
    event.preventDefault();
    void (event.shiftKey ? app.redo() : app.undo());
  });
}

void start().catch((error: unknown) => {
  console.error(error);
  // Without the texts, there is nothing to say it with.
  if (t) toast(t.failed);
});
