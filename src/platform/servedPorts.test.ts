import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const read = (name: string) =>
  readFileSync(fileURLToPath(new URL(`../../${name}`, import.meta.url)), 'utf8');

/**
 * The ports each application is served on.
 *
 * A browser keys stored data by origin, and the port is part of an origin, so
 * the address an application is served on decides which data it can see. Two
 * faults follow from getting this wrong, and both look like data loss rather
 * than configuration: serving one application on two ports splits its storage
 * in half, and serving two applications on one port has them reading each
 * other's.
 *
 * Neither announces itself. The screen simply comes up empty.
 */
describe('the ports these applications are served on', () => {
  const victor = read('vite.config.ts');
  const axum = read('vite.axum.config.ts');

  it('serves Victor the same way whether built or not', () => {
    expect(victor).toMatch(/preview:\s*\{\s*port:\s*5173,\s*strictPort:\s*true\s*\}/);
    expect(victor).toMatch(/server:\s*\{\s*port:\s*5173,\s*strictPort:\s*true,/);
  });

  it('serves Axum the same way whether built or not', () => {
    expect(axum).toMatch(/server:\s*\{\s*port:\s*5174,\s*strictPort:\s*true\s*\}/);
    expect(axum).toMatch(/preview:\s*\{\s*port:\s*5174,\s*strictPort:\s*true\s*\}/);
  });

  /** And never the same port as each other, which would merge their storage. */
  it('keeps the two applications apart', () => {
    const ports = (config: string) => new Set([...config.matchAll(/port:\s*(\d+)/g)].map((m) => m[1]));
    const shared = [...ports(victor)].filter((port) => ports(axum).has(port));
    expect(shared).toEqual([]);
  });
});
