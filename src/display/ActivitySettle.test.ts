import { describe, expect, it } from 'vitest';

import { ActivitySettle, SETTLE_RULES } from './ActivitySettle.js';

describe('ActivitySettle', () => {
  it('starts believing nothing is running', () => {
    expect(new ActivitySettle().settled).toBe('none');
  });

  it('ignores a single stray sample', () => {
    const settle = new ActivitySettle();
    expect(settle.push('media')).toBeNull();
    expect(settle.settled).toBe('none');
  });

  it('believes an activity once enough samples agree', () => {
    const settle = new ActivitySettle({ toEnter: 3, toLeave: 5 });
    expect(settle.push('media')).toBeNull();
    expect(settle.push('media')).toBeNull();
    expect(settle.push('media')).toBe('media');
    expect(settle.settled).toBe('media');
  });

  it('forgets a run that is interrupted', () => {
    const settle = new ActivitySettle({ toEnter: 3, toLeave: 5 });
    settle.push('media');
    settle.push('media');
    settle.push('none');
    expect(settle.push('media')).toBeNull();
    expect(settle.push('media')).toBeNull();
    expect(settle.push('media')).toBe('media');
  });

  it('holds a brief pause without brightening the screen', () => {
    const settle = new ActivitySettle({ toEnter: 3, toLeave: 5 });
    for (let i = 0; i < 3; i += 1) settle.push('media');
    expect(settle.settled).toBe('media');
    // Paused for four samples to read something, then playing again.
    for (let i = 0; i < 4; i += 1) expect(settle.push('none')).toBeNull();
    expect(settle.settled).toBe('media');
    expect(settle.push('media')).toBeNull();
    expect(settle.settled).toBe('media');
  });

  it('accepts the end once the pause outlasts the leaving rule', () => {
    const settle = new ActivitySettle({ toEnter: 3, toLeave: 5 });
    for (let i = 0; i < 3; i += 1) settle.push('media');
    for (let i = 0; i < 4; i += 1) settle.push('none');
    expect(settle.push('none')).toBe('none');
    expect(settle.settled).toBe('none');
  });

  it('is slower to leave than to enter', () => {
    // Not an implementation detail: a pause has to survive longer than a
    // glitch, or every advert boundary bounces the brightness.
    expect(SETTLE_RULES.toLeave).toBeGreaterThan(SETTLE_RULES.toEnter);
  });

  it('switches between activities under the entering rule', () => {
    const settle = new ActivitySettle({ toEnter: 3, toLeave: 5 });
    for (let i = 0; i < 3; i += 1) settle.push('media');
    expect(settle.push('game')).toBeNull();
    expect(settle.push('game')).toBeNull();
    expect(settle.push('game')).toBe('game');
  });

  it('reports only transitions, not every agreeing tick', () => {
    const settle = new ActivitySettle({ toEnter: 2, toLeave: 2 });
    settle.push('game');
    expect(settle.push('game')).toBe('game');
    expect(settle.push('game')).toBeNull();
    expect(settle.push('game')).toBeNull();
  });

  it('forgets what it believed when reset', () => {
    const settle = new ActivitySettle({ toEnter: 2, toLeave: 2 });
    settle.push('game');
    settle.push('game');
    settle.reset();
    expect(settle.settled).toBe('none');
    expect(settle.agreed).toBe(0);
  });
});
