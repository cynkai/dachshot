<a href="https://cynkai.github.io/dachshot/"><img src="docs/en/hero.png" alt="Five overlapping screenshots of a chat become one long picture, held by a very long dachshund" width="900"></a>

# Dachshot

Many screenshots in. One long image out.

**[Open Dachshot](https://cynkai.github.io/dachshot/)** · [한국어](README.ko.md)

Take screenshots while you scroll, add them all at once, and save one long picture of the whole chat, article or list. Dachshot is a web page, so there is nothing to install. It is free, without ads, accounts or watermarks, and your screenshots never leave your device.

## What it does

- **Finds the order and the overlap by itself.** Add the screenshots in any order. Status bars, input fields and floating buttons are recognised and appear only once. So are bars of frosted glass, keyboards and address bars that show up on some screenshots only, and on a computer the menu beside the page.
- **Goes sideways, too.** A wide table, a calendar or a row of cards is joined from left to right, and you do not have to say so. Pictures that have nothing in common can be put side by side as they are.
- **Tells you when something is missing.** Where two screenshots do not overlap, you see a gap, and the saved picture shows it too. Where Dachshot is not sure, it asks you to look.
- **Cuts away what nobody needs to see.** Tap twice and take out what is in between, or keep only that. Pull in the sides if you like. Where something is missing in the middle, the picture says so.
- **Hides everybody at once.** One button covers all profile pictures and names in a chat, and its title. Tap a phone number or a line of text, and everything identical is hidden with it. It is painted over before the file is written: only its size and average colour remain.
- **Reads screen recordings.** Record the screen while you scroll, and add the video instead of screenshots.
- **Saves what you need.** PNG, JPEG, PDF as one long page or on A4, or several pictures that are cut between the lines.
- **Keeps your work.** Phones like to throw pages away in the background. As long as the tab is there, you go on where you stopped.
- **Works offline.** Add it to your home screen. On Android it then shows up in the share menu.

A finger, a mouse or the keyboard alone will do for all of it.

| Cut | Hide | A gap stays a gap | Save |
|---|---|---|---|
| <img src="docs/en/cut.png" alt="Two dashed lines across a chat with scissors. The part between them is selected, and can be removed or kept." width="200"> | <img src="docs/en/hide.png" alt="All names and profile pictures in a chat are covered by a mosaic. A message says: 3 people hidden in 24 places." width="200"> | <img src="docs/en/gap.png" alt="A jagged line marks the spot where a part of the chat is missing" width="200"> | <img src="docs/en/save.png" alt="Choosing between PNG, JPEG and PDF. A note says that one join has not been checked yet." width="200"> |

<img src="docs/en/beside.png" alt="A table with ten months, joined from five screenshots of a phone, held by a dog that stands on all fours. A message says: These continue to the side, so they are side by side now." width="820">

## For good results

- Let about a quarter of the last screenshot show again in the next one.
- Do not change the text size, the window width or dark mode in between.
- Add long tables in the order in which you took them. Their rows look so much alike that the order helps.
- In a recording, scroll with normal swipes. The sharpest pictures come from the moments when the screen rests.

## How reliable is it?

Measured on test screens that played no part in the development:

| | Phones | Computers and tablets | Scrolled to the side |
|---|---|---|---|
| Overlaps found, and joined to within a pixel or two | 496 of 510 | 96 of 99 | 147 of 161 |
| The same after shuffling the screenshots | 499 of 510 | 96 of 99 | 147 of 161 |
| Overlaps found on real web pages | 272 of 272 | 359 of 361 | |
| Wrong joins that were called certain | **0** | **0** | **0** |
| Joins that you would be asked to check | 83, of which 68 were right | 8, of which 7 were right | 16, all of them right |
| What stays beside the page, or above and below it, shown only once | | 111 of 111 | 301 of 316 |
| Everybody at once: profile pictures hidden | 5,386 of 5,386 | 4,592 of 4,592 | |
| Everybody at once: names hidden, down to the last letter | 5,329 of 5,330 | 4,494 of 4,495 | |
| The same with only one screenshot of a chat | 1,737 of 1,748 | 1,475 of 1,491 | |
| The same in five other kinds of chats, at first sight | 2,604 of 2,616 | 2,269 of 2,277 | |
| Everybody at once: titles of chats hidden | 1,260 of 1,260 | 840 of 840 | |
| Everybody at once: messages hidden by mistake | 0 | 0 | |
| Tapping one: identical names and pictures found | 2,276 of 2,283 | 1,632 of 1,634 | |
| Tapping one: others hidden by mistake | 0 of 17,420 | 120 of 12,238 | |

Most of this comes from generated screens: 240 sequences of chats, lists, articles, code, tables, manuals, calendars and boards, as PNG, as JPEG, and shrunk and compressed like in a messenger. A quarter of them has a gap. The chats in which everybody is hidden at once, 500 of them, are drawn after the looks of ten apps, and those looks were also there during development. The five other kinds were drawn when the search for names was finished, to see what it makes of something new: comments, a chat at work, a dark one, a forum, and one with a photo as wallpaper, which is where most of the misses are. The names that are tapped look alike on purpose. On a computer, letters have fewer pixels, so they are mixed up more often there. The real pages are public websites, about thirty of them as a phone shows them and forty as a computer and a tablet do, each photographed twice. On some of them a dialog about cookies covers everything that two screenshots have in common. Dachshot shows a gap there, and those are not counted.

Real chats will be a little messier. Every change is tested in Chromium, Firefox and WebKit, but Dachshot has not been tried on a wide range of phones yet. If something goes wrong on yours, please [open an issue](https://github.com/cynkai/dachshot/issues/new/choose).

On a laptop with an M4 chip, forty shuffled screenshots of 1179 × 2556 pixels are joined in about 6 seconds in Chromium and 10 in Safari's engine, and saved in 2.

## What it cannot do

- Know what is missing between two screenshots that do not overlap. It can join them all the same, and marks the gap unless you say that nothing is missing.
- Join pictures with different zoom levels, or in both directions at once, like the parts of a map.
- Look behind a video or an animation that fills most of the screen.
- Promise that every name is found. The button for everybody looks for profile pictures, for the names that go with them and for the title. A name in a message stays until you tap it. In front of a busy wallpaper, or after strong compression, one can be overlooked. On a computer, the list of other chats stays until you cut it off. Look through the result before you share it.

It needs Safari 16.4, Chrome 111, Firefox 121 or anything newer. It speaks English, Korean, Japanese, Chinese (simplified and traditional), Spanish, Portuguese, French and German. If something sounds odd in your language, [please say so](https://github.com/cynkai/dachshot/issues/new/choose).

## Privacy

Everything happens on your device. The page forbids itself every connection with a [Content Security Policy](vite.config.ts) (`connect-src 'none'`), so your browser would block an upload even if there were a mistake in the code. A [test](test/e2e/offline.e2e.ts) checks this. There are no cookies, no statistics, and no fonts or scripts from elsewhere. It remembers your language, and what you are working on until the tab is gone. That copy stays on your device. It is encrypted, and only the tab has the key.

You can check it yourself: open the page, switch to flight mode, and use it as usual. The page itself comes from GitHub Pages, which can see that you opened it, as with every website.

## How it works

1. Every screenshot is reduced to a strip with its full height and about 360 brightness values per row.
2. Whatever stays in the same place on most screenshots is a bar, a wallpaper or a floating button, and is left out of the comparison. How tall the bars are is measured for every screenshot, because keyboards and address bars come and go. What stays beside the page on a computer is the same in its place, but no longer after scrolling.
3. Possible offsets of two screenshots come from identical pieces of rows and from a correlation of the strips. Each one is then checked row by row.
4. A join only counts as certain if it fits much better than the screenshots fit themselves elsewhere, and if no second offset comes close, as it does when somebody says "ok" twice. Tables and lists repeat themselves, so they have to pass a higher bar.
5. The certain joins give the order. Each seam goes where nothing moves and no line of text is cut. Screenshots that go on to the side are read with rows and columns swapped, so all of this works in both directions.
6. Phones refuse very large canvases, so the long picture never exists as one. Small writers for PNG, JPEG and PDF put it into the file in bands of 256 rows.

There are no dependencies at run time. `src/core` finds joins and identical things and knows nothing about browsers, `src/encode` writes files, `src/worker` runs both in the background, and `src/app` is the interface.

## Development

```sh
npm ci
npm run dev                                                  # start it on your computer
npm test                                                     # unit tests
npx playwright-core install --only-shell chromium            # once, for the next two
npm run build && npm run test:e2e                            # test the finished page in a browser
npm run bench                                                # draw 240 sequences and measure accuracy
```

`npm run build` creates `dist/`, a folder of static files that works on any web server and at any address. See [CONTRIBUTING.md](CONTRIBUTING.md) if you would like to help, for example with a translation.

## License

[MIT](LICENSE)
