import type { CleanupPlan } from '@hx/portable';

import type { ClosingWords, ExitEffects, HandoffOutcome } from '../exit.js';
import { noTransport } from '../exit.js';
import type { Journal } from './journal.js';

/**
 * Exit, as it honestly reads in a browser.
 *
 * Two things differ from a drive and both change what may be said.
 *
 * There is no drive to remove, so none of the wording may mention one — hence
 * the separate vocabulary rather than the drive's.
 *
 * And there is no host residue to clean, because in a browser **AXUM's data is
 * already on the computer**. The drive build's residue ledger tracks the
 * caches and scratch files a portable run leaves on a borrowed machine; here
 * there is no such distinction to draw. Reporting an empty cleanup plan is the
 * accurate answer, not a stub: there is genuinely nothing of that kind to
 * remove. What the browser *can* clear is its own stored conversations, and
 * that is the `clear` step, not the cleanup step.
 */
export const BROWSER_CLOSING: ClosingWords = {
  whereKept: 'in this browser',
  safe: 'Signed out, and AXUM is locked.',
  stillWriting: 'Still finishing writing. One moment before you close the tab.',
  stillCleaning: 'Still clearing up.',
};

/** Nothing of the drive-residue kind exists here. */
const NOTHING_ON_THE_HOST: CleanupPlan = { remove: [], keep: [], bytes: 0 };

export interface BrowserExitOptions {
  readonly journal: Journal;
  /** Cancel in-flight model work. */
  readonly stopWork?: () => void;
  /**
   * How items reach Helix.
   *
   * Defaults to the stand-in that refuses, because no transport exists yet.
   * Exit therefore clears nothing and says why, which is the truth.
   */
  readonly handOff?: (
    items: Parameters<ExitEffects['handOff']>[0],
    signal: AbortSignal,
  ) => Promise<HandoffOutcome>;
}

export function browserExit(options: BrowserExitOptions): ExitEffects {
  return {
    stopWork: async () => {
      options.stopWork?.();
    },
    handOff: options.handOff ?? ((items, signal) => noTransport(items, signal)),
    clear: async (id) => {
      await options.journal.forget(id);
    },
    residue: () => NOTHING_ON_THE_HOST,
    cleanHost: async () => [],
    /**
     * OPFS writes are durable once the writable stream closes, and the journal
     * closes each one before resolving. There is no separate flush to perform,
     * so this reports true rather than pretending to do work.
     */
    flush: async () => true,
  };
}

/** The conversations, as items for the handoff ledger. */
export async function itemsToHandOff(journal: Journal): Promise<
  ReadonlyArray<{ id: string; kind: 'conversation'; bytes: number; state: 'pending' }>
> {
  const summaries = await journal.list();
  const total = await journal.sizeBytes();
  // Per-item sizes are not tracked; an even share is honest enough for a
  // progress figure and is never used to decide what may be deleted.
  const share = summaries.length === 0 ? 0 : Math.round(total / summaries.length);
  return summaries.map((entry) => ({
    id: entry.id,
    kind: 'conversation' as const,
    bytes: share,
    state: 'pending' as const,
  }));
}
