import { beforeEach, describe, expect, it } from 'vitest';

import { MemoryKeyValueStore } from '../storage/KeyValueStore.js';

import { BrightnessKeeper, type DisplayPort } from './BrightnessKeeper.js';
import { BrightnessMemory } from './BrightnessMemory.js';
import type { Activity, DisplayLevel } from './brightness.js';

/**
 * A port that records the order of everything, because the ordering is the
 * thing under test.
 */
class FakeDisplays implements DisplayPort {
  available = true;
  levelsNow: DisplayLevel[] = [{ display: 'panel', level: 80 }];
  samples: Activity[] = [];
  readonly writes: DisplayLevel[][] = [];
  readonly log: string[] = [];
  failWrite = false;

  async levels(): Promise<DisplayLevel[]> {
    return this.levelsNow.map((entry) => ({ ...entry }));
  }

  async write(levels: readonly DisplayLevel[]): Promise<void> {
    this.log.push(`write ${levels.map((l) => `${l.display}=${l.level}`).join(',')}`);
    if (this.failWrite) throw new Error('monitor refused');
    this.writes.push(levels.map((entry) => ({ ...entry })));
    for (const level of levels) {
      const found = this.levelsNow.findIndex((entry) => entry.display === level.display);
      if (found >= 0) this.levelsNow[found] = { ...level };
    }
  }

  async sample(): Promise<Activity> {
    return this.samples.shift() ?? 'none';
  }
}

/** Wraps the real memory so writes to it land in the same order log. */
class LoggingMemory extends BrightnessMemory {
  constructor(
    store: MemoryKeyValueStore,
    readonly log: string[],
  ) {
    super({ store });
  }

  override async remember(baseline: Parameters<BrightnessMemory['remember']>[0]): Promise<void> {
    this.log.push('remember');
    await super.remember(baseline);
  }

  override async forget(): Promise<void> {
    this.log.push('forget');
    await super.forget();
  }
}

describe('BrightnessKeeper', () => {
  let store: MemoryKeyValueStore;
  let port: FakeDisplays;
  let memory: LoggingMemory;
  let keeper: BrightnessKeeper;
  let notes: string[];

  beforeEach(async () => {
    store = new MemoryKeyValueStore();
    port = new FakeDisplays();
    notes = [];
    memory = new LoggingMemory(store, port.log);
    keeper = new BrightnessKeeper({
      port,
      memory,
      rules: { toEnter: 2, toLeave: 2 },
      clock: () => 1000,
      onChange: (note) => notes.push(note),
    });
    await memory.setPreset({ media: 30, game: 70 });
    await memory.setEnabled(true);
  });

  it('does not watch until it is switched on', async () => {
    await memory.setEnabled(false);
    await keeper.start();
    expect(keeper.watching).toBe(false);
    port.samples = ['media', 'media', 'media'];
    await keeper.tick();
    await keeper.tick();
    expect(port.writes).toEqual([]);
  });

  it('writes the record before it touches a display', async () => {
    await keeper.start();
    port.samples = ['media', 'media'];
    await keeper.tick();
    await keeper.tick();
    expect(port.log).toEqual(['remember', 'write panel=30']);
  });

  it('changes no brightness at all when the record cannot be stored', async () => {
    const broken = new BrightnessMemory({ store });
    broken.remember = async () => {
      throw new Error('disk full');
    };
    const careful = new BrightnessKeeper({
      port,
      memory: broken,
      rules: { toEnter: 1, toLeave: 1 },
      clock: () => 1,
    });
    await broken.setPreset({ media: 30, game: null });
    await broken.setEnabled(true);
    await careful.start();
    port.samples = ['media'];
    await expect(careful.tick()).rejects.toThrow('disk full');
    expect(port.writes).toEqual([]);
    expect(port.levelsNow).toEqual([{ display: 'panel', level: 80 }]);
  });

  it('puts the brightness back when the activity ends', async () => {
    await keeper.start();
    port.samples = ['media', 'media', 'none', 'none'];
    for (let i = 0; i < 4; i += 1) await keeper.tick();
    expect(port.writes).toEqual([
      [{ display: 'panel', level: 30 }],
      [{ display: 'panel', level: 80 }],
    ]);
    expect(await memory.baseline()).toBeNull();
  });

  it('forgets the record only after the display has been written', async () => {
    await keeper.start();
    port.samples = ['media', 'media', 'none', 'none'];
    for (let i = 0; i < 4; i += 1) await keeper.tick();
    expect(port.log).toEqual(['remember', 'write panel=30', 'write panel=80', 'forget']);
  });

  it('keeps the record when putting it back fails', async () => {
    await keeper.start();
    port.samples = ['media', 'media'];
    await keeper.tick();
    await keeper.tick();
    port.failWrite = true;
    port.samples = ['none', 'none'];
    await keeper.tick();
    await expect(keeper.tick()).rejects.toThrow('monitor refused');
    // Still there, so the next start can try again.
    expect(await memory.baseline()).not.toBeNull();
  });

  it('restores a record left behind by a previous run, before anything else', async () => {
    await store.set('display', 'baseline', {
      before: [{ display: 'panel', level: 90 }],
      applied: [{ display: 'panel', level: 30 }],
      activity: 'media',
      at: 1,
    });
    port.levelsNow = [{ display: 'panel', level: 30 }];
    await keeper.start();
    expect(port.writes).toEqual([[{ display: 'panel', level: 90 }]]);
    expect(await memory.baseline()).toBeNull();
    expect(notes[0]).toContain('previous run');
  });

  it('recovers a previous run even with the feature switched off', async () => {
    await memory.setEnabled(false);
    await store.set('display', 'baseline', {
      before: [{ display: 'panel', level: 90 }],
      applied: [{ display: 'panel', level: 30 }],
      activity: 'media',
      at: 1,
    });
    port.levelsNow = [{ display: 'panel', level: 30 }];
    await keeper.start();
    expect(port.writes).toEqual([[{ display: 'panel', level: 90 }]]);
  });

  it('puts the brightness back when Victor quits', async () => {
    await keeper.start();
    port.samples = ['media', 'media'];
    await keeper.tick();
    await keeper.tick();
    await keeper.stop();
    expect(port.writes.at(-1)).toEqual([{ display: 'panel', level: 80 }]);
    expect(keeper.watching).toBe(false);
    expect(await memory.baseline()).toBeNull();
  });

  it('does nothing on quit when it changed nothing', async () => {
    await keeper.start();
    await keeper.stop();
    expect(port.writes).toEqual([]);
  });

  it('keeps the first original when a game starts during a video', async () => {
    await keeper.start();
    port.samples = ['media', 'media', 'game', 'game', 'none', 'none'];
    for (let i = 0; i < 6; i += 1) await keeper.tick();
    expect(port.writes).toEqual([
      [{ display: 'panel', level: 30 }],
      [{ display: 'panel', level: 70 }],
      [{ display: 'panel', level: 80 }],
    ]);
  });

  it('changes nothing while the preset is empty', async () => {
    await memory.setPreset({ media: null, game: null });
    await keeper.start();
    port.samples = ['media', 'media'];
    await keeper.tick();
    await keeper.tick();
    expect(port.writes).toEqual([]);
    expect(await memory.baseline()).toBeNull();
  });

  it('puts the brightness back when the feature is switched off', async () => {
    await keeper.start();
    port.samples = ['media', 'media'];
    await keeper.tick();
    await keeper.tick();
    expect(port.levelsNow).toEqual([{ display: 'panel', level: 30 }]);
    await keeper.setEnabled(false);
    expect(port.levelsNow).toEqual([{ display: 'panel', level: 80 }]);
    expect(keeper.watching).toBe(false);
  });

  it('applies a new number during the film rather than after it', async () => {
    await keeper.start();
    port.samples = ['media', 'media'];
    await keeper.tick();
    await keeper.tick();
    await keeper.setPreset({ media: 10, game: 70 });
    expect(port.levelsNow).toEqual([{ display: 'panel', level: 10 }]);
    // And the record still holds the real original, not the first preset.
    const baseline = await memory.baseline();
    expect(baseline?.before).toEqual([{ display: 'panel', level: 80 }]);
  });

  it('does not touch the brightness when a number changes with nothing running', async () => {
    await keeper.start();
    await keeper.setPreset({ media: 10, game: 70 });
    expect(port.writes).toEqual([]);
  });

  it('reports what the person needs to see in settings', async () => {
    await keeper.start();
    port.samples = ['media', 'media'];
    await keeper.tick();
    await keeper.tick();
    const state = await keeper.state();
    expect(state).toEqual({
      available: true,
      enabled: true,
      preset: { media: 30, game: 70 },
      activity: 'media',
      holding: true,
    });
  });

  it('takes the brightness the screen is at now as the number', async () => {
    port.levelsNow = [{ display: 'panel', level: 42 }];
    await keeper.start();
    expect(await keeper.captureCurrent('media')).toBe(42);
    expect((await keeper.state()).preset).toEqual({ media: 42, game: 70 });
  });

  it('takes the first display when two disagree', async () => {
    port.levelsNow = [
      { display: 'panel', level: 42 },
      { display: 'desk', level: 90 },
    ];
    await keeper.start();
    expect(await keeper.captureCurrent('game')).toBe(42);
  });

  it('stores nothing when no display can be read', async () => {
    port.levelsNow = [];
    await keeper.start();
    expect(await keeper.captureCurrent('media')).toBeNull();
    expect((await keeper.state()).preset).toEqual({ media: 30, game: 70 });
  });

  it('says so and does not watch when the build has no display control', async () => {
    port.available = false;
    await keeper.start();
    expect(keeper.watching).toBe(false);
    expect(notes).toContain('no display control on this build');
  });
});
