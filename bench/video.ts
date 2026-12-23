import type { Pixels } from '../src/core/types.ts';

/**
 * Letters as most computers with Windows or Linux draw them: red and blue are a third of a pixel to the side, so
 * that the edges of a letter are never quite grey.
 */
export function fringed({ width, height, data }: Pixels): Pixels {
  const out = new Uint8ClampedArray(data);
  for (let i = 4; i < data.length - 4; i += 4) {
    out[i] = (data[i] * 2 + data[i - 4]) / 3;
    out[i + 2] = (data[i + 2] * 2 + data[i + 6]) / 3;
  }
  return { width, height, data: out };
}

/**
 * What becomes of a screen on its way through a browser. Brightness is kept to within a step or two, but
 * four pixels share one colour.
 */
export function throughVideo({ width, height, data }: Pixels): Pixels {
  const [w, h] = [Math.ceil(width / 2), Math.ceil(height / 2)];
  const light = new Uint8Array(width * height);
  const [blue, red] = [new Float32Array(w * h), new Float32Array(w * h)];
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i++) {
      const [r, g, b] = [data[i * 4], data[i * 4 + 1], data[i * 4 + 2]];
      light[i] = Math.round(16 + 0.1826 * r + 0.6142 * g + 0.062 * b);
      const at = (y >> 1) * w + (x >> 1);
      blue[at] += (-0.1006 * r - 0.3386 * g + 0.4392 * b) / 4;
      red[at] += (0.4392 * r - 0.3989 * g - 0.0403 * b) / 4;
    }
  }
  const out = new Uint8ClampedArray(data.length);
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i++) {
      const at = (y >> 1) * w + (x >> 1);
      const [l, u, v] = [1.1644 * (light[i] - 16), Math.round(blue[at]), Math.round(red[at])];
      out[i * 4] = l + 1.7927 * v;
      out[i * 4 + 1] = l - 0.2132 * u - 0.5329 * v;
      out[i * 4 + 2] = l + 2.1124 * u;
      out[i * 4 + 3] = 255;
    }
  }
  return { width, height, data: out };
}

/** A video has an even number of rows. If a window has one more, Chrome squeezes all of them a little, so that no row is what it was. */
export function squeezed({ width, height, data }: Pixels): Pixels {
  if (height % 2 === 0) return { width, height, data };
  const out = new Uint8ClampedArray(width * (height - 1) * 4);
  for (let y = 0; y < height - 1; y++) {
    const at = Math.max(0, ((y + 0.5) * height) / (height - 1) - 0.5);
    const [row, part] = [Math.floor(at), at % 1];
    for (let i = 0, p = row * width * 4, q = Math.min(height - 1, row + 1) * width * 4, o = y * width * 4; i < width * 4; i++) out[o + i] = data[p + i] * (1 - part) + data[q + i] * part;
  }
  return { width, height: height - 1, data: out };
}
