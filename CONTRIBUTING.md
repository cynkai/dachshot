# Contributing

Bug reports, translations and code are all welcome. Issues can be written in English or Korean.

## Reporting a wrong join

Use the [issue form](https://github.com/cynkai/dachshot/issues/new/choose). Everybody can read issues, so please do not attach private chats. If you can, make the same thing happen with made-up messages.

## Adding a language

1. Copy `src/app/strings/en.ts` and translate it. TypeScript reports every text that is missing.
2. Add the language to `src/app/language.ts`.
3. Run `npm run dev` and look at the page at a width of 375 pixels. Buttons should not break into two lines.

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
npm run bench               # draws 160 sequences the first time, then measures joins, in order and shuffled
node bench/many.ts          # thirty screenshots of one page at a time
node bench/hide.ts 1 60     # names and profile pictures
node bench/web.ts https://en.m.wikipedia.org/wiki/Dachshund    # any real web page, as a phone shows it
```

"Wrong without warning" has to stay at 0. Please adjust thresholds on the `dev` sequences only. To see whether a change holds up elsewhere, draw others that you did not look at while working: `node bench/render.ts mine 501 510 && node bench/run.ts mine`.
