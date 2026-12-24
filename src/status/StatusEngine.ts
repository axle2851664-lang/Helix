import { PRIORITY, rank, type StatusCode } from './codes.js';

/**
 * The one place that decides what colour Victor is.
 *
 * Every subsystem reports conditions here. Nothing else computes a
 * status, and nothing displays one it was not given - so a colour on
 * screen always has an event behind it that something actually
 * reported.
 *
 * THREE RULES THIS EXISTS TO ENFORCE, each of which is easy to get
 * wrong by writing the obvious thing instead:
 *
 * 1. ACKNOWLEDGING IS NOT RESOLVING. Reading an alert marks that you
 *    have seen it. The condition is still there, the code is still
 *    live, and the sphere does not go back to white. Only the
 *    subsystem that raised it can say it is over, because only the
 *    subsystem knows.
 *
 * 2. LOWER-PRIORITY EVENTS DO NOT DISAPPEAR. The sphere shows one
 *    colour, the highest. Everything else is still open, still listed,
 *    and reappears on the sphere the moment the louder thing clears.
 *    A warning hidden behind a failure is not a warning that was
 *    handled.
 *
 * 3. WHITE IS AN ABSENCE, NOT AN EVENT. Nothing raises white. It is
 *    what is left when no condition is live, which is why it cannot be
 *    faked: there is no call that produces it.
 */

export type Severity = 'low' | 'medium' | 'high';

export interface StatusEvent {
  id: string;
  code: StatusCode;
  /** Which part of Victor reported it, e.g. 'inference', 'camera'. */
  subsystem: string;
  /** One line, in the user's terms. Shown on the dashboard. */
  description: string;
  severity: Severity;
  at: number;
  /** When the person saw it. Does not affect whether it is live. */
  acknowledgedAt: number | null;
  /** When the condition actually went away. */
  resolvedAt: number | null;
  /** Anything useful for working out what happened. */
  diagnostics?: Readonly<Record<string, string>>;
}

export interface RaiseRequest {
  code: StatusCode;
  subsystem: string;
  description: string;
  severity?: Severity;
  diagnostics?: Readonly<Record<string, string>>;
}

/** How many resolved events are kept for the dashboard. */
export const HISTORY_LIMIT = 200;

type Listener = () => void;

export class StatusEngine {
  readonly #events: StatusEvent[] = [];
  readonly #listeners = new Set<Listener>();
  #counter = 0;
  readonly #now: () => number;

  constructor(options: { now?: () => number } = {}) {
    this.#now = options.now ?? Date.now;
  }

  /** Report a condition. Returns the event so it can be resolved later. */
  raise(request: RaiseRequest): StatusEvent {
    const event: StatusEvent = {
      id: `status-${++this.#counter}`,
      code: request.code,
      subsystem: request.subsystem,
      description: request.description,
      severity: request.severity ?? 'medium',
      at: this.#now(),
      acknowledgedAt: null,
      resolvedAt: null,
      ...(request.diagnostics ? { diagnostics: request.diagnostics } : {}),
    };

    this.#events.push(event);
    this.#trim();
    this.#announce();
    return event;
  }

  /**
   * The condition has genuinely gone away.
   *
   * Only this returns a code to white. Called by whatever raised it,
   * because that is the only thing that can know.
   */
  resolve(id: string): boolean {
    const event = this.#find(id);
    if (!event || event.resolvedAt !== null) return false;
    event.resolvedAt = this.#now();
    this.#announce();
    return true;
  }

  /**
   * The person has seen it. Nothing about the condition changes.
   */
  acknowledge(id: string): boolean {
    const event = this.#find(id);
    if (!event || event.acknowledgedAt !== null) return false;
    event.acknowledgedAt = this.#now();
    this.#announce();
    return true;
  }

  /** Resolve every live event a subsystem raised, e.g. once it recovers. */
  resolveSubsystem(subsystem: string): number {
    let count = 0;
    for (const event of this.#events) {
      if (event.subsystem === subsystem && event.resolvedAt === null) {
        event.resolvedAt = this.#now();
        count += 1;
      }
    }
    if (count > 0) this.#announce();
    return count;
  }

  /** Conditions still live, most urgent first, newest first within a code. */
  live(): StatusEvent[] {
    return this.#events
      .filter((event) => event.resolvedAt === null)
      .sort((left, right) => rank(left.code) - rank(right.code) || right.at - left.at);
  }

  /** Live conditions the person has not yet seen. */
  unacknowledged(): StatusEvent[] {
    return this.live().filter((event) => event.acknowledgedAt === null);
  }

  /** Everything, newest first, for the dashboard. */
  history(): StatusEvent[] {
    return [...this.#events].sort((left, right) => right.at - left.at);
  }

  /**
   * The code the sphere shows: the highest-priority live condition, or
   * white when there is none.
   */
  current(): StatusCode {
    const [worst] = this.live();
    return worst?.code ?? 'white';
  }

  /** The live event driving the current code, if any. */
  currentEvent(): StatusEvent | null {
    return this.live()[0] ?? null;
  }

  /**
   * Each subsystem's own worst live code.
   *
   * The sphere shows one colour; this is how the others stay visible.
   * A subsystem with nothing live is absent rather than reported white,
   * because "no condition" and "a white condition" are different and
   * only one of them is a thing that happened.
   */
  bySubsystem(): Map<string, StatusCode> {
    const worst = new Map<string, StatusCode>();
    for (const event of this.live()) {
      const existing = worst.get(event.subsystem);
      if (existing === undefined || rank(event.code) < rank(existing)) {
        worst.set(event.subsystem, event.code);
      }
    }
    return worst;
  }

  /** How many live conditions carry each code. */
  counts(): Record<StatusCode, number> {
    const counts = Object.fromEntries(PRIORITY.map((code) => [code, 0])) as Record<
      StatusCode,
      number
    >;
    for (const event of this.live()) counts[event.code] += 1;
    return counts;
  }

  subscribe(listener: Listener): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  #find(id: string): StatusEvent | undefined {
    return this.#events.find((event) => event.id === id);
  }

  /** Drop the oldest RESOLVED events only. A live one is never forgotten. */
  #trim(): void {
    while (this.#events.length > HISTORY_LIMIT) {
      const at = this.#events.findIndex((event) => event.resolvedAt !== null);
      if (at === -1) return;
      this.#events.splice(at, 1);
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
