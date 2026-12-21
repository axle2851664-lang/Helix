import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PanelLayout } from './PanelLayout.js';
import { MIN_WINDOW_SIZE, type Viewport } from './geometry.js';

const SCREEN: Viewport = { left: 0, top: 0, width: 1440, height: 900 };

describe('PanelLayout', () => {
  let layout: PanelLayout;

  beforeEach(() => {
    layout = new PanelLayout();
  });

  /**
   * The bug this exists to prevent: a panel that is already open being
   * "opened" again and jumping back to its starting position, undoing
   * wherever the user had put it.
   */
  it('does not move a panel that is already open', () => {
    layout.open('system', { x: 90, y: 110 }, SCREEN);
    layout.move('system', 500, 400, SCREEN);

    const again = layout.open('system', { x: 90, y: 110 }, SCREEN);
    expect(again).toMatchObject({ x: 500, y: 400 });
  });

  it('clamps on the way in, not only on the way round', () => {
    const box = layout.open('system', { x: -4000, y: -4000, width: 2, height: 2 }, SCREEN);
    expect(box.width).toBe(MIN_WINDOW_SIZE);
    expect(box.y).toBe(SCREEN.top);
  });

  it('tells subscribers when something moves, and not when nothing does', () => {
    layout.open('system', { x: 100, y: 100 }, SCREEN);
    const heard = vi.fn();
    layout.subscribe(heard);

    layout.move('system', 300, 200, SCREEN);
    expect(heard).toHaveBeenCalledTimes(1);

    // The same position again is not a move. Without this a gesture holding
    // still would re-render the whole shell on every camera frame.
    layout.move('system', 300, 200, SCREEN);
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('scales about the centre so a panel does not walk as it grows', () => {
    layout.open('system', { x: 500, y: 300, width: 300, height: 200 }, SCREEN);
    const before = layout.get('system');
    layout.scale('system', 1.5, SCREEN);
    const after = layout.get('system');

    expect(after?.width).toBe(450);
    expect((after?.x ?? 0) + (after?.width ?? 0) / 2).toBe(
      (before?.x ?? 0) + (before?.width ?? 0) / 2,
    );
  });

  it('finds the panel under a point, and nothing where there is none', () => {
    layout.open('system', { x: 100, y: 100, width: 300, height: 200 }, SCREEN);
    expect(layout.at({ x: 150, y: 150 })).toBe('system');
    expect(layout.at({ x: 900, y: 700 })).toBeNull();
  });

  it('forgets a closed panel, and its focus with it', () => {
    layout.open('system', { x: 100, y: 100 }, SCREEN);
    expect(layout.focused).toBe('system');
    layout.close('system');
    expect(layout.get('system')).toBeUndefined();
    expect(layout.focused).toBeNull();
  });

  it('ignores a move aimed at a panel that is not open', () => {
    expect(() => layout.move('nothing', 10, 10, SCREEN)).not.toThrow();
    expect(layout.get('nothing')).toBeUndefined();
  });
});
