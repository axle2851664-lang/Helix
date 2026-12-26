import { describe, expect, it } from 'vitest';
import { holdsWindow } from './WindowControls.js';

describe('taking hold of the window', () => {
  it('works along the top where there is nothing to press', () => {
    expect(holdsWindow(10, 0, false)).toBe(true);
    expect(holdsWindow(51, 0, false)).toBe(true);
  });
  it('leaves buttons, the page below and other mouse buttons alone', () => {
    expect(holdsWindow(10, 0, true)).toBe(false);
    expect(holdsWindow(52, 0, false)).toBe(false);
    expect(holdsWindow(10, 2, false)).toBe(false);
  });
});
