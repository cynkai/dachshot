import { existsSync } from 'node:fs';
import { preview } from 'vite';
import type { TestProject } from 'vitest/node';

declare module 'vitest' {
  interface ProvidedContext {
    address: string;
  }
}

export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  if (!existsSync('dist/index.html')) throw new Error('There is no build yet. Run: npm run build');
  const { address, stop } = await serve();
  project.provide('address', address);
  return stop;
}

/** Serves the finished build, or a copy of it, at an address of its own. */
export async function serve(outDir = 'dist'): Promise<{ address: string; stop: () => Promise<void> }> {
  const server = await preview({ build: { outDir }, preview: { port: 0, host: 'localhost' }, logLevel: 'error' });
  const { port } = server.httpServer.address() as { port: number };
  const stop = async (): Promise<void> => {
    if ('closeAllConnections' in server.httpServer) server.httpServer.closeAllConnections();
    await server.close();
  };
  return { address: `http://localhost:${port}/`, stop };
}
