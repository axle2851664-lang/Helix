import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const read = (name: string) =>
  readFileSync(fileURLToPath(new URL(`../../../${name}`, import.meta.url)), 'utf8');

/**
 * Where Axum is served from, which decides where its profile lives.
 *
 * The browser keys origin storage by scheme, host *and* port, so the address
 * Axum is served on is part of the identity of its encrypted profile. A port
 * that moves is a profile that disappears, with nothing on screen to say so —
 * which is why it is pinned, and why that is worth a test rather than a
 * comment alone.
 */
describe('the address Axum is served on', () => {
  const config = read('vite.axum.config.ts');

  it('is fixed, and refuses to move when the port is taken', () => {
    expect(config).toMatch(/server:\s*\{\s*port:\s*5174,\s*strictPort:\s*true\s*\}/);
    expect(config).toMatch(/preview:\s*\{\s*port:\s*5174,\s*strictPort:\s*true\s*\}/);
  });

  /**
   * And not the one Victor uses. Sharing a port would mean sharing an origin:
   * each would be served whichever application started first, and they would
   * be looking at one another's stored data.
   */
  it('is not the port the other application serves on', () => {
    const victor = read('vite.config.ts');
    const port = /port:\s*(\d+)/.exec(victor)?.[1] ?? '5173';
    expect(port).not.toBe('5174');
  });
});
