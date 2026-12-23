import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';

/**
 * The AXUM browser build.
 *
 * A second config rather than a second entry in the first, because the two
 * applications have different roots, different CSP and different asset trees,
 * and a multi-page build would couple their release cycles for no gain.
 *
 * `base: './'` for the same reason the other config has it: this bundle has to
 * run from a path that is not known at build time — a drive whose letter
 * changes, or a subdirectory on a host — and absolute asset paths break both.
 *
 * The `@hx/*` aliases are repeated here deliberately. Importing them from the
 * other config would make AXUM's build fail whenever that file was edited for
 * reasons that have nothing to do with AXUM, and the list is six lines.
 */
export default defineConfig({
  root: fileURLToPath(new URL('./apps/axum', import.meta.url)),
  base: './',
  plugins: [react()],
  resolve: {
    alias: {
      '@hx/core': fileURLToPath(new URL('./packages/core/src/index.ts', import.meta.url)),
      '@hx/storage': fileURLToPath(new URL('./packages/storage/src/index.ts', import.meta.url)),
      '@hx/platform': fileURLToPath(new URL('./packages/platform/src/index.ts', import.meta.url)),
      '@hx/settings': fileURLToPath(new URL('./packages/settings/src/index.ts', import.meta.url)),
      '@hx/guardrails': fileURLToPath(new URL('./packages/guardrails/src/index.ts', import.meta.url)),
      '@hx/link': fileURLToPath(new URL('./packages/link/src/index.ts', import.meta.url)),
      // Listed before the bare specifier: Vite matches aliases by prefix,
      // so the more specific path has to come first or it is never reached.
      '@hx/wire/node': fileURLToPath(new URL('./packages/wire/src/node.ts', import.meta.url)),
      '@hx/wire': fileURLToPath(new URL('./packages/wire/src/index.ts', import.meta.url)),
      '@hx/modelfit': fileURLToPath(new URL('./packages/modelfit/src/index.ts', import.meta.url)),
      '@hx/portable': fileURLToPath(new URL('./packages/portable/src/index.ts', import.meta.url)),
      '@hx/persona': fileURLToPath(new URL('./packages/persona/src/index.ts', import.meta.url)),
      '@hx/axum-persona': fileURLToPath(
        new URL('./packages/axum-persona/src/index.ts', import.meta.url),
      ),
      '@hx/tailnet': fileURLToPath(new URL('./packages/tailnet/src/index.ts', import.meta.url)),
      '@hx/ollama': fileURLToPath(new URL('./packages/ollama/src/index.ts', import.meta.url)),
    },
  },
  build: {
    outDir: fileURLToPath(new URL('./dist-axum', import.meta.url)),
    emptyOutDir: true,
  },
});
