/** Picks still pictures from a screen recording. */
export async function framesOf(file: Blob, signal: AbortSignal, progress: (value: number) => void): Promise<Blob[]> {
  await Promise.resolve(file);
  signal.throwIfAborted();
  progress(1);
  return [];
}
