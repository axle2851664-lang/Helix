import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '..', '..');
const dock = readFileSync(join(ROOT, 'src-tauri', 'src', 'dock.rs'), 'utf8');

/**
 * The sphere cannot be left somewhere you cannot reach it.
 *
 * `dock_remember` used to save exactly where the sphere was dropped.
 * Dragged past the screen edge, that is what got written down - and
 * the sphere sat as a sliver for the rest of the session, too small
 * to grab and too small to right-click, until the next launch fixed
 * it on the way in.
 *
 * Checked at the source level because the decision needs an
 * AppHandle and a real monitor layout, neither of which exists here.
 * The geometry itself is tested properly: `settle` has its own unit
 * tests, and those are what prove the correction is right. This only
 * proves it is APPLIED at the moment a drag ends.
 */
describe('a dropped sphere is settled before it is remembered', () => {
  const body = (() => {
    const at = dock.indexOf('pub fn dock_remember(');
    expect(at, 'dock_remember not found').toBeGreaterThan(-1);
    return dock.slice(at, at + 1800);
  })();

  it('settles the dropped position', () => {
    expect(body).toContain('on_screen(');
  });

  /* Saving the raw drop is the bug this exists to prevent. */
  it('does not remember the raw dropped position', () => {
    expect(body).not.toContain('remember(Spot { x: position.x, y: position.y })');
  });

  it('remembers the settled position instead', () => {
    expect(body).toContain('remember(settled)');
  });

  /*
    Settling the stored value alone would leave the window itself
    off-screen until the next launch - correct on disk, unreachable
    on screen.
  */
  it('moves the window too, not just the saved value', () => {
    const settles = body.indexOf('on_screen(');
    const moves = body.indexOf('set_position(');
    expect(moves).toBeGreaterThan(settles);
  });

  it('still refuses to save while the menu has widened the window', () => {
    expect(body).toContain('DOCK_WIDTH + 1.0');
  });
});
