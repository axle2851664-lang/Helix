import { beforeEach, describe, expect, it } from 'vitest';

import { MemoryKeyValueStore } from '../storage/KeyValueStore.js';

import { RoutineMemory } from './RoutineMemory.js';

const DAY = 86_400_000;

let store: MemoryKeyValueStore;
let now: number;
let routine: RoutineMemory;

beforeEach(() => {
  store = new MemoryKeyValueStore();
  now = new Date(2026, 10, 30, 12, 0).getTime();
  routine = new RoutineMemory({ store, clock: () => now });
});

describe('what Victor noticed', () => {
  it('finds a habit once there is enough of one', async () => {
    for (const day of [23, 24, 25, 26]) {
      await routine.observe('weather', new Date(2026, 10, day, 8, 5).getTime());
    }

    const habits = await routine.habits();
    expect(habits).toHaveLength(1);
    expect(habits[0]!.capability).toBe('weather');
  });

  /**
   * The time window alone is not a bound: somebody using Victor constantly
   * would accumulate an unbounded list, and the whole list is loaded on
   * every turn.
   */
  it('prunes observations that have aged out of the window', async () => {
    await routine.observe('weather', now - 90 * DAY);
    await routine.observe('weather', now - 1 * DAY);

    const stored = await store.get<unknown[]>('routine', 'observations');
    expect(stored).toHaveLength(1);
  });

  it('records the capability and the time, and nothing the person said', async () => {
    await routine.observe('weather', now);
    const stored = await store.get<Array<Record<string, unknown>>>('routine', 'observations');
    expect(Object.keys(stored![0]!).sort()).toEqual(['at', 'capability']);
  });
});

describe('what the person said', () => {
  it('proposes a preference rather than saving one', async () => {
    const found = await routine.propose('I prefer short answers.');
    expect(found).toHaveLength(1);
    // Nothing is stored until it is confirmed.
    expect(await routine.preferences()).toEqual([]);
  });

  it('saves it on confirmation', async () => {
    const [candidate] = await routine.propose('I prefer short answers.');
    await routine.confirm(candidate!);

    const saved = await routine.preferences();
    expect(saved).toHaveLength(1);
    expect(saved[0]!.text).toBe('I prefer short answers');
    expect(saved[0]!.confirmedAt).toBe(now);
  });

  it('stops proposing something already confirmed', async () => {
    const [candidate] = await routine.propose('I prefer short answers.');
    await routine.confirm(candidate!);

    expect(await routine.propose('I prefer short answers.')).toEqual([]);
    // Said again with different punctuation and case: still the same belief.
    expect(await routine.propose('i prefer short answers')).toEqual([]);
  });

  /**
   * Being asked twice about something you already said no to is how an
   * assistant becomes something you turn off.
   */
  it('never asks again about something declined', async () => {
    const [candidate] = await routine.propose('I prefer short answers.');
    await routine.decline(candidate!);

    expect(await routine.propose('I prefer short answers.')).toEqual([]);
    expect(await routine.preferences()).toEqual([]);
  });

  it('does not keep two copies of one belief', async () => {
    const [candidate] = await routine.propose('I prefer short answers.');
    await routine.confirm(candidate!);
    now += DAY;
    await routine.confirm(candidate!);

    const saved = await routine.preferences();
    expect(saved).toHaveLength(1);
    expect(saved[0]!.confirmedAt).toBe(now);
  });

  it('can forget one, and can be emptied', async () => {
    const [candidate] = await routine.propose('I prefer short answers.');
    await routine.confirm(candidate!);
    await routine.forget(candidate!);
    expect(await routine.preferences()).toEqual([]);

    await routine.observe('weather', now);
    await routine.clear();
    expect(await routine.habits()).toEqual([]);
  });
});

describe('what the model is told', () => {
  it('says nothing at all when it knows nothing', async () => {
    expect(await routine.brief()).toBeNull();
  });

  it('says nothing when the observations are not yet a habit', async () => {
    await routine.observe('weather', now - DAY);
    await routine.observe('weather', now - 2 * DAY);
    expect(await routine.brief()).toBeNull();
  });

  /**
   * A model shown "you work in the evenings" cannot tell whether that was
   * said or guessed, and will defend a guess as though it had been quoted.
   */
  it('keeps what was said apart from what was guessed', async () => {
    const [candidate] = await routine.propose('I prefer short answers.');
    await routine.confirm(candidate!);
    for (const day of [23, 24, 25, 26]) {
      await routine.observe('weather', new Date(2026, 10, day, 8, 5).getTime());
    }

    const brief = (await routine.brief())!;
    expect(brief).toContain('They have told you:');
    expect(brief).toContain('I prefer short answers');
    expect(brief).toContain('not something they said');
    expect(brief).toContain('do not act on it unasked');

    // The told section comes first, and the guessed one is labelled where
    // the habit is, not somewhere above it.
    expect(brief.indexOf('They have told you')).toBeLessThan(brief.indexOf('You have noticed'));
  });

  it('lists at most three habits', async () => {
    for (const capability of ['weather', 'notepad', 'timer', 'clock', 'files']) {
      for (const day of [23, 24, 25, 26]) {
        await routine.observe(capability, new Date(2026, 10, day, 8, 5).getTime());
      }
    }

    const brief = (await routine.brief())!;
    const bullets = brief.split('\n').filter((line) => line.startsWith('- '));
    expect(bullets).toHaveLength(3);
  });
});
