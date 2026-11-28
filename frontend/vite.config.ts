import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';

// Two pages: the live demo (/) and the real-phone snatch demo (/snatch). FastAPI serves dist/
// (hashed asset names, so a CDN can never mix an old and a new file).
const backend = process.env.LEMON_BACKEND ?? 'http://127.0.0.1:3300';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    rollupOptions: { input: { live: 'index.html', snatch: 'snatch.html' } },
    chunkSizeWarningLimit: 1000,   // the 3D map (three.js) is one lazy chunk, loaded only when 3D is switched on
  },
  server: {
    proxy: {
      '/ws': { target: backend.replace(/^http/, 'ws'), ws: true },
      '/api': backend,
      '/static': backend,
      '/audio-worklet.js': backend,
      '/favicon.svg': backend,
    },
  },
});
