# Security

Dachshot has no server and no accounts. Screenshots are opened, joined and saved inside the browser.

## What it protects against

| Threat | How | Where |
|---|---|---|
| Screenshots are sent somewhere, on purpose or by mistake | The Content Security Policy forbids the page and its worker every connection (`connect-src 'none'`), and pictures, scripts and styles from other places | `vite.config.ts`, checked by `test/e2e/offline.e2e.ts` |
| Hidden names are recovered from the saved file | The mosaic is made of random tiles around one average colour. It is not made from the pixels underneath, which are overwritten before the file is written | `src/core/cover.ts`, checked by `test/e2e/join.e2e.ts` |
| Something that was cut away is still in the file | Files are written anew from the rows and columns that stay | `src/worker/engine.ts`, checked by `test/e2e/cut.e2e.ts` |
| A hidden spot shows on the neighbouring screenshot | Where screenshots overlap, the same spot is hidden on each of them | `coversFor` in `src/core/cover.ts` |
| Shared screenshots stay on the phone | Pictures that arrive through the Android share menu are deleted from the cache as soon as the page has opened them | `src/offline/` |
| Code from a dependency ends up in the page | There are no dependencies at run time, and development tools are pinned to exact versions | `package.json` |
| The build is tampered with | Actions are pinned to commit SHAs, checkouts keep no credentials, and only the deploy job may write to Pages | `.github/workflows/ci.yml` |

## Out of scope

- **Names that were not found.** The search for identical things can overlook one. Look through the result before you share it.
- **What else identifies somebody.** Writing style, times and places stay visible unless you hide them.
- **The device itself.** Browser extensions and other apps may be able to see what is on the screen.

## Reporting a vulnerability

Please do not post details in a public issue. Use the **Security** tab of this repository and choose **Report a vulnerability**. If that option is not shown, open an issue titled "Security contact" without any details.

Only the version on the `main` branch is supported.
