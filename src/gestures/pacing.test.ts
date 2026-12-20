import { describe, expect, it } from 'vitest';
import { DEFAULT_PACING, frameInterval, pacingState } from './pacing.js';

describe('detection pacing', () => {
  it('runs at full rate while a hand is in view', () => {
    expect(pacingState({ lastHandAt: 1000, now: 1016, performanceMode: false })).toBe('active');
    expect(frameInterval({ lastHandAt: 1000, now: 1016, performanceMode: false })).toBeCloseTo(
      1000 / DEFAULT_PACING.activeHz,
    );
  });

  it('idles once no hand has been seen for a while', () => {
    const now = 1000 + DEFAULT_PACING.idleAfterMs + 1;
    expect(pacingState({ lastHandAt: 1000, now, performanceMode: false })).toBe('idle');
    expect(frameInterval({ lastHandAt: 1000, now, performanceMode: false })).toBeGreaterThan(
      1000 / DEFAULT_PACING.activeHz,
    );
  });

  it('idles rather than stopping, so a hand arriving is still noticed', () => {
    // The guarantee that matters: every state has a finite interval. A rate of
    // zero would look like a saving and behave like a broken tracker.
    for (const performanceMode of [false, true]) {
      for (const lastHandAt of [null, 0, 1000]) {
        const interval = frameInterval({ lastHandAt, now: 60_000, performanceMode });
        expect(Number.isFinite(interval)).toBe(true);
        expect(interval).toBeGreaterThan(0);
      }
    }
  });

  it('is idle before any hand has ever been seen', () => {
    expect(pacingState({ lastHandAt: null, now: 1000, performanceMode: false })).toBe('idle');
  });

  it('performance mode overrides a hand in view', () => {
    // Deliberate: the user asked for the machine's attention to go elsewhere,
    // and a hand appearing is not a reason to overrule them.
    expect(pacingState({ lastHandAt: 1000, now: 1016, performanceMode: true })).toBe('performance');
    expect(frameInterval({ lastHandAt: 1000, now: 1016, performanceMode: true })).toBeGreaterThan(
      frameInterval({ lastHandAt: 1000, now: 1016, performanceMode: false }),
    );
  });

  it('never divides by a zero rate', () => {
    const tuning = { activeHz: 0, idleHz: 0, performanceHz: 0, idleAfterMs: 1000 };
    expect(frameInterval({ lastHandAt: 1000, now: 1016, performanceMode: false, tuning })).toBe(1000);
  });
});
