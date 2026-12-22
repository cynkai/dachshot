import { crc32 } from './bytes.ts';

/** Packs files that are already compressed, such as images, into one ZIP. */
export async function zip(files: { name: string; blob: Blob }[]): Promise<Blob> {
  const parts: BlobPart[] = [];
  const directory: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0;
  for (const { name, blob } of files) {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const title = new TextEncoder().encode(name);
    // The fields that both kinds of header have in common.
    const shared = new Uint8Array(26);
    const view = new DataView(shared.buffer);
    view.setUint16(0, 20, true); // version needed to extract
    view.setUint16(2, 0x0800, true); // file names are UTF-8
    view.setUint16(8, 0x0021, true); // 1 January 1980, so that the archive does not tell when it was made
    view.setUint32(10, crc32(bytes), true);
    view.setUint32(14, bytes.length, true);
    view.setUint32(18, bytes.length, true);
    view.setUint16(22, title.length, true);

    const local = new Uint8Array(30 + title.length);
    local.set([0x50, 0x4b, 3, 4]);
    local.set(shared, 4);
    local.set(title, 30);
    parts.push(local, blob);

    const entry = new Uint8Array(46 + title.length);
    entry.set([0x50, 0x4b, 1, 2, 20, 0]);
    entry.set(shared, 6);
    new DataView(entry.buffer).setUint32(42, offset, true);
    entry.set(title, 46);
    directory.push(entry);
    offset += local.length + bytes.length;
  }
  const size = directory.reduce((n, d) => n + d.length, 0);
  const end = new Uint8Array(22);
  const view = new DataView(end.buffer);
  end.set([0x50, 0x4b, 5, 6]);
  view.setUint16(8, files.length, true);
  view.setUint16(10, files.length, true);
  view.setUint32(12, size, true);
  view.setUint32(16, offset, true);
  return new Blob([...parts, ...directory, end], { type: 'application/zip' });
}
