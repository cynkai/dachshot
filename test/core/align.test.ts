import { describe, expect, test } from 'vitest';
import { matchPair, measureRepetition, verify } from '../../src/core/align.ts';
import { grade } from '../../src/core/layout.ts';
import { type Prepared, prepare } from '../../src/core/signature.ts';
import { toStrip } from '../../src/core/strip.ts';
import type { Pixels } from '../../src/core/types.ts';
import { blank, line, page, random, screen, withNoise } from '../pictures.ts';

const content = page(11, 320, 5000);

function ready(image: Pixels): Prepared {
  const strip = toStrip(image);
  const p = prepare(strip, new Uint8Array(strip.data.length), 640);
  p.repetition = measureRepetition(p);
  return p;
}

describe('matching two screenshots', () => {
  test.each([40, 137, 320, 480])('finds an offset of %i px exactly', (offset) => {
    const a = ready(screen(content, 900, 640));
    const b = ready(screen(content, 900 + offset, 640));
    const result = matchPair(a, b);
    expect(result.best?.offset).toBe(offset);
    expect(grade(result, a, b, true)).toBe('exact');
  });

  test('finds a small overlap but asks a person to check it', () => {
    const a = ready(screen(content, 900, 640));
    const b = ready(screen(content, 1460, 640));
    const result = matchPair(a, b);
    expect(result.best?.offset).toBe(560);
    expect(grade(result, a, b, true)).toBe('check');
  });

  test('finds images given in the wrong order', () => {
    const result = matchPair(ready(screen(content, 1200, 640)), ready(screen(content, 900, 640)));
    expect(result.best?.offset).toBe(-300);
  });

  test('copes with lossy compression', () => {
    const a = ready(withNoise(screen(content, 900, 640), 1, 14));
    const b = ready(withNoise(screen(content, 1300, 640), 2, 14));
    const result = matchPair(a, b);
    expect(result.best?.offset).toBe(400);
    expect(grade(result, a, b, true)).toBe('exact');
  });

  test('does not claim that unrelated screenshots belong together', () => {
    for (let seed = 20; seed < 30; seed++) {
      const a = ready(screen(content, 0, 640));
      const b = ready(screen(page(seed, 320, 900), 100, 640));
      expect(grade(matchPair(a, b), a, b, true)).not.toBe('exact');
    }
  });

  test('blank screenshots match nothing', () => {
    const a = ready(blank(320, 640));
    expect(grade(matchPair(a, a), a, a, true)).toBe('none');
  });

  test('is unsure when the same line repeats all the way down', () => {
    const rows = blank(320, 3000);
    for (let y = 10; y < 2980; y += 40) line(rows, random(7), 16, y, 280);
    const a = ready(screen(rows, 0, 640));
    const b = ready(screen(rows, 400, 640));
    expect(a.repetition).toBeGreaterThan(0.7);
    expect(grade(matchPair(a, b), a, b, true)).not.toBe('exact');
  });
});

describe('checking one offset', () => {
  const a = ready(screen(content, 900, 640));
  const b = ready(screen(content, 1200, 640));

  test('identical content agrees completely', () => {
    const m = verify(a, b, 300);
    expect(m.purity).toBeCloseTo(1, 5);
    expect(m.identical).toBeCloseTo(1, 5);
    expect(m.stray).toBe(0);
  });

  test('a wrong offset scores far below the right one', () => {
    expect(verify(a, b, 211).score).toBeLessThan(verify(a, b, 300).score * 0.1);
  });

  test('no shared rows means no evidence', () => {
    expect(verify(a, b, 639)).toMatchObject({ evidence: 0, score: 0, runScore: 0 });
  });
});
