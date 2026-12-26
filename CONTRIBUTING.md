# Contributing

Bug reports, translations and code are all welcome. Issues can be written in English or Korean.

## Reporting a wrong join

Use the [issue form](https://github.com/cynkai/dachshot/issues/new/choose). Everybody can read issues, so please do not attach private chats. If you can, make the same thing happen with made-up messages.

## Adding a language

1. Copy `src/app/strings/en.ts` and translate it, including the invented chat at the end. TypeScript reports every text that is missing.
2. Add the language to `src/app/language.ts`.
3. Copy `src/pages/en.ts`, which holds the title, the description and the questions and answers, translate it, and add it to `src/pages/pages.ts`. The language now has a page of its own, such as `/dachshot/it/`.
4. Run `npm run dev` and look at the page at a width of 375 pixels. Buttons should not break into two lines.

Five of the languages have not been read by a native speaker yet: traditional Chinese, Spanish, Portuguese, French and German. Corrections are just as welcome as new languages.

## Changing code

```sh
npm ci
npm run dev                                          # the web page, on your computer
node src/node/cli.ts https://example.com             # the command. Nothing has to be built for it
npx playwright-core install --only-shell chromium    # once, for the tests
npm test && npm run build && npm run test:e2e
```

| | |
|---|---|
| `src/core` | finds joins and identical things, and knows nothing about browsers |
| `src/compare` | finds what is different between two pictures of a page, and draws it |
| `src/encode` | writes PNG, JPEG and PDF |
| `src/worker` | runs both in the background, for the web page and for Node |
| `src/app`, `src/pages`, `src/offline` | the web page |
| `src/node` | the command and the library: reading PNG and JPEG, driving Chrome, talking to a phone |
| `npm`, `skills` | the types of the library, and what AI agents are told |

`npm run build` creates `dist/`, a folder of static files that works on any web server and at any address. `npm run build:npm` creates `dist-npm/`, the package.

The tests in a browser use Chromium. After `npx playwright-core install firefox webkit`, `BROWSER=firefox npm run test:e2e` tries another one, and so does `BROWSER=webkit`. CI tests all three.

No browser without a window can look into other windows, so these tests only pretend that somebody chose one. `npm run test:real` does it for real: it opens the Chrome that is installed on your computer a few times, and captures a tab that is being scrolled. `WINDOWS=1 npm run test:real` captures whole windows as well, for which your system may ask for permission. CI does both on Linux.

`npm run test:npm` installs the package as the README says, and photographs pages with the Chrome that is on your computer. `npm run test:android` does the same with the phone or the emulator that is connected to it.

A few rules keep the project what it is:

- **Never hide a doubt.** A join that might be wrong has to be shown as such. This matters more than finding a few joins more. And two pages that are not the same are never called the same.
- **Nothing leaves the device.** No request, no service, no statistics. The Content Security Policy in `vite.config.ts` stays as it is.
- **No dependencies at run time.** What the page and the command need is in this repository.
- **No large canvases.** Phones refuse them. Pictures are read and written in bands.

If you change `src/core`, measure before and after:

```sh
npm run bench               # draws 240 sequences the first time, then measures joins, in order and shuffled
node bench/run.ts dev docs  # only the sequences whose name contains a word
node bench/run.ts dev '' pairs    # only two screenshots at a time, which is what many people have. A set of more can hide a fault
node bench/many.ts          # thirty screenshots of one page at a time
node bench/hand.ts          # the same screenshots, cut out by hand. `window` cuts around the whole window, and `shuffled` mixes them
node bench/hide.ts 1 60     # tapping one name or profile picture. Add `wide` for computers and tablets
node bench/people.ts 1 12   # hiding everybody at once. The same goes for this one. `single` uses one screenshot per chat, and `others` draws chats that nothing should be adjusted to
node bench/discussions.ts phone seed=1     # hiding everybody in public discussions on the web. Another seed takes others. `desktop` for computers
node bench/web.ts https://en.m.wikipedia.org/wiki/Dachshund    # any real web page, as a phone shows it. Or screen=desktop, screen=tablet. `bars gaps shuffled` gives it a scroll bar, and mixes screenshots that do not all overlap
node bench/watch.ts 1 1     # windows that are scrolled while they are captured, in six ways, on fast and slow computers. Takes minutes the first time, and seconds after that. `node bench/watch.ts 1 3 table,docs wheel,pages` for some of them
node bench/scrollbars.ts 1 1 docs,article     # what is left of scroll bars, in seven looks
node bench/order.ts 1 1     # shuffled screenshots with a scroll bar, some of them far apart. `node bench/order.ts 1 2 log,table windows -v` names every join that is wrong
node bench/whole.ts         # what an ordinary full-page screenshot misses, and what we do
```

If you change `src/compare`, there is a bench of its own: `node bench/changes.ts dev 1 1` draws seven made-up websites, changes each of them in thirty ways, and says how many changes were missed, and what was called a change although nothing has happened there. "Missed" has to stay at 0. `node bench/changes.ts dev 1 1 word,color blog` looks at some of them only.

"Wrong without warning" has to stay at 0, and so does "astray", the distances that are wrong although the page was followed. Pages that look the same again and again are counted apart, as `repeating`. There, a wrong distance is often only noticed when the letters are compared, and where two parts of a page are the same to the last letter, nobody can tell. In seeds 1 to 8, that leaves 8 wrong joins of 915, and there should not be more. Please adjust thresholds on the `dev` sequences only. To see whether a change holds up elsewhere, draw others that you did not look at while working: `node bench/render.ts mine 501 510 && node bench/run.ts mine`.

`bench/discussions.ts` takes screenshots of what real people have written. They stay in `bench/.data`, which is not part of the repository. Please do not share them, and delete them when you are done.
