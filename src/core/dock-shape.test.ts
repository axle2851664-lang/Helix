import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '..', '..');
const dock = readFileSync(join(ROOT, 'src-tauri', 'src', 'dock.rs'), 'utf8');

/**
 * The sphere's window is cut to its circle, and the cut is lifted
 * while the right-click menu is open.
 *
 * Both halves are load-bearing and the second is the one that bites.
 * The window GROWS to hold the menu, so a region cut for the 132px
 * sphere clips the menu out of existence - invisible and unclickable,
 * which is worse than the dead corners the region exists to fix. That
 * was nearly shipped; this is here so it cannot be shipped quietly.
 */
describe('the sphere window is shaped, and unshaped for its menu', () => {
  it('cuts the window to an ellipse', () => {
    expect(dock).toContain('CreateEllipticRgn');
  });

  it('applies the shape when the window is created', () => {
    const at = dock.indexOf('fn ensure(');
    expect(dock.slice(at, at + 900)).toContain('round_the_window');
  });

  /* ensure() returns an existing window untouched, so creation alone
     is not enough - a scale change between shows leaves it stale. */
  it('applies the shape again on every show', () => {
    const at = dock.indexOf('fn dock_show(');
    // Generous slice: dock_show has grown, and a test that fails
    // because a comment was added is a test that gets deleted.
    expect(dock.slice(at, at + 1200)).toContain('round_the_window');
  });

  /*
    A title bar appeared above the sphere on a running Victor even
    though the builder already turns decorations off. The cause was
    not reproducible from here, so the state is asserted on every
    show rather than trusted from creation - a frame that somehow
    arrived is removed again, and one that never arrived costs a
    no-op.
  */
  it('turns decorations off on every show, not only at creation', () => {
    const at = dock.indexOf('fn dock_show(');
    const body = dock.slice(at, at + 900);
    expect(body).toContain('set_decorations(false)');
  });

  it('keeps the sphere out of the taskbar on every show too', () => {
    const at = dock.indexOf('fn dock_show(');
    expect(dock.slice(at, at + 900)).toContain('set_skip_taskbar(true)');
  });

  it('has a way to remove the shape', () => {
    expect(dock).toContain('fn unround_the_window');
  });

  /*
    The trap. The menu needs the window's full rectangle; a region
    sized for the sphere would hide it completely.
  */
  it('removes the shape before growing the window for the menu', () => {
    const removed = dock.indexOf('unround_the_window(&window);');
    const grown = dock.indexOf('.set_size(PhysicalSize::new((sphere + menu)');
    expect(removed).toBeGreaterThan(-1);
    expect(grown).toBeGreaterThan(-1);
    expect(removed).toBeLessThan(grown);
  });

  it('puts the shape back when the menu closes', () => {
    const at = dock.indexOf('if !open {');
    expect(dock.slice(at, at + 400)).toContain('round_the_window');
  });

  /*
    The region is built from inner_size, which is physical. Building
    it from the logical constants would clip the sphere on any display
    that is not at 100%.
  */
  it('builds the region from the physical size, not the logical constant', () => {
    const at = dock.indexOf('fn round_the_window');
    const body = dock.slice(at, at + 1200);
    expect(body).toContain('inner_size');
    expect(body).not.toContain('DOCK_WIDTH');
  });

  /*
    Click-through for the whole window would take the sphere with it.
    Matched as a CALL, not as a word: the comment above the region
    explains why that approach was rejected, and a test that cannot
    tell an explanation from an implementation is worse than none.
  */
  it('does not make the whole window click-through instead', () => {
    expect(dock).not.toContain('.set_ignore_cursor_events(');
  });
});
