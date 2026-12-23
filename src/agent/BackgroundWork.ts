/**
 * Work Victor does without showing it, until asked.
 *
 * Your words: "if i tell it to code something, it can do it in the
 * background without showing me, unless i ask it to."
 *
 * The rule that shapes everything here: RESULTS ARE PULLED, NOT PUSHED.
 * A job finishing does not write into the conversation, does not open a
 * screen, does not speak. It changes a job's state from running to done
 * and stops. You find out by asking, or by noticing the quiet indicator.
 * Anything else would be the job showing you itself, which is the thing
 * you asked it not to do.
 *
 * Two consequences worth stating, because both are deliberate costs:
 *
 * - A job that fails fails silently too. The failure is kept, with its
 *   reason, and reported when you ask. Making failure the exception that
 *   interrupts would mean the quiet mode only holds while things go well,
 *   which is when you least need it.
 * - Victor cannot be sure you ever saw a result. So nothing here is
 *   allowed to be the only record of something important, and jobs cannot
 *   take actions that need your approval - those stop and wait as
 *   `needs-you` rather than deciding on their own in a window you are not
 *   looking at.
 */

export type JobState = 'running' | 'done' | 'failed' | 'cancelled' | 'needs-you';

export interface Job {
  id: string;
  /** What this job is, in the person's terms. Shown when they ask. */
  title: string;
  state: JobState;
  startedAt: number;
  finishedAt: number | null;
  /** The result, once there is one. */
  outcome: string | null;
  /** Why it failed or stopped, when it did. */
  reason: string | null;
  /** Whether the person has been shown this job's result. */
  seen: boolean;
}

/**
 * What a job's work reports back.
 *
 * `blocked` exists because the action runner refuses anything needing
 * confirmation when there is nobody to ask - which, in a background
 * job, there never is. That refusal is the right behaviour and it
 * should not be dressed up as a failure: the work did not break, it
 * reached something that is yours to decide.
 */
export interface WorkOutcome {
  text: string;
  blocked?: boolean;
}

export interface StartOptions {
  title: string;
  run: (signal: AbortSignal) => Promise<WorkOutcome>;
}

/** How many finished jobs are remembered. */
export const HISTORY_LIMIT = 20;

type Listener = () => void;

export class BackgroundWork {
  readonly #jobs: Job[] = [];
  readonly #aborts = new Map<string, AbortController>();
  readonly #listeners = new Set<Listener>();
  #counter = 0;
  readonly #now: () => number;

  constructor(options: { now?: () => number } = {}) {
    this.#now = options.now ?? Date.now;
  }

  /** Every job, newest first. */
  list(): Job[] {
    return [...this.#jobs].reverse();
  }

  get(id: string): Job | undefined {
    return this.#jobs.find((job) => job.id === id);
  }

  /** Jobs still going. The only number the quiet indicator shows. */
  running(): Job[] {
    return this.#jobs.filter((job) => job.state === 'running');
  }

  /** Finished work the person has not been told about yet. */
  unseen(): Job[] {
    return this.#jobs.filter((job) => job.state !== 'running' && !job.seen);
  }

  subscribe(listener: Listener): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  start(options: StartOptions): Job {
    const id = `job-${++this.#counter}`;
    const controller = new AbortController();
    const job: Job = {
      id,
      title: options.title,
      state: 'running',
      startedAt: this.#now(),
      finishedAt: null,
      outcome: null,
      reason: null,
      seen: false,
    };

    this.#jobs.push(job);
    this.#aborts.set(id, controller);
    this.#trim();
    this.#announce();

    /*
      Deliberately not awaited. The caller returns at once - that is
      what makes this background work rather than a slow answer - and
      every way the promise can end is handled below, so nothing
      escapes as an unhandled rejection.
    */
    void options
      .run(controller.signal)
      .then((outcome) => {
        const state = outcome.blocked === true ? 'needs-you' : 'done';
        this.#finish(
          id,
          state,
          outcome.text,
          state === 'needs-you' ? 'This needs your say-so before it can go further.' : null,
        );
      })
      .catch((error: unknown) => {
        this.#finish(id, 'failed', null, error instanceof Error ? error.message : String(error));
      });

    /*
      Neither branch above checks whether the job was cancelled, and
      that is not an oversight. `cancel` marks the job cancelled
      synchronously, before any of this can run, and `#finish` refuses
      to touch a job that is no longer running - so a late result or a
      rejection caused by the abort lands on a closed job and is
      dropped. A second check here would read as the thing keeping
      cancelled work from being filed as failed, when the guard in
      `#finish` is what actually does it.
    */

    return job;
  }

  /** Stop a job. Harmless on one that has already finished. */
  cancel(id: string): boolean {
    const job = this.get(id);
    if (!job || job.state !== 'running') return false;
    this.#aborts.get(id)?.abort();
    this.#finish(id, 'cancelled', null, 'You stopped this.');
    return true;
  }

  /**
   * Mark jobs as shown. Called when the person has actually been told,
   * never when a result merely became available.
   */
  markSeen(ids: readonly string[]): void {
    let changed = false;
    for (const id of ids) {
      const job = this.get(id);
      if (job && !job.seen) {
        job.seen = true;
        changed = true;
      }
    }
    if (changed) this.#announce();
  }

  #finish(id: string, state: JobState, outcome: string | null, reason: string | null): void {
    const job = this.get(id);
    // A cancel already finished it; the late promise must not revive it.
    if (!job || job.state !== 'running') return;

    job.state = state;
    job.outcome = outcome;
    job.reason = reason;
    job.finishedAt = this.#now();
    this.#aborts.delete(id);
    this.#announce();
  }

  /** Keep the history bounded, but never drop work still running. */
  #trim(): void {
    while (this.#jobs.length > HISTORY_LIMIT) {
      const index = this.#jobs.findIndex((job) => job.state !== 'running');
      if (index === -1) return;
      this.#jobs.splice(index, 1);
    }
  }

  #announce(): void {
    for (const listener of this.#listeners) {
      try {
        listener();
      } catch {
        /* one bad listener must not stop the others */
      }
    }
  }
}
