import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { launch } from '../../bench/browser.ts';
import type { Pixels } from '../../src/core/types.ts';
import { type Comparison, compare } from '../../src/node/index.ts';
import { colorAt, photo } from '../compare/page.ts';
import { blank, fill } from '../pictures.ts';
import { pngOf } from '../png.ts';

/** What somebody could do to a page: a name for it, and either styles that are added, or a piece of the page and what comes in its place. */
type Edit = [name: string, styles: string] | [name: string, from: string, to: string];

interface Site {
  html: string;
  /** Goes in front of everything else in this element. It is not a whole number of pixels high. */
  notice: [before: string, notice: string];
  edits: Edit[];
}

/** The page after one of these edits. */
function edited(html: string, [name, from, to]: Edit): string {
  if (to === undefined) return html.replace('</style>', `${from}</style>`);
  if (!html.includes(from)) throw new Error(`${name}: there is no ${from}`);
  return html.replace(from, () => to);
}

/** The page with a notice above everything else. */
const noticed = ({ html, notice: [place, notice] }: Site): string => html.replace(place, place === '<main>' ? place + notice : notice + place);

/** A picture with fine detail. With `shift`, all of it is so many pixels further to the right, and `more` changes a few pixels in it. */
function picture(shift = 0, more = (_image: Pixels): void => {}): Pixels {
  const image = blank(420, 180);
  photo(7, 180, { x: shift, width: 420 }).draw(image, 0);
  more(image);
  return image;
}

/** What the pages show, by its name. */
const PICTURES: Record<string, Pixels> = {
  'picture.png': picture(),
  'further.png': picture(1),
  'dot.png': picture(0, (image) => fill(image, 200, 90, 4, 4, [255, 255, 255])),
  'faint.png': picture(0, (image) => {
    const [r, g, b] = colorAt(image, 201, 91);
    fill(image, 200, 90, 3, 3, [r, g + 25, b]);
  }),
};

/** A light page with a card, a drawing, a table and a form. */
export const SHOP: Site = {
  notice: ['<header>', '<div style="padding:9.3px 40px;background:#fef3c7">We are closed on Monday, and open again on Tuesday</div>'],
  html: `<!doctype html><html lang="en"><meta charset="utf-8"><title>Shop</title><style>
body{margin:0;font:16px/1.55 Helvetica,Arial,sans-serif;color:#333;background:#fff}
header{padding:14px 40px;border-bottom:1px solid #e5e5e5;display:flex;gap:20px;align-items:center}header b{font-size:20px}
a{color:#0066cc}main{padding:30px 40px;max-width:900px}
.card{border:1px solid #ddd;border-radius:8px;padding:18px;margin:16px 0;background:#fff}
.photo{width:240px;height:135px;display:block}
button{font:600 15px Helvetica,Arial,sans-serif;background:#2563eb;color:#fff;border:0;border-radius:6px;padding:10px 16px}
input[type=text]{font:16px Helvetica,Arial,sans-serif;padding:8px;border:1px solid #bbb;border-radius:4px;width:220px}
table{border-collapse:collapse;width:100%}td{padding:8px;border-bottom:1px solid #eee}tr:nth-child(even) td{background:#fafafa}
.badge{display:inline-block;background:#dcfce7;color:#166534;border-radius:99px;padding:2px 10px;font-size:13px}
.box{position:relative;height:60px}.pin{position:absolute;left:300px;top:10px;width:24px;height:24px;background:#f59e0b;border-radius:50%}
footer{background:#111827;color:#9ca3af;padding:24px 40px;margin-top:30px}</style>
<header><b>Company</b><a href="#">Products</a><a href="#">Prices</a><a href="#">Help</a></header><main><h1>A heading for this page</h1>
<p class="lead">Some words that say what this is about, and <a href="#">a link in them</a>, so that the line is long enough to go on in the next one, as most of them do.</p>
<div class="card one"><h3>First card</h3><p>Words in a card. There are a few of them.</p><button>Buy now</button> <span class="badge">In stock</span></div>
<div class="card two"><svg class="photo" viewBox="0 0 240 135"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7dd3fc"/><stop offset="1" stop-color="#1e3a8a"/></linearGradient></defs>
<rect width="240" height="135" fill="url(#g)"/><circle cx="180" cy="40" r="18" fill="#fde68a"/><path d="M0 135L70 60L120 110L160 80L240 135Z" fill="#14532d"/></svg></div>
<ul><li>One thing</li><li>Another thing</li><li>A third thing</li></ul>
<table><tr><td>Name</td><td>Price</td></tr><tr><td>Small</td><td>$10</td></tr><tr><td>Large</td><td>$20</td></tr><tr><td>Huge</td><td>$30</td></tr></table>
<p><input type="text" placeholder="Your name"> <label><input type="checkbox"> Remember me</label></p>
<div class="box"><div class="pin"></div></div>
<svg class="chart" width="400" height="120"><polyline points="0,100 50,80 100,90 150,40 200,60 250,30 300,50 350,20 400,35" fill="none" stroke="#2563eb" stroke-width="2"/></svg>
<p class="last">The last words of this page. Nothing comes after them.</p></main><footer>Company, somewhere</footer>`,
  edits: [
    ['a small shadow', '.one{box-shadow:0 1px 3px rgba(0,0,0,.12)}'],
    ['a soft shadow', '.one{box-shadow:0 4px 12px rgba(0,0,0,.08)}'],
    ['a wide shadow', '.one{box-shadow:0 10px 40px rgba(0,0,0,.1)}'],
    ['a faint shadow', '.one{box-shadow:0 2px 8px rgba(0,0,0,.04)}'],
    ['a ring', '.one{box-shadow:0 0 0 3px rgba(37,99,235,.2)}'],
    ['a shadow below letters', 'h1{text-shadow:1px 1px 2px rgba(0,0,0,.3)}'],
    ['a shadow below the header', 'header{box-shadow:0 2px 6px rgba(0,0,0,.08)}'],
    ['corners of 12 pixels', '.one{border-radius:12px}'],
    ['no round corners', '.one{border-radius:0}'],
    ['a round button', 'button{border-radius:99px}'],
    ['a darker border', '.one{border-color:#ccc}'],
    ['a blue border', '.one{border-color:#93c5fd}'],
    ['no border', '.one{border-color:#fff}'],
    ['a border of 2 pixels', '.one{border-width:2px}'],
    ['a card that lets a little through', '.one{opacity:.9}'],
    ['paler text', '.lead{opacity:.8}'],
    ['letters further apart', '.lead{letter-spacing:.2px}'],
    ['lines further apart', '.lead{line-height:1.7}'],
    ['bold text', '.lead{font-weight:700}'],
    ['smaller text', '.lead{font-size:15px}'],
    ['larger text', '.lead{font-size:17px}'],
    ['a larger heading', 'h1{font-size:33px}'],
    ['lighter text', '.lead{color:#444}'],
    ['text that is a little lighter', '.lead{color:#383838}'],
    ['links in another blue', 'a{color:#0077cc}'],
    ['links without a line', 'a{text-decoration:none}'],
    ['another font', '.lead{font-family:Georgia,serif}'],
    ['italic text', '.lead{font-style:italic}'],
    ['a card in light grey', '.one{background:#fafafa}'],
    ['a card in very light grey', '.one{background:#fcfcfc}'],
    ['a card with a gradient', '.one{background:linear-gradient(#fff,#f0f6ff)}'],
    ['a button in another blue', 'button{background:#1d4ed8}'],
    ['a button with a gradient', 'button{background:linear-gradient(#2563eb,#1e40af)}'],
    ['a darker picture', '.photo{filter:brightness(.95)}'],
    ['a grey picture', '.photo{filter:grayscale(1)}'],
    ['a blurred picture', '.photo{filter:blur(1px)}'],
    ['a larger picture', '.photo{width:244px}'],
    ['the sun further to the left', 'cx="180"', 'cx="176"'],
    ['a higher hill', 'L70 60', 'L74 56'],
    ['another sky', '#7dd3fc', '#a5e3ff'],
    ['2 pixels more above', '.one{margin-top:18px}'],
    ['8 pixels more above', '.one{margin-top:24px}'],
    ['a pixel more inside', '.one{padding:19px}'],
    ['a higher button', 'button{padding:11px 16px}'],
    ['text further to the right', '.lead{padding-left:8px}'],
    ['a heading in the middle', 'h1{text-align:center}'],
    ['a button in capitals', 'button{text-transform:uppercase}'],
    ['a field that is written in', 'input[type=text]{outline:2px solid #3b82f6}'],
    ['a letter more in a field', 'Your name', 'Your names'],
    ['a tick', 'type="checkbox"', 'type="checkbox" checked'],
    ['a button that cannot be pressed', '<button>', '<button disabled style="opacity:.6">'],
    ['squares in a list', 'ul{list-style:square}'],
    ['rows in another grey', 'tr:nth-child(even) td{background:#f5f5f5}'],
    ['darker lines in a table', 'td{border-bottom-color:#ddd}'],
    ['lines in a table that are a little darker', 'td{border-bottom-color:#e6e6e6}'],
    ['another footer', 'footer{background:#0f172a}'],
    ['lighter text in the footer', 'footer{color:#a3aab6}'],
    ['a dot a pixel further', '.pin{left:301px}'],
    ['a dot 3 pixels further', '.pin{left:303px}'],
    ['a dot 3 pixels further down', '.pin{top:13px}'],
    ['a larger dot', '.pin{width:26px;height:26px}'],
    ['a dot in another orange', '.pin{background:#f97316}'],
    ['another point in a chart', '150,40', '150,46'],
    ['a point in a chart 2 pixels lower', '150,40', '150,42'],
    ['a thicker line in a chart', 'stroke-width="2"', 'stroke-width="3"'],
    ['no full stop', 'after them.', 'after them'],
    ['a semicolon', 'Company, somewhere', 'Company; somewhere'],
    ['another letter', 'In stock', 'ln stock'],
    ['another price', '$20', '$26'],
    ['another price that looks nearly the same', '$20', '$28'],
    ['a word less', 'a few of them', 'few of them'],
    ['a yellow badge', '.badge{background:#fef9c3}'],
    ['a badge that is a little darker', '.badge{background:#d8f8e3}'],
    ['a paler line below the header', 'header{border-bottom-color:#eee}'],
    ['a card less', '<div class="card two">', '<div class="card two" hidden>'],
    ['another order in a list', '<li>One thing</li><li>Another thing</li>', '<li>Another thing</li><li>One thing</li>'],
  ],
};

/** A dark page with a menu, switches, code, and a picture with fine detail. */
export const SETTINGS: Site = {
  notice: ['<main>', '<p style="margin:0 0 .63rem">Everybody has to sign in again on Monday</p>'],
  html: `<!doctype html><html lang="en"><meta charset="utf-8"><title>Settings</title><style>
:root{font-size:15px}body{margin:0;font:1rem/1.7 Verdana,Geneva,sans-serif;color:#d7dbe2;background:#14171c;display:grid;grid-template-columns:13.5rem 1fr}
nav{border-right:1px solid #272c35;padding:1.3rem 0;background:#181c22}nav a{display:block;color:#9aa3b2;text-decoration:none;padding:.35rem 1.3rem;font-size:.87rem}nav a.on{color:#fff;background:#232936;border-left:3px solid #f0883e}
main{padding:1.4rem 2.1rem;max-width:46rem}h1{font:600 1.75rem/1.2 Georgia,serif;margin:.2em 0 .5em}h2{font-size:1.05rem;margin:1.6em 0 .5em}
.crumbs{font-size:.78rem;color:#8b93a1}.who{display:flex;align-items:center}.who i{width:34px;height:34px;border-radius:50%;margin-left:-9px;border:2px solid #14171c;font:600 13px/34px Verdana,sans-serif;text-align:center;color:#fff}.who i:first-child{margin-left:0}
.a{background:#3b82f6}.b{background:#a855f7}.c{background:#14b8a6}.d{background:#64748b}.who span{margin-left:12px;font-size:.85rem}
.switch{display:inline-block;width:38px;height:22px;border-radius:11px;background:#3a4150;position:relative;vertical-align:middle}.switch::after{content:"";position:absolute;left:3px;top:3px;width:16px;height:16px;border-radius:50%;background:#cfd6e1}.switch.on{background:#2ea043}.switch.on::after{left:19px}
.bar{height:7px;border-radius:4px;background:#2a303b;overflow:hidden;margin:.7rem 0}.bar i{display:block;height:7px;width:62%;background:linear-gradient(90deg,#f0883e,#f7c948)}
pre{background:#0d1015;border:1px solid #272c35;border-radius:7px;padding:.8rem 1rem;font:12.5px/1.65 Menlo,Consolas,monospace;overflow:hidden}pre b{color:#7ee787;font-weight:400}pre u{color:#79c0ff;text-decoration:none}pre s{color:#8b949e;text-decoration:none}
blockquote{margin:1rem 0;padding:.2rem 1rem;border-left:4px solid #f0883e;color:#aab2bf;font-style:italic}
.tags span{display:inline-block;border:1px solid #3a4150;border-radius:5px;padding:.05rem .55rem;margin:0 .35rem .35rem 0;font-size:.8rem}
.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}.tile{background:#1b2027;border-radius:9px;padding:.9rem;font-size:.85rem}.tile em{display:block;font:600 1.45rem Georgia,serif;color:#fff}
ol{padding-left:1.7rem}hr{border:0;border-top:1px solid #272c35;margin:1.5rem 0}.pages a{display:inline-block;min-width:1.7rem;text-align:center;border-radius:5px;color:#9aa3b2;text-decoration:none;font-size:.87rem}.pages a.on{background:#f0883e;color:#14171c}
textarea{background:#0d1015;color:#d7dbe2;border:1px solid #3a4150;border-radius:5px;font:.87rem Verdana,sans-serif;padding:.35rem;width:22rem;height:3.6rem;display:block;margin-top:.7rem}
img{display:block;border-radius:7px;margin:.8rem 0}.stars{color:#f7c948;letter-spacing:2px}</style>
<nav><a href="#">Overview</a><a href="#" class="on">Settings</a><a href="#">Members</a><a href="#">Invoices <small>(9)</small></a><a href="#">Sign out</a></nav><main><div class="crumbs">Home / Team / Settings</div><h1>Settings of the team</h1>
<div class="who"><i class="a">MK</i><i class="b">JL</i><i class="c">AR</i><i class="d">+4</i><span>Seven people can change this page</span></div>
<h2>Notifications</h2><p><span class="switch on"></span> Tell me when somebody signs in from a new place</p><p><span class="switch"></span> Send a summary every Monday</p>
<h2>Storage</h2><div class="bar"><i></i></div><p class="used">1,204 of 2,000 files are used - that is 62 percent...</p>
<div class="grid"><div class="tile"><em>38</em>Open tasks</div><div class="tile"><em>4.7</em><span class="stars">★★★★☆</span></div><div class="tile"><em>€12.50</em>Per seat</div></div>
<h2>Access</h2><pre><s># who may read this</s>
<b>const</b> team = <u>"north"</u>;
<b>if</b> (user.role === <u>"admin"</u>) allow(team, 10);
<b>return</b> false;</pre>
<blockquote>Whoever has the key can open the door, so keep it where only you can find it.</blockquote>
<div class="tags"><span>billing</span><span>private</span><span>north</span><span>since 2019</span></div>
<ol><li>Open the page of the member</li><li>Choose what they may do</li><li>Save it with the button below</li></ol><hr>
<img src="picture.png" alt="" decoding="sync"><textarea>A note for the team</textarea>
<p class="pages"><a>1</a><a class="on">2</a><a>3</a><a>4</a> <svg width="14" height="14" viewBox="0 0 14 14"><path d="M4 2l5 5-5 5" stroke="#9aa3b2" stroke-width="1.5" fill="none"/></svg></p><p>Changed by Jürgen on 3 May. Ask “Mina” if anything is unclear.</p></main>`,
  edits: [
    ['a switch', '<span class="switch"></span>', '<span class="switch on"></span>'],
    ['a switch in another green', '.switch.on{background:#238636}'],
    ['a white knob', '.switch::after{background:#fff}'],
    ['2 percent more', '.bar i{width:64%}'],
    ['a bar in other colours', '.bar i{background:linear-gradient(90deg,#f0883e,#f9d667)}'],
    ['a bar in one colour', '.bar i{background:#f0883e}'],
    ['a bar that is a pixel higher', '.bar,.bar i{height:8px}'],
    ['two digits the other way round', '1,204', '1,024'],
    ['another digit', '62 percent', '63 percent'],
    ['a longer dash', ' - ', ' – '],
    ['other dots', 'percent...', 'percent…'],
    ['another price', '€12.50', '€12.60'],
    ['another currency', '€12.50', '$12.50'],
    ['a star more', '★★★★☆', '★★★★★'],
    ['a star less', '★★★★☆', '★★★☆☆'],
    ['one more to pay', '(9)', '(10)'],
    ['one less to pay', '(9)', '(8)'],
    ['another name', '>JL<', '>JI<'],
    ['one more', '+4', '+5'],
    ['people in another order', '<i class="a">MK</i><i class="b">JL</i>', '<i class="b">JL</i><i class="a">MK</i>'],
    ['somebody in front of the others', '.who i:first-child{position:relative;z-index:1}'],
    ['people further apart', '.who i{margin-left:-8px}'],
    ['rings around people', '.who i{border-color:#1b2027}'],
    ['another page', '<a href="#" class="on">Settings</a><a href="#">Members</a>', '<a href="#">Settings</a><a href="#" class="on">Members</a>'],
    ['another line in the menu', 'nav a.on{border-left-color:#f7a35c}'],
    ['a thicker line in the menu', 'nav a.on{border-left-width:4px;padding-left:calc(1.3rem - 1px)}'],
    ['another line beside the menu', 'nav{border-right-color:#2f3540}'],
    ['another ground below the menu', 'nav{background:#191d23}'],
    ['lighter words in the menu', 'nav a{color:#a3acba}'],
    ['another sign between names', 'Home / Team', 'Home › Team'],
    ['lighter names', '.crumbs{color:#969eac}'],
    ['a heading in another font', 'h1{font-family:monospace}'],
    ['a heading that is a pixel larger', 'h1{font-size:calc(1.75rem + 1px)}'],
    ['a darker heading', 'h1{color:#c6cad0}'],
    ['words further apart', '.used{word-spacing:1px}'],
    ['a quotation in another colour', 'blockquote{color:#b2b9c5}'],
    ['a quotation with another line', 'blockquote{border-left-color:#e07a30}'],
    ['a quotation with a thicker line', 'blockquote{border-left-width:5px}'],
    ['a quotation that is upright', 'blockquote{font-style:normal}'],
    ['another number in the code', 'team, 10', 'team, 16'],
    ['other quotation marks in the code', '"north"</u>;', "'north'</u>;"],
    ['an equals sign less', '===', '=='],
    ['a space more', '<b>return</b>', ' <b>return</b>'],
    ['code in another colour', 'pre u{color:#a5d6ff}'],
    ['a comment in another colour', 'pre s{color:#959ea8}'],
    ['code on another ground', 'pre{background:#0f1218}'],
    ['larger code', 'pre{font-size:13px}'],
    ['labels in another order', '<span>billing</span><span>private</span>', '<span>private</span><span>billing</span>'],
    ['rounder labels', '.tags span{border-radius:7px}'],
    ['labels with another border', '.tags span{border-color:#444c5c}'],
    ['labels with a dashed border', '.tags span{border-style:dashed}'],
    ['another year', '2019', '2016'],
    ['a label less', '<span>private</span>', ''],
    ['tiles that are a pixel further apart', '.grid{gap:13px}'],
    ['tiles on another ground', '.tile{background:#1c2128}'],
    ['tiles with a border', '.tile{box-shadow:inset 0 0 0 1px #222832}'],
    ['tiles with a line on one side', '.tile{border-left:1px solid #1f252d}'],
    ['a tile that is turned a little', '.tile:first-child{transform:rotate(1deg)}'],
    ['a tile that is a little larger', '.tile:first-child{transform:scale(1.02)}'],
    ['tiles that let a little through', '.tile{opacity:.97}'],
    ['a list that begins with 2', '<ol>', '<ol start="2">'],
    ['a list with letters', 'ol{list-style:lower-alpha}'],
    ['a line in another colour', 'hr{border-top-color:#2d333d}'],
    ['no line', 'hr{border-top-color:transparent}'],
    ['a dotted line', 'hr{border-top-style:dotted}'],
    ['a picture of which everything is a pixel further', 'picture.png', 'further.png'],
    ['a white dot in a picture', 'picture.png', 'dot.png'],
    ['a dot in a picture that nearly disappears', 'picture.png', 'faint.png'],
    ['a lighter picture', 'img{filter:brightness(1.04)}'],
    ['a picture in other colours', 'img{filter:hue-rotate(6deg)}'],
    ['a wider picture', 'img{width:424px;height:180px}'],
    ['a rounder picture', 'img{border-radius:10px}'],
    ['a picture the other way round', 'img{transform:scaleX(-1)}'],
    ['no picture', 'img{visibility:hidden}'],
    ['a letter more in a field', 'A note for the team<', 'A note for the teams<'],
    ['a field with another border', 'textarea{border-color:#434b5b}'],
    ['page 3', '<a class="on">2</a><a>3</a>', '<a>2</a><a class="on">3</a>'],
    ['an arrow the other way round', 'M4 2l5 5-5 5', 'M9 2l-5 5 5 5'],
    ['a thicker arrow', 'stroke-width="1.5"', 'stroke-width="2"'],
    ['an arrow in another colour', 'stroke="#9aa3b2"', 'stroke="#f0883e"'],
    ['no dots above a letter', 'Jürgen', 'Jurgen'],
    ['straight quotation marks', '“Mina”', '"Mina"'],
    ['another day', '3 May', '8 May'],
    ['a bold word', 'anything', '<b>anything</b>'],
    ['a word with a line below it', 'anything', '<u>anything</u>'],
    ['a word that is struck out', 'anything', '<s>anything</s>'],
    ['a capital letter', 'unclear', 'Unclear'],
    ['lighter text', 'body{color:#dde1e7}'],
    ['another ground', 'body{background:#15181d}'],
  ],
};

/** Such a page gets one small change after the other, and a notice above everything else. Nothing may be missed. */
export function testEdits(site: Site): void {
  let browser: Browser;
  let page: Page;
  let before: Buffer;
  /** With the notice only. */
  let alone: Comparison;
  const urls = new Map<string, string>();
  beforeAll(async () => {
    for (const [name, picture] of Object.entries(PICTURES)) urls.set(name, `data:image/png;base64,${(await pngOf(picture)).toString('base64')}`);
    browser = await launch();
    page = await browser.newPage({ viewport: { width: 1000, height: 1400 } });
    before = await shot(site.html);
    alone = await changesOf(noticed(site));
  });
  afterAll(() => browser.close());

  const shot = async (html: string): Promise<Buffer> => {
    await page.setContent(html.replace(/\w+\.png/, (name) => urls.get(name)!));
    return page.screenshot();
  };
  const changesOf = async (html: string): Promise<Comparison> => compare(before, await shot(html));

  it('has nothing new if nobody has changed anything', async () => {
    expect(await changesOf(site.html)).toMatchObject({ changes: [], slight: 0 });
  });

  it('has only a notice that is new', () => {
    expect(alone.changes).toMatchObject([{ kind: 'added' }]);
  });

  it.each(site.edits.map((edit) => ({ name: edit[0], edit })))('shows below a notice: $name', async ({ edit }) => {
    const found = await changesOf(edited(noticed(site), edit));
    // If everything in a picture is a pixel further, it looks as if the picture was drawn a fraction of a pixel further.
    const what = edit[0] === 'a picture of which everything is a pixel further' ? 'slight' : 'changes';
    // What is new right below the notice is one change together with it.
    expect(found[what]).not.toEqual(alone[what]);
  });
}
