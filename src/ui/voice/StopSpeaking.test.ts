import { describe, expect, it } from 'vitest';
import { shouldInterrupt, shouldStopListening } from './StopSpeaking.js';

/**
 * Escape cuts Victor off, and does nothing else.
 *
 * The risk is not that the key fails to work; it is that it works
 * everywhere. Escape closes panels and dismisses overlays all over
 * Victor, and a listener that swallowed it whenever he existed would
 * break every one of them.
 */
describe('shouldInterrupt', () => {
  it('cuts him off while he is speaking', () => {
    expect(shouldInterrupt('speaking', 'Escape')).toBe(true);
  });

  it('does nothing when he is not speaking', () => {
    for (const state of ['idle', 'listening', 'processing', 'error']) {
      expect(shouldInterrupt(state, 'Escape')).toBe(false);
    }
  });

  it('does not take any other key while he speaks', () => {
    for (const key of ['Enter', ' ', 'a', 'Tab', 'Backspace']) {
      expect(shouldInterrupt('speaking', key)).toBe(false);
    }
  });

  it('is not fooled by a key with a similar name', () => {
    expect(shouldInterrupt('speaking', 'Esc')).toBe(false);
    expect(shouldInterrupt('speaking', 'escape')).toBe(false);
  });
});

describe('shouldStopListening', () => {
  it('closes the microphone on Escape, and only while it is open', () => {
    expect(shouldStopListening('listening', 'Escape')).toBe(true);
    for (const state of ['idle', 'speaking', 'processing', 'error']) {
      expect(shouldStopListening(state, 'Escape')).toBe(false);
    }
    expect(shouldStopListening('listening', 'a')).toBe(false);
  });
});
