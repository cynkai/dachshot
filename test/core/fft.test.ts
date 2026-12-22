import { expect, test } from 'vitest';
import { FFT, fftOfSize, nextPowerOfTwo } from '../../src/core/fft.ts';
import { random } from '../pictures.ts';

test('matches the definition of the transform', () => {
  const n = 16;
  const rand = random(3);
  const re = Float64Array.from({ length: n }, () => rand() - 0.5);
  const im = Float64Array.from({ length: n }, () => rand() - 0.5);
  const expected = Array.from({ length: n }, (_, k) => {
    let r = 0;
    let i = 0;
    for (let t = 0; t < n; t++) {
      const angle = (-2 * Math.PI * k * t) / n;
      r += re[t] * Math.cos(angle) - im[t] * Math.sin(angle);
      i += re[t] * Math.sin(angle) + im[t] * Math.cos(angle);
    }
    return [r, i];
  });
  new FFT(n).transform(re, im);
  expected.forEach(([r, i], k) => {
    expect(re[k]).toBeCloseTo(r, 10);
    expect(im[k]).toBeCloseTo(i, 10);
  });
});

test('the inverse brings the input back, scaled by the size', () => {
  const rand = random(4);
  const input = Float64Array.from({ length: 256 }, () => rand());
  const re = input.slice();
  const im = new Float64Array(256);
  const fft = fftOfSize(256);
  fft.transform(re, im);
  fft.transform(re, im, true);
  for (let i = 0; i < 256; i++) expect(re[i] / 256).toBeCloseTo(input[i], 10);
});

test('rejects sizes that are not a power of two', () => {
  expect(() => new FFT(12)).toThrow(RangeError);
  expect(nextPowerOfTwo(1000)).toBe(1024);
  expect(nextPowerOfTwo(1024)).toBe(1024);
});
