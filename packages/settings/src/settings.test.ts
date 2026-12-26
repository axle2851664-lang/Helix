import { beforeEach, describe, expect, it, vi } from 'vitest';
import { VictorError, Logger } from '@hx/core';
import { MemoryKeyValueStore, type KeyValueStore } from '@hx/storage';
import { coerceSetting, getDefaults, keysOf, validateSettings } from './validate.js';
import { SettingsManager } from './SettingsManager.js';
import type { AnyField } from './fields.js';

/**
 * The machinery, exercised against a schema that is not either application's.
 *
 * That is the point of the test rather than a convenience. This file used to
 * be `src/settings/SettingsManager.test.ts`, written entirely against Victor's
 * keys — `theme`, `storageLimitGb`, `relayEnabled`. A shared package whose
 * tests only compile against one application's settings is not shared; it is
 * one application's, with a second one borrowing it and hoping. Victor's own
 * schema is still tested, through its binding, in that same file.
 */

type Section = 'general' | 'limits';

const SCHEMA = {
  enabled: { section: 'general', kind: 'boolean', label: 'Enabled', default: true },
  mood: {
    section: 'general',
    kind: 'enum',
    label: 'Mood',
    options: ['calm', 'brisk'],
    default: 'calm',
  },
  ceiling: {
    section: 'limits',
    kind: 'number',
    label: 'Ceiling',
    min: 1,
    max: 10,
    default: 4,
  },
  note: { section: 'limits', kind: 'string', label: 'Note', maxLength: 5, default: '' },
} as const satisfies Record<string, AnyField<Section>>;

const silent = () => new Logger('test', { level: 'ERROR', sinks: [] });

function manager(store: KeyValueStore = new MemoryKeyValueStore(), onChanged?: (k: string[]) => void) {
  return new SettingsManager({
    schema: SCHEMA,
    appName: 'Testbed',
    store,
    logger: silent(),
    ...(onChanged ? { onChanged } : {}),
  });
}

describe('schema-derived defaults and keys', () => {
  it('reads every key and its declared default', () => {
    expect(keysOf(SCHEMA).sort()).toEqual(['ceiling', 'enabled', 'mood', 'note']);
    expect(getDefaults(SCHEMA)).toEqual({ enabled: true, mood: 'calm', ceiling: 4, note: '' });
  });

  it('derives the value type of each field, at compile time', () => {
    const defaults = getDefaults(SCHEMA);
    const enabled: boolean = defaults.enabled;
    const mood: 'calm' | 'brisk' = defaults.mood;
    const ceiling: number = defaults.ceiling;
    expect([enabled, mood, ceiling]).toEqual([true, 'calm', 4]);

    // @ts-expect-error 'brash' is not one of the declared options
    const bad: typeof defaults.mood = 'brash';
    void bad;
  });
});

describe('coercion of one value', () => {
  it('accepts a value of the right shape', () => {
    expect(coerceSetting(SCHEMA, 'enabled', false)).toEqual({ value: false, valid: true });
    expect(coerceSetting(SCHEMA, 'mood', 'brisk')).toEqual({ value: 'brisk', valid: true });
  });

  it('falls back to the default for the wrong type', () => {
    expect(coerceSetting(SCHEMA, 'enabled', 'yes')).toEqual({ value: true, valid: false });
    expect(coerceSetting(SCHEMA, 'ceiling', 'four')).toEqual({ value: 4, valid: false });
    expect(coerceSetting(SCHEMA, 'ceiling', Number.NaN)).toEqual({ value: 4, valid: false });
  });

  it('clamps a number rather than resetting it', () => {
    // Someone who stored 900 means "as much as possible", not "back to 4".
    expect(coerceSetting(SCHEMA, 'ceiling', 900)).toEqual({ value: 10, valid: false });
    expect(coerceSetting(SCHEMA, 'ceiling', -3)).toEqual({ value: 1, valid: false });
  });

  it('truncates an over-long string rather than resetting it', () => {
    expect(coerceSetting(SCHEMA, 'note', 'abcdefgh')).toEqual({ value: 'abcde', valid: false });
  });

  it('refuses an option outside the declared list', () => {
    expect(coerceSetting(SCHEMA, 'mood', 'furious')).toEqual({ value: 'calm', valid: false });
  });

  it('rejects an unknown key at compile time, and says so at runtime', () => {
    expect(() =>
      // @ts-expect-error 'theme' belongs to a different application's schema
      coerceSetting(SCHEMA, 'theme', 'dark'),
    ).toThrow(VictorError);

    // Not a TypeError from inside a property read, which is what this did
    // before: the field lookup is checked, so the failure names the key.
    try {
      // @ts-expect-error as above
      coerceSetting(SCHEMA, 'theme', 'dark');
    } catch (error) {
      expect((error as VictorError).technical).toContain('theme');
      expect((error as VictorError).userMessage).not.toContain('undefined');
    }
  });
});

describe('validating a whole persisted record', () => {
  it('fills in a key the stored file never had, without calling it damage', () => {
    const report = validateSettings(SCHEMA, { enabled: false, mood: 'brisk', ceiling: 7 });
    expect(report.settings.note).toBe('');
    expect(report.repaired).toEqual([]);
  });

  it('reports which keys it repaired', () => {
    const report = validateSettings(SCHEMA, { enabled: 'no', ceiling: 900, note: 'abcdefgh' });
    expect(report.repaired.sort()).toEqual(['ceiling', 'enabled', 'note']);
    expect(report.settings).toEqual({ enabled: true, mood: 'calm', ceiling: 10, note: 'abcde' });
  });

  it('names keys the schema no longer defines, rather than dropping them silently', () => {
    const report = validateSettings(SCHEMA, { enabled: true, retiredKey: 3 });
    expect(report.unknown).toEqual(['retiredKey']);
  });

  it('survives rubbish where an object was expected', () => {
    for (const input of [null, undefined, 42, 'settings', []]) {
      expect(validateSettings(SCHEMA, input).settings).toEqual(getDefaults(SCHEMA));
    }
  });

  it('validates one schema without consulting another', () => {
    // The regression this package exists to make impossible: a module-level
    // schema meant a second product validated against the first product's keys
    // and repaired every one of them to a default it had never declared.
    const other = {
      volume: { section: 'general', kind: 'number', label: 'Volume', min: 0, max: 3, default: 2 },
    } as const satisfies Record<string, AnyField>;

    const report = validateSettings(other, { volume: 1, enabled: false });
    expect(report.settings).toEqual({ volume: 1 });
    expect(report.unknown).toEqual(['enabled']);
    expect(report.repaired).toEqual([]);
  });
});

describe('the manager', () => {
  let store: KeyValueStore;

  beforeEach(() => {
    store = new MemoryKeyValueStore();
  });

  it('starts on defaults when nothing is stored', async () => {
    const settings = manager(store);
    await settings.load();
    expect(settings.getAll()).toEqual(getDefaults(SCHEMA));
    expect(settings.loaded).toBe(true);
    expect(settings.persistent).toBe(true);
  });

  it('round-trips a change through the store', async () => {
    const first = manager(store);
    await first.load();
    await first.set('ceiling', 9);
    await first.flush();

    const second = manager(store);
    await second.load();
    expect(second.get('ceiling')).toBe(9);
  });

  it('returns the value actually applied, not the one requested', async () => {
    const settings = manager(store);
    await settings.load();
    expect(await settings.set('ceiling', 900)).toBe(10);
  });

  it('refuses a key the schema does not define', async () => {
    const settings = manager(store);
    await settings.load();
    // @ts-expect-error not a key of this schema
    await expect(settings.set('theme', 'dark')).rejects.toThrow();
  });

  it('announces only the keys that moved', async () => {
    const changes: string[][] = [];
    const settings = manager(store, (keys) => changes.push(keys));
    await settings.load();

    await settings.set('ceiling', 9);
    await settings.set('ceiling', 9); // no movement, no announcement
    await settings.setMany({ enabled: false, mood: 'calm' }); // mood unchanged

    expect(changes).toEqual([['ceiling'], ['enabled']]);
  });

  it('resets one section without touching another', async () => {
    const settings = manager(store);
    await settings.load();
    await settings.setMany({ enabled: false, ceiling: 9 });

    await settings.reset('limits');
    expect(settings.get('ceiling')).toBe(4);
    expect(settings.get('enabled')).toBe(false);
  });

  it('resets everything when no section is named', async () => {
    const settings = manager(store);
    await settings.load();
    await settings.setMany({ enabled: false, ceiling: 9, note: 'hi' });

    await settings.reset();
    expect(settings.getAll()).toEqual(getDefaults(SCHEMA));
  });

  it('reports a failed write instead of swallowing it', async () => {
    const failing: KeyValueStore = {
      get: async () => undefined,
      set: () => Promise.reject(new Error('disk gone')),
      delete: async () => {},
      keys: async () => [],
      entries: async () => [],
      clearNamespace: async () => {},
      estimateSize: async () => null,
      close: async () => {},
    };
    const settings = manager(failing);
    await settings.load();

    await settings.set('ceiling', 9);
    await settings.flush();

    // The in-memory value still applies; the user is told it will not survive.
    expect(settings.get('ceiling')).toBe(9);
    expect(settings.persistent).toBe(false);
  });

  it('never lets a corrupt record block startup', async () => {
    await store.set('settings', 'current', { version: 1, values: 'not an object' });
    const settings = manager(store);
    await settings.load();
    expect(settings.getAll()).toEqual(getDefaults(SCHEMA));
    expect(settings.loaded).toBe(true);
  });

  it('keeps reading a record written by a newer version', async () => {
    await store.set('settings', 'current', { version: 99, values: { ceiling: 8 } });
    const settings = manager(store);
    await settings.load();
    expect(settings.get('ceiling')).toBe(8);
  });

  it('isolates a listener that throws', async () => {
    const settings = manager(store);
    const seen = vi.fn();
    settings.subscribe(() => {
      throw new Error('listener fault');
    });
    settings.subscribe(seen);
    await settings.load();

    await expect(settings.set('ceiling', 9)).resolves.toBe(9);
    expect(seen).toHaveBeenCalledOnce();
  });

  it('serialises concurrent writes', async () => {
    const settings = manager(store);
    await settings.load();

    await Promise.all([
      settings.set('ceiling', 5),
      settings.set('enabled', false),
      settings.set('note', 'ab'),
    ]);
    await settings.flush();

    const reloaded = manager(store);
    await reloaded.load();
    expect(reloaded.getAll()).toEqual({ enabled: false, mood: 'calm', ceiling: 5, note: 'ab' });
  });
});
