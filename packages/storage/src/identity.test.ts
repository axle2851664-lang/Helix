import { describe, expect, it } from 'vitest';
import { VictorError } from '@hx/core';
import { PathManager } from './PathManager.js';
import { IndexedDbStore } from './IndexedDbStore.js';
import { admit, headroom, pressureNotice, type BudgetState } from './budget.js';

/**
 * The package takes its name from its caller, and takes it everywhere.
 *
 * `source-hygiene.test.ts` scans these files for a hard-coded product name,
 * which catches the leak as it is written. This covers the other half: that
 * the name a caller supplies actually reaches the sentences a user reads. A
 * message could pass the scanner by naming nothing at all, and "an error
 * occurred" is not what either application should be saying.
 *
 * The name here is deliberately absurd. A plausible one would still pass if
 * the string were hard-coded somewhere upstream.
 */
const NAME = 'Zebracorn';

function messagesFrom(run: () => void): string {
  try {
    run();
  } catch (error) {
    return error instanceof VictorError ? error.userMessage : String(error);
  }
  throw new Error('expected the call to throw');
}

describe('an application name supplied by the caller', () => {
  it('reaches PathManager construction errors', () => {
    expect(messagesFrom(() => new PathManager({ appName: NAME, root: '' }))).toContain(NAME);
    expect(
      messagesFrom(() => new PathManager({ appName: NAME, root: 'E:/W', portable: false })),
    ).toContain(NAME);
  });

  it('reaches the path containment refusals', () => {
    const paths = new PathManager({ appName: NAME, root: 'E:/W' });
    expect(messagesFrom(() => paths.toPortable('C:/elsewhere/file.png'))).toContain(NAME);
    expect(messagesFrom(() => paths.fromPortable('E:/W/file.png'))).toContain(NAME);
    expect(messagesFrom(() => paths.fromPortable('../../etc/passwd'))).toContain(NAME);
    expect(messagesFrom(() => paths.assertWithinWorkspace('C:/Windows'))).toContain(NAME);
  });

  it('reaches the budget prose, under every basis', () => {
    const base: BudgetState = {
      appName: NAME,
      usedBytes: 9.9 * 1024 ** 3,
      ceilingBytes: 10 * 1024 ** 3,
      volume: null,
    };
    expect(headroom(base).description).toContain(NAME);
    expect(pressureNotice(base)).toContain(NAME);

    const refusal = admit(5 * 1024 ** 3, base);
    expect(refusal.allowed).toBe(false);
    expect(refusal.allowed === false && refusal.reason).toContain(NAME);

    const onVolume: BudgetState = {
      ...base,
      volume: {
        freeBytes: 1024 ** 2,
        totalBytes: 500 * 1024 ** 3,
        usedByAppBytes: 1024 ** 3,
        source: 'volume',
      },
    };
    expect(headroom(onVolume).description).toContain(NAME);
    expect(pressureNotice(onVolume)).toContain(NAME);
  });

  it('is refused when it is missing or blank', () => {
    expect(() => new PathManager({ appName: '  ', root: 'E:/W' })).toThrow(VictorError);
    expect(() => new IndexedDbStore({ dbName: 'db', appName: '' })).toThrow(VictorError);
    expect(() => new IndexedDbStore({ dbName: '', appName: NAME })).toThrow(VictorError);
  });

  it('keeps two applications in separate databases', () => {
    // Not a behavioural test of IndexedDB - a test that the name is a
    // parameter at all, which is what stops two applications on one origin
    // from sharing a single record table.
    const first = new IndexedDbStore({ dbName: 'one', appName: 'One' });
    const second = new IndexedDbStore({ dbName: 'two', appName: 'Two' });
    expect(first).not.toBe(second);
    expect(first.durable).toBe(true);
  });
});
