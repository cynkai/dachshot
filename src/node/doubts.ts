import { PAGE } from './arguments.ts';
import type { LongImage } from './stitch.ts';

/** Whether the site did not hand out the page. The picture shows what came instead of it. */
export const isRefused = ({ status = 200 }: LongImage): boolean => status >= 400;

/** Whether the picture certainly shows what was asked for, and all of it. */
export const isAll = (long: LongImage): boolean => long.isCertain && !isRefused(long) && !long.frame;

/** Why the picture of a page may show something else than the page. */
export function doubtsOf(long: LongImage): string[] {
  const lines: string[] = [];
  if (isRefused(long)) lines.push(`The site answered with ${long.status}, so this may be something else than the page.${long.status === 404 ? '' : ` Some want you to sign in, or turn away browsers without a window. In your own, you can still capture it: ${PAGE}`}`);
  // In quotes like these, nothing that it says can do anything to a terminal.
  if (long.message) lines.push(`The page said: ${JSON.stringify(long.message.replace(/\s+/g, ' ').trim())}`);
  if (long.frame) lines.push(`Most of this page is one from another site, and that cannot be scrolled from here. This gets all of it: dachshot ${long.frame}`);
  return lines;
}
