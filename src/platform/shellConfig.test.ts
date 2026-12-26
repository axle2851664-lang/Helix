import { describe, expect, it } from 'vitest';

/**
 * Victor's own Tauri shell configuration.
 *
 * This lives in the application rather than in `@hx/platform` alongside
 * `TauriPlatform`, because it asserts about *this* project's
 * `src-tauri/tauri.conf.json` — its content security policy and its dev
 * server. AXUM will have a shell configuration of its own to assert about, and
 * a shared package that reached up into one application's config directory
 * would be reaching into the wrong one half the time.
 */
describe('the shell configuration', () => {
  /**
   * Moving into the shell is not the moment to open the page to the network.
   * Requests will be made in Rust, where a credential can be held out of the
   * browser context entirely, so the web view's own policy stays closed.
   */
  it('keeps the web view closed to outside origins', async () => {
    const { readFileSync } = await import('node:fs');
    const config = JSON.parse(
      readFileSync(new URL('../../src-tauri/tauri.conf.json', import.meta.url), 'utf8'),
    ) as { app: { security: { csp: string } } };

    const csp = config.app.security.csp;
    expect(csp).toContain("connect-src 'self'");
    expect(csp).not.toContain('https://');
    expect(csp).not.toContain('*');
  });

  it('points the shell at the dev server this project actually uses', async () => {
    const { readFileSync } = await import('node:fs');
    const config = JSON.parse(
      readFileSync(new URL('../../src-tauri/tauri.conf.json', import.meta.url), 'utf8'),
    ) as { build: { devUrl: string; frontendDist: string } };

    expect(config.build.devUrl).toBe('http://localhost:5173');
    expect(config.build.frontendDist).toBe('../dist');
  });
});
