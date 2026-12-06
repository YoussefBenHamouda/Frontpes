import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/** Splits third-party code into stable, cacheable chunks (each well under 500 kB). */
const VENDOR_CHUNKS: readonly (readonly [chunk: string, packages: readonly string[]])[] = [
  ['react', ['react', 'react-dom', 'scheduler']],
  ['charts', ['recharts', 'recharts-scale', 'react-smooth']],
  ['charts-d3', ['victory-vendor', 'd3-', 'internmap']],
  ['charts-utils', ['lodash', 'decimal.js-light', 'eventemitter3', 'tiny-invariant', 'clsx', 'fast-equals', 'react-is', 'prop-types', 'dom-helpers', 'react-transition-group']],
  ['icons', ['lucide-react']],
  ['state', ['zustand']],
  // WebGL engine: only the Grid Map scene (a dynamic import) loads it.
  ['three', ['three']],
];

function chunkFor(id: string): string | undefined {
  const marker = 'node_modules/';
  const normalized = id.split('\\').join('/');
  const index = normalized.lastIndexOf(marker);
  if (index === -1) return undefined;
  const path = normalized.slice(index + marker.length);
  for (const [chunk, packages] of VENDOR_CHUNKS) {
    if (packages.some((name) => (name.endsWith('-') ? path.startsWith(name) : path === name || path.startsWith(`${name}/`)))) return chunk;
  }
  return 'vendor';
}

export default defineConfig({
  // GitHub Pages serves the app under /<repo>/; the deploy workflow sets VITE_BASE. The hash router needs no rewrites.
  base: process.env.VITE_BASE ?? '/',
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    port: 5173,
    strictPort: false,
  },
  build: {
    target: 'es2022',
    sourcemap: true,
    // `three` is the largest vendor chunk (~0.6 MB); it loads only with the Grid Map scene.
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      output: {
        manualChunks: chunkFor,
      },
    },
  },
});
