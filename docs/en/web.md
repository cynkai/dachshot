<a href="https://cynkai.github.io/dachshot/"><img src="phones.png" alt="Five overlapping screenshots of a chat become one long picture, held by a very long dachshund" width="900"></a>

# Dachshot in your browser

**[Open it](https://cynkai.github.io/dachshot/)** · [한국어](../ko/web.md) · [Back to the start](../../README.md)

Take screenshots while you scroll, add them all at once, and save one long picture of the whole chat, article or list. On a computer, you can leave out the screenshots: choose a window, scroll through it, and the long picture is there. It is a web page, so there is nothing to install. It is free, without ads, accounts or watermarks, and your pictures never leave your device.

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
| <img src="cut.png" alt="Two dashed lines across a chat with scissors. The part between them is selected, and can be removed or kept." width="200"> | <img src="hide.png" alt="All names and profile pictures in a chat are covered by a mosaic. A message says: 3 people hidden in 24 places." width="200"> | <img src="gap.png" alt="A jagged line marks the spot where a part of the chat is missing" width="200"> | <img src="save.png" alt="Choosing between PNG, JPEG and PDF. A note says that one join has not been checked yet." width="200"> |

<img src="capture.png" alt="Dachshot says: Now scroll through that window. The dog holds a small live picture of a window with a list of walks. Below it: 3,177 pixels so far." width="820">

<img src="beside.png" alt="A table with ten months, joined from five screenshots of a phone, held by a dog that stands on all fours. A message says: These continue to the side, so they are side by side now." width="820">

## For good results

- Let about a quarter of the last screenshot show again in the next one.
- Do not change the zoom, the text size or dark mode in between.
- If there is a scroll bar, leave it in your screenshots. It helps with the order, and its handle is painted over afterwards.
- Without a scroll bar, add long tables in the order in which you took them. Their rows look so much alike that the order helps.
- In a recording, scroll with normal swipes. The sharpest pictures come from the moments when the screen rests.
- While Dachshot captures a window, use the wheel, a touchpad or the arrow keys. After Page Down, it has to ask more often, and pulling at the scroll bar can skip something. Browsers offer tabs as well as windows: a tab comes without the frame around the page.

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

Everything happens on your device. The page forbids itself every connection with a [Content Security Policy](../../vite.config.ts) (`connect-src 'none'`), so your browser would block an upload even if there were a mistake in the code. A [test](../../test/e2e/offline.e2e.ts) checks this. It is the same for a window that you capture: your browser asks which one the page may see, and only until you press *Done*. There are no cookies, no statistics, and no fonts or scripts from elsewhere. It remembers your language, and what you are working on until the tab is gone. That copy stays on your device. It is encrypted, and only the tab has the key.

You can check it yourself: open the page, switch to flight mode, and use it as usual. The page itself comes from GitHub Pages, which can see that you opened it, as with every website.
