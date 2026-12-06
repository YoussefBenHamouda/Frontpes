import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vitest/config';

// jsdom provides window + localStorage, which the persisted demo store needs.
export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: { environment: 'jsdom', include: ['src/__tests__/**/*.test.ts'] },
});
