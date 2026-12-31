import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

export function startAdminDevServer(httpServer) {
  const root = fileURLToPath(new URL('.', import.meta.url));
  return createServer({
    root,
    configLoader: "runner",
    server: {
      middlewareMode: true,
      hmr: { server: httpServer },
      fs: { allow: [root] },
    },
  });
}
