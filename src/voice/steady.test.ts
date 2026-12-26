import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { every } from './steady.js';

describe('a tick that keeps its pace', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'performance'] }); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('runs without a worker, and stops when told', () => {
    const work = vi.fn();
    const stop = every(50, work);
    vi.advanceTimersByTime(500);
    expect(work.mock.calls.length).toBeGreaterThanOrEqual(9);
    stop();
    const count = work.mock.calls.length;
    vi.advanceTimersByTime(500);
    expect(work).toHaveBeenCalledTimes(count);
  });

  it('is one beat and not two when both clocks run, and goes on when the page is slowed', () => {
    let clock: { onmessage: (() => void) | null; terminate: () => void; postMessage: () => void } | null = null;
    const ended = vi.fn();
    vi.stubGlobal('Worker', class { onmessage: (() => void) | null = null; terminate = ended; postMessage = () => { clock = this as never; }; });
    const work = vi.fn();
    const stop = every(50, work);
    for (let i = 0; i < 10; i += 1) { vi.advanceTimersByTime(50); clock!.onmessage?.(); }
    expect(work.mock.calls.length).toBeLessThanOrEqual(10);
    stop();
    expect(ended).toHaveBeenCalled();

    vi.stubGlobal('setInterval', () => 0);
    work.mockClear();
    const slowed = every(50, work);
    for (let i = 0; i < 10; i += 1) { vi.advanceTimersByTime(50); clock!.onmessage?.(); }
    expect(work).toHaveBeenCalledTimes(10);
    slowed();
  });
});
