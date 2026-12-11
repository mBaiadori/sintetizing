import fs from 'node:fs';
import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

function devPwaPlugin(): Plugin {
  const isDevPwa = process.env.VITE_DEV_PWA === '1';
  const noopSw = `
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});
`;
  const applyDevMiddlewares = (server: {
    middlewares: {
      use: (
        route: string,
        handler: (
          req: unknown,
          res: { setHeader: (k: string, v: string) => void; end: (body: string) => void },
        ) => void,
      ) => void;
    };
  }) => {
    server.middlewares.use('/manifest.webmanifest', (_req, res) => {
      const devManifest = path.resolve(__dirname, 'public/manifest.dev.webmanifest');
      res.setHeader('Content-Type', 'application/manifest+json');
      res.setHeader('Cache-Control', 'no-store');
      res.end(fs.readFileSync(devManifest, 'utf-8'));
    });
    server.middlewares.use('/sw.js', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript');
      res.setHeader('Cache-Control', 'no-store');
      res.end(noopSw);
    });
  };

  return {
    name: 'dev-pwa-manifest',
    apply(_config, { command }) {
      return command === 'serve' || isDevPwa;
    },
    configureServer(server) {
      applyDevMiddlewares(server);
    },
    configurePreviewServer(server) {
      if (!isDevPwa) return;
      applyDevMiddlewares(server);
    },
    transformIndexHtml(html) {
      return html.replace('/icon-192.svg', '/icon-192-dev.svg');
    },
  };
}

function pwaCacheVersionPlugin(): Plugin {
  const isDevPwa = process.env.VITE_DEV_PWA === '1';
  return {
    name: 'pwa-cache-version',
    apply: 'build',
    closeBundle() {
      if (isDevPwa) return;
      const rootPkgPath = path.resolve(__dirname, '../../package.json');
      const distSwPath = path.resolve(__dirname, 'dist/sw.js');
      if (!fs.existsSync(rootPkgPath) || !fs.existsSync(distSwPath)) return;
      const { version } = JSON.parse(fs.readFileSync(rootPkgPath, 'utf-8')) as { version: string };
      const swContent = fs.readFileSync(distSwPath, 'utf-8');
      const updated = swContent.replace(
        /const CACHE_NAME = '[^']+';/,
        `const CACHE_NAME = 'sintetize-pwa-v${version}';`,
      );
      fs.writeFileSync(distSwPath, updated, 'utf-8');
    },
  };
}

export default defineConfig({
  define: {
    __DEV_PWA__: JSON.stringify(process.env.VITE_DEV_PWA === '1'),
  },
  plugins: [react(), tailwindcss(), devPwaPlugin(), pwaCacheVersionPlugin()],
  server: {
    allowedHosts: ['.trycloudflare.com', 'sintetize.app', '.sintetize.app'],
    proxy: {
      '/push': {
        target: 'http://127.0.0.1:8080',
        changeOrigin: true,
      },
      '/relay': {
        target: 'ws://127.0.0.1:8080',
        ws: true,
        changeOrigin: true,
      },
      '/media': {
        target: 'http://127.0.0.1:8787',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/media/, ''),
      },
    },
  },
  optimizeDeps: {
    exclude: [
      '@sintetizing/wire',
      '@sintetizing/domain',
      '@sintetizing/storage',
      '@sintetizing/network',
    ],
  },
});
