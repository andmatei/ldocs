import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const rootDir = dirname(fileURLToPath(import.meta.url));
const extSrc = resolve(rootDir, 'src/extension');
const extOut = resolve(rootDir, 'dist/extension');

export default defineConfig({
  root: extSrc,
  base: './',
  plugins: [
    react(),
    {
      name: 'copy-mv3-manifest',
      closeBundle() {
        mkdirSync(extOut, { recursive: true });
        copyFileSync(resolve(extSrc, 'manifest.json'), resolve(extOut, 'manifest.json'));
      },
    },
  ],
  build: {
    outDir: extOut,
    emptyOutDir: true,
    target: 'esnext',
    rollupOptions: {
      input: {
        sidepanel: resolve(extSrc, 'sidepanel.html'),
        'service-worker': resolve(extSrc, 'service-worker.ts'),
      },
      output: {
        entryFileNames: (chunk) =>
          chunk.name === 'service-worker' ? 'service-worker.js' : 'assets/[name]-[hash].js',
      },
    },
  },
});
