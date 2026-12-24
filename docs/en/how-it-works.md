# How it works

[Back to the start](../../README.md)

## Joining screenshots

1. Every screenshot is reduced to a strip with its full height and about 360 brightness values per row.
2. Whatever stays in the same place on most screenshots is a bar, a wallpaper or a floating button, and is left out of the comparison. How tall the bars are is measured for every screenshot, because keyboards and address bars come and go. What stays beside the page on a computer is the same in its place, but no longer after scrolling.
3. Possible offsets of two screenshots come from identical pieces of rows and from a correlation of the strips. Each one is then checked row by row.
4. A join only counts as certain if it fits much better than the screenshots fit themselves elsewhere, and if no second offset comes close, as it does when somebody says "ok" twice. Tables and lists repeat themselves, so they have to pass a higher bar, unless a long stretch is the same to the last pixel at one offset and at no other. A photo proves no more than a few lines of text, because it can have been posted twice. And in a list of orders, all may be the same a little further down but for a number on every line. So if everything fits, the letters are compared one by one, and a single one that was replaced by another is enough to ask you.
5. While somebody scrolls in a window, the browser hands over its picture up to thirty times a second. Every one of them is compared with the one before, which tells how far the page has moved. Where that is not certain, or where the scroll bar says something else, a new part begins, and is joined like any screenshot. Only what is needed to show all of the page is kept, preferably from moments when it was at rest.
6. What was cut out by hand first has to find its place. Small pieces of rows are looked up in all other pictures, and most of them agree on how far one picture lies to the right of another. Only what all of them show is compared then.
7. The certain joins give the order. Each seam goes where nothing moves and no line of text is cut. Screenshots that go on to the side are read with rows and columns swapped, so all of this works in both directions.
8. A scroll bar is a ruler. Its handle moves in a straight line with the page, so the order of the screenshots can be read off it. One join that is certain says how many rows of the page a row of the handle stands for, and after that, the place of every screenshot is known to within a few rows. Where every line looks like the next one, no join is certain by itself. But all neighbours have to fit at the same scale, and mostly there is only one like that. If a join says something else than the scroll bar, Dachshot asks you to look.
9. What the handle hides is taken from the track, or from the pixels beside it.
10. Phones refuse very large canvases, so the long picture never exists as one. Small writers for PNG, JPEG and PDF put it into the file in bands of 256 rows.

There are no dependencies at run time. `src/core` finds joins and identical things and knows nothing about browsers, `src/encode` writes files, `src/worker` runs both in the background, and `src/app` is the interface.

## Photographing a web page

1. Dachshot opens the page in your Chrome, in a window that nobody sees and that knows nothing about you. If the page itself does not scroll, it looks for the largest part of it that does, also in frames and inside of components. A narrow one, such as a long menu beside a short page, does not count. An app may take a while until it is there, so this is checked once more before the first screenshot. Nobody can look into a frame from another site. If one takes up most of the page, you are told its address. If the page goes on to another one by itself, such as one for signing in, that one is photographed. A message that it opens is closed, and you are told what it said.
2. It goes to the top. Many chats load older messages as soon as somebody gets there, and then it goes up further. If they become too many for one picture, that begins later, and ends with the newest one. Then it scrolls down to the end once. So everything is there that only loads when somebody comes near, and nothing gets longer later on. Some pages cannot be scrolled while they show something else, such as a question about cookies. Dachshot gives them four seconds to open up by themselves. After that, it takes away what holds the page. The question stays, on the first screenshot.
3. Then it goes back up and takes a screenshot after every 0.7 screens. If hardly anything would be left after the last one, that one goes on to the end. Before each one, it waits for pictures and requests, and lets everything finish that is still fading in.
4. Headers, menus and banners that go along with the reader are let go: what is `sticky` stays at its own place on the page, and what is `fixed` is on the first screenshot only, or on the last one if it is at the bottom. The same goes for everything beside or over an app that scrolls inside of the page. Some things lie over the whole window only to show a banner in a corner. For these, the banner counts.
5. More than a hundred points in the lower half of the screen are asked where they are before and after scrolling. They tell how far the page really went. That is not always what it says itself, for example if its header gets smaller. If they do not agree, all screenshots are taken once more. If that does not help either, the distance is found in the pictures, as with any screenshots. Where there is nothing to see on them, it is what the page says, and Dachshot asks you to look.
6. A page that was handed over by Playwright or Puppeteer gets everything back that was changed on it.

## Photographing an Android app

A slow swipe moves the page by a third of a screen, so that it stops with the finger. When two screenshots in a row show the same, nothing moves any more, and when a swipe changes nothing, the page has come to its end. How far it went is found in the pictures alone. `src/node` holds all of this, and `src/node/inside.ts` is what runs inside of a web page.
