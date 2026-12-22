const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

/** CRC-32 as used by PNG and ZIP. Pass the previous result to continue over several pieces. */
export function crc32(bytes: Uint8Array, previous = 0): number {
  let c = ~previous;
  for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return ~c >>> 0;
}

export function ascii(text: string): Uint8Array {
  return Uint8Array.from(text, (ch) => ch.charCodeAt(0));
}

export function concat(parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/** Compresses to the zlib format while the input is still being produced. */
export class Deflater {
  readonly chunks: Uint8Array<ArrayBuffer>[] = [];
  private readonly writer: WritableStreamDefaultWriter<BufferSource>;
  private readonly drained: Promise<void>;

  constructor() {
    const stream = new CompressionStream('deflate');
    this.writer = stream.writable.getWriter();
    this.drained = this.drain(stream.readable.getReader() as ReadableStreamDefaultReader<Uint8Array<ArrayBuffer>>);
    // Failures surface in `write` or `finish`. Without this, they would also count as unhandled.
    this.drained.catch(() => {});
  }

  /** The buffer may be reused as soon as the promise resolves. */
  async write(bytes: Uint8Array<ArrayBuffer>): Promise<void> {
    await this.writer.write(bytes);
  }

  async finish(): Promise<Uint8Array<ArrayBuffer>[]> {
    await this.writer.close();
    await this.drained;
    return this.chunks;
  }

  private async drain(reader: ReadableStreamDefaultReader<Uint8Array<ArrayBuffer>>): Promise<void> {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return;
      this.chunks.push(value);
    }
  }
}

/** Takes a picture from top to bottom, any number of rows at a time. */
export interface RowWriter {
  /** RGBA pixels of whole rows. The buffer may be reused once the promise resolves. */
  write(rgba: Uint8ClampedArray): Promise<void>;
  finish(): Promise<Blob>;
}
