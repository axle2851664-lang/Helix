import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';
import { execSync } from 'node:child_process';

/**
 * The commit this interface was built from, or null if git cannot say.
 *
 * Read once, when this config is evaluated - which for a dev server is the
 * moment it starts. That timing is the whole point: a dev server left
 * running from before a `git reset` keeps serving the commit it started
 * with, and reports it honestly here. See `platform/mismatch.ts`.
 */
function headCommit(): string | null {
  try {
    return execSync('git rev-parse HEAD', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    // No git, or not a checkout. Unknown is a fine answer; a guess is not.
    return null;
  }
}

/**
 * What lets one piece of work use several processor cores.
 *
 * The British voice is made on this computer, and on one core that takes twice
 * as long as saying it. A browser shares memory between threads only with a
 * page that has said it keeps to itself, which Victor does. The same two are in
 * `src-tauri/tauri.conf.json`, for when there is no Vite.
 */
const ISOLATED = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'credentialless',
};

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
  /**
   * When this interface was built, frozen into the bundle.
   *
   * An installed Victor carries the frontend from the day it was built and
   * cannot be changed by pulling source; a dev build is whatever is on disk
   * now. Those two look identical on screen, and telling them apart cost six
   * rounds of debugging: fixes were pulled, rebuilt and verified while an
   * installed copy from days earlier sat in the taskbar showing the old
   * behaviour. The System screen now prints this, so the question "is this
   * even my code" is answered by looking rather than by guessing.
   */
  define: {
    __VICTOR_BUILT_AT__: JSON.stringify(new Date().toISOString()),
    __VICTOR_COMMIT__: JSON.stringify(headCommit()),
  },
  plugins: [react(), {
    /**
     * Vite can open a file in an editor when a web page asks it to, and for a while (8.2.0 to
     * 8.2.4) what it was asked could be made to run anything, on Windows. That is mended
     * in the version used here. Victor never uses it, so it is not there to be asked either.
     */
    name: 'victor-no-editor',
    configureServer: (server) => { server.middlewares.use((request, response, next) => { if (/open-in-editor/i.test(decodeURIComponent((request.url ?? '').replace(/%(?![0-9a-f]{2})/gi, '%25')))) { response.statusCode = 404; response.end(); return; } next(); }); },
  }],
  resolve: {
    alias: {
      '@core': fileURLToPath(new URL('./src/core', import.meta.url)),
      '@platform': fileURLToPath(new URL('./src/platform', import.meta.url)),
      '@ui': fileURLToPath(new URL('./src/ui', import.meta.url)),
      '@types': fileURLToPath(new URL('./src/types', import.meta.url)),
    },
  },
  server: {
    /**
     * Pinned, and it must stay pinned.
     *
     * `src-tauri/tauri.conf.json` hard-codes `devUrl: http://localhost:5173`.
     * Without `strictPort`, a port already in use makes Vite quietly move to
     * 5174 and say so in one line - and the Tauri window then loads 5173,
     * which is whatever stale dev server is still sitting there. The app
     * opens, looks fine, and serves code from a previous checkout.
     *
     * That cost a long debugging session: a native window showing strings
     * from commits back, while a pull, a rebuild and a restart all reported
     * success. Every symptom pointed at the application and none of it was
     * the application.
     *
     * With `strictPort`, Vite refuses to start instead, and the error names
     * the real problem in the terminal where it can be acted on.
     */
    port: 5173,
    strictPort: true,
    headers: ISOLATED,
    // Any page in a browser on this computer can ask this server for a file of the project by
    // name. It answers for none that could hold a key, whatever it is called.
    fs: { deny: ['.env', '.env.*', '*.env', '**/*.{crt,pem,key,pfx}', '**/.git/**', '**/*token*.json', '**/src-tauri/target/**'] },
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
  preview: { headers: ISOLATED },
  // Known from the start. Found while he was first loading the voice, they had
  // the page load again in the middle of it.
  optimizeDeps: { include: ['phonemizer', '@huggingface/transformers'] },
  // The voice loads its model as a part of its own, which only this can hold.
  worker: { format: 'es' },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    /*
      The CSS target, and why it is stated rather than left to default.

      Without this the CSS minifier assumed an ancient browser list and
      "helpfully" rewrote every backdrop-filter into `-webkit-backdrop-filter`
      alone - dropping the standard property on the way. Chromium removed the
      webkit alias, so the shipped stylesheet asked for a blur using the one
      spelling the engine no longer answers to, and every glass surface in
      Victor rendered as flat translucent fill. It looked like a design
      choice. It was a build setting.

      Victor runs in WebView2 on Windows, which is evergreen Chromium, and
      the web build is installed on a phone, so Safari is named too and the
      prefix is still emitted where it is genuinely needed. The hand-written
      `-webkit-` lines are gone with it: having both in the source is what
      let the minifier treat the standard one as an overridden duplicate and
      drop it. Prefixes are the build's job, and now it has the information
      to do it.
    */
    cssTarget: ['chrome114', 'safari16'],
    // For finding faults while developing. In the finished program they were a third of its
    // own size, and all of Victor's source.
    sourcemap: process.env.TAURI_ENV_PLATFORM === undefined || process.env.TAURI_ENV_DEBUG === 'true',
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
  },
});
