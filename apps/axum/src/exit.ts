import type { CleanupPlan, HandoffItem } from '@hx/portable';
import { HandoffLedger, estimateCleanup, safeToRemove } from '@hx/portable';

/**
 * Exit: hand what has accumulated to Victor, clear it, clean the host, go.
 *
 * Everything here already existed in pieces — the handoff ledger, the residue
 * plan, the time estimate, the safe-to-remove check, the journal. This is the
 * composition, and on this project the composition has been where the defects
 * are: three times now, every function correct and the arrangement of them
 * wrong, caught only by looking at what came out. So the invariants are
 * written down here as code rather than left to hold by luck.
 *
 * ## Exit cannot lose data, and that is a property rather than a hope
 *
 * An item is deleted from the drive only if Victor has acknowledged receiving
 * it. So at every moment each item is either acknowledged at Victor — safe — or
 * still on the drive — also safe. There is no window in which it is neither.
 *
 * That is why Exit asks for no confirmation. A button that cannot destroy
 * anything does not need a dialogue in front of it, and the request was for one
 * press.
 *
 * ## Exit never waits on Victor
 *
 * The handoff is the only slow part. A deletion of a few megabytes is instant;
 * reaching another machine over a network is not, and a network that is simply
 * going to hang hangs for as long as you let it. So the handoff gets a deadline
 * derived from the ten-second budget, and when the deadline passes the sequence
 * carries on **without deleting anything**. The drive is still safe to remove,
 * and the report says plainly that the data is still on it.
 *
 * ## There is no transport yet
 *
 * `@hx/link` is the protocol — envelopes, signatures, scopes, replay memory —
 * and not the wire. Nothing in this repository has yet carried a signed
 * envelope to Victor and had it acknowledged. Until something does, `handOff`
 * is supplied by a stand-in that reports it cannot reach Victor, which means
 * Exit clears nothing and says so. That is the honest state, and the brief is
 * explicit: no claiming the two systems are connected before a real,
 * authenticated connection has been implemented and tested.
 */

export type ExitStage =
  /** Cancel whatever the model is in the middle of. */
  | 'stopping'
  /** Offer the accumulated data to Victor. */
  | 'sending'
  /** Delete what Victor acknowledged — and nothing else. */
  | 'clearing'
  /** Remove this application's own files from the host. */
  | 'cleaning'
  /** Flush drive writes and close handles. */
  | 'flushing'
  | 'done';

export const EXIT_BUDGET_SECONDS = 10;

/**
 * The least time the handoff is given, even when the budget is already spent.
 *
 * If the host cleanup alone will overrun ten seconds then the promise is
 * already broken and the message already says so, and in that situation
 * getting the data to Victor matters more than the countdown. A floor rather
 * than a zero.
 */
export const MINIMUM_HANDOFF_MS = 2000;

/**
 * How this host describes finishing. Required, never defaulted.
 *
 * `safeToRemove` in `@hx/portable` returns sentences about removing a drive,
 * which are right on a stick and wrong in a browser, where there is no drive
 * and the data was on the computer all along. Defaulting to the drive wording
 * would have let the browser build end with "You can remove the drive" on a
 * machine with nothing plugged into it — the same shape of contradiction as the
 * header that once announced no build existed for a visibly running page.
 *
 * So each host states its own ending, and the type makes forgetting impossible
 * rather than merely discouraged. The verdict itself still comes from
 * `safeToRemove`; only the words are local.
 *
 * The first version of this covered only the final line, and a test asking
 * whether the browser's report mentioned a drive anywhere found the rest:
 * "cleared from the drive", "still on the drive". Hence `storage` — a narrow
 * fix to the last sentence would have left the same contradiction three lines
 * further up.
 */
export interface ClosingWords {
  /**
   * Where kept data sits, preposition included: "on the drive", "in this
   * browser".
   *
   * The preposition is part of it because it differs — things sit *on* a drive
   * and *in* a browser — and a bare noun produced "2 items still on this
   * browser" in the first browser run. Only one line needs the location at
   * all; the others were reworded to do without it rather than carry a second
   * near-identical field that could drift out of step with this one.
   */
  readonly whereKept: string;
  /** Everything finished and it is safe to go. */
  readonly safe: string;
  /** Writes are still going; leaving now could damage the profile. */
  readonly stillWriting: string;
  /** The profile is safe but host files are still being cleared. */
  readonly stillCleaning: string;
}

/** The wording for a drive, taken from the portable package's own sentences. */
export const DRIVE_CLOSING: ClosingWords = {
  whereKept: 'on the drive',
  safe: 'Done. You can remove the drive.',
  stillWriting: 'Still finishing writes to the drive. Removing it now could damage the profile.',
  stillCleaning: 'The drive is safe to remove, but files are still being cleared from this computer.',
};

export interface ExitReport {
  readonly reached: ExitStage;
  /** Items Victor acknowledged. */
  readonly sent: number;
  /** Items deleted from the drive. Never more than `sent`. */
  readonly cleared: number;
  /** Items kept because Victor did not acknowledge them. Nothing is lost. */
  readonly keptUnsent: number;
  /**
   * Items Victor has, which are still on the drive because the delete failed.
   *
   * Counted apart from `keptUnsent` because it is a different situation to be
   * in and deserves a different sentence: the data is safe in two places
   * rather than at risk in one, and the next Exit will clear it.
   */
  readonly keptUndeleted: number;
  readonly hostRemoved: number;
  /** Host artifacts deliberately left, each an operating-system record. */
  readonly hostKept: number;
  /** Host artifacts that could not be removed, by path. */
  readonly hostFailed: readonly string[];
  readonly elapsedMs: number;
  readonly withinBudget: boolean;
  readonly safeToRemove: boolean;
  /** What AXUM says, in order. */
  readonly lines: readonly string[];
}

/**
 * What a handoff attempt actually established, which is two facts, not one.
 *
 * The first version of this returned only the acknowledged ids, and that was
 * wrong in a way worth recording. `HandoffLedger.acknowledge` refuses any item
 * it has not first been told left the machine — on the grounds that a receipt
 * for a message that was never sent is a bug or a forgery either way. Reporting
 * only acknowledgements gave the ledger no way to know anything had been sent,
 * so every acknowledgement was refused and Exit cleared nothing, for ever,
 * looking exactly like "Victor is not connected".
 *
 * Adding a blanket `markSent` for everything offered would have fixed the
 * symptom and gutted the guard: the ledger would then take the transport's word
 * on both halves at once. Asking the transport to report them separately keeps
 * the check meaningful — a transport that claims a receipt for something it
 * never sent is caught by the ledger rather than believed.
 */
export interface HandoffOutcome {
  /** Ids that left this machine. */
  readonly sent: readonly string[];
  /** Ids Victor sent a receipt for. */
  readonly acknowledged: readonly string[];
}

export interface ExitEffects {
  /** Cancel in-flight model work. */
  stopWork(): Promise<void>;
  /**
   * Offer items to Victor; resolve with what left and what was acknowledged.
   *
   * Must reject or resolve empty rather than pretend. The signal fires when
   * the deadline passes.
   */
  handOff(items: readonly HandoffItem[], signal: AbortSignal): Promise<HandoffOutcome>;
  /** Delete one item from the drive. Called only for acknowledged ids. */
  clear(id: string): Promise<void>;
  /** What this application has left on the host. */
  residue(): CleanupPlan;
  /** Remove host artifacts; resolve with the paths it could not remove. */
  cleanHost(plan: CleanupPlan): Promise<readonly string[]>;
  /** Flush drive writes and close handles. False if something is still open. */
  flush(): Promise<boolean>;
}

/**
 * A stand-in for a transport that does not exist yet.
 *
 * It refuses rather than succeeding, so that an Exit run with nothing wired up
 * keeps every item on the drive and reports why. Returning an empty list
 * instead would have read as "Victor acknowledged none of it", which is a
 * different and untrue statement.
 */
export const NO_TRANSPORT_REASON =
  'There is no connection to Victor yet, so nothing has been handed over and nothing has been cleared.';

export async function noTransport(
  _items?: readonly HandoffItem[],
  _signal?: AbortSignal,
): Promise<HandoffOutcome> {
  throw new Error(NO_TRANSPORT_REASON);
}

export class ExitSequence {
  readonly #effects: ExitEffects;
  readonly #budgetSeconds: number;
  readonly #now: () => number;
  #stage: ExitStage = 'stopping';

  readonly #closing: ClosingWords;

  constructor(
    effects: ExitEffects,
    options: { closing: ClosingWords; budgetSeconds?: number; now?: () => number },
  ) {
    this.#effects = effects;
    this.#closing = options.closing;
    this.#budgetSeconds = options.budgetSeconds ?? EXIT_BUDGET_SECONDS;
    this.#now = options.now ?? (() => Date.now());
  }

  get stage(): ExitStage {
    return this.#stage;
  }

  async run(items: readonly HandoffItem[]): Promise<ExitReport> {
    const startedAt = this.#now();
    const lines: string[] = [];

    const ledger = new HandoffLedger();
    for (const item of items) {
      ledger.add({ id: item.id, kind: item.kind, bytes: item.bytes });
    }

    this.#stage = 'stopping';
    await this.#effects.stopWork();

    // The plan is read before anything is sent, because it sets the deadline.
    const plan = this.#effects.residue();
    const estimate = estimateCleanup(plan, this.#budgetSeconds);

    this.#stage = 'sending';
    const outcome = await this.#handOffWithin(items, estimate.estimatedSeconds, lines);

    /**
     * Only ids that were actually offered.
     *
     * A transport claiming to have sent or received a receipt for something it
     * was never given would otherwise get that thing deleted. The protocol is
     * signed, but this check costs one set membership and does not depend on
     * the transport being correct — which is the whole point of putting it
     * here.
     */
    const offered = new Set(items.map((item) => item.id));
    for (const id of outcome.sent) {
      if (offered.has(id)) ledger.markSent(id);
    }
    // The ledger refuses any of these that was not just marked sent.
    for (const id of outcome.acknowledged) {
      if (offered.has(id)) ledger.acknowledge(id);
    }

    this.#stage = 'clearing';
    const sent = ledger.wipeable().length;
    let cleared = 0;
    let keptUndeleted = 0;
    for (const item of ledger.wipeable()) {
      /**
       * A failed delete must not abandon the rest of Exit.
       *
       * The first version of this let the error out, which meant one
       * undeletable file cost the user the host cleanup, the flush, and the
       * report telling them whether the drive was safe to pull. The delete
       * failing is a nuisance; not being told whether to pull the drive is the
       * thing that corrupts a profile.
       */
      try {
        await this.#effects.clear(item.id);
        ledger.forget(item.id);
        cleared += 1;
      } catch {
        keptUndeleted += 1;
      }
    }

    const keptUnsent = ledger.size - keptUndeleted;
    if (cleared > 0) {
      lines.push(`${describeCount(cleared, 'item')} handed to Victor and cleared.`);
    }
    if (keptUnsent > 0) {
      lines.push(
        `${describeCount(keptUnsent, 'item')} still ${this.#closing.whereKept}, because Victor has not confirmed having ${keptUnsent === 1 ? 'it' : 'them'}. Nothing has been lost.`,
      );
    }
    if (keptUndeleted > 0) {
      lines.push(
        `Victor has ${describeCount(keptUndeleted, 'item')} that could not be deleted. ${keptUndeleted === 1 ? 'It is' : 'They are'} safe in both places, and the next Exit will clear ${keptUndeleted === 1 ? 'it' : 'them'}.`,
      );
    }

    this.#stage = 'cleaning';
    const hostFailed = await this.#effects.cleanHost(plan);
    const hostRemoved = plan.remove.length - hostFailed.length;
    if (!estimate.withinBudget) lines.push(estimate.message);
    if (hostFailed.length > 0) {
      lines.push(
        `${describeCount(hostFailed.length, 'file')} could not be removed from this computer. The next run on this machine will try again.`,
      );
    }
    if (plan.keep.length > 0) {
      lines.push(
        'This computer still records that a program ran. AXUM removes its own files and does not rewrite the system\u2019s logs.',
      );
    }

    this.#stage = 'flushing';
    const flushed = await this.#effects.flush();

    const verdict = safeToRemove({
      hostCleaned: hostFailed.length === 0,
      writesFlushed: flushed,
      handlesClosed: flushed,
    });
    // The verdict is shared; the sentence is this host's own.
    lines.push(
      verdict.safe
        ? this.#closing.safe
        : flushed
          ? this.#closing.stillCleaning
          : this.#closing.stillWriting,
    );

    this.#stage = 'done';
    const elapsedMs = this.#now() - startedAt;

    return {
      reached: 'done',
      sent,
      cleared,
      keptUnsent,
      keptUndeleted,
      hostRemoved,
      hostKept: plan.keep.length,
      hostFailed,
      elapsedMs,
      withinBudget: elapsedMs <= this.#budgetSeconds * 1000,
      safeToRemove: verdict.safe,
      lines,
    };
  }

  /**
   * Give the handoff whatever is left of the budget, and no more.
   *
   * A refusal and a timeout are both recorded as "nothing acknowledged", which
   * is the truth in both cases, and the sequence continues. Nothing is deleted
   * on this path — that falls out of the ledger rather than being arranged
   * here.
   */
  async #handOffWithin(
    items: readonly HandoffItem[],
    cleanupSeconds: number,
    lines: string[],
  ): Promise<HandoffOutcome> {
    if (items.length === 0) return { sent: [], acknowledged: [] };

    const remaining = (this.#budgetSeconds - cleanupSeconds) * 1000;
    const deadline = Math.max(MINIMUM_HANDOFF_MS, remaining);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), deadline);
    try {
      return await this.#effects.handOff(items, controller.signal);
    } catch (cause) {
      lines.push(
        cause instanceof Error && cause.message !== '' ? cause.message : NO_TRANSPORT_REASON,
      );
      return { sent: [], acknowledged: [] };
    } finally {
      clearTimeout(timer);
    }
  }
}

function describeCount(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}
