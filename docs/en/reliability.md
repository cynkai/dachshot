# How reliable is it?

[한국어](../ko/reliability.md) · [Back to the start](../../README.md)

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

On a laptop with an M4 chip, forty shuffled screenshots of 1179 × 2556 pixels are joined in about 7 seconds in Chromium. Hiding everybody in them takes 3 more, and saving them 2.
