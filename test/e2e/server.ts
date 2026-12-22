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
  const server = await preview({ preview: { port: 0, host: 'localhost' }, logLevel: 'error' });
  const { port } = server.httpServer.address() as { port: number };
  project.provide('address', `http://localhost:${port}/`);
  return () => server.close();
}
