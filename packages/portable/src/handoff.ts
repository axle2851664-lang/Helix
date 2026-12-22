/**
 * Sending the drive's accumulated data home on the way out, and only then
 * deleting it.
 *
 * The request: on Exit, push everything to the home machine, then wipe the
 * drive's own copy, so nothing accumulates on a drive that has to stay small.
 *
 * The whole of this file is one rule, and it is the rule the request does not
 * state because nobody thinks to: **nothing is deleted until its arrival has
 * been acknowledged.** Send-then-delete is one network failure away from
 * destroying the user's data, and the failure is likely rather than exotic —
 * a borrowed computer with no route home, or the home machine switched off, is
 * the normal case for a drive that travels.
 *
 * So "delete all its data" is honoured exactly as far as it is safe to honour,
 * and refused in the one case where honouring it would lose the thing it was
 * meant to protect. What stays behind is reported rather than hidden.
 */

/**
 * Where an item has got to.
 *
 * `sent` and `acknowledged` are separate states and the separation is the
 * point: a message that left is not a message that arrived. Collapsing them is
 * precisely the fabricated success the brief forbids.
 */
export type HandoffState = 'pending' | 'sent' | 'acknowledged' | 'failed';

export interface HandoffItem {
  readonly id: string;
  /** What it is, for the sentence the user reads. */
  readonly kind: 'note' | 'conversation' | 'log';
  readonly bytes: number;
  readonly state: HandoffState;
}

export interface HandoffSummary {
  readonly total: number;
  readonly acknowledged: number;
  readonly remaining: number;
  /** Bytes that may now be deleted from the drive. */
  readonly wipeableBytes: number;
  /** Whether every item is safely home. */
  readonly complete: boolean;
  readonly message: string;
}

/**
 * The exit handoff.
 *
 * Deliberately has no method that deletes. It reports which items are safe to
 * delete and the caller does the deleting, which keeps the dangerous operation
 * in one place and this decision testable without anything to lose.
 */
export class HandoffLedger {
  readonly #items = new Map<string, HandoffItem>();

  add(item: Omit<HandoffItem, 'state'>): void {
    this.#items.set(item.id, { ...item, state: 'pending' });
  }

  /** Mark an item as having left. Not as having arrived — see `acknowledge`. */
  markSent(id: string): void {
    const item = this.#items.get(id);
    if (item) this.#items.set(id, { ...item, state: 'sent' });
  }

  /**
   * Record a receipt from the other side.
   *
   * The only route to `acknowledged`, and the only thing that makes an item
   * deletable. A caller cannot shortcut it: there is no `markAcknowledged` that
   * takes the sender's word, because the sender's word is exactly what is not
   * evidence here.
   */
  acknowledge(id: string): void {
    const item = this.#items.get(id);
    if (!item) return;
    // Acknowledging something never sent would mean a receipt arrived for a
    // message that did not. That is a bug or a forgery; either way it is not a
    // reason to delete the user's only copy.
    if (item.state !== 'sent') return;
    this.#items.set(id, { ...item, state: 'acknowledged' });
  }

  markFailed(id: string): void {
    const item = this.#items.get(id);
    if (item) this.#items.set(id, { ...item, state: 'failed' });
  }

  /**
   * Exactly the items that are safe to delete from the drive.
   *
   * Nothing else, ever. This is the function that would have to be wrong for
   * data to be lost, which is why it is three lines and has a test asserting
   * each other state is excluded by name.
   */
  wipeable(): readonly HandoffItem[] {
    return [...this.#items.values()].filter((item) => item.state === 'acknowledged');
  }

  /** What stays on the drive, because it is not safely home. */
  remaining(): readonly HandoffItem[] {
    return [...this.#items.values()].filter((item) => item.state !== 'acknowledged');
  }

  /** Forget an item once the caller has actually deleted it. */
  forget(id: string): void {
    this.#items.delete(id);
  }

  get size(): number {
    return this.#items.size;
  }

  summary(): HandoffSummary {
    const all = [...this.#items.values()];
    const acknowledged = all.filter((item) => item.state === 'acknowledged');
    const remaining = all.length - acknowledged.length;
    const wipeableBytes = acknowledged.reduce((sum, item) => sum + item.bytes, 0);

    if (all.length === 0) {
      return {
        total: 0,
        acknowledged: 0,
        remaining: 0,
        wipeableBytes: 0,
        complete: true,
        message: 'There is nothing waiting to go home.',
      };
    }

    if (remaining === 0) {
      return {
        total: all.length,
        acknowledged: acknowledged.length,
        remaining: 0,
        wipeableBytes,
        complete: true,
        message: `All ${all.length} ${all.length === 1 ? 'item is' : 'items are'} safely home. Clearing the drive's copies.`,
      };
    }

    /**
     * The honest sentence for the case that actually happens.
     *
     * It says what stays and why, and it does not say "synced". A person who
     * reads this and unplugs the drive has lost nothing; a person who read
     * "done" and unplugged it would have.
     */
    return {
      total: all.length,
      acknowledged: acknowledged.length,
      remaining,
      wipeableBytes,
      complete: false,
      message:
        acknowledged.length === 0
          ? `Could not reach the home machine, so nothing has been cleared. All ${all.length} ${all.length === 1 ? 'item stays' : 'items stay'} on the drive and will go next time.`
          : `${acknowledged.length} of ${all.length} sent. The other ${remaining} ${remaining === 1 ? 'stays' : 'stay'} on the drive until the home machine can be reached.`,
    };
  }
}

/**
 * What is *not* sent home and not deleted either.
 *
 * "Delete all its data" has to stop somewhere short of the data that makes the
 * application itself: preferences, the persona, the key that authenticates the
 * link. Wiping those would reset it to a stranger on every use, which is not
 * what anyone means by clearing out logs.
 *
 * So the distinction is between **accumulated** data — logs, history, notes,
 * which grow without limit and are what the request is actually about — and
 * the **profile**, which is small, bounded, and the thing that makes it itself.
 * Only the first is handed off and cleared.
 */
/**
 * Two keys, not one, and they are kept separate on purpose.
 *
 * `link-key` authenticates *messages* between the two assistants. The network
 * key authenticates *joining a private network*. They answer different
 * questions, they are revoked in different places, and revoking one does
 * nothing to the other — a drive whose network key has been revoked can still
 * prove which assistant it is, and a drive whose link key has been rotated can
 * still join the network.
 *
 * Merging them into one "credential" would make the lost-drive story wrong in
 * both directions: revoking the network key would silently invalidate the link,
 * and rotating the link key would silently drop the drive off the network.
 */
export const PROFILE_KEEPS = [
  'preferences',
  'persona',
  'link-key',
  'tailnet-key',
  'sync-state',
] as const;

/**
 * A cap on what may accumulate before it is handed off regardless.
 *
 * The observation behind it was the user's: logs take up room on a drive that
 * also has to hold the models. A cap turns that from a thing to remember into
 * a thing that cannot happen, and the figure is deliberately small — this is
 * a transcript, not a database.
 */
export const ACCUMULATION_CAP_BYTES = 256 * 1024 * 1024;

export function overAccumulationCap(bytes: number): boolean {
  return bytes > ACCUMULATION_CAP_BYTES;
}
