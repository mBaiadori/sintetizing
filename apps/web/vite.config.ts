import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    allowedHosts: ['.ngrok-free.app', '.ngrok-free.dev'],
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
