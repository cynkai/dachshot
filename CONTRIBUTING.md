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
npx playwright-core install --only-shell chromium
npm test && npm run build && npm run test:e2e
```

The last command uses Chromium. After `npx playwright-core install firefox webkit`, put `BROWSER=firefox` or `BROWSER=webkit` in front of it to try another browser. CI tests all three.

A few rules keep the project what it is:

- **Never hide a doubt.** A join that might be wrong has to be shown as such. This matters more than finding a few joins more.
- **Nothing leaves the device.** No request, no service, no statistics. The Content Security Policy in `vite.config.ts` stays as it is.
- **No dependencies at run time.** What the page needs is in this repository.
- **No large canvases.** Phones refuse them. Pictures are read and written in bands.

If you change `src/core`, measure before and after:

```sh
npm run bench               # draws 240 sequences the first time, then measures joins, in order and shuffled
node bench/run.ts dev docs  # only the sequences whose name contains a word
node bench/many.ts          # thirty screenshots of one page at a time
node bench/hand.ts          # the same screenshots, cut out by hand. `window` cuts around the whole window, and `shuffled` mixes them
node bench/hide.ts 1 60     # tapping one name or profile picture. Add `wide` for computers and tablets
node bench/people.ts 1 12   # hiding everybody at once. The same goes for this one. `single` uses one screenshot per chat, and `others` draws chats that nothing should be adjusted to
node bench/discussions.ts phone seed=1     # hiding everybody in public discussions on the web. Another seed takes others. `desktop` for computers
node bench/web.ts https://en.m.wikipedia.org/wiki/Dachshund    # any real web page, as a phone shows it. Or screen=desktop, screen=tablet
```

"Wrong without warning" has to stay at 0. Please adjust thresholds on the `dev` sequences only. To see whether a change holds up elsewhere, draw others that you did not look at while working: `node bench/render.ts mine 501 510 && node bench/run.ts mine`.

`bench/discussions.ts` takes screenshots of what real people have written. They stay in `bench/.data`, which is not part of the repository. Please do not share them, and delete them when you are done.
