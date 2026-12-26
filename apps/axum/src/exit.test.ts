import type { CleanupPlan, HandoffItem } from '@hx/portable';
import { UNREMOVABLE_REASON } from '@hx/portable';
import { describe, expect, it, vi } from 'vitest';

import {
  DRIVE_CLOSING,
  EXIT_BUDGET_SECONDS,
  ExitSequence,
  MINIMUM_HANDOFF_MS,
  NO_TRANSPORT_REASON,
  noTransport,
} from './exit.js';
import type { ClosingWords, ExitEffects } from './exit.js';

function items(count: number, bytes = 1024): HandoffItem[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `item-${index}`,
    kind: 'conversation' as const,
    bytes,
    state: 'pending' as const,
  }));
}

const EMPTY_PLAN: CleanupPlan = { remove: [], keep: [], bytes: 0 };

/** A transport that sent these and got a receipt for all of them. */
const both = (ids: readonly string[]) => ({ sent: ids, acknowledged: ids });

/** Every sequence needs closing words; these tests are the drive's. */
const exit = (effects: ExitEffects) => new ExitSequence(effects, { closing: DRIVE_CLOSING });

function planWith(bytes: number, osRecords = 0): CleanupPlan {
  return {
    remove: [{ path: '/tmp/axum-cache', kind: 'temp', bytes, reason: 'web view cache' }],
    keep: Array.from({ length: osRecords }, () => ({
      artifact: { path: 'prefetch entry', kind: 'os-record' as const, bytes: null, reason: 'ran' },
      reason: UNREMOVABLE_REASON,
    })),
    bytes,
  };
}

function effects(overrides: Partial<ExitEffects> = {}): ExitEffects {
  return {
    stopWork: async () => {},
    handOff: async (offered) => both(offered.map((item) => item.id)),
    clear: async () => {},
    residue: () => EMPTY_PLAN,
    cleanHost: async () => [],
    flush: async () => true,
    ...overrides,
  };
}

describe('Exit cannot lose data', () => {
  /**
   * The property the whole design rests on. At every moment each item is
   * either acknowledged at Victor or still on the drive, never neither — which
   * is why Exit asks for no confirmation.
   */
  it('deletes nothing that Victor did not acknowledge', async () => {
    const cleared: string[] = [];
    const report = await exit(
      effects({
        handOff: async (offered) => both(offered.slice(0, 2).map((item) => item.id)),
        clear: async (id) => {
          cleared.push(id);
        },
      }),
    ).run(items(5));

    expect(cleared).toEqual(['item-0', 'item-1']);
    expect(report.cleared).toBe(2);
    expect(report.keptUnsent).toBe(3);
  });

  it('deletes nothing at all when Victor refuses', async () => {
    const cleared: string[] = [];
    const report = await exit(
      effects({
        handOff: async () => {
          throw new Error('Victor did not answer.');
        },
        clear: async (id) => {
          cleared.push(id);
        },
      }),
    ).run(items(4));

    expect(cleared).toEqual([]);
    expect(report.cleared).toBe(0);
    expect(report.keptUnsent).toBe(4);
    expect(report.lines).toContain('Victor did not answer.');
  });

  it('deletes nothing when Victor sends no receipt', async () => {
    const report = await exit(
      effects({ handOff: async () => ({ sent: ['item-0'], acknowledged: [] }) }),
    ).run(items(3));

    expect(report.cleared).toBe(0);
    expect(report.keptUnsent).toBe(3);
  });

  /**
   * A transport claiming to have sent or received a receipt for something it
   * was never given would otherwise get that thing deleted. The check does not
   * depend on the transport being correct, which is the point of having it.
   */
  it('ignores an acknowledgement for something never offered', async () => {
    const cleared: string[] = [];
    const report = await exit(
      effects({
        handOff: async () => both(['item-0', 'the-profile', 'item-99']),
        clear: async (id) => {
          cleared.push(id);
        },
      }),
    ).run(items(2));

    expect(cleared).toEqual(['item-0']);
    expect(report.cleared).toBe(1);
  });

  /**
   * The guard that the first version of this file silently disabled, by
   * reporting only acknowledgements and so never telling the ledger anything
   * had been sent. A receipt for an item that never left is a bug or a
   * forgery, and either way not a reason to delete the user's only copy.
   */
  it('refuses to clear an item acknowledged but never sent', async () => {
    const cleared: string[] = [];
    const report = await exit(
      effects({
        handOff: async () => ({ sent: ['item-0'], acknowledged: ['item-0', 'item-1'] }),
        clear: async (id) => {
          cleared.push(id);
        },
      }),
    ).run(items(2));

    expect(cleared).toEqual(['item-0']);
    expect(report.cleared).toBe(1);
    expect(report.keptUnsent).toBe(1);
  });
});

describe('Exit never waits on Victor', () => {
  it('gives up at the deadline and keeps everything', async () => {
    vi.useFakeTimers();
    try {
      const run = exit(
        effects({
          handOff: (_offered, signal) =>
            new Promise((_resolve, reject) => {
              signal.addEventListener('abort', () =>
                reject(new Error('Victor did not answer in time.')),
              );
            }),
        }),
      ).run(items(3));

      await vi.advanceTimersByTimeAsync(EXIT_BUDGET_SECONDS * 1000 + 100);
      const report = await run;

      expect(report.cleared).toBe(0);
      expect(report.keptUnsent).toBe(3);
      expect(report.safeToRemove).toBe(true);
      expect(report.lines).toContain('Victor did not answer in time.');
    } finally {
      vi.useRealTimers();
    }
  });

  /**
   * When the host cleanup alone overruns the budget the promise is already
   * broken and said so; in that situation getting the data to Victor matters
   * more than the countdown.
   */
  it('still allows a floor for the handoff when the budget is already spent', async () => {
    let allowed = 0;
    const report = await exit(
      effects({
        residue: () => planWith(50 * 1024 ** 3), // far over ten seconds
        handOff: async (offered, signal) => {
          allowed = signal.aborted ? 0 : 1;
          return both(offered.map((item) => item.id));
        },
      }),
    ).run(items(1));

    expect(allowed).toBe(1);
    expect(MINIMUM_HANDOFF_MS).toBeGreaterThan(0);
    // And it says the ten seconds will not be met rather than counting down.
    expect(report.lines.some((line) => line.includes('longer than ten seconds'))).toBe(true);
  });

  it('does not call the transport at all when there is nothing to send', async () => {
    const handOff = vi.fn(async () => both([]));
    const report = await exit(effects({ handOff })).run([]);
    expect(handOff).not.toHaveBeenCalled();
    expect(report.reached).toBe('done');
  });
});

describe('there is no transport yet, and it says so', () => {
  it('refuses rather than reporting that nothing was acknowledged', async () => {
    await expect(noTransport()).rejects.toThrow(NO_TRANSPORT_REASON);
  });

  it('keeps everything and explains why', async () => {
    const report = await exit(effects({ handOff: noTransport })).run(items(2));
    expect(report.cleared).toBe(0);
    expect(report.keptUnsent).toBe(2);
    expect(report.lines).toContain(NO_TRANSPORT_REASON);
    // Never a claim of having sent anything.
    expect(report.lines.join(' ')).not.toContain('handed to Victor');
  });
});

describe('a failure part-way through still finishes Exit', () => {
  /**
   * One undeletable file must not cost the user the host cleanup, the flush,
   * or being told whether the drive is safe to pull. The delete failing is a
   * nuisance; not knowing whether to pull the drive is what corrupts a profile.
   */
  it('reports a failed delete and carries on', async () => {
    let flushed = false;
    const report = await exit(
      effects({
        clear: async (id) => {
          if (id === 'item-1') throw new Error('locked');
        },
        flush: async () => {
          flushed = true;
          return true;
        },
      }),
    ).run(items(3));

    expect(report.cleared).toBe(2);
    expect(report.keptUndeleted).toBe(1);
    expect(report.keptUnsent).toBe(0);
    expect(flushed).toBe(true);
    expect(report.reached).toBe('done');
  });

  /** Safe in two places is a different sentence from at risk in one. */
  it('says a failed delete is safe in both places', async () => {
    const report = await exit(
      effects({
        clear: async () => {
          throw new Error('locked');
        },
      }),
    ).run(items(1));

    expect(report.lines.some((line) => line.includes('safe in both places'))).toBe(true);
    expect(report.lines.some((line) => line.includes('Nothing has been lost'))).toBe(false);
  });

  it('reports host files it could not remove, and that the next run retries', async () => {
    const report = await exit(
      effects({ residue: () => planWith(1024), cleanHost: async () => ['/tmp/axum-cache'] }),
    ).run([]);

    expect(report.hostRemoved).toBe(0);
    expect(report.hostFailed).toEqual(['/tmp/axum-cache']);
    expect(report.safeToRemove).toBe(false);
    expect(report.lines.some((line) => line.includes('next run on this machine'))).toBe(true);
  });
});

describe('each host states its own ending', () => {
  /** "on a drive" but "in a browser", so the preposition travels with it. */
  it('reads correctly for a host things are kept *in* rather than *on*', async () => {
    const browser: ClosingWords = {
      whereKept: 'in this browser',
      safe: 'Signed out.',
      stillWriting: 'Still writing.',
      stillCleaning: 'Still clearing up.',
    };
    const report = await new ExitSequence(effects({ handOff: noTransport }), {
      closing: browser,
    }).run(items(2));

    expect(report.lines.some((line) => line.includes('still in this browser'))).toBe(true);
    expect(report.lines.join(' ')).not.toContain('still on this browser');
  });

  /**
   * The browser build has no drive, so it must never end by telling someone to
   * remove one. The closing words are a required parameter for that reason.
   */
  it('uses the words it was given rather than the drive wording', async () => {
    const browser: ClosingWords = {
      whereKept: 'in this browser',
      safe: 'Signed out. Nothing of yours is left in this browser.',
      stillWriting: 'Still writing. Give it a moment.',
      stillCleaning: 'Still clearing up.',
    };
    const report = await new ExitSequence(effects(), { closing: browser }).run(items(1));

    expect(report.lines.at(-1)).toBe('Signed out. Nothing of yours is left in this browser.');
    // The whole report, not only the last line. Checking only the ending is
    // what let "cleared from the drive" survive the first attempt at this.
    expect(report.lines.join(' ')).not.toContain('drive');
    expect(report.lines.join(' ')).toContain('handed to Victor and cleared.');
  });

  it('reports the drive wording when that is what it was given', async () => {
    const report = await exit(effects({ flush: async () => false })).run([]);
    expect(report.lines.at(-1)).toBe(DRIVE_CLOSING.stillWriting);
  });
});

describe('what it tells the truth about', () => {
  it('does not claim the drive is safe to remove while writes are open', async () => {
    const report = await exit(effects({ flush: async () => false })).run([]);
    expect(report.safeToRemove).toBe(false);
    expect(report.lines.some((line) => line.includes('could damage the profile'))).toBe(true);
  });

  it('says the machine still records that a program ran', async () => {
    const report = await exit(effects({ residue: () => planWith(1024, 2) })).run([]);
    expect(report.hostKept).toBe(2);
    expect(report.lines.some((line) => line.includes('does not rewrite'))).toBe(true);
  });

  it('ends with the all-clear when everything worked', async () => {
    const report = await exit(effects()).run(items(2));
    expect(report.lines.at(-1)).toBe('Done. You can remove the drive.');
    expect(report.safeToRemove).toBe(true);
    expect(report.sent).toBe(2);
    expect(report.cleared).toBe(2);
  });

  it('passes through every stage in order', async () => {
    const seen: string[] = [];
    const sequence = exit(
      effects({
        stopWork: async () => {
          seen.push('stopping');
        },
        handOff: async (offered) => {
          seen.push('sending');
          return both(offered.map((item) => item.id));
        },
        clear: async () => {
          seen.push('clearing');
        },
        cleanHost: async () => {
          seen.push('cleaning');
          return [];
        },
        flush: async () => {
          seen.push('flushing');
          return true;
        },
      }),
    );
    await sequence.run(items(1));
    expect(seen).toEqual(['stopping', 'sending', 'clearing', 'cleaning', 'flushing']);
    expect(sequence.stage).toBe('done');
  });
});
