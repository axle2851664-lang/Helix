import { describe, expect, it, vi } from 'vitest';
import { backgroundActions } from './background.js';
import { BackgroundWork, type WorkOutcome } from '../agent/BackgroundWork.js';

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function setup(perform: (instruction: string, signal: AbortSignal) => Promise<WorkOutcome>) {
  const work = new BackgroundWork();
  const actions = backgroundActions({ work, perform });
  const by = (id: string) => actions.find((action) => action.id === id)!;
  return { work, by };
}

const never = () => new Promise<WorkOutcome>(() => {});

describe('work.start', () => {
  /* The point of the feature: the answer comes back before the work does. */
  it('returns at once, without waiting for the work', async () => {
    const { by } = setup(never);
    const result = await by('work.start').run({ title: 'Parser', instruction: 'write it' });
    expect(result.message).toContain('job-1');
  });

  it('does not put the result in its own reply', async () => {
    const { by } = setup(() => Promise.resolve({ text: 'the secret answer' }));
    const result = await by('work.start').run({ title: 'x', instruction: 'go' });
    await settle();
    expect(result.message).not.toContain('the secret answer');
  });

  it('passes the instruction through', async () => {
    const perform = vi.fn((_instruction: string, _signal: AbortSignal) =>
      Promise.resolve({ text: 'ok' }),
    );
    const { by } = setup(perform);
    await by('work.start').run({ title: 'x', instruction: 'write a parser' });
    expect(perform.mock.calls[0]?.[0]).toBe('write a parser');
  });

  it('refuses an empty instruction', async () => {
    const { by } = setup(never);
    await expect(by('work.start').run({ title: 'x', instruction: '  ' })).rejects.toThrow(
      /no task/i,
    );
  });

  it('falls back to the instruction when no title is given', async () => {
    const { work, by } = setup(never);
    await by('work.start').run({ title: '  ', instruction: 'write the parser' });
    expect(work.list()[0]?.title).toBe('write the parser');
  });
});

describe('work.list', () => {
  it('says so when there is nothing', async () => {
    const { by } = setup(never);
    const result = await by('work.list').run({});
    expect(result.message).toContain('Nothing is running');
  });

  it('reports what is going', async () => {
    const { by } = setup(never);
    await by('work.start').run({ title: 'Parser', instruction: 'go' });
    const result = await by('work.list').run({});
    expect(result.message).toContain('Parser');
    expect(result.message).toContain('still going');
  });

  /* Having read the list IS being told; the indicator must stop nagging. */
  it('counts as having been shown', async () => {
    const { work, by } = setup(() => Promise.resolve({ text: 'done' }));
    await by('work.start').run({ title: 'x', instruction: 'go' });
    await settle();
    expect(work.unseen()).toHaveLength(1);
    await by('work.list').run({});
    expect(work.unseen()).toHaveLength(0);
  });
});

describe('work.show', () => {
  it('gives the result', async () => {
    const { by } = setup(() => Promise.resolve({ text: 'here is the parser' }));
    await by('work.start').run({ title: 'x', instruction: 'go' });
    await settle();
    const result = await by('work.show').run({ id: 'job-1' });
    expect(result.message).toBe('here is the parser');
  });

  it('says a job is still going rather than inventing a result', async () => {
    const { by } = setup(never);
    await by('work.start').run({ title: 'Parser', instruction: 'go' });
    const result = await by('work.show').run({ id: 'job-1' });
    expect(result.message).toContain('still going');
  });

  it('reports a failure, with its reason', async () => {
    const { by } = setup(() => Promise.reject(new Error('the disk is full')));
    await by('work.start').run({ title: 'x', instruction: 'go' });
    await settle();
    const result = await by('work.show').run({ id: 'job-1' });
    expect(result.message).toBe('the disk is full');
  });

  /*
    A job cannot ask a question, so the runner refuses anything needing
    confirmation. That is not a failure and must not read as one.
  */
  it('distinguishes work that needs a decision from work that broke', async () => {
    const { work, by } = setup(() => Promise.resolve({ text: 'got this far', blocked: true }));
    await by('work.start').run({ title: 'x', instruction: 'go' });
    await settle();
    expect(work.get('job-1')?.state).toBe('needs-you');
    const listed = await by('work.list').run({});
    expect(listed.message).toContain('waiting for you');
  });

  it('refuses an unknown id rather than guessing', async () => {
    const { by } = setup(never);
    await expect(by('work.show').run({ id: 'job-99' })).rejects.toThrow(/no background job/i);
  });
});

describe('work.stop', () => {
  it('stops a running job', async () => {
    const { work, by } = setup(never);
    await by('work.start').run({ title: 'x', instruction: 'go' });
    const result = await by('work.stop').run({ id: 'job-1' });
    expect(result.message).toContain('Stopped');
    expect(work.get('job-1')?.state).toBe('cancelled');
  });

  it('tells the work to stop, through its signal', async () => {
    const signals: AbortSignal[] = [];
    const { by } = setup((_instruction, signal) => {
      signals.push(signal);
      return never();
    });
    await by('work.start').run({ title: 'x', instruction: 'go' });
    await by('work.stop').run({ id: 'job-1' });
    expect(signals[0]?.aborted).toBe(true);
  });

  it('says so rather than pretending, when the job already finished', async () => {
    const { by } = setup(() => Promise.resolve({ text: 'done' }));
    await by('work.start').run({ title: 'x', instruction: 'go' });
    await settle();
    const result = await by('work.stop').run({ id: 'job-1' });
    expect(result.message).toContain('already finished');
  });

  it('refuses an unknown id', async () => {
    const { by } = setup(never);
    await expect(by('work.stop').run({ id: 'nope' })).rejects.toThrow(/no background job/i);
  });
});
