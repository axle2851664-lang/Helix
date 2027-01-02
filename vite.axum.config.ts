import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';

/**
 * The Axum browser build.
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
 * other config would make Axum's build fail whenever that file was edited for
 * reasons that have nothing to do with Axum, and the list is six lines.
 */
export default defineConfig({
  root: fileURLToPath(new URL('./apps/axum', import.meta.url)),
  base: './',
  plugins: [react()],
  resolve: {
    alias: {
      '@hx/core': fileURLToPath(new URL('./packages/core/src/index.ts', import.meta.url)),
      '@hx/speech': fileURLToPath(new URL('./packages/speech/src/index.ts', import.meta.url)),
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
  /**
   * A fixed port, and a refusal to move off it.
   *
   * Axum keeps its encrypted profile in the browser's origin storage, and an
   * origin includes the port. Vite's default is 5173, which Victor already
   * uses, so Axum would quietly start on whichever port happened to be free —
   * a different origin, an empty profile, and a passphrase that no longer
   * opens anything. Nothing would say why.
   *
   * `strictPort` is the other half. Without it the same drift happens the
   * moment 5174 is busy, which is exactly when nobody is watching the
   * terminal. Refusing to start says what is wrong; starting elsewhere looks
   * like the profile has been lost.
   */
  server: { port: 5174, strictPort: true },
  preview: { port: 5174, strictPort: true },

  build: {
    outDir: fileURLToPath(new URL('./dist-axum', import.meta.url)),
    emptyOutDir: true,
  },
});
