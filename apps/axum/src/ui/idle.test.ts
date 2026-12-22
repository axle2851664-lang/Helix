import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ACTIVITY, IDLE_LOCK_MS, watchForIdle } from './idle.js';
import type { ActivitySource } from './idle.js';

/** A stand-in for the document, so this runs without a browser environment. */
function activitySource() {
  const listeners = new Map<string, Set<() => void>>();
  const removed: string[] = [];
  const source: ActivitySource = {
    addEventListener(type, listener) {
      const set = listeners.get(type) ?? new Set();
      set.add(listener);
      listeners.set(type, set);
    },
    removeEventListener(type, listener) {
      removed.push(type);
      listeners.get(type)?.delete(listener);
    },
  };
  return {
    source,
    removed,
    watching: () => [...listeners.keys()],
    fire: (type: string) => {
      for (const listener of listeners.get(type) ?? []) listener();
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('locking a page nobody is looking at', () => {
  /**
   * A drive has a natural end to a session: it gets pulled out. A tab left
   * open on a borrowed computer has none, and the person who borrows the
   * machine next is the one who benefits.
   */
  it('fires after the idle period', () => {
    const onIdle = vi.fn();
    watchForIdle(onIdle, 1000, activitySource().source);

    vi.advanceTimersByTime(999);
    expect(onIdle).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onIdle).toHaveBeenCalledTimes(1);
  });

  it('starts the clock again on a keypress or a pointer', () => {
    const onIdle = vi.fn();
    const activity = activitySource();
    watchForIdle(onIdle, 1000, activity.source);

    for (let i = 0; i < 5; i += 1) {
      vi.advanceTimersByTime(900);
      activity.fire('keydown');
    }
    vi.advanceTimersByTime(900);
    expect(onIdle).not.toHaveBeenCalled();

    vi.advanceTimersByTime(100);
    expect(onIdle).toHaveBeenCalledTimes(1);
  });

  /** One-shot: after it fires the page is locked, so there is nothing to watch. */
  it('fires once and not repeatedly', () => {
    const onIdle = vi.fn();
    watchForIdle(onIdle, 1000, activitySource().source);
    vi.advanceTimersByTime(10_000);
    expect(onIdle).toHaveBeenCalledTimes(1);
  });

  it('stops watching when told to, and never fires after', () => {
    const onIdle = vi.fn();
    const activity = activitySource();
    const stop = watchForIdle(onIdle, 1000, activity.source);
    stop();

    vi.advanceTimersByTime(10_000);
    activity.fire('keydown');
    vi.advanceTimersByTime(10_000);
    expect(onIdle).not.toHaveBeenCalled();
  });

  /** Nothing left attached to the document after it is stopped. */
  it('removes every listener it added', () => {
    const activity = activitySource();
    const stop = watchForIdle(vi.fn(), 1000, activity.source);
    expect(activity.watching()).toEqual([...ACTIVITY]);

    stop();
    expect(activity.removed).toEqual([...ACTIVITY]);
  });

  /** Switching tabs counts, so a page backgrounded for an hour locks. */
  it('watches for the tab being hidden as well as for input', () => {
    const activity = activitySource();
    watchForIdle(vi.fn(), 1000, activity.source);
    expect(activity.watching()).toContain('visibilitychange');
  });

  it('defaults to fifteen minutes', () => {
    expect(IDLE_LOCK_MS).toBe(15 * 60 * 1000);
    const onIdle = vi.fn();
    watchForIdle(onIdle, undefined, activitySource().source);
    vi.advanceTimersByTime(IDLE_LOCK_MS - 1);
    expect(onIdle).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onIdle).toHaveBeenCalledTimes(1);
  });
});
