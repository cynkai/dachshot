import type { Pixels } from '../src/core/types.ts';
import { PngWriter } from '../src/encode/png.ts';

/** A picture as a file, with a colour profile and a note in it if there are any. */
export async function pngOf({ width, height, data }: Pixels, profile: Uint8Array | null = null, note = ''): Promise<Buffer> {
  const writer = new PngWriter(width, height, profile, note);
  await writer.write(new Uint8ClampedArray(data));
  return Buffer.from(await (await writer.finish()).arrayBuffer());
}
