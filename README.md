<a href="https://cynkai.github.io/dachshot/"><img src="docs/en/hero.svg" alt="One command takes six screenshots of a chat. A dachshund grows with every one of them, until it holds the whole chat as one long picture. An ordinary full-page screenshot of the same page ends after one screen." width="900"></a>

# Dachshot

**One long picture of anything that scrolls.** A web page, even if only the chat inside of it scrolls. An Android app. A window on your computer. Or a pile of overlapping screenshots, in any order.

**And what has changed on it.** [`dachshot diff`](#what-has-changed-on-a-page) compares two of these pictures, and shows only what is really different.

**[Open it in your browser](https://cynkai.github.io/dachshot/)** · [Terminal](#in-your-terminal) · [Diff](#what-has-changed-on-a-page) · [AI agents](#for-your-ai-agent) · [Code](#in-your-code) · [한국어](README.ko.md)

It is free, has no dependencies, and never uploads anything.

## In your terminal

```sh
npm install -g --allow-remote=all https://github.com/cynkai/dachshot/releases/latest/download/dachshot.tgz
```

```sh
dachshot https://cynkai.github.io/dachshot/demo/   # the page in the picture above
dachshot localhost:3000 --phone --dark             # your own page, on a phone, at night
dachshot android                                   # an Android app, down to its end
dachshot ~/Desktop/shots -o chat.pdf               # overlapping screenshots, in any order
```

Web pages are opened in the Chrome, Edge or Brave that you have, without a window. `dachshot android` scrolls through the app that is open on a phone or an emulator, and needs `adb`. `dachshot --help` shows the rest: JPEG, sheets of A4, cookies, leaving out a banner, and more.

<sub>You need Node 22 or newer. npm 12 only installs from an address if you allow it. npm 11 may warn that it does not know `--allow-remote`, and installs it all the same.</sub>

## What has changed on a page

<a href="docs/en/changes.png"><img src="docs/en/changes.png" alt="The same two pages of a shop for dogs, compared in two ways. Pixel by pixel, everything is red, because one new line at the top has moved the rest. Dachshot marks four places: the new line, a collar that is gone, another price, and a new row in a table." width="900"></a>

```sh
dachshot diff https://cynkai.github.io/dachshot/demo/before/ https://cynkai.github.io/dachshot/demo/after/
```

These are the pages in the picture. With your own, it goes like this:

```sh
dachshot localhost:3000 -o before.png      # before you change anything
dachshot diff before.png localhost:3000    # and afterwards. It is opened in the same window
```

One more line at the top moves everything below it, so pixel by pixel, all of that is different. Dachshot first finds out where everything has gone. What is left is new, gone, different, or somewhere else than the things around it. It looks at the whole page, down to its end. If it finds anything, it takes the page once more a moment later, and leaves out what changes by itself, such as a clock.

It never says that two pages are the same if they are not: what nobody could see, such as a letter that is drawn a quarter of a pixel further, is counted all the same. In a script, `--strict` fails if anything has changed, and `--json` tells you where.

## What an ordinary full-page screenshot misses

On many pages, it is not the page that scrolls, but something inside of it. Others only draw what you can see, or load more when you come to the end. These are pages with sixty numbered rows, and how many of them are in the picture:

| | Playwright, `fullPage: true` | Dachshot |
|---|---|---|
| A plain page | 60 | 60 |
| A chat that scrolls inside of the page | 11 | **60** |
| A chat that loads older messages when you go up | 11 | **60** |
| A page inside of a frame, as some blogs have it | 12 | **60** |
| A page that a question about cookies does not let you scroll | 13 | **60** |
| A long list that only draws what you can see | 11 | **60** |
| A feed that loads more at its end | 20 | **60** |
| Rows that fade in when you reach them | 13 | **60** |
| Large pictures that load when you come near, like `<Image>` of Next.js. One in each row | 16 | **60** |

Dachshot scrolls as you would, and waits for what is still loading. Headers, menus and banners that stay on the screen are in the picture once, and so is a menu beside an app. Count for yourself: [`node bench/whole.ts`](bench/whole.ts)

## For your AI agent

An agent that builds a page often looks at the first screen of it only. A long picture alone does not help: before the model gets to see it, it is made smaller, and nobody can read it any more. For Claude, that begins at 2,576 pixels. So Dachshot can cut the picture into pieces that are just short enough, always between two lines of text.

```sh
npx skills add cynkai/dachshot
```

This gives [the skill](skills/dachshot/SKILL.md) to Claude Code, Codex, Cursor, Gemini CLI, GitHub Copilot and others. Now say: *Look at the whole page.* Your agent is also told whether anything is missing, and where.

Or say: *See what your change has done to the page.* Then it photographs the page before and after, and gets a list of what is different and a picture of just these places. So it also notices what it did not mean to change.

## In your code

```js
import { capturePage, compare, stitch } from 'dachshot';

// The page that is open in Playwright or Puppeteer, as it is now
const long = await capturePage(page);
await writeFile('page.png', await long.png());

// What is different since the last time, and where
const { changes } = await compare('last-time.png', long);
console.log(changes); // [{ kind: 'added', before: null, after: { x: 0, y: 0, width: 1280, height: 44 } }]

// Screenshots from anywhere
const chat = await stitch(['2.png', '3.png', '1.png']);
console.log(chat.isCertain, chat.joins);
```

[Everything that is there](npm/index.d.ts), with its types. `capture()` takes a long picture of anything that can take a screenshot and scroll.

## In your browser

**[cynkai.github.io/dachshot](https://cynkai.github.io/dachshot/)** works on your phone, too, and there is nothing to install. Add your screenshots, or a recording of the screen. On a computer, press *Capture a window* and scroll through any app, which neither Windows nor macOS can do by itself. Then cut away what nobody needs to see, hide everybody in a chat at once, and save it as PNG, JPEG or PDF.

| Cut | Hide | A gap stays a gap | Save |
|---|---|---|---|
| <img src="docs/en/cut.png" alt="Two dashed lines across a chat with scissors. The part between them is selected, and can be removed or kept." width="200"> | <img src="docs/en/hide.png" alt="All names and profile pictures in a chat are covered by a mosaic. A message says: 3 people hidden in 24 places." width="200"> | <img src="docs/en/gap.png" alt="A jagged line marks the spot where a part of the chat is missing" width="200"> | <img src="docs/en/save.png" alt="Choosing between PNG, JPEG and PDF. A note says that one join has not been checked yet." width="200"> |

[All that it does, and what it needs](docs/en/web.md). It speaks nine languages.

## It tells you when it is not sure

A wrong join that looks right is worse than none. So a join is only called certain if nothing else fits as well, and you are asked to look at the others. On test screens that played no part in the development, screenshots overlapped in 1,548 places. Dachshot joined 1,525 of them to within a pixel or two. Of the others, it called **not one** certain.

[How that was measured](docs/en/reliability.md) · [How it works](docs/en/how-it-works.md)

## What it cannot do

- Sign in for you. Hand over a page that is open already, or a cookie.
- Get past a check for robots. Some sites turn away every browser without a window, and then you are told so. Open the page yourself, and capture its window [in your browser](https://cynkai.github.io/dachshot/).
- Scroll two parts of a page at once. It takes the largest one, or the one that you name with `--scroller`.
- Scroll through an app on an iPhone from your terminal. Take screenshots or record the screen there, and join them in your browser.
- Tell a pixel from a rounding. Below something new that is 43.4 pixels high, some things are 43 pixels further down, and some 44. So nobody can tell whether one of them was also moved by a single pixel, and a diff does not show it.
- Promise that it works on your device. It is tested on Linux and macOS, in Chromium, Firefox and WebKit, and on an emulator with Android 15, but not on many real phones yet, nor on Windows. If something goes wrong, [please say so](https://github.com/cynkai/dachshot/issues/new/choose).

## Contributing

Bug reports, translations and code are welcome, in English or Korean. [CONTRIBUTING.md](CONTRIBUTING.md) says how to start.

If Dachshot has saved you some scrolling, a star helps others to find it.

[MIT](LICENSE)
