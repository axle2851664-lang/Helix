import { describe, expect, it, vi } from 'vitest';
import { BackgroundWork, HISTORY_LIMIT } from './BackgroundWork.js';

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('BackgroundWork', () => {
  it('starts empty', () => {
    expect(new BackgroundWork().list()).toEqual([]);
  });

  /* The whole point: starting work returns immediately. */
  it('returns before the work has finished', () => {
    const work = new BackgroundWork();
    const job = work.start({ title: 'Write the parser', run: () => new Promise(() => {}) });
    expect(job.state).toBe('running');
    expect(work.running()).toHaveLength(1);
  });

  it('records the result once it is done', async () => {
    const work = new BackgroundWork();
    const job = work.start({ title: 'Count', run: () => Promise.resolve({ text: '42 files' }) });
    await settle();
    expect(work.get(job.id)?.state).toBe('done');
    expect(work.get(job.id)?.outcome).toBe('42 files');
  });

  /*
    A job finishing must not push itself anywhere. The only observable
    change is the job's own state; findings are pulled by asking.
  */
  it('keeps a finished result until it is asked for', async () => {
    const work = new BackgroundWork();
    work.start({ title: 'Quiet', run: () => Promise.resolve({ text: 'done quietly' }) });
    await settle();
    expect(work.unseen()).toHaveLength(1);
    expect(work.running()).toHaveLength(0);
  });

  it('stops counting a job as unseen once it has been shown', async () => {
    const work = new BackgroundWork();
    const job = work.start({ title: 'Quiet', run: () => Promise.resolve({ text: 'x' }) });
    await settle();
    work.markSeen([job.id]);
    expect(work.unseen()).toHaveLength(0);
  });

  it('does not mark a still-running job as seen-able', () => {
    const work = new BackgroundWork();
    work.start({ title: 'Long', run: () => new Promise(() => {}) });
    expect(work.unseen()).toHaveLength(0);
  });

  /* Failure is kept, not thrown and not announced. */
  it('keeps a failure with its reason instead of throwing', async () => {
    const work = new BackgroundWork();
    const job = work.start({ title: 'Breaks', run: () => Promise.reject(new Error('no disk')) });
    await settle();
    expect(work.get(job.id)?.state).toBe('failed');
    expect(work.get(job.id)?.reason).toBe('no disk');
  });

  it('survives a rejection that is not an Error', async () => {
    const work = new BackgroundWork();
    const job = work.start({ title: 'Odd', run: () => Promise.reject('just a string') });
    await settle();
    expect(work.get(job.id)?.reason).toBe('just a string');
  });

  it('cancels a running job', () => {
    const work = new BackgroundWork();
    const job = work.start({ title: 'Long', run: () => new Promise(() => {}) });
    expect(work.cancel(job.id)).toBe(true);
    expect(work.get(job.id)?.state).toBe('cancelled');
  });

  it('tells the work it was cancelled, through the signal', () => {
    const work = new BackgroundWork();
    // Collected rather than assigned to a `let`: TypeScript narrows a
    // variable only ever written inside a callback to its initialiser.
    const signals: AbortSignal[] = [];
    const job = work.start({
      title: 'Long',
      run: (signal) => {
        signals.push(signal);
        return new Promise(() => {});
      },
    });
    work.cancel(job.id);
    expect(signals[0]?.aborted).toBe(true);
  });

  /* An abort surfaces as a rejection; that is not a failure. */
  it('does not record a cancelled job as failed when its promise rejects', async () => {
    const work = new BackgroundWork();
    const job = work.start({
      title: 'Long',
      run: (signal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    });
    work.cancel(job.id);
    await settle();
    expect(work.get(job.id)?.state).toBe('cancelled');
  });

  /* A promise that lands after a cancel must not revive the job. */
  it('ignores a late result for a job already cancelled', async () => {
    const work = new BackgroundWork();
    const finishers: Array<(value: { text: string }) => void> = [];
    const job = work.start({
      title: 'Slow',
      run: () =>
        new Promise<{ text: string }>((resolve) => {
          finishers.push(resolve);
        }),
    });
    work.cancel(job.id);
    finishers[0]?.({ text: 'too late' });
    await settle();
    expect(work.get(job.id)?.state).toBe('cancelled');
    expect(work.get(job.id)?.outcome).toBeNull();
  });

  it('refuses to cancel a job that already finished', async () => {
    const work = new BackgroundWork();
    const job = work.start({ title: 'Quick', run: () => Promise.resolve({ text: 'x' }) });
    await settle();
    expect(work.cancel(job.id)).toBe(false);
    expect(work.get(job.id)?.state).toBe('done');
  });

  it('is harmless on an unknown id', () => {
    expect(new BackgroundWork().cancel('job-999')).toBe(false);
  });

  it('lists newest first', async () => {
    const work = new BackgroundWork();
    work.start({ title: 'one', run: () => Promise.resolve({ text: 'a' }) });
    work.start({ title: 'two', run: () => Promise.resolve({ text: 'b' }) });
    await settle();
    expect(work.list().map((job) => job.title)).toEqual(['two', 'one']);
  });

  it('tells subscribers when anything changes', async () => {
    const work = new BackgroundWork();
    const listener = vi.fn();
    work.subscribe(listener);
    work.start({ title: 'x', run: () => Promise.resolve({ text: 'y' }) });
    await settle();
    expect(listener.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('stops telling them once they unsubscribe', () => {
    const work = new BackgroundWork();
    const listener = vi.fn();
    work.subscribe(listener)();
    work.start({ title: 'x', run: () => new Promise(() => {}) });
    expect(listener).not.toHaveBeenCalled();
  });

  it('keeps going when one listener throws', async () => {
    const work = new BackgroundWork();
    const good = vi.fn();
    work.subscribe(() => {
      throw new Error('bad');
    });
    work.subscribe(good);
    work.start({ title: 'x', run: () => Promise.resolve({ text: 'y' }) });
    expect(good).toHaveBeenCalled();
  });

  it('bounds the history', async () => {
    const work = new BackgroundWork();
    for (let i = 0; i < HISTORY_LIMIT + 5; i += 1) {
      work.start({ title: `job ${i}`, run: () => Promise.resolve({ text: 'x' }) });
      await settle();
    }
    expect(work.list().length).toBeLessThanOrEqual(HISTORY_LIMIT);
  });

  /* Trimming must never drop work that is still going. */
  it('never drops a running job to make room', async () => {
    const work = new BackgroundWork();
    const long = work.start({ title: 'long', run: () => new Promise(() => {}) });
    for (let i = 0; i < HISTORY_LIMIT + 5; i += 1) {
      work.start({ title: `job ${i}`, run: () => Promise.resolve({ text: 'x' }) });
      await settle();
    }
    expect(work.get(long.id)).toBeDefined();
    expect(work.get(long.id)?.state).toBe('running');
  });

  it('records when a job started and finished', async () => {
    let clock = 100;
    const work = new BackgroundWork({ now: () => clock });
    const job = work.start({ title: 'x', run: () => Promise.resolve({ text: 'y' }) });
    clock = 250;
    await settle();
    expect(work.get(job.id)?.startedAt).toBe(100);
    expect(work.get(job.id)?.finishedAt).toBe(250);
  });

  it('gives each job its own id', () => {
    const work = new BackgroundWork();
    const a = work.start({ title: 'a', run: () => new Promise(() => {}) });
    const b = work.start({ title: 'b', run: () => new Promise(() => {}) });
    expect(a.id).not.toBe(b.id);
  });
});
