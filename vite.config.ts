import { defineConfig } from 'vite';

// GitHub Pages serves the site from /<repo>/, so CI sets BASE_PATH.
export default defineConfig({
  base: process.env.BASE_PATH ?? './',
  build: { outDir: 'dist', chunkSizeWarningLimit: 2000 },
  test: { include: ['tests/unit/**/*.test.ts'], environment: 'node' },
});
