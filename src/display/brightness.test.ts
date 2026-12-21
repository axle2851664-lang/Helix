import { describe, expect, it } from 'vitest';

import {
  NO_PRESET,
  plan,
  validLevel,
  type Baseline,
  type BrightnessPreset,
  type DisplayLevel,
} from './brightness.js';

const PRESET: BrightnessPreset = { media: 30, game: 70 };

function at(...levels: Array<[string, number]>): DisplayLevel[] {
  return levels.map(([display, level]) => ({ display, level }));
}

describe('plan', () => {
  it('does nothing when nothing is running and nothing is applied', () => {
    const result = plan({
      activity: 'none',
      baseline: null,
      preset: PRESET,
      now: at(['panel', 80]),
      at: 1,
    });
    expect(result.kind).toBe('nothing');
  });

  it('does nothing when there is no number for the activity yet', () => {
    const result = plan({
      activity: 'media',
      baseline: null,
      preset: NO_PRESET,
      now: at(['panel', 80]),
      at: 1,
    });
    expect(result.kind).toBe('nothing');
    if (result.kind !== 'nothing') throw new Error('unreachable');
    expect(result.why).toContain('no brightness set for media');
  });

  it('refuses a preset outside 0-100 rather than clamping it', () => {
    const result = plan({
      activity: 'media',
      baseline: null,
      preset: { media: 140, game: null },
      now: at(['panel', 80]),
      at: 1,
    });
    expect(result.kind).toBe('nothing');
  });

  it('reads the original before the first change', () => {
    const result = plan({
      activity: 'media',
      baseline: null,
      preset: PRESET,
      now: at(['panel', 80], ['desk', 65]),
      at: 10,
    });
    if (result.kind !== 'apply') throw new Error('expected apply');
    expect(result.baseline.before).toEqual(at(['panel', 80], ['desk', 65]));
    expect(result.set).toEqual(at(['panel', 30], ['desk', 30]));
    expect(result.baseline.at).toBe(10);
  });

  it('does not write a display that already holds the preset', () => {
    const result = plan({
      activity: 'media',
      baseline: null,
      preset: PRESET,
      now: at(['panel', 30], ['desk', 65]),
      at: 1,
    });
    if (result.kind !== 'apply') throw new Error('expected apply');
    expect(result.set).toEqual(at(['desk', 30]));
    // ...but it is still remembered, so the record covers every display.
    expect(result.baseline.before).toEqual(at(['panel', 30], ['desk', 65]));
  });

  it('does nothing when the same activity is already applied', () => {
    const baseline: Baseline = {
      before: at(['panel', 80]),
      applied: at(['panel', 30]),
      activity: 'media',
      at: 1,
    };
    const result = plan({
      activity: 'media',
      baseline,
      preset: PRESET,
      now: at(['panel', 30]),
      at: 2,
    });
    expect(result.kind).toBe('nothing');
  });

  it('keeps the first original when a game starts on top of a video', () => {
    const baseline: Baseline = {
      before: at(['panel', 80]),
      applied: at(['panel', 30]),
      activity: 'media',
      at: 1,
    };
    const result = plan({
      activity: 'game',
      baseline,
      preset: PRESET,
      now: at(['panel', 30]),
      at: 2,
    });
    if (result.kind !== 'apply') throw new Error('expected apply');
    // Not 30. The video's brightness is not what the screen was.
    expect(result.baseline.before).toEqual(at(['panel', 80]));
    expect(result.baseline.applied).toEqual(at(['panel', 70]));
    expect(result.baseline.activity).toBe('game');
    expect(result.set).toEqual(at(['panel', 70]));
  });

  it('puts the brightness back when the activity ends', () => {
    const baseline: Baseline = {
      before: at(['panel', 80], ['desk', 65]),
      applied: at(['panel', 30], ['desk', 30]),
      activity: 'media',
      at: 1,
    };
    const result = plan({
      activity: 'none',
      baseline,
      preset: PRESET,
      now: at(['panel', 30], ['desk', 30]),
      at: 2,
    });
    if (result.kind !== 'restore') throw new Error('expected restore');
    expect(result.set).toEqual(at(['panel', 80], ['desk', 65]));
  });

  it('restores a baseline found at startup, with nothing running', () => {
    // Victor died during a video. Same inputs as an activity ending, which is
    // the point: one code path, not two.
    const baseline: Baseline = {
      before: at(['panel', 80]),
      applied: at(['panel', 30]),
      activity: 'media',
      at: 1,
    };
    const result = plan({
      activity: 'none',
      baseline,
      preset: NO_PRESET,
      now: at(['panel', 30]),
      at: 9999,
    });
    if (result.kind !== 'restore') throw new Error('expected restore');
    expect(result.set).toEqual(at(['panel', 80]));
  });

  it('leaves a display alone when the person has changed it since', () => {
    const baseline: Baseline = {
      before: at(['panel', 80]),
      applied: at(['panel', 30]),
      activity: 'media',
      at: 1,
    };
    const result = plan({
      activity: 'none',
      baseline,
      preset: PRESET,
      now: at(['panel', 45]),
      at: 2,
    });
    if (result.kind !== 'restore') throw new Error('expected restore');
    expect(result.set).toEqual([]);
    expect(result.why).toContain('changed since');
  });

  it('restores the untouched display and leaves the moved one', () => {
    const baseline: Baseline = {
      before: at(['panel', 80], ['desk', 65]),
      applied: at(['panel', 30], ['desk', 30]),
      activity: 'media',
      at: 1,
    };
    const result = plan({
      activity: 'none',
      baseline,
      preset: PRESET,
      now: at(['panel', 45], ['desk', 30]),
      at: 2,
    });
    if (result.kind !== 'restore') throw new Error('expected restore');
    expect(result.set).toEqual(at(['desk', 65]));
  });

  it('skips a display that is no longer connected', () => {
    const baseline: Baseline = {
      before: at(['panel', 80], ['desk', 65]),
      applied: at(['panel', 30], ['desk', 30]),
      activity: 'media',
      at: 1,
    };
    const result = plan({
      activity: 'none',
      baseline,
      preset: PRESET,
      now: at(['panel', 30]),
      at: 2,
    });
    if (result.kind !== 'restore') throw new Error('expected restore');
    expect(result.set).toEqual(at(['panel', 80]));
    expect(result.why).toContain('no longer connected');
  });

  it('asks for no writes when the brightness is already where it was', () => {
    const baseline: Baseline = {
      before: at(['panel', 30]),
      applied: at(['panel', 30]),
      activity: 'media',
      at: 1,
    };
    const result = plan({
      activity: 'none',
      baseline,
      preset: PRESET,
      now: at(['panel', 30]),
      at: 2,
    });
    if (result.kind !== 'restore') throw new Error('expected restore');
    expect(result.set).toEqual([]);
    expect(result.why).toBe('nothing to put back');
  });
});

describe('validLevel', () => {
  it('takes whole percentages from 0 to 100', () => {
    expect(validLevel(0)).toBe(true);
    expect(validLevel(100)).toBe(true);
    expect(validLevel(50)).toBe(true);
  });

  it('refuses fractions, negatives and anything over 100', () => {
    expect(validLevel(50.5)).toBe(false);
    expect(validLevel(-1)).toBe(false);
    expect(validLevel(101)).toBe(false);
    expect(validLevel(Number.NaN)).toBe(false);
  });
});
