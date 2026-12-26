import { describe, expect, it } from 'vitest';
import { page as makePage, screen } from '../pictures.ts';
import { add, address, png, useBrowser } from './app.ts';
import { serve } from './server.ts';

const { open, problems } = useBrowser();

describe('privacy', () => {
  it('lets neither the page nor its worker connect to anything', async () => {
    const page = await open();
    const attempt = (url: string): Promise<string> =>
      fetch(url).then(
        () => 'sent',
        () => 'blocked',
      );
    expect(await page.evaluate(attempt, `${address}icon.svg`)).toBe('blocked');
    expect(await page.workers()[0].evaluate(attempt, `${address}icon.svg`)).toBe('blocked');
    const socket = await page.evaluate(async (url) => {
      try {
        return await new Promise((resolve) => {
          const ws = new WebSocket(url);
          ws.onopen = () => resolve('open');
          ws.onerror = () => resolve('blocked');
        });
      } catch {
        // Some browsers do not even let one be made.
        return 'blocked';
      }
    }, address.replace('http', 'ws'));
    expect(socket).toBe('blocked');
    const picture = await page.evaluate(
      () =>
        new Promise((resolve) => {
          const image = new Image();
          image.onload = () => resolve('loaded');
          image.onerror = () => resolve('blocked');
          image.src = 'https://example.com/pixel.png?secret';
        }),
    );
    expect(picture).toBe('blocked');
    // Those attempts are supposed to show up as errors, the last one perhaps a moment later.
    await expect.poll(() => problems.join('\n')).toContain('pixel.png');
    problems.length = 0;
  });

  it('asks the network for nothing while it works', async () => {
    const page = await open();
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => {}));
    const asked: string[] = [];
    page.on('request', (request) => {
      if (!/^(blob|data):/.test(request.url())) asked.push(request.url());
    });
    await page.click('.drop .link');
    await page.waitForSelector('.strip');
    expect(await page.textContent('.facts')).toBe('Every join is certain.');
    expect(asked).toEqual([]);
  });
});

describe('without a connection', () => {
  it('starts and works', async () => {
    // Browsers only pretend to be offline, and their service workers do not always join in. So the server really goes away.
    const server = await serve();
    const page = await open();
    await page.goto(server.address);
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => {}));
    await server.stop();
    await page.goto(`${server.address}?lang=ko`);
    await page.click('.drop .link');
    await page.waitForSelector('.strip');
    expect(await page.textContent('.words h1')).toBe('스크린샷 5장을 이었습니다');
  });

  it('keeps the example pages apart from the app', async () => {
    const page = await open();
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => {}));
    // From now on, it is the service worker who answers.
    await page.goto(`${address}demo/`);
    expect(await page.title()).toContain('A very long dog');
    expect(await page.locator('main').evaluate((chat) => chat.scrollHeight > chat.clientHeight * 3)).toBe(true);
    for (const [name, price] of [['before', '$54'], ['after', '$49']]) {
      await page.goto(`${address}demo/${name}/`);
      expect(await page.locator('body').textContent()).toContain(price);
    }
  });
});

// Safari does not offer web pages in its share menu.
describe.skipIf(process.env.BROWSER === 'webkit')('sharing from another app', () => {
  it('opens with the pictures that were shared', async () => {
    const before = await open();
    await before.evaluate(() => navigator.serviceWorker.ready.then(() => {}));
    const content = makePage(3, 390, 3000);
    const files = await Promise.all([0, 400].map((y, k) => png(screen(content, y, 844, { top: 80, bottom: 60 }), `화면 ${k}.png`)));
    // Android sends a form. This one comes from an unrelated page, just like that.
    const page = await before.context().newPage();
    await page.setContent(`<form method="post" enctype="multipart/form-data" action="${address}share"><input type="file" name="files" multiple></form>`);
    await page.setInputFiles('input', files);
    await page.evaluate(() => document.forms[0].submit());
    await page.waitForSelector('.strip');
    expect(await page.textContent('.facts')).toContain('Every join is certain.');
    expect(page.url()).toBe(address);
    // They are taken only once, and nothing readable stays behind.
    expect(await page.evaluate(() => caches.has('dachshot-shared'))).toBe(false);
    await page.getByRole('button', { name: 'Start over' }).click();
    await page.waitForSelector('.drop');
    await page.reload();
    await page.waitForSelector('.drop');
  });
});

describe('the first page', () => {
  it('sends visitors to the page in their language', async () => {
    const page = await open({ locale: 'ja-JP' }, '');
    expect(page.url()).toBe(`${address}ja/`);
    expect(await page.textContent('.guide h2')).toBe('使い方');
    await page.selectOption('.top select', 'ko');
    await page.waitForURL(`${address}ko/`);
    await page.waitForSelector('.drop');
    expect(await page.textContent('h1')).toBe('스크린샷 여러 장을\n긴 사진 한 장으로');
    // What was chosen counts from now on, and English can be chosen like any other language.
    await page.goto(address);
    await page.waitForURL(`${address}ko/`);
    await page.locator('.guide nav a').first().click();
    await page.waitForURL(`${address}?lang=en`);
    await page.waitForSelector('.drop');
    expect(await page.textContent('.guide h2')).toBe('How it works');
  });

  it('can be installed with a button where the browser allows that', async () => {
    const page = await open();
    expect(await page.locator('.install').count()).toBe(0);
    await page.evaluate(() => dispatchEvent(Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt: () => document.body.classList.add('asked') })));
    await page.locator('.install').click();
    // The browser asks once. After that, the button would do nothing.
    await page.waitForSelector('body.asked');
    expect(await page.locator('.install').count()).toBe(0);
  });

  it('keeps the pictures when the language changes', async () => {
    const page = await open();
    await page.click('.drop .link');
    await page.waitForSelector('body[data-stage=ready]');
    await page.selectOption('.top select', 'zh');
    await page.waitForFunction(() => document.querySelector('.words h1')?.textContent === '已拼接 5 张截图');
    expect(page.url()).toBe(`${address}zh/`);
    expect(await page.locator('.strip .slice').count()).toBe(5);
  });

  it('tells which files it could not open', async () => {
    const page = await open();
    await page.setInputFiles('input[type=file]', [{ name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('not a picture') }]);
    await page.waitForSelector('.toast');
    expect(await page.textContent('.toast')).toBe('1 file could not be opened.');
    expect(await page.locator('.drop').count()).toBe(1);
  });

  it('can be cancelled, and works afterwards', async () => {
    const page = await open();
    const content = makePage(4, 390, 9000);
    const files = await Promise.all(Array.from({ length: 12 }, (_, k) => png(screen(content, k * 400, 844, { top: 80, bottom: 60 }), `${k}.png`)));
    /** Adds files and cancels at the first opportunity. All of it takes a fraction of a second, so a real click would be too late. */
    const cancelled = async (after: string): Promise<void> => {
      await page.evaluate(() => {
        new MutationObserver((_, observer) => {
          const button = document.querySelector<HTMLElement>('.work button');
          if (!button) return;
          observer.disconnect();
          button.click();
        }).observe(document.body, { childList: true, subtree: true });
      });
      await page.setInputFiles('input[type=file]', files);
      await page.waitForSelector(after);
    };
    await cancelled('.drop');
    await add(page, files.slice(0, 2));
    expect(await page.textContent('.words h1')).toBe('2 screenshots joined');

    // Cancelling the next ones leaves everything as it was, also inside the worker.
    await cancelled('.strip');
    expect(await page.textContent('.words h1')).toBe('2 screenshots joined');
    await page.locator('.join-exact').click();
    await page.waitForFunction(() => document.querySelector('.join-agreement')?.textContent === '100% match');
  });
});

it('reported no errors along the way', () => {
  expect(problems).toEqual([]);
});
