import { describe, expect, it } from 'vitest';
import { inNaturalOrder } from '../../src/app/files.ts';

const sorted = (...files: [string, number?][]): string[] => inNaturalOrder(files.map(([name, lastModified = 0]) => ({ name, lastModified }))).map((f) => f.name);

describe('inNaturalOrder', () => {
  it('counts instead of comparing letters', () => {
    expect(sorted(['IMG_10.PNG'], ['IMG_9.PNG'], ['IMG_100.PNG'])).toEqual(['IMG_9.PNG', 'IMG_10.PNG', 'IMG_100.PNG']);
    expect(sorted(['10.png'], ['2.png'])).toEqual(['2.png', '10.png']);
  });

  it('reads the time in the names of Android and messenger files', () => {
    expect(sorted(['Screenshot_20261222-091902_Chrome.png'], ['Screenshot_20261222-091834_Chrome.png'])).toEqual(['Screenshot_20261222-091834_Chrome.png', 'Screenshot_20261222-091902_Chrome.png']);
    // The first of several files has no number of its own.
    expect(sorted(['KakaoTalk_20261222_0918_01.jpg'], ['KakaoTalk_20261222_0918_02.jpg'], ['KakaoTalk_20261222_0918.jpg'])).toEqual([
      'KakaoTalk_20261222_0918.jpg',
      'KakaoTalk_20261222_0918_01.jpg',
      'KakaoTalk_20261222_0918_02.jpg',
    ]);
  });

  it('goes by date when the names say nothing', () => {
    expect(sorted(['B7C1.jpeg', 20], ['A0F2.jpeg', 30], ['60D4.jpeg', 10])).toEqual(['60D4.jpeg', 'B7C1.jpeg', 'A0F2.jpeg']);
  });

  it('keeps the order it was given when there is nothing to go by', () => {
    expect(sorted(['image.png', 5], ['image.png', 5], ['image.png', 5])).toHaveLength(3);
    expect(sorted(['b.png', 5], ['a.png', 5])).toEqual(['b.png', 'a.png']);
  });
});
