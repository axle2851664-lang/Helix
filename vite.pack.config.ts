import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vite';

/**
 * Bundling the drive-packing script so it can actually be run.
 *
 * The logic lives in TypeScript, inside a workspace whose packages resolve to
 * `.ts` sources, which plain Node cannot load. Rather than keep a second copy
 * of it in JavaScript — two copies that agree the day they are written — the
 * script is bundled with the same tool and the same aliases the application
 * uses, into one file Node can run.
 */
export default defineConfig({
  resolve: {
    alias: {
      '@hx/core': fileURLToPath(new URL('./packages/core/src/index.ts', import.meta.url)),
      '@hx/storage': fileURLToPath(new URL('./packages/storage/src/index.ts', import.meta.url)),
      '@hx/platform': fileURLToPath(new URL('./packages/platform/src/index.ts', import.meta.url)),
      '@hx/modelfit': fileURLToPath(new URL('./packages/modelfit/src/index.ts', import.meta.url)),
    },
  },
  build: {
    outDir: 'dist-pack',
    emptyOutDir: true,
    target: 'node22',
    ssr: true,
    lib: {
      entry: fileURLToPath(new URL('./apps/axum/src/drive/run-pack.ts', import.meta.url)),
      formats: ['es'],
    },
    rollupOptions: {
      // Node's own modules are never bundled.
      external: [/^node:/],
    },
  },
});
