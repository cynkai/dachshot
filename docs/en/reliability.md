# How reliable is it?

[한국어](../ko/reliability.md) · [Back to the start](../../README.md)

Measured on test screens that played no part in the development:

| | Phones | Computers and tablets | Scrolled to the side |
|---|---|---|---|
| Overlaps found, and joined to within a pixel or two | 1,023 of 1,040 | 198 of 198 | 304 of 310 |
| The same after shuffling the screenshots | 1,021 of 1,040 | 198 of 198 | 304 of 310 |
| The same with only two screenshots at a time | 1,020 of 1,040 | 197 of 198 | 300 of 310 |
| The same after cutting them out by hand | 1,990 of 2,056 | 383 of 389 | |
| Overlaps found on real web pages | 229 of 235 | 402 of 403 | |
| Shuffled, with gaps, and with a scroll bar on every screenshot: sets in the right order | 54 of 54 | 392 of 396 | |
| The same on real web pages | | 87 of 88 | |
| Wrong joins that were called certain | **0** | **0** | **0** |
| Joins that you would be asked to check | 173, of which 163 were right | 41, all of them right | 46, of which 44 were right |
| What stays beside the page, or above and below it, shown only once | | 276 of 276 | 567 of 642 |
| Windows captured while somebody scrolls: pictures joined to within a pixel or two | | 580 of 589 | |
| The same on pages that look alike again and again | | 218 of 226 | |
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

Most of this comes from generated screens: 480 sequences of chats, lists, articles, code, tables, manuals, calendars and boards, as PNG, as JPEG, and shrunk and compressed like in a messenger. A quarter of them has a gap. For the fourth row, all of them were cut out twice, once around the content and once around the whole window, with every edge up to a dozen pixels of the page off each time.

The sets with a scroll bar are drawn as well, with three to six screenshots each, on windows of six sizes and on two phones, and with seven looks of scroll bars. They are mixed up, and 262 of the 1,566 neighbours do not overlap. On three of the eleven pages hardly anything changes from line to line: a log, a ledger, and a list in which only a tick tells one line from another. Without the scroll bar, only 278 of the 450 sets would be in the right order. 1,534 neighbours are joined at the right place, or kept apart with a gap where one is. Of the other 32, 27 are on those three pages, and none was called certain. The real web pages get a scroll bar like those on Windows and on a Mac. Without it, 46 of the 88 would be in the right order. The one that is not in order even with it is so long that the handle is a dot.

The windows that are captured are drawn, too: 100 of them, from a small messenger to a whole screen. They are scrolled in six ways, and seen as by computers that get between nine and thirty pictures of them a second. A quarter of the computers has so much to do that it gets only one to four, and another quarter stops now and then for up to a second and a half. In two out of three, letters have coloured edges, as Windows and Linux draw them. Not a row that the computer got to see was lost, and the 17 pictures that did not find their place are shown as a gap or as a join to check. None of them was called certain. That is not a promise, though. In the 400 windows that were there during development, 8 joins are wrong without a warning. All of these are on pages with rooms or opening hours on which whole parts are the same down to the last letter, and on which a scroll bar does not stay in sight. In 16 of those windows, some rows are missing. And whoever moves on by more than a screen at once, by pulling at the scroll bar or while the computer is busy, skips a part of the page. The scroll bars come in seven looks, from Windows to a thin line above the content, beside short and long pages, at the very top and at the end, and next to headers that stay where they are. Of 190 windows with one, 166 were clean to the last pixel afterwards, and 168 windows without one stayed as they were. On a phone, the handle is gone soon after somebody has scrolled. If only one screenshot shows it, it is sometimes left there, because it could be a part of the page.

The chats in which everybody is hidden at once, 500 of them, are drawn after the looks of ten apps, and those looks were also there during development. The five other kinds were drawn when the search for names was finished, and nothing was adjusted to them: comments, a chat at work, a dark one, a forum, and one with a photo as wallpaper. Of the 24 names missed on computers, 22 are in a single chat that a messenger had shrunk until they were six pixels high, and so are all of the messages hidden by mistake. The names that are tapped look alike on purpose. On a computer, letters have fewer pixels, so they are mixed up more often there.

The real discussions are forums, comments, reviews and open chats on sixteen public websites, and nobody had looked at them before. This is where hiding everybody still has gaps. Of the 78 pictures it missed, 35 were smaller than 24 pixels of the page, 16 were in a bar or a column that does not scroll, and 7 belonged to somebody who was alone on the screenshot. Names in quotes and in what somebody says count as missed, too.

The real pages are public websites, about thirty of them as a phone shows them and forty as a computer and a tablet do, each photographed twice. On some of them a dialog about cookies covers everything that two screenshots have in common. Dachshot shows a gap there, and those are not counted. Of the seven overlaps that it missed, four are on a page that was photographed before its pictures were there, so that there was nothing but grey boxes to compare.

Real chats will be a little messier. Every change is tested in Chromium, Firefox and WebKit, and captures tabs and windows with a real Chrome on Linux, at 100 and at 125 percent. Safari has been tried on a Mac and on simulated iPhones: with iOS 27, photos and a screen recording went from the photo library to one long picture and back into the library, and with iOS 26, the recording was joined as well. But Dachshot has not been tried on a wide range of phones yet, nor on Windows. If something goes wrong on yours, please [open an issue](https://github.com/cynkai/dachshot/issues/new/choose).

On a laptop with an M4 chip, forty shuffled screenshots of 1179 × 2556 pixels are joined in about 7 seconds in Chromium. Hiding everybody in them takes 3 more, and saving them 2.

## What a diff finds

| | Chromium on a Mac | Chromium on Linux |
|---|---|---|
| Something was changed on the page, and it was found | 638 of 638 | 634 of 634 |
| Nothing was changed, and that is what it said | 28 of 28 | 28 of 28 |
| Nothing else was shown, not even a single pixel | 601 of 666 | 612 of 662 |
| Shown as a person would put it: as one thing, and rightly as new, gone or changed | 600 of 666 | 599 of 662 |
| Pixels that were shown by mistake | 0.003% | 0.002% |
| Pixels that look different at the same place, although nobody has changed them | 3.2% | 3.1% |

These pages are generated as well: landing pages, manuals, dashboards, shops, blogs, settings and feeds, light and dark, some of them in Korean, in windows of six sizes from a phone to a large screen. On each of them, one of 29 things was done, or nothing at all. That goes from a notice at the top, one more entry in a menu, other words in the middle of a paragraph and two cards that swap places down to a digit that becomes a similar one, a slightly different shade, and a faint line around a box. None of these pages played a part in the development. What is less than four pixels away from a change does not count as a mistake.

On more than a third of the pages on which something else was shown as well, that was words that had gone on in the next line because of the change. Others were menus, in which a new entry moves all the others to the side, or lines and bars that were taken for others of the same color. On one in eight, it was fewer than a hundred pixels.

Then 60 well-known websites that nobody had tried before were opened twice, and compared with themselves. One of them could not be opened, and one turned away the second visit. Of the other 58, 45 were said to be the same. Two showed mistakes in Dachshot, which are corrected now. On the last eleven, something really was different: sponsors in another order, other talks, an advertisement, a film behind the page, a dialog about cookies that comes only once, and on one of them a single pixel. What moves or changes while Dachshot looks at a page is left out without being asked. What a page picks anew for every visit is not. Leave that out with `--hide`.

Some things nobody can tell. Below something new, a browser rounds every length anew. So a diff does not know whether one of the things there was also moved by a single pixel, or whether the end of a pale hairline is another one. At 125 or 150 percent, that can be two or three pixels. If there are such places, it says how many. The other way round, a browser does not always draw a curve or a seam in the same way. On 99 pages with flat waves, drawn on Linux, 10 had up to four small spots too many. At 150 percent it was 19 of 48, and on 16 of those, a seam of one pixel between two areas was shown as gone. At 200 percent it was 2 of 48, with six spots each.

On the same laptop, comparing the two pages from the start of the README takes less than 5 seconds from the command to the picture, and most of that is the browser. The comparison alone takes about 1.5 seconds for two pictures of 1440 × 4600 pixels. It takes longer if everything on a very large page has moved and the ground has another shade as well: 13 seconds for 2000 × 9200 pixels.
