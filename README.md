<a href="https://cynkai.github.io/dachshot/"><img src="docs/en/hero.png" alt="Five overlapping screenshots of a chat become one long picture, held by a very long dachshund" width="900"></a>

# Dachshot

Many screenshots in. One long image out.

**[Open Dachshot](https://cynkai.github.io/dachshot/)** · [한국어](README.ko.md)

Take screenshots while you scroll, add them all at once, and save one long picture of the whole chat, article or list. On a computer, you can leave out the screenshots: choose a window, scroll through it, and the long picture is there. Dachshot is a web page, so there is nothing to install. It is free, without ads, accounts or watermarks, and your pictures never leave your device.

## What it does

- **Finds the order and the overlap by itself.** Add the screenshots in any order. Status bars, input fields and floating buttons are recognised and appear only once. So are bars of frosted glass, keyboards and address bars that show up on some screenshots only, and on a computer the menu beside the page.
- **Reads the scroll bar.** If every screenshot shows one, its handle says what comes first, how far apart two of them are, and how much is missing in between. That settles the order even in a list in which every line looks like the next one. In the long picture, the handle is painted over.
- **Captures a window while you scroll.** Neither Windows nor macOS can take a scrolling screenshot by itself. On a computer, press *Capture a window*, choose any window or browser tab, and scroll through it at your own pace. Go back and forth if you like. Whatever went by too fast, you capture once more, and it finds its place.
- **Takes what you cut out by hand.** On a computer, most people draw a rectangle for every screenshot. It can be a little wider, higher or further to the left every time. Dachshot finds out how the pictures lie to each other, and keeps what all of them show.
- **Goes sideways, too.** A wide table, a calendar or a row of cards is joined from left to right, and you do not have to say so. Pictures that have nothing in common can be put side by side as they are.
- **Tells you when something is missing.** Where two screenshots do not overlap, you see a gap, and the saved picture shows it too. Where Dachshot is not sure, it asks you to look.
- **Cuts away what nobody needs to see.** Tap twice and take out what is in between, or keep only that. Pull in the sides if you like. Where something is missing in the middle, the picture says so.
- **Hides everybody at once.** One button covers all profile pictures and names in a chat, and its title. It works for comments on the web as well, but misses more of them. Tap a phone number or a line of text, and everything identical is hidden with it. It is painted over before the file is written: only its size and average colour remain.
- **Reads screen recordings.** Record the screen while you scroll, and add the video instead of screenshots.
- **Saves what you need.** PNG, JPEG, PDF as one long page or on A4, or several pictures that are cut between the lines.
- **Keeps your work.** Phones like to throw pages away in the background. As long as the tab is there, you go on where you stopped.
- **Works offline.** Add it to your home screen. On Android it then shows up in the share menu.

A finger, a mouse or the keyboard alone will do for all of it.

| Cut | Hide | A gap stays a gap | Save |
|---|---|---|---|
| <img src="docs/en/cut.png" alt="Two dashed lines across a chat with scissors. The part between them is selected, and can be removed or kept." width="200"> | <img src="docs/en/hide.png" alt="All names and profile pictures in a chat are covered by a mosaic. A message says: 3 people hidden in 24 places." width="200"> | <img src="docs/en/gap.png" alt="A jagged line marks the spot where a part of the chat is missing" width="200"> | <img src="docs/en/save.png" alt="Choosing between PNG, JPEG and PDF. A note says that one join has not been checked yet." width="200"> |

<img src="docs/en/capture.png" alt="Dachshot says: Now scroll through that window. The dog holds a small live picture of a window with a list of walks. Below it: 3,177 pixels so far." width="820">

<img src="docs/en/beside.png" alt="A table with ten months, joined from five screenshots of a phone, held by a dog that stands on all fours. A message says: These continue to the side, so they are side by side now." width="820">

## For good results

- Let about a quarter of the last screenshot show again in the next one.
- Do not change the zoom, the text size or dark mode in between.
- If there is a scroll bar, leave it in your screenshots. It helps with the order, and its handle is painted over afterwards.
- Without a scroll bar, add long tables in the order in which you took them. Their rows look so much alike that the order helps.
- In a recording, scroll with normal swipes. The sharpest pictures come from the moments when the screen rests.
- While Dachshot captures a window, use the wheel, a touchpad or the arrow keys. After Page Down, it has to ask more often, and pulling at the scroll bar can skip something. Browsers offer tabs as well as windows: a tab comes without the frame around the page.

## How reliable is it?

Measured on test screens that played no part in the development:

| | Phones | Computers and tablets | Scrolled to the side |
|---|---|---|---|
| Overlaps found, and joined to within a pixel or two | 1,022 of 1,042 | 198 of 200 | 310 of 335 |
| The same after shuffling the screenshots | 1,019 of 1,042 | 197 of 200 | 310 of 335 |
| The same after cutting them out by hand | 1,995 of 2,061 | 389 of 396 | |
| Overlaps found on real web pages | 228 of 229 | 449 of 451 | |
| Shuffled, with gaps, and with a scroll bar on every screenshot: sets in the right order | 27 of 27 | 198 of 198 | |
| The same on real web pages | | 90 of 90 | |
| Wrong joins that were called certain | **0** | **0** | **0** |
| Joins that you would be asked to check | 194, of which 184 were right | 22, of which 20 were right | 41, all of them right |
| What stays beside the page, or above and below it, shown only once | | 261 of 261 | 589 of 666 |
| Windows captured while somebody scrolls: pictures joined to within a pixel or two | | 897 of 909 | |
| Handles of scroll bars found and painted over | | 609 of 621 | |
| Everybody at once: profile pictures hidden | 5,447 of 5,447 | 4,623 of 4,623 | |
| Everybody at once: names hidden, down to the last letter | 5,343 of 5,343 | 4,512 of 4,536 | |
| The same with only one screenshot of a chat | 1,732 of 1,745 | 1,461 of 1,480 | |
| The same in five other kinds of chats | 2,581 of 2,587 | 2,234 of 2,256 | |
| Everybody at once: titles of chats hidden | 1,260 of 1,260 | 840 of 840 | |
| Everybody at once: messages hidden by mistake | 0 | 13 | |
| Real discussions on the web: profile pictures hidden | 111 of 127 | 118 of 180 | |
| Real discussions on the web: names hidden | 133 of 153 | 120 of 165 | |
| Real discussions on the web: lines of text hidden by mistake | 2 of 867 | 0 of 656 | |
| Tapping one: identical names and pictures found | 2,276 of 2,283 | 1,632 of 1,634 | |
| Tapping one: others hidden by mistake | 0 of 17,420 | 120 of 12,238 | |

Most of this comes from generated screens: 480 sequences of chats, lists, articles, code, tables, manuals, calendars and boards, as PNG, as JPEG, and shrunk and compressed like in a messenger. A quarter of them has a gap. For the third row, all of them were cut out twice, once around the content and once around the whole window, with every edge up to a dozen pixels of the page off each time.

The sets with a scroll bar are drawn as well, with three to six screenshots each, on windows of six sizes and on two phones, and with seven looks of scroll bars. They are mixed up, and 125 of the 793 neighbours do not overlap. On three of the eleven pages hardly anything changes from line to line: a log, a ledger, and a list in which only a tick tells one line from another. Without the scroll bar, only 125 of the 225 sets would be in the right order. 783 neighbours are joined at the right place, or kept apart with a gap where one is. The other 10 are nearly all on those three pages, and Dachshot asks to look at each of them. The real web pages get a scroll bar like the one on Windows. Without it, 42 of the 90 would be in the right order.

The windows that are captured are drawn, too: 114 of them, from a small messenger to a whole screen. They are scrolled in six ways, and seen as by computers that get between nine and thirty pictures of them a second. In two out of three, letters have coloured edges, as Windows and Linux draw them. With a wheel, a touchpad or Page Down, also back and forth, not a row was lost. Pulling at the scroll bar can skip more than a screen at once, and that is missing afterwards. The other 12 are shown as a gap or as a join to check, and none of them as certain. The scroll bars come in seven looks, from Windows to a thin line above the content, beside short and long pages, at the very top and at the end, and next to headers that stay where they are. Of 190 windows with one, 166 were clean to the last pixel afterwards, and 168 windows without one stayed as they were. On a phone, the handle is gone soon after somebody has scrolled. If only one screenshot shows it, it is sometimes left there, because it could be a part of the page.

The chats in which everybody is hidden at once, 500 of them, are drawn after the looks of ten apps, and those looks were also there during development. The five other kinds were drawn when the search for names was finished, and nothing was adjusted to them: comments, a chat at work, a dark one, a forum, and one with a photo as wallpaper. Of the 24 names missed on computers, 22 are in a single chat that a messenger had shrunk until they were six pixels high, and so are all of the messages hidden by mistake. The names that are tapped look alike on purpose. On a computer, letters have fewer pixels, so they are mixed up more often there.

The real discussions are forums, comments, reviews and open chats on sixteen public websites, and nobody had looked at them before. This is where hiding everybody still has gaps. Of the 78 pictures it missed, 35 were smaller than 24 pixels of the page, 16 were in a bar or a column that does not scroll, and 7 belonged to somebody who was alone on the screenshot. Names in quotes and in what somebody says count as missed, too.

The real pages are public websites, about thirty of them as a phone shows them and forty as a computer and a tablet do, each photographed twice. On some of them a dialog about cookies covers everything that two screenshots have in common. Dachshot shows a gap there, and those are not counted.

Real chats will be a little messier. Every change is tested in Chromium, Firefox and WebKit, and captures tabs and windows with a real Chrome on Linux, at 100 and at 125 percent. Safari has been tried on a Mac and on simulated iPhones: with iOS 27, photos and a screen recording went from the photo library to one long picture and back into the library, and with iOS 26, the recording was joined as well. But Dachshot has not been tried on a wide range of phones yet, nor on Windows. If something goes wrong on yours, please [open an issue](https://github.com/cynkai/dachshot/issues/new/choose).

On a laptop with an M4 chip, forty shuffled screenshots of 1179 × 2556 pixels are joined in about 6 seconds in Chromium. Hiding everybody in them takes 3 more, and saving them 2.

## What it cannot do

- Know what is missing between two screenshots that do not overlap. A scroll bar only says how much it is. Dachshot can join them all the same, and marks the gap unless you say that nothing is missing.
- Use a scroll bar that is on some of the screenshots only. On phones, and on a Mac with a trackpad, it fades away as soon as nobody scrolls.
- Join pictures with different zoom levels, or in both directions at once, like the parts of a map.
- Tell two posts apart if a photo that is in both of them is all there is to see. It asks you to look at such a join.
- Look behind a video or an animation that fills most of the screen.
- Capture a window on a phone. No phone lets a web page see other apps. A screen recording does the same there.
- Promise that every name is found. The button for everybody looks for profile pictures, for the names that go with them and for the title. A name in a message or a quote stays until you tap it. In front of a busy wallpaper, after strong compression, or if a picture is tiny, one can be overlooked, and in comments on the web that happens more often than in chats. On a computer, the list of other chats stays until you cut it off. Look through the result before you share it.

It needs Safari 16.4, Chrome 111, Firefox 121 or anything newer. It speaks English, Korean, Japanese, Chinese (simplified and traditional), Spanish, Portuguese, French and German. If something sounds odd in your language, [please say so](https://github.com/cynkai/dachshot/issues/new/choose).

## Privacy

Everything happens on your device. The page forbids itself every connection with a [Content Security Policy](vite.config.ts) (`connect-src 'none'`), so your browser would block an upload even if there were a mistake in the code. A [test](test/e2e/offline.e2e.ts) checks this. It is the same for a window that you capture: your browser asks which one the page may see, and only until you press *Done*. There are no cookies, no statistics, and no fonts or scripts from elsewhere. It remembers your language, and what you are working on until the tab is gone. That copy stays on your device. It is encrypted, and only the tab has the key.

You can check it yourself: open the page, switch to flight mode, and use it as usual. The page itself comes from GitHub Pages, which can see that you opened it, as with every website.

## How it works

1. Every screenshot is reduced to a strip with its full height and about 360 brightness values per row.
2. Whatever stays in the same place on most screenshots is a bar, a wallpaper or a floating button, and is left out of the comparison. How tall the bars are is measured for every screenshot, because keyboards and address bars come and go. What stays beside the page on a computer is the same in its place, but no longer after scrolling.
3. Possible offsets of two screenshots come from identical pieces of rows and from a correlation of the strips. Each one is then checked row by row.
4. A join only counts as certain if it fits much better than the screenshots fit themselves elsewhere, and if no second offset comes close, as it does when somebody says "ok" twice. Tables and lists repeat themselves, so they have to pass a higher bar, unless a long stretch is the same to the last pixel at one offset and at no other. A photo proves no more than a few lines of text, because it can have been posted twice.
5. While somebody scrolls in a window, the browser hands over its picture up to thirty times a second. Every one of them is compared with the one before, which tells how far the page has moved. Where that is not certain, a new part begins, and is joined like any screenshot. Only what is needed to show all of the page is kept, preferably from moments when it was at rest.
6. What was cut out by hand first has to find its place. Small pieces of rows are looked up in all other pictures, and most of them agree on how far one picture lies to the right of another. Only what all of them show is compared then.
7. The certain joins give the order. Each seam goes where nothing moves and no line of text is cut. Screenshots that go on to the side are read with rows and columns swapped, so all of this works in both directions.
8. A scroll bar is a ruler. Its handle moves in a straight line with the page, so the order of the screenshots can be read off it. One join that is certain says how many rows of the page a row of the handle stands for, and after that, the place of every screenshot is known to within a few rows. Where every line looks like the next one, no join is certain by itself. But all neighbours have to fit at the same scale, and mostly there is only one like that. If a join says something else than the scroll bar, Dachshot asks you to look.
9. What the handle hides is taken from the track, or from the pixels beside it.
10. Phones refuse very large canvases, so the long picture never exists as one. Small writers for PNG, JPEG and PDF put it into the file in bands of 256 rows.

There are no dependencies at run time. `src/core` finds joins and identical things and knows nothing about browsers, `src/encode` writes files, `src/worker` runs both in the background, and `src/app` is the interface.

## Development

```sh
npm ci
npm run dev                                                  # start it on your computer
npm test                                                     # unit tests
npx playwright-core install --only-shell chromium            # once, for the next two
npm run build && npm run test:e2e                            # test the finished page in a browser
npm run test:real                                            # capture a tab with the Chrome that is installed here. It opens a few windows
npm run bench                                                # draw 240 sequences and measure accuracy
```

`npm run build` creates `dist/`, a folder of static files that works on any web server and at any address. See [CONTRIBUTING.md](CONTRIBUTING.md) if you would like to help, for example with a translation.

## License

[MIT](LICENSE)
