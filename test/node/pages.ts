import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { crc32, deflateSync } from 'node:zlib';
import { rowsPage } from './rows.ts';

/** Pages on which it is easy to miss something. Every one of them has as many rows, unless its name says something else. */
export const ROWS = 60;
/** A messenger: a list of chats, a title, messages that scroll by themselves, and a field to write in. */
const messenger = (rows: string): string => `<nav>Chats</nav><section><h1>Mina</h1><main>${rows}</main><form>Write a message</form></section>`;
const MESSENGER = 'body{display:flex;height:100vh}nav{width:220px;background:#dde3ea;padding:16px}section{flex:1;display:flex;flex-direction:column}h1{margin:0;font-size:18px;padding:14px;border-bottom:1px solid #ccd}main{flex:1;overflow-y:auto}form{padding:14px;border-top:1px solid #ccd}';

const QUESTION = `<div class="shade"></div><div class="question"><h2>We use cookies</h2><div>${'<p>Many words that nobody reads.</p>'.repeat(40)}</div></div>`;
const ASKING = '.shade{position:fixed;inset:0;background:rgba(0,0,0,.1)}.question{position:fixed;inset:2% 1% 2% 35%;display:flex;flex-direction:column;background:rgb(250,200,60)}.question div{overflow-y:auto}';

/** From row 16 to row 45, there is nothing to see. */
const EMPTY = '.row:nth-child(n+16):nth-child(-n+45){background:#fff}.row:nth-child(n+16):nth-child(-n+45) *{visibility:hidden}';
const renewing = (when: string): string => `<script>let all = 0; addEventListener('scroll', () => { if (${when}) for (const row of document.querySelectorAll('.row')) row.replaceWith(row.cloneNode(true)); });</script>`;

/** Only draws the rows that can be seen, as long lists do. */
const VIRTUAL = `<script>
const list = document.querySelector('main');
const rows = [...list.children];
const space = document.createElement('div');
space.style.cssText = 'position:relative;height:' + rows.length * 64 + 'px';
list.replaceChildren(space);
const draw = () => space.replaceChildren(...rows.filter((row, k) => {
  row.style.cssText = 'position:absolute;left:0;right:0;top:' + k * 64 + 'px;background:' + (k % 2 ? '#eef2f7' : '#fff');
  return k * 64 > list.scrollTop - 64 && k * 64 < list.scrollTop + list.clientHeight;
}));
list.addEventListener('scroll', draw);
draw();
</script>`;

/** Shows the last twenty messages, and loads another ten older ones whenever somebody gets to the top. */
const OLDER = `<script>
const list = document.querySelector('main');
const rows = [...list.children];
let first = rows.length - 20;
let isBusy = false;
for (const row of rows.slice(0, first)) row.remove();
list.scrollTop = list.scrollHeight;
list.addEventListener('scroll', async () => {
  if (list.scrollTop > 50 || first === 0 || isBusy) return;
  isBusy = true;
  await fetch('/slow');
  const high = list.scrollHeight;
  list.prepend(...rows.slice(first - 10, first));
  first -= 10;
  list.scrollTop += list.scrollHeight - high;
  isBusy = false;
});
</script>`;

/** Gets another ten rows whenever somebody comes near the end, until there are sixty. */
const ENDLESS = `<script>
const rows = [...document.querySelectorAll('.row')];
for (const row of rows.slice(20)) row.remove();
let there = 20;
addEventListener('scroll', () => {
  if (there < rows.length && scrollY + innerHeight > document.documentElement.scrollHeight - 100) document.body.append(...rows.slice(there, (there += 10)));
});
</script>`;

/** The same, but they come from somewhere else, that takes a while, and so does it to show them: so many at a time. */
const feed = (more: number): string => `<div id="end">Loading</div><script>
const rows = [...document.querySelectorAll('.row')];
for (const row of rows.slice(20)) row.remove();
let there = 20;
new IntersectionObserver(async ([{ isIntersecting }]) => {
  if (!isIntersecting || there >= rows.length) return;
  await fetch('/slow');
  await new Promise((done) => setTimeout(done, 100));
  document.querySelector('#end').before(...rows.slice(there, (there += ${more})));
  if (there >= rows.length) document.querySelector('#end').remove();
}).observe(document.querySelector('#end'));
</script>`;

/** A documentation: a header, a menu that stays on one side, and a list of headings on the other one, where the one that is read is marked. */
const documentation = (rows: string): string => `<header>Docs</header><div class="all"><nav>${'<p>Page</p>'.repeat(40)}</nav><main>${rows}</main><aside>${'<p>Heading</p>'.repeat(12)}</aside></div><footer>The end</footer>
<script>addEventListener('scroll', () => { for (const [k, p] of [...document.querySelectorAll('aside p')].entries()) p.className = k === Math.floor(scrollY / 300) ? 'here' : ''; });</script>`;
const DOCUMENTATION = `header{position:fixed;inset:0 0 auto;height:60px;background:rgb(1,2,3);color:#fff}.all{display:flex;padding-top:60px}main{flex:1}
nav,aside{position:sticky;top:60px;width:200px;height:calc(100vh - 60px);overflow:hidden;background:rgb(200,220,240)}aside{background:rgb(240,220,200)}aside .here{background:#fa0}footer{height:300px;background:#444}`;

/** A large photograph in a small place. As in many blogs, the browser may show everything else before it. */
const photo = (k: number | string): string => `<img loading="lazy" decoding="async" src="/photo.png?${k}" width="40" height="40" alt="">`;
/** Puts one into every row, in a component. */
const illustrated = (rows: string, mode: 'open' | 'closed'): string =>
  rows.replace(/<span>(\d+)\..*?<\/span>/g, (row, k) => `${row}<div><template shadowrootmode="${mode}">${photo(k)}</template></div>`);
/**
 * A photograph in one colour. The file is small, since every row only says that it is the same as the one above it.
 * But there is so much in it that a browser needs a while until it can show it.
 */
function photograph(size = 2000): Uint8Array {
  const chunk = (type: string, body: Uint8Array): Buffer => {
    const all = Buffer.concat([Buffer.alloc(4), Buffer.from(type), body, Buffer.alloc(4)]);
    all.writeUInt32BE(body.length, 0);
    all.writeUInt32BE(crc32(all.subarray(4, -4)), all.length - 4);
    return all;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size, 0);
  head.writeUInt32BE(size, 4);
  // 16 bits for each of four channels.
  head.set([16, 6], 8);
  const row = 1 + size * 8;
  const rows = Buffer.alloc(size * row);
  for (let y = 0; y < size; y++) rows[y * row] = 4;
  rows.set([0xbb, 0xbb, 0x88, 0x88, 0xee, 0xee, 0xff, 0xff], 1);
  return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), chunk('IHDR', head), chunk('IDAT', deflateSync(rows, { level: 1 })), chunk('IEND', Buffer.alloc(0))]);
}

/** Four seconds that get lighter twice a second. FFmpeg has made it out of nothing: color=black:16x16:r=2:d=4, geq=lum='16+N*25' */
const VIDEO = `data:video/webm;base64,GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAANpEU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHYTbuMU6uEElTDZ1OsggElTbuMU6uEHFO7a1OsggLT7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmsirXsYMPQkBNgI1MYXZmNjIuMTIuMTAxV0GNTGF2ZjYyLjEyLjEwMUSJiECvQAAAAAAAFlSua8iuAQAAAAAAAD/XgQFzxYjdzvU6oEZxd5yBACK1nIN1bmSIgQCGhVZfVlA4g4EBI+ODhB3NZQDgkLCBELqBEJqBAlWwhFW5gQESVMNn/HNzoGPAgGfImkWjh0VOQ09ERVJEh41MYXZmNjIuMTIuMTAxc3PWY8CLY8WI3c71OqBGcXdnyKFFo4dFTkNPREVSRIeUTGF2YzYyLjI4LjEwMSBsaWJ2cHhnyKFFo4hEVVJBVElPTkSHkzAwOjAwOjA0LjAwMDAwMDAwMAAfQ7Z1QSfngQCjo4EAAIAQAgCdASoQABAAAEcIhYWIhYSIAgIADA1gAP7/q1CAo6OBAfSAEAIAnQEqEAAQAABHCIWFiIWEiAICAAwNYAD+/0zMAKOjgQPogBACAJ0BKhAAEAAARwiFhYiFhIgCAgAMDWAA/v6UNACjooEF3IAQAgCdASoQABAAAEcIhYWIhYSIAgIADA1gAP777pCjooEH0IAQAgCdASoQABAAAEcIhYWIhYSIAgIADA1gAP7vTECjooEJxIAQAgCdASoQABAAAEcIhYWIhYSIAgIADA1gAP7vygCjooELuIAQAgCdASoQABAAAEcIhYWIhYSIAgIADA1gAP78ISCjo4ENrIAQAgCdASoQABAAAEcIhYWIhYSIAgIADA1gAP7+nCAAHFO7a0CQu4+zgQC3iveBAfGCAabwgQO7kLOCAfS3iveBAfGCAabwgSi7kLOCA+i3iveBAfGCAabwgU27kLOCBdy3iveBAfGCAabwgXK7kLOCB9C3iveBAfGCAabwgZa7kLOCCcS3iveBAfGCAabwgbq7kLOCC7i3iveBAfGCAabwgd67kbOCDay3i/eBAfGCAabwggEC`;

export const PAGES: Record<string, string> = {
  members: rowsPage(20),
  plain: rowsPage(ROWS),
  docs: rowsPage(ROWS, 64, documentation, DOCUMENTATION),
  // It gets lower as soon as somebody scrolls, and so everything else goes up without being scrolled.
  pinned: rowsPage(ROWS, 64, (rows) => `<header>A header</header>${rows}<script>addEventListener('scroll', () => { document.querySelector('header').className = scrollY > 0 ? 'low' : ''; });</script>`, 'header{position:sticky;top:0;height:120px;background:#246;color:#fff}.low{height:50px}'),
  feed: rowsPage(ROWS, 64, (rows) => rows + feed(20)),
  // The same, but whenever somebody scrolls, it also asks for something that never comes.
  noisy: rowsPage(ROWS, 64, (rows) => `${rows}${feed(10)}<script>addEventListener('scroll', () => { fetch('/silence'); });</script>`),
  // One comes to rest at the top, and the next one is further down than the window is high.
  snap: rowsPage(ROWS, 64, (rows) => rows, 'html{scroll-snap-type:y mandatory}.row:nth-child(13n+1){scroll-snap-align:start}'),
  fading: rowsPage(ROWS, 64, (rows) => `${rows}<script>const seen = new IntersectionObserver((all) => { for (const { target, isIntersecting } of all) target.classList.toggle('in', isIntersecting); }); for (const row of document.querySelectorAll('.row')) seen.observe(row);</script>`, '.row{opacity:0;transition:opacity 1s .3s}.row.in{opacity:1}'),
  never: rowsPage(ROWS, 64, (rows) => `<img src="/silence" alt="">${rows}<script>fetch('/silence'); addEventListener('scroll', () => { fetch('/silence'); });</script>`),
  overlaid: rowsPage(ROWS, 64, (rows) => `${messenger(rows + '<div style="height:360px"></div>')}<aside>We use cookies</aside>`, `${MESSENGER}aside{position:fixed;inset:auto 10% 20px;height:300px;background:#fd8;padding:20px}`),
  // In front of a wallpaper that stays where it is.
  papered: rowsPage(ROWS, 64, (rows) => rows, 'body{padding:0 300px;background:repeating-conic-gradient(#123 0 25%,#fed 0 50%) 0 0/74px 74px fixed}'),
  sticky: rowsPage(ROWS, 64, (rows) => `<header>A header that stays</header>${rows}<footer>And a footer</footer>`, 'header,footer{position:sticky;top:0;background:#246;color:#fff;padding:18px}footer{top:auto;bottom:0;background:#642}'),
  messenger: rowsPage(ROWS, 64, messenger, MESSENGER),
  virtual: rowsPage(ROWS, 64, (rows) => messenger(rows) + VIRTUAL, MESSENGER),
  older: rowsPage(ROWS, 64, (rows) => messenger(rows) + OLDER, `${MESSENGER}main{overflow-anchor:none}`),
  // As above, but it goes back for years.
  history: rowsPage(200, 64, (rows) => messenger(rows) + OLDER, `${MESSENGER}main{overflow-anchor:none}`),
  // Gets a little longer whenever somebody goes to its top, and shows its end again.
  log: rowsPage(14, 64, (rows) => `${rows}<script>
let isBusy = false;
addEventListener('scroll', async () => {
  if (scrollY > 50 || isBusy) return;
  isBusy = true;
  await fetch('/slow');
  document.body.insertAdjacentHTML('beforeend', '<div style="height:1px"></div>');
  scrollTo(0, 1e6);
  isBusy = false;
});
scrollTo(0, 1e6);
</script>`),
  // Always shows the newest message first. So it begins at its end, and counts backwards from there.
  backwards: rowsPage(ROWS, 64, (rows) => messenger(`<div>${rows}</div>`), `${MESSENGER}main{display:flex;flex-direction:column-reverse}`),
  endless: rowsPage(ROWS, 64, (rows) => rows + ENDLESS),
  late: rowsPage(ROWS, 64, (rows) => `<img src="/picture.svg" alt="" style="display:block">${rows}`),
  // Many pictures on a slow connection: they come in one after the other, and all of them together take a while.
  gallery: rowsPage(ROWS, 64, (rows) => Array.from({ length: 16 }, (_, k) => `<img loading="lazy" src="/drop-${k}.svg" width="40" height="40" alt="">`).join('') + rows),
  // Only comes when somebody sees it for the second time, and has to wait for it.
  shy: rowsPage(ROWS, 64, (rows) => `${rows}<script>
document.querySelectorAll('.row')[30].insertAdjacentHTML('beforeend', '<img loading="lazy" src="/silence" width="40" height="40" alt="">');
const picture = document.querySelector('img');
let seen = 0;
new IntersectionObserver(([{ isIntersecting }]) => { if (isIntersecting && ++seen === 2) setTimeout(() => { picture.src = '/picture.svg'; }, 700); }).observe(picture);
</script>`),
  // Two of them only come when nobody looks any more, and somebody has to wait for the third one.
  timid: rowsPage(ROWS, 64, (rows) => `${rows}<script>
const pictures = [5, 25, 45].map((k) => { document.querySelectorAll('.row')[k].insertAdjacentHTML('beforeend', '<img loading="lazy" src="/silence" width="40" height="40" alt="">'); return document.querySelectorAll('img')[document.images.length - 1]; });
const looks = new Map(pictures.map((picture) => [picture, 0]));
const eyes = new IntersectionObserver((all) => { for (const { target, isIntersecting } of all) {
  if (isIntersecting) looks.set(target, looks.get(target) + 1);
  const isThird = target === pictures[2];
  if (looks.get(target) === 2 && isIntersecting === isThird) setTimeout(() => { target.src = '/picture.svg'; }, isThird ? 1200 : 0);
} });
for (const picture of pictures) eyes.observe(picture);
</script>`),
  // Its beginning is there at once, and nothing else for a long time.
  begun: rowsPage(ROWS, 64, (rows) => `<img loading="lazy" src="/begun.png" width="40" height="40" alt="">${rows}`),
  // Large photographs: all of them on the first screen, in components, and in components that nobody can look into.
  album: rowsPage(3, 64, (rows) => Array.from({ length: ROWS }, (_, k) => photo(k)).join('') + rows),
  photos: rowsPage(ROWS, 64, (rows) => illustrated(rows, 'open')),
  cards: rowsPage(ROWS, 64, (rows) => illustrated(rows, 'closed')),
  // One picture never comes, and another one is replaced again and again.
  ticker: rowsPage(ROWS, 64, (rows) => `<img loading="lazy" src="/silence" width="40" height="40" alt=""><img id="news" width="40" height="40" alt="">${rows}<script>setInterval(() => { document.querySelector('#news').src = '/picture.svg?' + Date.now(); }, 1000);</script>`),
  banner: rowsPage(ROWS, 64, (rows) => `${rows}<aside>We use cookies</aside>`, 'aside{position:fixed;inset:auto 10% 20px;height:300px;background:#fd8;padding:20px;transition:all 1s}'),
  // The same from somewhere else: it is in a document of its own, and fades in anew whenever it was hidden.
  consent: rowsPage(ROWS, 64, (rows) => `${rows}<div id="consent"></div><script>
document.querySelector('#consent').attachShadow({ mode: 'open' }).innerHTML = '<style>@keyframes in{from{opacity:0}}aside{position:fixed;inset:auto 10% 20px;height:300px;background:#fd8;animation:in 1s}</style><aside>We use cookies</aside>';
</script>`),
  // The same again, but nobody can look into that one.
  closed: rowsPage(ROWS, 64, (rows) => `${rows}<div id="consent"></div><script>
document.querySelector('#consent').attachShadow({ mode: 'closed' }).innerHTML = '<style>aside{position:fixed;inset:auto 10% 20px;height:300px;background:#fd8}</style><aside>We use cookies</aside>';
</script>`, '#consent{position:fixed}'),
  // Insists on being seen, as some advertisements do.
  insists: rowsPage(ROWS, 64, (rows) => `${rows}<aside style="opacity: 1 !important; pointer-events: auto !important;">We use cookies</aside>`, 'aside{position:fixed;inset:auto 10% 20px;height:300px;background:#fd8}'),
  // It lies over everything, although only a part of it can be seen. The rest lets every click through.
  layer: rowsPage(ROWS, 64, (rows) => `${rows}<div class="layer"><aside>We use cookies</aside></div>`, '.layer{position:fixed;inset:0;pointer-events:none}aside{position:absolute;inset:auto 10% 20px;height:300px;background:#fd8;pointer-events:auto}'),
  // Fades something in and out by its own styles whenever somebody scrolls, as many buttons that lead to the top.
  button: rowsPage(ROWS, 64, (rows) => `${rows}<aside>To the top</aside><script>
const button = document.querySelector('aside');
let seen = 0;
const fade = () => { const by = Math.sign((scrollY > 0) - seen) * 0.05; if (by) { button.style.opacity = seen = Math.max(0, Math.min(1, seen + by)); } requestAnimationFrame(fade); };
fade();
</script>`, 'aside{position:fixed;inset:auto 10% 20px;height:300px;background:#fd8;opacity:0}'),
  // An empty corner of the screen, and something that hangs out of it.
  corner: rowsPage(ROWS, 64, (rows) => `${rows}<div class="corner"><aside>We use cookies</aside></div>`, '.corner{position:fixed;left:10%;bottom:20px;width:0;height:0}aside{position:absolute;left:0;bottom:0;width:80vw;height:300px;background:#fd8}'),
  // The page is little longer than the window. Two menus are longer, but nobody has opened them.
  menus: rowsPage(16, 64, (rows) => `${rows}<nav class="faded">${'<p>Menu</p>'.repeat(99)}</nav><nav class="beside">${'<p>Menu</p>'.repeat(99)}</nav>`, 'nav{position:fixed;inset:0;overflow-y:auto;background:#fff}.faded{opacity:0;pointer-events:none}.beside{translate:-100%}'),
  // A short page of a book, with all of its chapters on the left.
  book: rowsPage(10, 64, (rows) => `<nav>${'<p>Chapter</p>'.repeat(99)}</nav>${rows}`, 'body{padding-left:300px}nav{position:fixed;left:0;top:0;bottom:0;width:300px;overflow-y:auto;background:#eee}'),
  // As in a component of its own, whose inside is nobody's business.
  component: `<!doctype html><title>Rows</title><style>body{margin:0}</style><my-app></my-app><script>document.querySelector('my-app').attachShadow({ mode: 'open' }).innerHTML = ${JSON.stringify(rowsPage(ROWS, 64, messenger, MESSENGER.replaceAll('body', '.app')).replace(/^.*?<style>/s, '<style>').replace('<body>', '<div class="app">'))};</script>`,
  // A list of rooms beside the messages, a name in the lower corner, and a field to write in that lies over the end of the messages.
  rooms: rowsPage(ROWS, 64, (rows) => `<div class="left"><nav>${'<p>Room</p>'.repeat(40)}</nav><footer>Mina</footer></div><section><header>Room</header><main>${rows}<div style="height:90px"></div></main><div class="over"><form>Write</form></div></section>`, `body{display:flex;height:100vh}.left{width:220px;display:flex;flex-direction:column}nav{flex:1;overflow:hidden;background:rgb(200,220,240)}footer{height:50px;background:rgb(240,220,200)}
section{flex:1;position:relative;display:flex;flex-direction:column}header{height:60px;background:rgb(1,2,3)}main{flex:1;overflow-y:auto}.over{position:absolute;inset:60px 0 0;pointer-events:none}form{position:absolute;inset:auto 0 0;height:80px;background:rgb(250,200,60)}`),
  // An older app, with a `Map` and a `Set` of its own that can do other things than those of the browser.
  replaced: rowsPage(ROWS, 64, (rows) => `${messenger(rows)}<script>function Map() { this.all = {}; } Map.prototype.put = function (name, value) { this.all[name] = value; }; var Set = { count: 0 };</script>`, MESSENGER),
  // An app that takes its time, although nothing is on its way to it any more.
  tardy: rowsPage(ROWS, 64, (rows) => `${messenger(rows)}<script>const app = [...document.body.children]; document.body.replaceChildren('Loading'); setTimeout(() => document.body.replaceChildren(...app), 700);</script>`, MESSENGER),
  // Asks something in front of the page, and nobody can scroll until there is an answer. What it says can be scrolled, and so can a menu.
  asks: rowsPage(ROWS, 64, (rows) => `<nav>${'<p>Menu</p>'.repeat(99)}</nav>${rows}${QUESTION}`, `html,body{height:100%;overflow:hidden}nav{position:absolute;right:0;width:400px;height:100vh;overflow-y:auto}${ASKING}`),
  // The same, but only when somebody has already read a part of it, and it holds the page in another way.
  interrupts: rowsPage(ROWS, 64, (rows) => `${rows}<script>let all = 0; addEventListener('scroll', () => { if (all++ === 9) { document.body.style.cssText = 'position:fixed;width:100%;top:' + -scrollY + 'px'; document.body.insertAdjacentHTML('beforeend', ${JSON.stringify(QUESTION)}); } });</script>`, ASKING),
  // Shows something else first, and opens up by itself.
  intro: rowsPage(ROWS, 64, (rows) => `${rows}<div class="intro"></div><script>document.body.style.cssText = 'position:fixed;width:100%'; setTimeout(() => { document.body.style.cssText = ''; document.querySelector('.intro').remove(); }, 1800);</script>`, '.intro{position:fixed;inset:0;background:rgb(20,20,20)}'),
  // Has a row of pictures that somebody can push along. Most of them are beside the screen, and are only loaded when they are needed.
  carousel: rowsPage(ROWS, 64, (rows) => rows.replaceAll('<div class="row">', '<div class="push"><img loading="lazy" src="/silence" width="300" height="60"></div><div class="row">'), '.push{height:0;overflow:hidden}.push img{margin-left:110vw}').replaceAll('.row:nth-child(even)', '.row:nth-child(4n)'),
  // For a while, there is nothing to see on it. Somewhere in there, everything is made anew: once, or again and again.
  renews: rowsPage(ROWS, 64, (rows) => rows + renewing('all++ === 9'), EMPTY),
  restless: rowsPage(ROWS, 64, (rows) => rows + renewing('scrollY > 1200 && scrollY < 2300'), EMPTY),
  // One page in another one, as blogs have it, and as documentations used to be.
  framed: '<!doctype html><title>Rows</title><style>body{margin:0;overflow:hidden}iframe{border:0;display:block;width:100%;height:100vh}</style><iframe src="/docs"></iframe>',
  frames: '<!doctype html><title>Rows</title><frameset cols="240,*"><frame src="/list"><frameset rows="80,*"><frame src="/nothing"><frame src="/plain"></frameset></frameset>',
  list: `<!doctype html><title>List</title><style>p{margin:0;height:30px}body{margin:0;background:rgb(200,220,240)}</style>${'<p>Something</p>'.repeat(99)}`,
  // Nobody can look into it, as if it was from another site.
  foreign: '<!doctype html><title>Rows</title><style>body{margin:0;overflow:hidden}iframe{border:0;display:block;width:100%;height:100vh}</style><iframe sandbox src="/plain"></iframe>',
  // Everything on it moves for as long as somebody looks, and somebody can write in a field.
  lively: rowsPage(ROWS, 64, (rows) => `<header><b></b><input value="Write" autofocus><svg width="60" height="60"><circle cx="10" cy="30" r="8"><animate attributeName="cx" values="10;50;10" dur="3.1s" repeatCount="indefinite"/></circle></svg><video autoplay muted loop width="60" height="60" src="${VIDEO}"></video></header>${rows}`, 'header{display:flex;gap:20px;height:80px;align-items:center}@keyframes turn{to{rotate:360deg}}b{width:50px;height:50px;background:#c33;animation:turn 3.7s linear infinite}'),
  // Throws dice all the time.
  dice: rowsPage(ROWS, 64, (rows) => `<output></output>${rows}<script>const show = () => { document.querySelector('output').textContent = Math.random().toFixed(12); }; show(); setInterval(show, 30);</script>`, 'output{display:block;height:64px;font:24px/64px monospace}'),
  // Every other row has another colour, so there have to be two new things above them.
  noticed: rowsPage(ROWS, 64, (rows) => `<p>We are closed on Monday</p><i hidden></i>${rows}`, 'p{margin:0;padding:9.3px 20px;background:#fe8}'),
  // Its header gets lower as soon as somebody scrolls, and higher again at the top. That is not an animation that a browser knows about.
  returns: rowsPage(ROWS, 64, (rows) => `<header></header>${rows}<script>
let high = 120;
const step = () => { const goal = scrollY > 0 ? 40 : 120; high += Math.sign(goal - high) * 2; document.querySelector('header').style.height = high + 'px'; requestAnimationFrame(step); };
step();
</script>`, 'header{position:fixed;inset:0 0 auto;background:rgb(20,40,100)}body{padding-top:120px}'),
  short: rowsPage(3),
  gate: rowsPage(3),
  // Opens something that waits for somebody.
  locked: rowsPage(3),
  prints: rowsPage(ROWS, 64, (rows) => `${rows}<script>onload = () => print()</script>`),
  // Goes on to another one after a moment, or comes again and again.
  leaves: rowsPage(ROWS, 64, (rows) => `${rows}<script>alert('For members\\nonly \\x1b[31m'); if (!confirm('Really?')) setTimeout(() => location.replace('/short'), 700);</script>`),
  circle: rowsPage(ROWS, 64, (rows) => `${rows}<script>setTimeout(() => location.reload(), 600);</script>`),
  // Without this, a phone shows it as small as a computer would.
  wide: rowsPage(ROWS).replace(/<meta name="viewport"[^>]*>/, ''),
};

/** Serves them, each at an address of its own. */
export async function servePages(): Promise<{ address: (name: string) => string; stop: () => void }> {
  /** When the last of the pictures that come one after the other gets there. */
  let last = 0;
  let file: Uint8Array | null = null;
  const server = createServer((request, answer) => {
    const [name] = request.url!.slice(1).split('?');
    const show = (time: number): unknown => setTimeout(() => answer.setHeader('content-type', 'image/svg+xml').end('<svg xmlns="http://www.w3.org/2000/svg" width="500" height="700"><rect width="500" height="700" fill="#b8e"/></svg>'), time);
    if (name === 'silence') return;
    // Only somebody who is signed in gets to see it.
    if (name === 'members' && request.headers.cookie !== 'session=a=b') return answer.writeHead(403).end('Sign in');
    // Turns everybody away, in a frame.
    if (name === 'refused') return answer.writeHead(403, { 'content-type': 'text/html' }).end(PAGES.foreign);
    // Looks at everybody first, and shows the page after that.
    if (name === 'gate' && !request.headers.cookie) return answer.writeHead(403, { 'content-type': 'text/html' }).end('One moment<script>document.cookie = "seen=yes"; location.reload();</script>');
    if (name === 'locked' && request.headers.authorization !== `Basic ${btoa('dog:bone')}`) return answer.writeHead(401, { 'content-type': 'text/html', 'www-authenticate': 'Basic realm="Rows"' }).end(PAGES.locked);
    if (name === 'file') return answer.writeHead(200, { 'content-type': 'application/octet-stream' }).end('Something');
    if (name === 'photo.png') return answer.setHeader('content-type', 'image/png').end((file ??= photograph()));
    if (name === 'begun.png') {
      answer.setHeader('content-type', 'image/png').write((file ??= photograph()).subarray(0, 1000));
      return setTimeout(() => answer.end(file!.subarray(1000)), 16_000);
    }
    if (name === 'slow') setTimeout(() => answer.end('There'), 500);
    else if (name === 'picture.svg') show(700);
    else if (name.startsWith('drop-')) show((last = Math.max(last, Date.now()) + 800) - Date.now());
    else answer.setHeader('content-type', 'text/html').writeHead(PAGES[name] ? 200 : 404).end(PAGES[name]);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const stop = (): void => {
    server.closeAllConnections();
    server.close();
  };
  return { address: (name) => `http://127.0.0.1:${port}/${name}`, stop };
}
