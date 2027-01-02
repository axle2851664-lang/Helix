import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';

/**
 * Victor build configuration.
 *
 * `base: './'` is deliberate and load-bearing: Victor must run from a portable
 * drive whose letter can change (E:\Victor -> F:\Victor) and, in a later phase,
 * from inside a Tauri WebView. Absolute asset paths would break both.
 * See docs/PORTABLE.md.
 */
export default defineConfig({
  base: './',
  plugins: [react()],
  resolve: {
    alias: {
      // The workspace package, aliased explicitly rather than left to node
      // resolution. npm links it into node_modules, but its entry point is
      // TypeScript source, and an explicit alias keeps it on Vite's normal
      // transform path instead of its dependency-prebundling path.
      '@hx/core': fileURLToPath(new URL('./packages/core/src/index.ts', import.meta.url)),
      '@hx/speech': fileURLToPath(new URL('./packages/speech/src/index.ts', import.meta.url)),
      '@hx/storage': fileURLToPath(
        new URL('./packages/storage/src/index.ts', import.meta.url),
      ),
      '@hx/platform': fileURLToPath(
        new URL('./packages/platform/src/index.ts', import.meta.url),
      ),
      '@hx/settings': fileURLToPath(
        new URL('./packages/settings/src/index.ts', import.meta.url),
      ),
      '@hx/guardrails': fileURLToPath(
        new URL('./packages/guardrails/src/index.ts', import.meta.url),
      ),
      '@hx/link': fileURLToPath(new URL('./packages/link/src/index.ts', import.meta.url)),
      // Listed before the bare specifier: Vite matches aliases by prefix,
      // so the more specific path has to come first or it is never reached.
      '@hx/wire/node': fileURLToPath(new URL('./packages/wire/src/node.ts', import.meta.url)),
      '@hx/wire': fileURLToPath(new URL('./packages/wire/src/index.ts', import.meta.url)),
      '@hx/modelfit': fileURLToPath(new URL('./packages/modelfit/src/index.ts', import.meta.url)),
      '@hx/portable': fileURLToPath(new URL('./packages/portable/src/index.ts', import.meta.url)),
      '@hx/persona': fileURLToPath(new URL('./packages/persona/src/index.ts', import.meta.url)),
      '@hx/axum-persona': fileURLToPath(new URL('./packages/axum-persona/src/index.ts', import.meta.url)),
      '@hx/axum-app': fileURLToPath(new URL('./apps/axum/src/index.ts', import.meta.url)),
      '@hx/tailnet': fileURLToPath(new URL('./packages/tailnet/src/index.ts', import.meta.url)),
      '@hx/ollama': fileURLToPath(new URL('./packages/ollama/src/index.ts', import.meta.url)),
      '@core': fileURLToPath(new URL('./src/core', import.meta.url)),
      '@ui': fileURLToPath(new URL('./src/ui', import.meta.url)),
      '@types': fileURLToPath(new URL('./src/types', import.meta.url)),
    },
  },
  /**
   * One port for both ways of serving Victor, and a refusal to move off it.
   *
   * The browser keys stored data by origin, and an origin includes the port.
   * The dev server took 5173 while `vite preview` defaulted to 4173, so the
   * same application served two different stores: everything saved while
   * developing was invisible to the built version, and looked lost. They are
   * now the same origin, so it makes no difference which one is running.
   *
   * `strictPort` because the alternative is worse than failing. Vite's default
   * is to pick the next free port, which silently produces a third origin and
   * a third empty store, at the exact moment nobody is reading the terminal.
   */
  preview: { port: 5173, strictPort: true },

  server: {
    port: 5173,
    strictPort: true,
    watch: {
      // Vendored assets: multi-megabyte, never hand-edited, and watching them
      // crashes the dev server with EBUSY while the fetch script writes them.
      // Every vendored folder must be listed here - onnx was missed when it
      // was added, and the server died the next time the script ran.
      ignored: [
        '**/public/mediapipe/**',
        '**/public/models/**',
        '**/public/onnx/**',
        '**/public/pdfjs/**',
        // The Rust tree, for the same reason and worse. `target` runs to
        // several gigabytes, and cargo rewrites executables inside it while
        // the dev server is running, so watching it fails with EBUSY and
        // takes the server down in the middle of a build. Tauri watches
        // src-tauri itself; Vite has no business in there at all.
        '**/src-tauri/**',
      ],
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    sourcemap: true,
  },
  test: {
    environment: 'node',
    // Shared packages are tested by the same run as the application. One
    // command, one count: a package whose tests needed a second invocation
    // would be a package whose tests stop being run.
    include: [
      'src/**/*.test.ts',
      'src/**/*.test.tsx',
      'packages/*/src/**/*.test.ts',
      'packages/*/src/**/*.test.tsx',
      'apps/*/src/**/*.test.ts',
      'apps/*/src/**/*.test.tsx',
    ],
  },
});
