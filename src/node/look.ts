import type { Look } from './chrome.ts';

/** What a PNG says about the window that a page was open in. There is no address in it: a picture can go anywhere. */
export const noteOf = ({ width, height, scale, phone, dark }: Look): string => JSON.stringify({ width, height, scale, phone, dark });

/** Reads it again. Anybody can have written anything there. */
export function lookOf(note: string | undefined): Look | undefined {
  try {
    const { width, height, scale, phone, dark } = JSON.parse(note ?? 'null');
    const isSize = (value: unknown, least: number, most: number): boolean => typeof value === 'number' && value >= least && value <= most;
    if (isSize(width, 50, 10_000) && isSize(height, 50, 10_000) && isSize(scale, 0.1, 10)) return { width, height, scale, phone: phone === true, dark: dark === true };
  } catch {
    // Then it is not known.
  }
  return undefined;
}
