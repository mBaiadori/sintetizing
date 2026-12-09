import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    allowedHosts: ['.trycloudflare.com'],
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
