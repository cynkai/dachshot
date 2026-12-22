<a href="https://cynkai.github.io/dachshot/"><img src="docs/en/hero.png" alt="Five overlapping screenshots of a chat become one long picture, held by a very long dachshund" width="900"></a>

# Dachshot

Many screenshots in. One long image out.

**[Open Dachshot](https://cynkai.github.io/dachshot/)** · [한국어](README.ko.md)

Take screenshots while you scroll, add them all at once, and save one long picture of the whole chat, article or list. Dachshot is a web page, so there is nothing to install. It is free, without ads, accounts or watermarks, and your screenshots never leave your device.

## What it does

- **Finds the order and the overlap by itself.** Add the screenshots in any order. Status bars, input fields and floating buttons are recognised and appear only once. So are bars of frosted glass, and keyboards and address bars that show up on some screenshots only.
- **Tells you when something is missing.** Where two screenshots do not overlap, you see a gap, and the saved picture shows it too. Where Dachshot is not sure, it asks you to look.
- **Cuts away what nobody needs to see.** Tap twice and take out what is in between, or keep only that. Pull in the sides if you like. Where something is missing in the middle, the picture says so.
- **Hides everybody at once.** One button covers all profile pictures and names in a chat. Tap a phone number or a line of text, and everything identical is hidden with it. It is painted over before the file is written: only its size and average colour remain.
- **Reads screen recordings.** Record the screen while you scroll, and add the video instead of screenshots.
- **Saves what you need.** PNG, JPEG, PDF as one long page or on A4, or several pictures that are cut between the lines.
- **Works offline.** Add it to your home screen. On Android it then shows up in the share menu.

| Cut | Hide | A gap stays a gap | Save |
|---|---|---|---|
| <img src="docs/en/cut.png" alt="Two dashed lines across a chat with scissors. The part between them is selected, and can be removed or kept." width="200"> | <img src="docs/en/hide.png" alt="All names and profile pictures in a chat are covered by a mosaic. A message says: 3 people hidden in 24 places." width="200"> | <img src="docs/en/gap.png" alt="A jagged line marks the spot where a part of the chat is missing" width="200"> | <img src="docs/en/save.png" alt="Choosing between PNG, JPEG and PDF. A note says that one join has not been checked yet." width="200"> |

## For good results

- Let about a quarter of the last screenshot show again in the next one.
- Do not change the text size, the window width or dark mode in between.
- Add long tables in the order in which you took them. Their rows look so much alike that the order helps.
- In a recording, scroll with normal swipes. The sharpest pictures come from the moments when the screen rests.

## How reliable is it?

Measured on test screens that played no part in the development:

| | |
|---|---|
| Overlaps found, and joined to within a pixel or two | 515 of 526 |
| The same after shuffling the screenshots | 513 of 526 |
| Overlaps of a tenth of the screen or more | 464 of 471 |
| Overlaps found on real web pages | 183 of 184 |
| Wrong joins that were called certain | **0** |
| Joins that you would be asked to check | 86, of which 77 were right |
| Everybody at once: profile pictures hidden | 2,894 of 2,894 |
| Everybody at once: names hidden | 2,713 of 2,744 |
| Tapping one: identical names and pictures found | 2,271 of 2,281 |
| Tapping one: others hidden by mistake | 3 of 17,526 |

Most of this comes from generated screens: 160 sequences of chats, lists, articles, code and tables, as PNG, as JPEG, and shrunk and compressed like in a messenger. A quarter of them has a gap. The chats in which everybody is hidden at once are drawn after the looks of six messengers. The real pages are 24 public websites, each photographed twice, the way a phone shows them. On some of them a dialog about cookies covers everything that two screenshots have in common. Dachshot shows a gap there, and those are not counted.

Real chats will be a little messier. Every change is tested in Chromium, Firefox and WebKit, but Dachshot has not been tried on a wide range of phones yet. If something goes wrong on yours, please [open an issue](https://github.com/cynkai/dachshot/issues/new/choose).

On a laptop with an M4 chip, forty shuffled screenshots of 1179 × 2556 pixels are joined in about 6 seconds in Chromium and 10 in Safari's engine, and saved in 2.

## What it cannot do

- Join screenshots without any overlap. You can put them below each other by hand, and the gap is marked.
- Join sideways, or join pictures with different zoom levels.
- Look behind a video or an animation that fills most of the screen.
- Promise that every name is found. The button for everybody looks for profile pictures and for the names next to them. A name in the title bar or in a message stays until you tap it, and after strong compression one can be overlooked. Look through the result before you share it.
- Let you choose a spot to hide or a place to cut with the keyboard alone. This still needs a finger or a mouse.

It needs Safari 16.4, Chrome 111, Firefox 121 or anything newer. It speaks English, Korean, Japanese, Chinese (simplified and traditional), Spanish, Portuguese, French and German. If something sounds odd in your language, [please say so](https://github.com/cynkai/dachshot/issues/new/choose).

## Privacy

Everything happens on your device. The page forbids itself every connection with a [Content Security Policy](vite.config.ts) (`connect-src 'none'`), so your browser would block an upload even if there were a mistake in the code. A [test](test/e2e/offline.e2e.ts) checks this. There are no cookies, no statistics, and no fonts or scripts from elsewhere. The only thing it remembers is your language.

You can check it yourself: open the page, switch to flight mode, and use it as usual. The page itself comes from GitHub Pages, which can see that you opened it, as with every website.

## How it works

1. Every screenshot is reduced to a strip with its full height and about 360 brightness values per row.
2. Whatever stays in the same place on most screenshots is a bar, a wallpaper or a floating button, and is left out of the comparison. How tall the bars are is measured for every screenshot, because keyboards and address bars come and go.
3. Possible offsets of two screenshots come from identical pieces of rows and from a correlation of the strips. Each one is then checked row by row.
4. A join only counts as certain if it fits much better than the screenshots fit themselves elsewhere, and if no second offset comes close, as it does when somebody says "ok" twice. Tables and lists repeat themselves, so they have to pass a higher bar.
5. The certain joins give the order. Each seam goes where nothing moves and no line of text is cut.
6. Phones refuse very large canvases, so the long picture never exists as one. Small writers for PNG, JPEG and PDF put it into the file in bands of 256 rows.

There are no dependencies at run time. `src/core` finds joins and identical things and knows nothing about browsers, `src/encode` writes files, `src/worker` runs both in the background, and `src/app` is the interface.

## Development

```sh
npm ci
npm run dev                                                  # start it on your computer
npm test                                                     # unit tests
npx playwright-core install --only-shell chromium            # once, for the next two
npm run build && npm run test:e2e                            # test the finished page in a browser
npm run bench                                                # draw 160 sequences and measure accuracy
```

`npm run build` creates `dist/`, a folder of static files that works on any web server and at any address. See [CONTRIBUTING.md](CONTRIBUTING.md) if you would like to help, for example with a translation.

## License

[MIT](LICENSE)
