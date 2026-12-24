import type { LinkClient } from '@hx/wire';
import type { CleanupPlan, HandoffItem } from '@hx/portable';

import type { ClosingWords, ExitEffects, HandoffOutcome } from '../exit.js';
import { noTransport } from '../exit.js';
import type { Journal } from './journal.js';
import { NOTE_ID_PREFIX } from './notes.js';
import type { Notes } from './notes.js';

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
  readonly notes: Notes;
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
    /**
     * Delete one item, from whichever store it came from.
     *
     * Routed on the id's prefix, which is the second honest job that prefix
     * does: notes carry one so the receiving side will accept their ids, and
     * conversations use bare UUIDs, so the two sets cannot overlap. A test
     * asserts that rather than leaving it as an assumption.
     */
    clear: async (id) => {
      if (id.startsWith(NOTE_ID_PREFIX)) await options.notes.forget(id);
      else await options.journal.forget(id);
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

/**
 * The real handoff, over the link.
 *
 * One envelope per item, because the ledger records acceptance per item and a
 * batch in one envelope could only ever be all or nothing.
 *
 * ## Two scopes, because they are two different permissions
 *
 * Notes go under `notes.write` and conversations under `memory.write`. Both
 * are granted, and they stay separate rather than collapsing into one: a
 * scope is what a person reads before agreeing to it, so carrying
 * conversations under a name that says "notes" would be a mislabelled
 * permission — and it would mean revoking one could not be done without
 * revoking the other.
 *
 * `memory.write` was introduced ungranted and granted afterwards, deliberately.
 * If it is ever revoked, nothing here breaks: the conversations are refused,
 * Exit keeps them, and says so.
 *
 * ## Sent and acknowledged are recorded separately
 *
 * An item counts as sent once the far side answered at all, and acknowledged
 * only on an explicit yes. A request that got no answer is neither: it may
 * have arrived, so nothing may be deleted, and the retry is a fresh envelope
 * carrying the same payload — which is why payload ids have to be stable.
 */
export function linkHandOff(options: {
  client: LinkClient;
  journal: Journal;
  notes: Notes;
}): (items: readonly HandoffItem[], signal: AbortSignal) => Promise<HandoffOutcome> {
  return async (items, signal) => {
    const sent: string[] = [];
    const acknowledged: string[] = [];

    for (const item of items) {
      if (signal.aborted) break;

      const isNote = item.id.startsWith(NOTE_ID_PREFIX);
      const record = isNote
        ? await options.notes.load(item.id)
        : await options.journal.load(item.id);
      // Gone between listing and sending. Nothing to hand over, and nothing to
      // delete either — it is already not there.
      if (record === null) continue;

      const outcome = await options.client.send(
        isNote ? 'notes.write' : 'memory.write',
        'data',
        record,
        signal,
      );

      if (outcome.state === 'cancelled') break;
      if (outcome.state === 'unreachable') continue;

      // An answer came back, so it reached the far side's endpoint.
      sent.push(item.id);
      if (outcome.state === 'acknowledged') acknowledged.push(item.id);
    }

    return { sent, acknowledged };
  };
}

/** Everything accumulated, as items for the handoff ledger. */
export async function itemsToHandOff(options: {
  journal: Journal;
  notes: Notes;
}): Promise<ReadonlyArray<{ id: string; kind: 'conversation' | 'note'; bytes: number; state: 'pending' }>> {
  // Per-item sizes are not tracked; an even share is honest enough for a
  // progress figure and is never used to decide what may be deleted.
  const share = (total: number, count: number) => (count === 0 ? 0 : Math.round(total / count));

  const conversations = await options.journal.list();
  const conversationShare = share(await options.journal.sizeBytes(), conversations.length);

  const written = await options.notes.list();
  const noteShare = share(await options.notes.sizeBytes(), written.length);

  return [
    ...conversations.map((entry) => ({
      id: entry.id,
      kind: 'conversation' as const,
      bytes: conversationShare,
      state: 'pending' as const,
    })),
    ...written.map((entry) => ({
      id: entry.id,
      kind: 'note' as const,
      bytes: noteShare,
      state: 'pending' as const,
    })),
  ];
}
