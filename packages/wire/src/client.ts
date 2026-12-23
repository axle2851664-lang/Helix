import {
  LINK_VERSION,
  type LinkIdentity,
  type LinkKey,
  type LinkKind,
  type LinkScope,
  signEnvelope,
} from '@hx/link';

import { LINK_PATH } from './server.js';

/**
 * The sending end of the link, over HTTP.
 *
 * ## One envelope per item, not one per batch
 *
 * A batch in a single envelope is all-or-nothing: one item the far side will
 * not store blocks every other item in the same request, and the ledger — which
 * tracks acceptance per item — would have nothing per-item to record. Sending
 * separately costs a round trip each, which is the right price for being able
 * to say exactly which things arrived.
 *
 * ## What the sender can and cannot tell apart
 *
 * Two outcomes, deliberately: `refused` and `unreachable`. The far side's
 * answer carries one word and no reason, so "wrong key", "scope not granted"
 * and "nonce already seen" are indistinguishable here — that is the design, and
 * reinstating the difference would rebuild the oracle it exists to prevent.
 * What the sender *can* distinguish is an answer from no answer, because
 * "Helix said no" and "Helix was not there" call for different sentences to
 * the user.
 */

export type SendOutcome =
  /** The far side has it, durably. Only this licenses deleting the local copy. */
  | { readonly state: 'acknowledged' }
  /** The far side answered and did not take it. It says no more than that. */
  | { readonly state: 'refused' }
  /** No answer. Whether it arrived is unknown, so nothing may be deleted. */
  | { readonly state: 'unreachable'; readonly detail: string }
  | { readonly state: 'cancelled' };

export interface LinkClientOptions {
  /** Base origin of the far side, e.g. `http://100.x.y.z:8765`. */
  readonly origin: string;
  readonly self: LinkIdentity;
  readonly peer: LinkIdentity;
  readonly key: LinkKey;
  readonly fetcher?: typeof fetch;
  readonly now?: () => number;
  /** Per-request timeout. The caller's signal still wins if it fires first. */
  readonly timeoutMs?: number;
}

export const DEFAULT_TIMEOUT_MS = 10_000;

export class LinkClient {
  readonly #options: LinkClientOptions;

  constructor(options: LinkClientOptions) {
    this.#options = options;
  }

  /**
   * Sign one envelope and offer it.
   *
   * The envelope is freshly minted every call — a new id and a new nonce — so
   * a retry after a lost answer is a new envelope carrying the same payload,
   * rather than a repeat that the far side would correctly refuse as a replay.
   * That is why the payload's own id has to be stable: the far side dedupes on
   * that, not on the nonce.
   */
  async send(
    scope: LinkScope,
    kind: LinkKind,
    body: unknown,
    signal?: AbortSignal,
  ): Promise<SendOutcome> {
    const fetcher = this.#options.fetcher ?? fetch;
    const clock = this.#options.now ?? (() => Date.now());

    let envelope;
    try {
      envelope = await signEnvelope(
        {
          v: LINK_VERSION,
          id: crypto.randomUUID(),
          from: this.#options.self,
          to: this.#options.peer,
          issued: clock(),
          nonce: crypto.randomUUID(),
          scope,
          kind,
          body,
        },
        this.#options.key,
      );
    } catch (cause) {
      // An unsignable body cannot be sent. Reported as unreachable rather than
      // refused, because nobody refused it — it never left.
      return { state: 'unreachable', detail: describe(cause) };
    }

    const timeout = AbortSignal.timeout(this.#options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    const combined = signal === undefined ? timeout : AbortSignal.any([signal, timeout]);

    let response: Response;
    try {
      response = await fetcher(new URL(LINK_PATH, this.#options.origin), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(envelope),
        signal: combined,
      });
    } catch (cause) {
      if (signal?.aborted === true) return { state: 'cancelled' };
      return { state: 'unreachable', detail: describe(cause) };
    }

    /**
     * A non-200 is not an answer from the protocol.
     *
     * The handler answers 200 for every protocol outcome precisely so the
     * status code carries nothing. Anything else came from somewhere that is
     * not the far side's link endpoint — a proxy, a wrong address, a server
     * that is not this one — so it is reported as not having got there rather
     * than as a refusal.
     */
    if (response.status !== 200) {
      return { state: 'unreachable', detail: `the address answered with ${response.status}` };
    }

    let answer: unknown;
    try {
      answer = await response.json();
    } catch (cause) {
      return { state: 'unreachable', detail: describe(cause) };
    }

    /**
     * Only an explicit `ok: true` counts.
     *
     * Anything else — a refusal, an empty body, something that is not this
     * protocol at all — leaves the local copy in place. The default has to be
     * "not acknowledged", because the cost of guessing wrong in the other
     * direction is the user's data.
     */
    const acknowledged =
      typeof answer === 'object' && answer !== null && (answer as { ok?: unknown }).ok === true;

    return acknowledged ? { state: 'acknowledged' } : { state: 'refused' };
  }

  /**
   * Whether the far side is there, without offering it anything.
   *
   * The scope is the caller's to give, because there is no scope that means
   * "none" — the protocol's scopes all name something real, and inventing a
   * `ping` scope to avoid passing one would have added a permission to the
   * vocabulary for the sake of a health check.
   *
   * A **refusal counts as reachable**, which is the point: it proves something
   * is listening and speaking this protocol, even if it will not grant that
   * scope or does not hold the key. Only silence means absent.
   */
  async reachable(scope: LinkScope, signal?: AbortSignal): Promise<boolean> {
    const outcome = await this.send(scope, 'ping', {}, signal);
    return outcome.state === 'acknowledged' || outcome.state === 'refused';
  }
}

function describe(cause: unknown): string {
  return cause instanceof Error && cause.message !== '' ? cause.message : 'no answer';
}
