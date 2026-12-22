import { describe, expect, it } from 'vitest';

import {
  estimateCleanup,
  isRemovable,
  ResidueLedger,
  safeToRemove,
  UNREMOVABLE_REASON,
} from '@hx/portable';
import type { HostArtifact } from '@hx/portable';

const MB = 1024 ** 2;
const GB = 1024 ** 3;

function artifact(over: Partial<HostArtifact> = {}): HostArtifact {
  return {
    path: 'C:/Users/someone/AppData/Local/Temp/cache-1',
    kind: 'temp',
    bytes: 4 * MB,
    reason: 'Scratch space for a running conversation.',
    ...over,
  };
}

describe('the ledger of what was left on someone else\u2019s machine', () => {
  it('needs to know which machine, because a ledger is never merged', () => {
    expect(() => new ResidueLedger('  ')).toThrow('per machine');
    expect(new ResidueLedger('desktop-7').hostId).toBe('desktop-7');
  });

  /**
   * Recording the same path twice is a cache that grew, not two caches.
   * Duplicating it would double the size estimate, and the size estimate is
   * what the ten-second promise rests on.
   */
  it('replaces an entry for the same path rather than counting it twice', () => {
    const ledger = new ResidueLedger('desktop-7');
    ledger.record(artifact({ bytes: 4 * MB }));
    ledger.record(artifact({ bytes: 9 * MB }));
    expect(ledger.size).toBe(1);
    expect(ledger.plan().bytes).toBe(9 * MB);
  });

  it('forgets an entry once it has actually been deleted', () => {
    const ledger = new ResidueLedger('desktop-7');
    ledger.record(artifact());
    ledger.forget(artifact().path);
    expect(ledger.size).toBe(0);
    expect(ledger.plan().remove).toEqual([]);
  });

  /**
   * Largest first, so the long deletion starts immediately instead of queueing
   * behind a hundred small ones. The ten seconds are spent on the big item.
   */
  it('plans the largest deletion first', () => {
    const ledger = new ResidueLedger('desktop-7');
    ledger.record(artifact({ path: 'a', bytes: 1 * MB }));
    ledger.record(artifact({ path: 'b', bytes: 50 * MB }));
    ledger.record(artifact({ path: 'c', bytes: 7 * MB }));
    expect(ledger.plan().remove.map((entry) => entry.path)).toEqual(['b', 'c', 'a']);
  });
});

describe('what will not be removed, and why', () => {
  it('never removes the operating system\u2019s own record that a program ran', () => {
    expect(isRemovable('os-record')).toBe(false);
    for (const kind of ['webview-data', 'temp', 'log'] as const) {
      expect(isRemovable(kind)).toBe(true);
    }
  });

  /**
   * The honest claim is narrower than "leaves no trace", and this is where the
   * narrowing is kept. Erasing the system's log of what ran is not a user
   * program's business and is indistinguishable from malware; the brief
   * forbids interfering with the operating system, and this is where that
   * rule bites.
   */
  it('keeps the OS record in the plan, with the reason, rather than omitting it', () => {
    const ledger = new ResidueLedger('desktop-7');
    ledger.record(artifact({ path: 'prefetch entry', kind: 'os-record', bytes: null }));
    ledger.record(artifact({ path: 'temp/cache', kind: 'temp' }));

    const plan = ledger.plan();
    expect(plan.remove.map((entry) => entry.path)).toEqual(['temp/cache']);
    expect(plan.keep).toHaveLength(1);
    expect(plan.keep[0]?.reason).toBe(UNREMOVABLE_REASON);
    // And it contributes nothing to the time estimate, having no size of ours.
    expect(plan.bytes).toBe(4 * MB);
  });
});

describe('the ten-second promise', () => {
  /**
   * It is kept, and it is kept by a design decision rather than by luck:
   * nothing large goes on the host, because the web view's data folder is
   * pointed at the drive. Tens of megabytes delete instantly even on a tired
   * stick.
   */
  it('is comfortably met when only caches and scratch are on the host', () => {
    const ledger = new ResidueLedger('desktop-7');
    ledger.record(artifact({ path: 'webview', kind: 'webview-data', bytes: 40 * MB }));
    ledger.record(artifact({ path: 'temp', kind: 'temp', bytes: 12 * MB }));

    const estimate = estimateCleanup(ledger.plan());
    expect(estimate.withinBudget).toBe(true);
    expect(estimate.estimatedSeconds).toBeLessThan(5);
    expect(estimate.message).toContain('safe to remove');
  });

  /**
   * And it breaks where that redirection did not happen — an older build, or a
   * host that refused it. The answer is computed from the plan rather than
   * asserted, so this case produces a cautious message instead of a countdown
   * that reaches zero while files are still going.
   */
  it('admits it when a model cache ended up on the host after all', () => {
    const ledger = new ResidueLedger('desktop-7');
    ledger.record(artifact({ path: 'models', kind: 'webview-data', bytes: 5 * GB }));

    const estimate = estimateCleanup(ledger.plan());
    expect(estimate.withinBudget).toBe(false);
    expect(estimate.estimatedSeconds).toBeGreaterThan(10);
    expect(estimate.message).toContain('5.0 GB');
    expect(estimate.message).toContain('longer than ten seconds');
  });

  it('counts the teardown itself, not only the deleting', () => {
    const empty = estimateCleanup({ remove: [], keep: [], bytes: 0 });
    expect(empty.estimatedSeconds).toBeGreaterThan(0);
    expect(empty.withinBudget).toBe(true);
  });

  it('uses a pessimistic disk rate, so the estimate is a worst case', () => {
    const plan = { remove: [], keep: [], bytes: 100 * MB };
    // The default assumes a tired USB 2 stick; a real internal disk is faster,
    // so the default estimate must be the slower of the two.
    const assumed = estimateCleanup(plan).estimatedSeconds;
    const fast = estimateCleanup(plan, 10, 500 * MB).estimatedSeconds;
    expect(assumed).toBeGreaterThan(fast);
  });
});

describe('when the drive may actually be pulled out', () => {
  it('says yes only when the host is clean and the drive has finished writing', () => {
    expect(
      safeToRemove({ hostCleaned: true, writesFlushed: true, handlesClosed: true }),
    ).toEqual({ safe: true, message: 'Done. You can remove the drive.' });
  });

  /**
   * The condition people forget. An open handle is exactly why a computer
   * refuses to eject, and refusing to eject is why a person pulls the drive
   * out anyway — which is how a profile gets corrupted. So an unflushed write
   * outranks an unclean host in the message, because it is the one that costs
   * data.
   */
  it('puts an unfinished write ahead of an unclean host', () => {
    const result = safeToRemove({
      hostCleaned: false,
      writesFlushed: false,
      handlesClosed: false,
    });
    expect(result.safe).toBe(false);
    expect(result.message).toContain('damage the profile');
  });

  it('distinguishes a safe drive from a dirty computer', () => {
    const result = safeToRemove({ hostCleaned: false, writesFlushed: true, handlesClosed: true });
    expect(result.safe).toBe(false);
    expect(result.message).toContain('safe to remove, but');
  });

  it('refuses while a handle is open even if writes are flushed', () => {
    const result = safeToRemove({ hostCleaned: true, writesFlushed: true, handlesClosed: false });
    expect(result.safe).toBe(false);
  });
});
