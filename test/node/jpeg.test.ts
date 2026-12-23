import { expect, test } from 'vitest';
import type { Pixels } from '../../src/core/types.ts';
import { JpegWriter } from '../../src/encode/jpeg.ts';
import { readJpeg } from '../../src/node/jpeg.ts';
import { page } from '../pictures.ts';

/** Four fields, 40 x 36 pixels, written by libjpeg. With each of them, what libjpeg itself sees in the middle of the fields. */
const FILES: [string, number[][], string][] = [
  ['4:2:2', [[210, 40, 49], [40, 170, 80], [50, 80, 200], [128, 128, 128]], '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCAAkACgDASEAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/xAAXEAEAAwAAAAAAAAAAAAAAAAAAFGKh/8QAGgEAAwEBAQEAAAAAAAAAAAAABgcIAgEECf/EADgRAAEBAQcQCwAAAAAAAAAAAAAREgEFBggTF2QCFUFDREVhYoGCg6PBwsPiFBYhIyRCUaGi4eP/2gAMAwEAAhEDEQA/AI+F+XAFNdcJCjA3r03CA0SCTIYPr2FNdcJCjA3r03CA0SCSmbTSbTT0mupur5y6p46BrfzE2mrBCvgUf2BlZJLxDba+VERMZ31FjDV95xej93ISDVltptnBUIjGFVsJ2oV8ApWrH9vsWPUqkfHmIqLMPUFzKmHdzZ+6ET0WzJtAVAQkMFWi8C5lTDu5s/dCJ6LZk2gKgIT/2Q=='],
  ['progressive, 4:2:0', [[210, 40, 49], [40, 170, 80], [50, 80, 202], [129, 127, 130]], '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wgARCAAkACgDASIAAhEBAxEB/8QAFgABAQEAAAAAAAAAAAAAAAAAAAYD/8QAGQEAAgMBAAAAAAAAAAAAAAAABgcABAUB/9oADAMBAAIQAxAAAAGPA+8FNM00UAdUEoyNho62EVdD1TJqH6cKG9RXQKaICmj/AP/EABYQAQEBAAAAAAAAAAAAAAAAABIAMP/aAAgBAQABBQLJznCGf//EACsRAAABCAgHAAAAAAAAAAAAADEAAQMEBRAREgIHFBUWQUKhRFFSU4LC0f/aAAgBAwEBPwEqwOF8/V2I2p3dqPwk6wkbELceaUMhEIciu1V6NzuVNTv/xAAnEQAAAgUNAAAAAAAAAAAAAAAFEAABBBETAgMSFUFDUVNhgaHB0f/aAAgBAgEBPwE6jD8vlfqCways1CFIc99q9EgTeBDt3v0X/8QAFBABAAAAAAAAAAAAAAAAAAAAQP/aAAgBAQAGPwJP/8QAFhABAQEAAAAAAAAAAAAAAAAAcQAw/9oACAEBAAE/IchCEpZ//9oADAMBAAIAAwAAABABf/zrP+MD/8QAHxEAAQIGAwAAAAAAAAAAAAAAERAhAAEgMUHBUdHw/9oACAEDAQE/EKJN5o9kgZhIhcgNmPbsTVtP/8QAHREAAQMFAQAAAAAAAAAAAAAAAQAhMRAgUWHR8P/aAAgBAgEBPxBCv2zwchkk5K9ie2d//8QAFxAAAwEAAAAAAAAAAAAAAAAAABHwMP/aAAgBAQABPxDK2Wy2Wi1n/9k='],
  ['with restart markers', [[210, 40, 49], [40, 170, 80], [50, 80, 202], [129, 127, 130]], '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCAAkACgDASIAAhEBAxEB/8QAFwABAQEBAAAAAAAAAAAAAAAAAAcEBf/EABcQAQADAAAAAAAAAAAAAAAAAAAUYqH/xAAaAQACAgMAAAAAAAAAAAAAAAAGBwAIAwQF/8QAOBEAAAMDBgYTAAAAAAAAAAAAAAERAgYSAwQFEzGiFBYhVNHSCBUXIjJBQ0RFUVJTgYKDocHCw//dAAQAAf/aAAwDAQACEQMRAD8Aj4Bfi8A//9CPqamSmgAgR7IHov1vyH//0eYAAhWQf//Si02mk2msoeWIzvZtfb1hm3Rnozu5J6g//9OLTaasEK+IquYxex26KoyowSRhiiXfNHZClpn1mOfP6QnL4Q7eN1tUsOQmUiSLgEyqwlaqJk4x/9TNCvg0jQwCbdn3PSBjFqiu5vNaR//VhgC1oXg//9aGLmBrv3zbz/UD1Ecp4fI//9cAgg//2Q=='],
  ['grey', [[92, 92, 92], [121, 121, 121], [85, 85, 85], [128, 128, 128]], '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/wAALCAAkACgBAREA/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/xAAXEAEAAwAAAAAAAAAAAAAAAAAAFGKh/9oACAEBAAA/AI+CmiZApolM2mk2mk2mrBCvhCviKguYhgLmP//Z'],
];

const colorAt = ({ width, data }: Pixels, x: number, y: number): number[] => [...data.slice((y * width + x) * 4, (y * width + x) * 4 + 3)];

test.each(FILES)('reads a JPEG: %s', (_, colors, file) => {
  const image = readJpeg(Buffer.from(file, 'base64'));
  expect([image.width, image.height, image.profile]).toEqual([40, 36, null]);
  for (const [k, [x, y]] of [[8, 8], [33, 8], [8, 29], [33, 29]].entries()) {
    for (const [c, value] of colorAt(image, x, y).entries()) expect(Math.abs(value - colors[k][c])).toBeLessThanOrEqual(2);
  }
});

test.each([[1, 1], [17, 9], [160, 243]])('reads what is written here: %i x %i pixels', async (width, height) => {
  const image = page(4, width, height);
  const writer = new JpegWriter(width, height, 95, new Uint8Array(70_000).fill(7));
  await writer.write(new Uint8ClampedArray(image.data));
  const back = readJpeg(new Uint8Array(await (await writer.finish()).arrayBuffer()));
  expect([back.width, back.height]).toEqual([width, height]);
  // A colour profile that takes more than one part of the file.
  expect(back.profile).toEqual(new Uint8Array(70_000).fill(7));
  const off = back.data.reduce((sum, value, i) => sum + Math.abs(value - image.data[i]), 0) / back.data.length;
  expect(off).toBeLessThan(3);
});

test('says so if a file is damaged', () => {
  const file = Buffer.from(FILES[1][2], 'base64');
  expect(() => readJpeg(file.subarray(0, 150))).toThrow('damaged');
  expect(() => readJpeg(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]))).toThrow('damaged');
});
