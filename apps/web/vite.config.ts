import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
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
