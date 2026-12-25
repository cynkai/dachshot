import { type ChildProcess, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import type { Readable, Writable } from 'node:stream';
import type { OpenPage } from './page.ts';
import { sleep, Traffic } from './traffic.ts';

/** Milliseconds that a page gets to load. If nothing has come for the shorter time, the rest of it will not come either. */
const LOAD = 30_000;
const STUCK = 3000;
/** Milliseconds in which nothing may come in any more before a page counts as loaded. */
const QUIET = 400;
/** Milliseconds in which an answer has to come. A site can be silent, and a page so busy that it never gets to anything else. */
const PATIENCE = 60_000;

/** Finds Chrome, or another browser of its kind. Those that belong to tests come last. */
export function findChrome(env = process.env): string {
  if (env.CHROME_PATH) {
    if (existsSync(env.CHROME_PATH)) return env.CHROME_PATH;
    throw new Error(`There is nothing at CHROME_PATH: ${env.CHROME_PATH}`);
  }
  const found = places(env).find((file) => existsSync(file)) ?? downloaded(env);
  if (!found) throw new Error('No Chrome, Chromium, Edge or Brave was found. If there is one, say where: CHROME_PATH=/path/to/chrome');
  return found;
}

function places(env: NodeJS.ProcessEnv): string[] {
  if (process.platform === 'darwin') {
    const folders = ['/Applications', join(homedir(), 'Applications')];
    return ['Google Chrome', 'Chromium', 'Microsoft Edge', 'Brave Browser'].flatMap((name) => folders.map((folder) => join(folder, `${name}.app`, 'Contents/MacOS', name)));
  }
  if (process.platform === 'win32') {
    const folders = [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter((folder) => folder !== undefined);
    return ['Google/Chrome/Application/chrome.exe', 'Microsoft/Edge/Application/msedge.exe', 'BraveSoftware/Brave-Browser/Application/brave.exe'].flatMap((name) => folders.map((folder) => join(folder, name)));
  }
  const folders = (env.PATH ?? '').split(delimiter).filter((folder) => folder);
  return ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'brave-browser'].flatMap((name) => folders.map((folder) => join(folder, name)));
}

/** The newest browser that Playwright or Puppeteer has downloaded. */
export function downloaded(env: NodeJS.ProcessEnv): string | undefined {
  const home = homedir();
  const caches = process.platform === 'darwin' ? join(home, 'Library/Caches') : process.platform === 'win32' ? (env.LOCALAPPDATA ?? home) : join(home, '.cache');
  const inside = (folder: string, fits: RegExp): string[] => {
    const names = existsSync(folder) ? readdirSync(folder).filter((name) => fits.test(name)) : [];
    return names.sort(new Intl.Collator('en', { numeric: true }).compare).reverse().map((name) => join(folder, name));
  };
  const versions = [
    ...inside(env.PLAYWRIGHT_BROWSERS_PATH || join(caches, 'ms-playwright'), /^chromium(_headless_shell)?-\d/),
    ...inside(env.PUPPETEER_CACHE_DIR || join(home, '.cache/puppeteer'), /^chrome/).flatMap((folder) => inside(folder, /\d/)),
  ];
  for (const folder of versions.flatMap((version) => inside(version, /^chrome-/))) {
    const [app] = inside(folder, /\.app$/).flatMap((name) => inside(join(name, 'Contents/MacOS'), /^\w/));
    const [program] = inside(folder, /^(chrome|chrome-headless-shell|headless_shell)(\.exe)?$/);
    if (app ?? program) return app ?? program;
  }
}

export type Answer = Record<string, any>;

/** Something that was asked, and that has no answer yet. */
interface Question {
  resolve(answer: Answer): void;
  reject(error: Error): void;
  timer: NodeJS.Timeout;
}

/** What a page looks like: its size, how many pixels of the picture each of its own has, and who seems to look at it. */
export interface Look {
  width: number;
  height: number;
  scale: number;
  phone: boolean;
  dark: boolean;
}

/** A Chrome without a window, and with nothing that belongs to anybody: no cookies, no history. It is talked to through a pipe, so no other program can. */
export class Chrome {
  private readonly process: ChildProcess;
  private readonly folder: string;
  private readonly waiting = new Map<number, Question>();
  private readonly listeners = new Set<(method: string, params: Answer) => void>();
  private last = 0;
  private said = '';
  private hasQuit = false;

  constructor(program = findChrome()) {
    this.folder = mkdtempSync(join(tmpdir(), 'dachshot-'));
    const args = ['--headless=new', '--remote-debugging-pipe', `--user-data-dir=${this.folder}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-background-networking', '--disable-sync', '--hide-scrollbars', '--mute-audio', '--disable-checker-imaging', '--password-store=basic', '--use-mock-keychain', 'about:blank'];
    // As root, as in most containers, it does not start with its sandbox.
    if (process.getuid?.() === 0 || process.env.DACHSHOT_NO_SANDBOX) args.unshift('--no-sandbox');
    this.process = spawn(program, args, { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'], windowsHide: true });
    this.process.stderr!.on('data', (text: Buffer) => {
      this.said = (this.said + text.toString()).slice(-2000);
    });
    this.process.once('error', (error) => this.quit(error.message));
    this.process.once('exit', () => this.quit(/No usable sandbox/.test(this.said) ? 'It cannot lock pages in here. If you trust the page: DACHSHOT_NO_SANDBOX=1' : (this.said.trim().split('\n').at(-1) ?? '')));
    (this.process.stdio[3] as Writable).on('error', () => {});
    let rest = '';
    const decoder = new TextDecoder();
    (this.process.stdio[4] as Readable).on('data', (chunk: Buffer) => {
      const messages = (rest + decoder.decode(chunk, { stream: true })).split('\0');
      rest = messages.pop()!;
      for (const message of messages) this.take(JSON.parse(message));
    });
  }

  private take({ id, result, error, method, params }: Answer): void {
    if (id === undefined) for (const listener of this.listeners) listener(method, params);
    else if (error) this.end(id)?.reject(new Error(error.message));
    else this.end(id)?.resolve(result);
  }

  private quit(why: string): void {
    this.hasQuit = true;
    for (const id of [...this.waiting.keys()]) this.end(id)!.reject(new Error(`Chrome has quit. ${why}`.trim()));
  }

  private end(id: number): Question | undefined {
    const question = this.waiting.get(id);
    clearTimeout(question?.timer);
    this.waiting.delete(id);
    return question;
  }

  /** `late` is what it means if there is no answer. */
  send(method: string, params: Answer = {}, session?: string, late = 'The page has not answered for a minute'): Promise<Answer> {
    if (this.hasQuit) return Promise.reject(new Error('Chrome has quit'));
    const id = ++this.last;
    (this.process.stdio[3] as Writable).write(`${JSON.stringify({ id, method, params, ...(session && { sessionId: session }) })}\0`);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.end(id)?.reject(new Error(late)), PATIENCE);
      this.waiting.set(id, { resolve, reject, timer });
    });
  }

  listen(listener: (method: string, params: Answer) => void): void {
    this.listeners.add(listener);
  }

  async open(look: Look): Promise<Tab> {
    const { targetId } = await this.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await this.send('Target.attachToTarget', { targetId, flatten: true });
    const { userAgent } = await this.send('Browser.getVersion');
    const tab = new Tab(this, sessionId, targetId);
    await tab.dress(look, userAgent);
    return tab;
  }

  async stop(): Promise<void> {
    if (!this.hasQuit) {
      const gone = new Promise((resolve) => this.process.once('exit', resolve));
      this.send('Browser.close').catch(() => {});
      const timer = setTimeout(() => this.process.kill('SIGKILL'), 3000);
      await gone;
      clearTimeout(timer);
    }
    // For a moment, some of its files can still be in use.
    rmSync(this.folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
}

/** One page in it. */
export class Tab implements OpenPage {
  readonly traffic = new Traffic();
  /** What the site has answered to the request for the page itself. A page that checks somebody first can load the right one later on. */
  status?: number;
  /** What the page has said in a box that somebody has to close. Often it says there why it goes on to another one, so the first one counts. */
  message?: string;
  /** How many pages were here. Some go on to another one by themselves. */
  visits = 0;
  private readonly chrome: Chrome;
  private readonly session: string;
  private isRead = false;
  private isLoaded = false;

  constructor(chrome: Chrome, session: string, frame: string) {
    this.chrome = chrome;
    this.session = session;
    chrome.listen((method, params) => {
      if (method === 'Page.frameNavigated' && !params.frame.parentId) {
        this.visits++;
        this.isRead = this.isLoaded = false;
      }
      if (method === 'Page.javascriptDialogOpening') {
        this.message ??= params.message;
        // Until then, everything on the page stands still. Nobody has said yes to anything, except that it may be left.
        this.send('Page.handleJavaScriptDialog', { accept: params.type === 'beforeunload' }).catch(() => {});
      }
      if (method === 'Page.domContentEventFired') this.isRead = true;
      if (method === 'Page.loadEventFired') this.isLoaded = true;
      if (method === 'Network.responseReceived' && params.type === 'Document' && params.frameId === frame) this.status = params.response.status || undefined;
      // Nobody says here when something has come for a worker, or a page inside of the page.
      const isMissed = !params.loaderId || (params.type === 'Document' && params.frameId !== frame);
      if (method === 'Network.requestWillBeSent' && !isMissed) this.traffic.begin(params.requestId, params.type ?? '');
      if (method === 'Network.loadingFinished' || method === 'Network.loadingFailed') this.traffic.end(params.requestId);
    });
  }

  private send(method: string, params: Answer = {}, late?: string): Promise<Answer> {
    return this.chrome.send(method, params, this.session, late);
  }

  async dress({ width, height, scale, phone, dark }: Look, agent: string): Promise<void> {
    await Promise.all([this.send('Page.enable'), this.send('Network.enable')]);
    await this.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: phone });
    // What moves by itself is different on every screenshot.
    const features = [{ name: 'prefers-reduced-motion', value: 'reduce' }, ...(dark ? [{ name: 'prefers-color-scheme', value: 'dark' }] : [])];
    await this.send('Emulation.setEmulatedMedia', { features });
    if (!phone) return;
    await this.send('Emulation.setTouchEmulationEnabled', { enabled: true });
    await this.send('Emulation.setUserAgentOverride', { userAgent: agent.replace(/\([^)]*\)/, '(Linux; Android 10; K)').replace('HeadlessChrome', 'Chrome').replace(/ Safari/, ' Mobile Safari') });
  }

  async go(address: string, cookies: Record<string, string> = {}): Promise<void> {
    const own = Object.entries(cookies).map(([name, value]) => ({ name, value, url: address }));
    if (own.length > 0) await this.send('Network.setCookies', { cookies: own });
    const { errorText } = await this.send('Page.navigate', { url: address }, `${address} has not answered for a minute`);
    if (errorText === 'net::ERR_ABORTED') throw new Error(`There is no page at ${address}. It may be a file to download`);
    if (errorText === 'net::ERR_INVALID_AUTH_CREDENTIALS') throw new Error(`${address} asks for a name and a password. They can be a part of the address: https://name:password@…`);
    if (errorText) throw new Error(`${address} could not be opened: ${errorText}`);
  }

  /** Waits until everything on the page is there. */
  async arrive(): Promise<void> {
    const start = Date.now();
    while (!this.isLoaded && !(this.isRead && Date.now() - this.traffic.last > STUCK) && Date.now() - start < LOAD) await sleep(50);
    // As long as anything is missing, this says that fonts are, too.
    await this.evaluate('Promise.race([document.fonts.ready, new Promise((done) => setTimeout(done, 2000))]).then(() => {})');
    await this.traffic.rest(QUIET);
  }

  /** Whether there is another page by now. What is asked of the one before fails, and that can be known a moment earlier. */
  async hasLeft(visits: number): Promise<boolean> {
    for (let k = 0; k < 10 && this.visits === visits; k++) await sleep(50);
    return this.visits !== visits;
  }

  async evaluate(script: string): Promise<unknown> {
    const { result, exceptionDetails } = await this.send('Runtime.evaluate', { expression: script, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description?.split('\n')[0] ?? exceptionDetails.text);
    return result.value;
  }

  async screenshot(): Promise<Uint8Array> {
    const { data } = await this.send('Page.captureScreenshot', { format: 'png' });
    return new Uint8Array(Buffer.from(data, 'base64'));
  }
}
