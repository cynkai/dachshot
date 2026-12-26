const PAPER = [255, 255, 255];
export const GROUND = [206, 214, 223];
const LINE = [139, 151, 166];

/**
 * Colour of one pixel of the mark that stands where something is missing: two jagged lines, like the
 * break in the axis of a chart. It needs no words, so it reads the same in every language.
 */
export function markColor(width: number, height: number, x: number, y: number): number[] {
  const period = height * 0.9;
  const tooth = Math.abs((((x - width / 2) / period) % 1) + (x < width / 2 ? 1 : 0) - 0.5) * 2;
  const jag = (tooth - 0.5) * height * 0.28;
  const upper = height * 0.3 + jag;
  const lower = height * 0.7 + jag;
  const thick = Math.max(1, height * 0.035);
  if (Math.abs(y - upper) < thick || Math.abs(y - lower) < thick) return LINE;
  return y > upper && y < lower ? PAPER : GROUND;
}

/** Paints rows `from..from + rows` of a mark into RGBA pixels. */
export function paintMark(rgba: Uint8ClampedArray, width: number, height: number, from: number, rows: number): void {
  for (let row = 0, p = 0; row < rows; row++) {
    for (let x = 0; x < width; x++, p += 4) {
      const [r, g, b] = markColor(width, height, x, from + row);
      rgba[p] = r;
      rgba[p + 1] = g;
      rgba[p + 2] = b;
      rgba[p + 3] = 255;
    }
  }
}
