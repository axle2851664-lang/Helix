import { describe, expect, it } from 'vitest';

import { Logger } from '../core/Logger.js';
import { MemoryManager } from '../memory/MemoryManager.js';
import { SettingsManager } from '../settings/SettingsManager.js';
import { MemoryKeyValueStore } from '../storage/KeyValueStore.js';
import { RoutineMemory } from './RoutineMemory.js';
import { confidenceFor, evidenceFor, phraseHabit, rememberHabits } from './remember.js';

const MONDAY_9AM = new Date('2026-01-05T09:00:00').getTime();
const DAY = 24 * 60 * 60 * 1000;

async function setup() {
  const store = new MemoryKeyValueStore();
  const logger = new Logger('test', { level: 'ERROR', sinks: [] });
  const settings = new SettingsManager({ store, logger });
  await settings.load();
  const memory = new MemoryManager({ store, settings, logger });

  let clock = MONDAY_9AM;
  const routine = new RoutineMemory({ store, clock: () => clock });

  return {
    store,
    memory,
    settings,
    routine,
    logger,
    run: () => rememberHabits({ routine, memory, store, logger, now: () => clock }),
    at: (time: number) => {
      clock = time;
    },
    /** A habit the rules will accept: same capability, same time, five days. */
    buildHabit: async (capability = 'weather') => {
      for (let day = 0; day < 5; day += 1) {
        await routine.observe(capability, MONDAY_9AM + day * DAY);
      }
      clock = MONDAY_9AM + 5 * DAY;
    },
    observed: async () =>
      (await memory.list()).filter((record) => record.source === 'observed'),
  };
}

describe('turning a habit into something you can read', () => {
  it('writes nothing when there is no habit yet', async () => {
    const { run, observed, routine } = await setup();
    await routine.observe('weather', MONDAY_9AM);

    expect(await run()).toBe(0);
    expect(await observed()).toEqual([]);
  });

  it('writes the habit down once it holds', async () => {
    const { run, observed, buildHabit } = await setup();
    await buildHabit();

    expect(await run()).toBe(1);
    const memories = await observed();
    expect(memories).toHaveLength(1);
    expect(memories[0]?.content).toContain('weather');
  });

  it('marks it as a guess rather than something said', async () => {
    const { run, observed, buildHabit } = await setup();
    await buildHabit();
    await run();

    const record = (await observed())[0];
    expect(record?.source).toBe('observed');
    expect(record?.confidence).toBeLessThan(1);
    expect(record?.observedFrom).toContain('separate days');
  });

  it('does not write the same habit again on the next run', async () => {
    const { run, observed, buildHabit } = await setup();
    await buildHabit();

    expect(await run()).toBe(1);
    expect(await run()).toBe(0);
    expect(await observed()).toHaveLength(1);
  });

  /**
   * The reason the marker exists rather than reading the memory list.
   * Disagreeing with Victor has to achieve something; a memory that
   * reappears the next morning means deletion does nothing.
   */
  it('does not bring back one that was deleted', async () => {
    const { run, observed, buildHabit, memory } = await setup();
    await buildHabit();
    await run();

    await memory.delete((await observed())[0]!.id);
    expect(await run()).toBe(0);
    expect(await observed()).toEqual([]);
  });

  it('writes nothing while Victor is told not to learn', async () => {
    const { run, observed, buildHabit, settings } = await setup();
    await settings.set('allowObservedMemory', false);
    await buildHabit();

    expect(await run()).toBe(0);
    expect(await observed()).toEqual([]);
  });

  /**
   * A refusal must not burn the habit. Turning the setting on later should
   * pick up what was already noticed rather than skipping it forever.
   */
  it('picks up a habit it was previously refused', async () => {
    const { run, observed, buildHabit, settings } = await setup();
    await settings.set('allowObservedMemory', false);
    await buildHabit();
    await run();

    await settings.set('allowObservedMemory', true);
    expect(await run()).toBe(1);
    expect(await observed()).toHaveLength(1);
  });

  /**
   * RoutineMemory owns the `routine` namespace. A second writer in there is
   * how one subsystem's cleanup quietly deletes another's data.
   */
  it('keeps its bookkeeping out of RoutineMemory\u2019s namespace', async () => {
    const { run, buildHabit, store } = await setup();
    await buildHabit();
    await run();

    const routineKeys = await store.keys('routine');
    expect(routineKeys).not.toContain('weather');
    expect(await store.keys('habit-memories')).toContain('weather');
  });
});

describe('how the habit is put into words', () => {
  const habit = {
    capability: 'weather',
    hour: 8,
    minute: 5,
    spreadMinutes: 12,
    occurrences: 9,
    days: 7,
    weekdaysOnly: true,
    lastAt: MONDAY_9AM,
  };

  it('says around, never on the dot', () => {
    expect(phraseHabit(habit)).toContain('around 08:05');
    expect(phraseHabit(habit)).toContain('weekdays');
  });

  it('states the evidence in countable terms', () => {
    expect(evidenceFor(habit)).toContain('9 times');
    expect(evidenceFor(habit)).toContain('7 separate days');
  });

  it('never reaches certainty, however much was seen', () => {
    const overwhelming = { ...habit, days: 300, occurrences: 900, spreadMinutes: 1 };
    expect(confidenceFor(overwhelming)).toBeLessThan(0.8);
  });

  it('is surer about a tight cluster than a scattered one', () => {
    const scattered = { ...habit, spreadMinutes: 120 };
    expect(confidenceFor(habit)).toBeGreaterThan(confidenceFor(scattered));
  });
});
