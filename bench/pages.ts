/** Made-up websites, and what somebody could change on them. The same seed always gives the same page and the same change. */
import type { Page } from 'playwright-core';
import type { Rect } from '../src/core/plan.ts';
import { rng } from './screens.ts';

export const SITES = ['landing', 'docs', 'dashboard', 'shop', 'blog', 'settings', 'feed'] as const;
export type Site = (typeof SITES)[number];
export const EDITS = ['notice', 'paragraph', 'remove', 'word', 'words', 'less', 'title', 'color', 'ground', 'size', 'space', 'swap', 'item', 'menu', 'picture', 'icon', 'number', 'dot', 'row', 'theme', 'nothing', 'digit', 'letter', 'weight', 'tint', 'border', 'round', 'lines', 'gradient', 'padding'] as const;
export type Edit = (typeof EDITS)[number];

/** Where a page was changed, in pixels of the page: what has to be found, and what may be marked as well. */
export interface Truth {
  before: Rect[];
  after: Rect[];
  mayBefore: Rect[];
  mayAfter: Rect[];
}

const WORDS = 'the of and a to in is it you that was for on are with as his they be at one have this from or had by hot but some what there we can out other were all your when up use word how said an each she which do their time if will way about many then them would write like so these her long make thing see him two has look more day could go come did my sound no most number who over know water than call first people may down side been now find any new work part take get place made live where after back little only round man year came show every good me give our under name very through just form much great think say help low line before turn cause same mean differ move right boy old too does tell sentence set three want air well also play small end put home read hand port large spell add even land here must big high such follow act why ask men change went light kind off need house picture try us again animal point mother world near build self earth father'.split(' ');
const KOREAN = '오늘 새로운 기능을 추가했습니다 문서를 읽고 설정을 바꾸면 바로 사용할 수 있습니다 팀에서 함께 쓰는 화면을 더 쉽게 만들었고 속도도 빨라졌습니다 자세한 내용은 아래에서 확인해 주세요 문제가 있으면 언제든지 알려 주시기 바랍니다'.split(' ');
const FONTS = ['system-ui', 'Georgia, serif', 'Arial, sans-serif', '"Helvetica Neue", Arial, sans-serif', 'Verdana, sans-serif', '"Trebuchet MS", sans-serif'];

export function buildSite(site: Site, seed: number): string {
  const r = rng(seed * 7919 + SITES.indexOf(site) * 104729);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(r() * list.length)];
  const int = (a: number, b: number): number => a + Math.floor(r() * (b - a + 1));
  const words = r() < 0.15 ? KOREAN : WORDS;
  const text = (a: number, b: number): string => {
    const all = Array.from({ length: int(a, b) }, () => pick(words));
    all[0] = all[0][0].toUpperCase() + all[0].slice(1);
    return all.join(' ');
  };
  const say = (a: number, b: number): string => Array.from({ length: int(a, b) }, () => `${text(6, 16)}.`).join(' ');
  const isDark = r() < 0.3;
  const hue = int(0, 359);
  const [ground, card, ink, soft, line] = isDark ? ['#101318', '#1a1f27', '#e8eaee', '#9aa3b0', '#2c333e'] : [pick(['#ffffff', '#fdfcfa', '#f7f8fa']), '#ffffff', '#1c2128', '#667080', '#e2e6ec'];
  const accent = `hsl(${hue} 70% ${isDark ? 62 : 44}%)`;
  const [size, high, radius] = [pick([14, 15, 16, 17, 18]), pick([1.45, 1.5, 1.6, 1.65, 1.75]), pick([0, 4, 8, 14])];
  const shadow = r() < 0.5 ? `box-shadow:0 ${int(1, 6)}px ${int(4, 24)}px rgb(0 0 0/.12);` : '';
  /** A picture that is different everywhere, like a photo. */
  const photo = (w: string, h: number): string => `<img data-part="picture" alt="" style="width:${w};height:${h}px" src="${picture(int(1, 1e6), int(200, 420), int(140, 300))}">`;
  const icon = (): string => `<svg data-part="icon" width="28" height="28" viewBox="0 0 28 28"><circle cx="${int(8, 20)}" cy="${int(8, 20)}" r="${int(4, 8)}" fill="${accent}"/><path d="M${int(2, 10)} ${int(16, 26)}L${int(12, 26)} ${int(2, 12)}" stroke="currentColor" stroke-width="2.5"/></svg>`;
  const p = (a = 1, b = 4): string => `<p data-part="paragraph">${say(a, b)}</p>`;
  const title = (tag: string, a = 2, b = 6): string => `<${tag} data-part="title">${text(a, b)}</${tag}>`;
  const button = (kind = ''): string => `<button class="${kind}" data-part="button">${text(1, 3)}</button>`;
  const list = (count: number, make: (k: number) => string): string => Array.from({ length: count }, (_, k) => make(k)).join('');
  const menu = `<header class="top"><b>${text(1, 1)}</b><nav data-part="menu">${list(int(3, 6), () => `<a>${text(1, 2)}</a>`)}</nav>${button('main')}</header>`;
  const footer = `<footer>${list(int(3, 5), () => `<div><h4>${text(1, 2)}</h4>${list(int(2, 6), () => `<a>${text(1, 3)}</a>`)}</div>`)}</footer>`;
  const code = (): string => `<pre data-part="code">${list(int(3, 12), (k) => `${'  '.repeat(k % 3)}<i>${pick(['const', 'return', 'await', 'import'])}</i> ${pick(WORDS)}.${pick(WORDS)}(${pick(WORDS)}, <u>'${pick(WORDS)}'</u>)\n`)}</pre>`;
  const table = (rows: number): string => {
    const cols = int(3, 6);
    const badge = (): string => `<span class="badge b${int(0, 2)}">${pick(['Active', 'Paused', 'Failed', 'Done'])}</span>`;
    return `<table data-part="table"><tr>${list(cols, () => `<th>${text(1, 2)}</th>`)}</tr>${list(rows, () => `<tr data-part="row">${list(cols, (k) => `<td>${k === 0 ? text(1, 3) : k === 1 ? badge() : `<span data-part="number">${int(1, 99999).toLocaleString('en')}</span>`}</td>`)}</tr>`)}</table>`;
  };
  const cards = (count: number, cols: number, make: () => string): string => `<div class="grid" data-part="grid" style="grid-template-columns:repeat(${cols},1fr)">${list(count, () => `<div class="card" data-part="card">${make()}</div>`)}</div>`;
  const article = (parts: number): string => list(parts, (k) => (k % 4 === 0 ? title(k % 8 === 0 ? 'h2' : 'h3') : pick([() => p(), () => p(), () => p(), code, () => `<div class="note" data-part="note">${p(1, 2)}</div>`, () => `<ul>${list(int(2, 6), () => `<li data-part="item">${text(3, 18)}</li>`)}</ul>`, () => photo('100%', int(180, 360))])()));
  const bodies: Record<Site, () => string> = {
    landing: () => `${menu}<section class="hero" data-part="section"><h1 data-part="title">${text(4, 9)}</h1>${p(1, 2)}${button('main')}${button()}</section>${wave(seed, accent, 60 + (seed % 5) * 9.3)}<main class="wide">${title('h2')}${cards(pick([3, 6]), 3, () => icon() + title('h3', 1, 4) + p(1, 2))}<img alt="" style="width:100%" src="${landscape(seed, 1000, 340, [card, line, accent, soft])}">${photo('100%', int(260, 480))}${title('h2')}${cards(3, 3, () => title('h3', 1, 2) + `<b class="price" data-part="number">$${int(5, 99)}</b><ul>${list(int(3, 5), () => `<li data-part="item">${text(2, 5)}</li>`)}</ul>` + button('main'))}${title('h2')}${list(int(3, 6), () => `<div class="line" data-part="item"><h3>${text(3, 8)}</h3>${p(1, 2)}</div>`)}</main>${footer}`,
    docs: () => `${menu}<div class="columns"><aside>${list(int(2, 4), () => `<h4>${text(1, 2)}</h4>${list(int(3, 8), () => `<a data-part="item">${text(1, 4)}</a>`)}`)}</aside><main><h1 data-part="title">${text(2, 5)}</h1>${article(int(14, 30))}${table(int(4, 10))}</main><aside class="small"><h4>${text(1, 2)}</h4>${list(int(4, 9), () => `<a data-part="item">${text(1, 4)}</a>`)}</aside></div>${footer}`,
    dashboard: () => `<div class="columns"><aside class="dark"><b>${text(1, 1)}</b>${list(int(5, 11), () => `<a data-part="item">${text(1, 2)}</a>`)}</aside><main class="wide"><h1 data-part="title">${text(1, 3)}</h1>${cards(4, 4, () => `<small>${text(1, 3)}</small><b class="price" data-part="number">${int(10, 99999).toLocaleString('en')}</b>`)}<div class="card chart" data-part="section"><svg viewBox="0 0 600 180" width="100%">${list(24, (k) => `<rect x="${k * 25 + 3}" y="${180 - int(20, 170)}" width="18" height="200" fill="${accent}"/>`)}</svg></div>${table(int(12, 34))}${cards(2, 2, () => title('h3') + p())}</main></div>`,
    shop: () => `${menu}<main class="wide">${title('h1')}${cards(int(8, 20), 4, () => photo('100%', 170) + `<h3>${text(2, 5)}</h3><small>${text(4, 10)}</small><b class="price" data-part="number">$${int(5, 999)}.${int(10, 99)}</b>` + button())}</main>${footer}`,
    blog: () => `${menu}<main class="text"><h1 data-part="title">${text(4, 10)}</h1><small>${text(3, 6)}</small>${photo('100%', int(240, 420))}${article(int(16, 34))}</main>${footer}`,
    settings: () => `${menu}<main class="text"><h1 data-part="title">${text(1, 3)}</h1>${list(int(3, 6), () => `<section class="card" data-part="section">${title('h3')}${list(int(2, 6), () => `<label class="field" data-part="item"><span>${text(1, 4)}</span><input value="${text(1, 4)}"></label>`)}${button('main')}</section>`)}</main>${footer}`,
    feed: () => `${menu}<main class="text">${title('h1', 1, 4)}${list(int(10, 24), () => `<div class="post" data-part="item"><i class="face" style="background:hsl(${int(0, 359)} 60% 55%)"></i><div><b>${text(1, 2)}</b> <small>${int(2, 59)} min</small>${p(1, 3)}${r() < 0.25 ? photo('100%', int(140, 280)) : ''}<small><span data-part="number">${int(1, 900)}</span> ${pick(words)}</small></div></div>`)}</main>${footer}`,
  };
  const styles = `*{box-sizing:border-box}body{margin:0;background:${ground};color:${ink};font:${size}px/${high} ${pick(FONTS)}}a{display:block;padding:4px 0;color:${soft}}h1{font-size:2.2em;line-height:1.2}h1,h2,h3,h4{margin:1.1em 0 .5em}p{margin:.8em 0}small{color:${soft}}img{display:block;margin:1em 0;border-radius:${radius}px;object-fit:cover}
.top{display:flex;align-items:center;gap:26px;padding:14px 5%;border-bottom:1px solid ${line};background:${card}}.top nav{display:flex;gap:26px;margin-left:auto}
.hero{padding:${int(50, 110)}px 12%;text-align:center;background:${r() < 0.6 ? `linear-gradient(${int(90, 200)}deg,hsl(${hue} 60% ${isDark ? 18 : 92}%),${ground})` : card}}.wide{max-width:1180px;margin:0 auto;padding:10px 4% 50px}.text{max-width:${int(620, 780)}px;margin:0 auto;padding:10px 20px 50px}
button{font:inherit;padding:.5em 1.2em;margin:.4em .4em .4em 0;border:1px solid ${line};border-radius:${radius}px;background:${card};color:${ink}}button.main{border-color:transparent;background:${accent};color:#fff}
.grid{display:grid;gap:${int(12, 28)}px}.card{padding:${int(14, 26)}px;border:1px solid ${line};border-radius:${radius}px;background:${card};${shadow}}.card :first-child{margin-top:0}.price{display:block;font-size:1.7em}.chart{margin:24px 0}.line{border-bottom:1px solid ${line}}
.columns{display:flex}.columns main{flex:1;min-width:0;padding:10px 4% 50px}aside{width:${int(200, 280)}px;padding:20px;border-right:1px solid ${line}}aside.small{width:200px;border:0;font-size:.85em}aside.dark{background:#1b2330;color:#fff}
.note{margin:1.2em 0;padding:4px 18px;border-left:4px solid ${accent};background:${isDark ? '#1d2733' : '#f1f5fb'}}pre{padding:14px 18px;overflow:hidden;border-radius:${radius}px;background:${isDark ? '#0a0d12' : '#f3f4f7'};font:13px/1.6 Menlo,monospace}pre i{color:${accent};font-style:normal}pre u{color:#3a9b57;text-decoration:none}
table{width:100%;margin:1.4em 0;border-collapse:collapse;background:${card}}td,th{padding:9px 12px;border-bottom:1px solid ${line};text-align:left}.badge{padding:2px 9px;border-radius:9px;font-size:.85em;color:#fff}.b0{background:#2e9e5b}.b1{background:#c98a1b}.b2{background:#cc4b4b}
.field{display:flex;align-items:center;gap:16px;margin:12px 0}.field span{width:180px}input{flex:1;padding:8px 10px;border:1px solid ${line};border-radius:${radius}px;background:${ground};color:${ink};font:inherit}.post{display:flex;gap:14px;padding:14px 0;border-bottom:1px solid ${line}}.post>div{flex:1;min-width:0}.face{flex:none;width:44px;height:44px;border-radius:50%}
footer{display:flex;gap:40px;padding:40px 6%;border-top:1px solid ${line};background:${isDark ? '#0b0e12' : '#f0f2f5'}}footer div{flex:1}
@media (max-width:700px){.grid{grid-template-columns:1fr!important}.columns aside{display:none}.top nav{gap:12px;font-size:.8em}footer{flex-wrap:wrap}}`;
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${site} ${seed}</title><style>${styles}</style>${bodies[site]()}`;
}

/** A small picture with light, shapes and noise. */
function picture(seed: number, width: number, height: number): string {
  const r = rng(seed);
  const hue = Math.floor(r() * 360);
  const shapes = Array.from({ length: 9 }, () => `<circle cx="${Math.floor(r() * width)}" cy="${Math.floor(r() * height)}" r="${Math.floor(10 + r() * 90)}" fill="hsl(${Math.floor(hue + r() * 90)} ${Math.floor(30 + r() * 50)}% ${Math.floor(20 + r() * 60)}%)" opacity=".${Math.floor(3 + r() * 6)}"/>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><defs><linearGradient id="g" x2="${r().toFixed(2)}" y2="1"><stop stop-color="hsl(${hue} 60% 70%)"/><stop offset="1" stop-color="hsl(${(hue + 60) % 360} 50% 35%)"/></linearGradient><filter id="n"><feTurbulence baseFrequency=".8" numOctaves="2" seed="${seed % 1000}"/><feColorMatrix values="0 0 0 0 .5 0 0 0 0 .5 0 0 0 0 .5 0 0 0 .5 0"/></filter></defs><rect width="100%" height="100%" fill="url(#g)"/>${shapes}<rect width="100%" height="100%" filter="url(#n)" opacity=".35"/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

/** A line of hills and valleys, some of them hardly higher than what is between them, and everything that is below it. */
export function hills(r: () => number, width: number, height: number, count: number, base: number, high: number): string {
  const step = width / count;
  let path = `M0 ${height}V${base}`;
  for (let k = 0; k < count; k++) {
    const top = (base + (k % 2 ? 1 : -1) * high * (0.5 + r())).toFixed(1);
    path += `C${k * step + step / 3} ${top} ${k * step + (step * 2) / 3} ${top} ${(k + 1) * step} ${base}`;
  }
  return `${path}V${height}Z`;
}

/** A flat wave between two parts of a page. */
export function wave(seed: number, color: string, height: number): string {
  const r = rng(seed * 104729 + 1);
  return `<svg viewBox="0 0 1440 120" preserveAspectRatio="none" style="display:block;width:100%;height:${height}px"><path d="${hills(r, 1440, 120, 1 + Math.floor(r() * 4), 60, 20 + r() * 35)}" fill="${color}"/></svg>`;
}

/** A picture of a landscape in plain colours: the sky, the sun, and three chains of hills. */
export function landscape(seed: number, width: number, height: number, [sky, sun, ...others]: string[]): string {
  const r = rng(seed * 7919 + 3);
  const chains = [0.45, 0.6, 0.78].map((at, k) => `<path d="${hills(r, width, height, 1 + Math.floor(r() * 3), height * at, height * (0.05 + r() * 0.12))}" fill="${others[k] ?? sun}"/>`).join('');
  return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="100%" height="100%" fill="${sky}"/><circle cx="${Math.round(width * (0.2 + r() * 0.6))}" cy="${Math.round(height * 0.3)}" r="${Math.round(height * 0.12)}" fill="${sun}"/>${chains}</svg>`)}`;
}

/** Changes the page that is open, and says where. `null` if there is nothing on it that could be changed that way. */
export function applyEdit(page: Page, edit: Edit, seed: number): Promise<Truth | null> {
  return page.evaluate(
    ([edit, seed, other]) => {
      let s = seed >>> 0;
      const r = (): number => {
        s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x9e3779b9) >>> 0;
        return ((s ^ (s >>> 13)) >>> 0) / 4294967296;
      };
      const pick = <T>(list: T[]): T => list[Math.floor(r() * list.length)];
      type Box = { x: number; y: number; w: number; h: number };
      const of = ({ left, top, width, height }: DOMRect): Box => ({ x: left + scrollX, y: top + scrollY, w: width, h: height });
      const boxes = (...all: (Element | Range | null)[]): Box[] => all.flatMap((e) => (e ? (e instanceof Range ? [...e.getClientRects()].map(of) : [of(e.getBoundingClientRect())]) : []));
      const parts = (...names: string[]): HTMLElement[] => names.flatMap((name) => [...document.querySelectorAll<HTMLElement>(`[data-part=${name}]`)]).filter((e) => e.offsetWidth > 0 || e instanceof SVGElement);
      const words = 'orange window seven quickly bridge garden silent market yellow travel'.split(' ');
      // A shadow is outside of the thing that throws it.
      const wide = (all: Box[]): Box[] => (getComputedStyle(document.querySelector('.card') ?? document.body).boxShadow === 'none' ? [] : all.map(({ x, y, w, h }) => ({ x: x - 26, y: y - 20, w: w + 52, h: h + 52 })));
      const truth = (before: Box[], after: Box[], mayBefore: Box[] = [], mayAfter: Box[] = []) => ({ before, after, mayBefore: [...mayBefore, ...wide(before)], mayAfter: [...mayAfter, ...wide(after)] });
      const add = (e: HTMLElement, next: Element | null, where: InsertPosition): Box[] => {
        next!.insertAdjacentElement(where, e);
        return boxes(e);
      };
      const make = (tag: string, text: string, style = ''): HTMLElement => Object.assign(document.createElement(tag), { textContent: text, style });
      /** Some words of a text, wherever they are now. */
      const range = (node: Text, from: number, to: number): Range => {
        const own = document.createRange();
        own.setStart(node, from);
        own.setEnd(node, to);
        return own;
      };
      const change = (how: 'word' | 'words' | 'less'): ReturnType<typeof truth> | null => {
        const nodes = parts('paragraph').map((e) => e.firstChild as Text).filter((node) => node && node.data.split(' ').length > 8);
        if (nodes.length === 0) return null;
        const node = pick(nodes);
        const all = node.data.split(' ');
        let k = 1 + Math.floor(r() * (all.length - 3));
        const count = how === 'words' ? 0 : 1 + Math.floor(r() * 2);
        // Of two equal words in a row, nobody could say which one is gone.
        while (how === 'less' && k < all.length - 3 && (all[k] === all[k + count] || all[k - 1] === all[k + count - 1])) k++;
        const from = all.slice(0, k).join(' ').length + 1;
        const until = from + all.slice(k, k + count).join(' ').length;
        const before = how === 'words' ? [] : boxes(range(node, from, until));
        const fresh = how === 'less' ? '' : Array.from({ length: 1 + Math.floor(r() * 3) }, () => pick(words)).join(' ');
        node.data = [...all.slice(0, k), ...(fresh ? [fresh] : []), ...all.slice(k + count)].join(' ');
        return truth(before, fresh ? boxes(range(node, from, from + fresh.length)) : []);
      };
      const redo = (names: string[], act: (e: HTMLElement) => void): ReturnType<typeof truth> | null => {
        const e = pick(parts(...names));
        if (!e) return null;
        const before = boxes(e);
        act(e);
        return truth(before, boxes(e));
      };
      if (edit === 'nothing') return truth([], []);
      if (edit === 'notice') {
        const at = pick(parts('section', 'card', 'paragraph', 'title', 'grid').filter((e) => !e.closest('.grid,.hero') || e.matches('.grid')));
        return at ? truth([], add(make('div', `${words.join(' ')}. ${words.slice(2, 7).join(' ')}.`, 'margin:14px 0;padding:14px 18px;border-radius:6px;background:#ffe08a;color:#3a2c00'), at, 'beforebegin')) : null;
      }
      if (edit === 'paragraph') {
        const at = pick(parts('paragraph'));
        const e = make('p', Array.from({ length: 12 + Math.floor(r() * 30) }, () => pick(words)).join(' '));
        return at ? truth([], add(e, at, 'afterend')) : null;
      }
      if (edit === 'remove') {
        const e = pick(parts('paragraph', 'title', 'card', 'item', 'note', 'code', 'picture', 'row').filter((one) => one.parentElement!.childElementCount > 1));
        if (!e) return null;
        const before = boxes(e);
        // What is left moves up in a grid.
        const grid = e.closest('.grid');
        const may = e.matches('.card') && grid ? boxes(grid) : [];
        e.remove();
        return truth(before, [], may, may.length > 0 ? boxes(grid) : []);
      }
      if (edit === 'word' || edit === 'words' || edit === 'less') return change(edit);
      if (edit === 'title') return redo(['title'], (e) => (e.textContent = `${pick(words)} ${pick(words)} ${pick(words)}`));
      if (edit === 'color') return redo(['button', 'title', 'price', 'number'], (e) => e.style.setProperty(e.matches('button') ? 'background' : 'color', '#d6336c'));
      if (edit === 'ground') return redo(['card', 'section', 'note', 'code', 'row'], (e) => (e.style.background = r() < 0.5 ? '#f3d9fa' : '#5c7cfa'));
      if (edit === 'size') return redo(['title', 'button'], (e) => (e.style.fontSize = `${parseFloat(getComputedStyle(e).fontSize) * pick([0.85, 1.12, 1.25])}px`));
      if (edit === 'space') {
        // Nothing is there that was not there before, but everything below is further down.
        const e = pick(parts('title', 'paragraph', 'card', 'note', 'code'));
        if (!e) return null;
        const [top, bottom] = [e.getBoundingClientRect().top + scrollY, e.getBoundingClientRect().bottom + scrollY];
        e.style.marginBottom = `${parseFloat(getComputedStyle(e).marginBottom) + 12 + Math.floor(r() * 30)}px`;
        return truth([], [], [{ x: 0, y: top, w: innerWidth, h: bottom - top + 60 }], [{ x: 0, y: top, w: innerWidth, h: bottom - top + 100 }]);
      }
      if (edit === 'swap') {
        const groups = parts('grid').filter((e) => e.childElementCount > 2).map((e) => [...e.children]);
        const group = groups.length > 0 ? pick(groups) : parts('item');
        if (group.length < 3) return null;
        const k = Math.floor(r() * (group.length - 1));
        const [one, two] = [group[k], group[k + 1]];
        if (one.parentElement !== two.parentElement) return null;
        const before = boxes(one, two);
        two.after(one);
        return truth(before, boxes(one, two));
      }
      if (edit === 'item') {
        const e = pick(parts('item').filter((one) => !one.matches('.post,.line,.field')));
        if (!e) return null;
        const own = e.cloneNode(true) as HTMLElement;
        own.textContent = `${pick(words)} ${pick(words)}`;
        return truth([], add(own, e, 'afterend'));
      }
      if (edit === 'menu') {
        const e = pick(parts('menu').flatMap((one) => [...one.children]));
        return e ? truth([], add(make('a', `${pick(words)}`), e, 'afterend')) : null;
      }
      if (edit === 'picture') return redo(['picture'], (e) => ((e as HTMLImageElement).src = other));
      if (edit === 'icon') return redo(['icon'], (e) => e.firstElementChild!.setAttribute('r', '2'));
      if (edit === 'number') return redo(['number'], (e) => (e.textContent = e.textContent!.replace(/\d(?=\D*$)/, (d) => String((Number(d) + 1 + Math.floor(r() * 8)) % 10))));
      if (edit === 'dot') {
        // The smallest change that somebody can make.
        const node = pick(parts('paragraph'))?.firstChild as Text | undefined;
        if (!node?.data.endsWith('.')) return null;
        const before = boxes(range(node, node.length - 1, node.length));
        node.data = `${node.data.slice(0, -1)}!`;
        return truth(before, boxes(range(node, node.length - 1, node.length)));
      }
      if (edit === 'digit' || edit === 'letter') {
        // One letter becomes another one that looks nearly like it.
        const like: Record<string, string> = edit === 'digit' ? { 0: '8', 1: '7', 2: '3', 3: '8', 4: '1', 5: '6', 6: '8', 7: '1', 8: '6', 9: '8' } : { a: 'o', c: 'e', e: 'c', h: 'b', i: 'j', n: 'm', o: 'e', r: 'n', t: 'f', u: 'v', w: 'v', 이: '아', 을: '울', 고: '교', 다: '디' };
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        const all: [Text, number][] = [];
        for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
          if (node.parentElement!.offsetWidth === 0 || node.parentElement!.closest('style,title')) continue;
          for (let k = 0; k < node.data.length; k++) if (like[node.data[k]]) all.push([node, k]);
        }
        if (all.length === 0) return null;
        const [node, k] = pick(all);
        const before = boxes(range(node, k, k + 1));
        node.data = node.data.slice(0, k) + like[node.data[k]] + node.data.slice(k + 1);
        const after = boxes(range(node, k, k + 1));
        const line = (box: Box): Box => ({ ...box, x: box.x - 60, w: box.w + 120 });
        // What is behind it in the same word can be drawn in another way.
        return truth(before, after, before.map(line), after.map(line));
      }
      if (edit === 'weight') return redo(['title', 'item', 'number', 'button'], (e) => (e.style.fontWeight = Number(getComputedStyle(e).fontWeight) >= 600 ? '400' : '700'));
      if (edit === 'tint') {
        // As much as somebody would change it who does not like the colour, but not so much that everybody sees it at once.
        const own = (color: string, by: number): string => `rgb(${(color.match(/\d+/g) ?? []).slice(0, 3).map((v, k) => Math.max(0, Math.min(255, Number(v) + (Number(v) > 127 ? -by : by) * (k === 1 ? 1 : 0.5)))).join()})`;
        return redo(['card', 'code', 'note', 'table'], (e) => {
          const color = getComputedStyle(e).backgroundColor;
          e.style.background = own(color.startsWith('rgba') ? getComputedStyle(document.body).backgroundColor : color, 9);
        });
      }
      if (edit === 'border') return redo(['card', 'note', 'code', 'button'], (e) => (e.style.outline = `1px solid ${getComputedStyle(document.body).color === 'rgb(28, 33, 40)' ? '#e6e6e6' : '#3a3f47'}`));
      if (edit === 'round') return redo(['card', 'button', 'code'], (e) => (e.style.borderRadius = `${(parseFloat(getComputedStyle(e).borderRadius) || 0) + 10}px`));
      if (edit === 'lines') return redo(['paragraph'], (e) => (e.style.lineHeight = String((parseFloat(getComputedStyle(e).lineHeight) / parseFloat(getComputedStyle(e).fontSize)) * 1.15)));
      if (edit === 'gradient') {
        const e = document.querySelector<HTMLElement>('.hero');
        const own = e && getComputedStyle(e).backgroundImage;
        if (!e || !own?.startsWith('linear')) return null;
        const before = boxes(e);
        // It begins as before, but ends in another colour.
        e.style.backgroundImage = own.replace(/, rgb\([^)]*\)\)$/, ', rgb(255, 214, 165))');
        return e.style.backgroundImage === own ? null : truth(before, boxes(e));
      }
      if (edit === 'padding') {
        const e = pick(parts('card', 'note', 'code', 'button'));
        if (!e) return null;
        const before = boxes(e);
        e.style.paddingLeft = `${parseFloat(getComputedStyle(e).paddingLeft) + 5}px`;
        const all = [{ x: 0, y: before[0].y - 40, w: innerWidth, h: 1e6 }];
        return truth([], [], all, all);
      }
      if (edit === 'row') {
        const e = pick(parts('row'));
        if (!e) return null;
        const own = e.cloneNode(true) as HTMLElement;
        own.firstElementChild!.textContent = `${pick(words)} ${pick(words)}`;
        const table = e.closest('table')!;
        const before = boxes(table);
        // A longer word makes a column wider, and then all others move.
        const old = [...table.querySelectorAll('th')].map((one) => one.offsetWidth).join();
        const after = add(own, e, 'afterend');
        return [...table.querySelectorAll('th')].map((one) => one.offsetWidth).join() === old ? truth([], after) : truth([], after, before, boxes(table));
      }
      // Another look for everything.
      document.body.style.fontSize = `${parseFloat(getComputedStyle(document.body).fontSize) + 1}px`;
      const all = [{ x: 0, y: 0, w: innerWidth, h: 1e6 }];
      return truth([], [], all, all);
    },
    [edit, seed, picture(seed + 5, 300, 220)] as const,
  );
}
