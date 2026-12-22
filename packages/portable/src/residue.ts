/**
 * What the application left on a machine that is not its own, and what it can
 * honestly promise to remove.
 *
 * The request behind this file: press Exit, have it clean up within ten
 * seconds, then pull the drive out. The first thing to say is that the user's
 * own phrasing already solved the impossible half — a program cannot clean up
 * *after* its drive is removed, because the program is on the drive. Cleanup
 * happens on the way out, before removal, which is what they described.
 *
 * The second thing is harder and is the reason this is a ledger rather than a
 * sweep. **Artifacts are recorded when they are created, never discovered at
 * exit.** Discovering what to delete by looking around a stranger's machine
 * means guessing, and a guess that deletes is the worst kind of guess there
 * is. If it was not recorded, it is not removed.
 */

/**
 * What kind of thing was left, which decides whether it can go.
 *
 * The categories are not decoration: `os-record` is the one that cannot be
 * removed, and keeping it as a category rather than an exception means every
 * caller has to account for it.
 */
export type ArtifactKind =
  /** The web view's own storage — caches, local storage, databases. */
  | 'webview-data'
  /** Scratch files in the host's temporary directory. */
  | 'temp'
  /** Diagnostic output written where the workspace could not be reached. */
  | 'log'
  /**
   * The operating system's own record that a program ran.
   *
   * Prefetch entries, registry usage counters, event-log lines, the record of
   * the drive having been attached. These are never removed — see
   * `UNREMOVABLE_REASON`.
   */
  | 'os-record';

export interface HostArtifact {
  /** Absolute path on the host, or a description for a non-path record. */
  readonly path: string;
  readonly kind: ArtifactKind;
  /** Bytes, where known. Null for an OS record, whose size is not ours. */
  readonly bytes: number | null;
  /** Why it exists, in one clause, for the user who asks what is being deleted. */
  readonly reason: string;
}

/**
 * Why an operating-system record is never touched.
 *
 * Stated once, as a constant, so that every place this is surfaced says the
 * same thing. Two reasons, and the second is the stronger: a user-level
 * program has no business rewriting the system's own logs, and a program that
 * erased the evidence of its own execution would be behaving exactly as
 * malware behaves and would be detected as such. The brief is explicit that
 * the operating system is not to be interfered with, and this is where that
 * rule bites.
 *
 * So the honest claim is narrower than "leaves no trace": the application
 * removes **its own** data, and does not pretend the machine has no memory of
 * it having run.
 */
export const UNREMOVABLE_REASON =
  'The operating system records that a program ran, and rewriting those records is neither a user program\u2019s business nor distinguishable from malware.';

export interface CleanupPlan {
  /** What will be deleted, largest first so the slow work starts first. */
  readonly remove: readonly HostArtifact[];
  /** What will not, each with the reason a person can read. */
  readonly keep: ReadonlyArray<{ artifact: HostArtifact; reason: string }>;
  /** Total bytes to be deleted. Drives the time estimate. */
  readonly bytes: number;
}

/** Whether an artifact of this kind may be removed at all. */
export function isRemovable(kind: ArtifactKind): boolean {
  return kind !== 'os-record';
}

/**
 * A record of what was put on this host, kept on the drive.
 *
 * On the drive rather than the host for the case that matters most: the drive
 * pulled out without Exit being pressed, or the power lost. The host then
 * still holds whatever was there, and nothing on the host knows it. Keeping
 * the ledger on the drive means the next run on that machine can finish the
 * job.
 *
 * The limit is worth stating rather than hiding: if that machine is never used
 * again, what is on it stays. A drive cannot reach across to a computer it is
 * not plugged into, and any design that claimed otherwise would be lying.
 */
export class ResidueLedger {
  readonly #artifacts = new Map<string, HostArtifact>();
  /** Which machine these belong to. A ledger is per host, never merged. */
  readonly #hostId: string;

  constructor(hostId: string) {
    if (hostId.trim() === '') {
      throw new Error('A residue ledger needs a host identifier; entries are per machine.');
    }
    this.#hostId = hostId;
  }

  get hostId(): string {
    return this.#hostId;
  }

  /**
   * Record something as it is created.
   *
   * Recording the same path twice replaces the entry rather than duplicating
   * it, because a cache that grew is the same cache: two entries would double
   * the size estimate and make the time budget lie.
   */
  record(artifact: HostArtifact): void {
    this.#artifacts.set(artifact.path, artifact);
  }

  /** Forget one, after it has actually been deleted. */
  forget(path: string): void {
    this.#artifacts.delete(path);
  }

  get size(): number {
    return this.#artifacts.size;
  }

  /**
   * What Exit will do, and what it will not.
   *
   * Sorted largest first so that the longest deletion begins immediately
   * rather than after a hundred small ones — the ten-second budget is spent on
   * the big item, so the big item should not be waiting its turn.
   */
  plan(): CleanupPlan {
    const remove: HostArtifact[] = [];
    const keep: Array<{ artifact: HostArtifact; reason: string }> = [];

    for (const artifact of this.#artifacts.values()) {
      if (isRemovable(artifact.kind)) remove.push(artifact);
      else keep.push({ artifact, reason: UNREMOVABLE_REASON });
    }

    remove.sort((a, b) => (b.bytes ?? 0) - (a.bytes ?? 0));
    const bytes = remove.reduce((sum, artifact) => sum + (artifact.bytes ?? 0), 0);

    return { remove, keep, bytes };
  }
}

/**
 * The ten-second promise, answered honestly.
 *
 * It can be kept, and the reason it can be kept is a design decision rather
 * than good fortune: nothing large is written to the host in the first place.
 * The web view's data folder is pointed at the drive, so what remains on the
 * host is caches and scratch measured in megabytes, and deleting megabytes is
 * instant on any disk made this century.
 *
 * Where that redirection has not happened — an older build, or a host that
 * refused it — the figure is gigabytes and the promise breaks. So this
 * function answers from the plan rather than asserting, and a caller that gets
 * `false` should say "this will take a moment" instead of counting down from
 * ten.
 */
export interface TimeEstimate {
  readonly withinBudget: boolean;
  readonly estimatedSeconds: number;
  readonly message: string;
}

/**
 * Deletion rate assumed when the host will not say what kind of disk it has.
 *
 * Deliberately pessimistic: 20 MB/s is slower than any internal disk and about
 * right for a tired USB 2 stick, so an estimate made with it is a worst case
 * rather than a hope. Being wrong in this direction costs a cautious message;
 * being wrong in the other costs a countdown that reaches zero while files are
 * still going.
 */
const ASSUMED_DELETE_BYTES_PER_SECOND = 20 * 1024 * 1024;

/** Fixed cost of closing the window, flushing writes and releasing handles. */
const TEARDOWN_SECONDS = 1.5;

export function estimateCleanup(
  plan: CleanupPlan,
  budgetSeconds = 10,
  bytesPerSecond = ASSUMED_DELETE_BYTES_PER_SECOND,
): TimeEstimate {
  const estimatedSeconds = TEARDOWN_SECONDS + plan.bytes / bytesPerSecond;
  const withinBudget = estimatedSeconds <= budgetSeconds;

  return {
    withinBudget,
    estimatedSeconds,
    message: withinBudget
      ? 'Cleaning up. It is safe to remove the drive when this finishes.'
      : `There is ${(plan.bytes / 1024 ** 3).toFixed(1)} GB to clear from this computer, which will take longer than ten seconds. Please wait for the all-clear before removing the drive.`,
  };
}

/**
 * Whether the drive can be removed, which is not the same as cleanup being done.
 *
 * Two conditions, and the second is the one people forget. The host must be
 * clean, and the drive's own writes must be flushed with every handle closed —
 * an open handle is precisely why a computer refuses to eject and why a person
 * pulls it out anyway, which is how a profile gets corrupted.
 */
export function safeToRemove(options: {
  hostCleaned: boolean;
  writesFlushed: boolean;
  handlesClosed: boolean;
}): { safe: boolean; message: string } {
  if (!options.writesFlushed || !options.handlesClosed) {
    return {
      safe: false,
      message: 'Still finishing writes to the drive. Removing it now could damage the profile.',
    };
  }
  if (!options.hostCleaned) {
    return {
      safe: false,
      message: 'The drive is safe to remove, but files are still being cleared from this computer.',
    };
  }
  return { safe: true, message: 'Done. You can remove the drive.' };
}
