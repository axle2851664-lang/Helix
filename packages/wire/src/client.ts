import {
  LINK_VERSION,
  ReplayMemory,
  type LinkIdentity,
  type LinkKey,
  type LinkKind,
  type LinkScope,
  signEnvelope,
  verifyEnvelope,
} from '@hx/link';

import { LINK_PATH } from './server.js';
import type { ReplyBody } from './server.js';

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
 * "Victor said no" and "Victor was not there" call for different sentences to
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

/** What came back from a question, once it has been proven genuine. */
export type AskOutcome =
  | { readonly state: 'answered'; readonly body: unknown }
  /** Accepted, and there was nothing to send. Not a failure. */
  | { readonly state: 'nothing' }
  | { readonly state: 'refused' }
  /**
   * Something came back and it was not from the other side, or not to this
   * question. Kept apart from `refused`, which is the other side speaking.
   */
  | { readonly state: 'untrusted'; readonly detail: string }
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

interface Exchange {
  /** The request's own id, for binding a reply to it. */
  readonly id: string;
  readonly answer: Readonly<Record<string, unknown>>;
}

export class LinkClient {
  readonly #options: LinkClientOptions;
  /** Nonces of replies already taken, so a captured one is not taken twice. */
  readonly #seen = new ReplayMemory();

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
    const exchange = await this.#exchange(scope, kind, body, signal);
    if ('state' in exchange) return exchange;

    /**
     * Only an explicit `ok: true` counts.
     *
     * Anything else — a refusal, an empty body, something that is not this
     * protocol at all — leaves the local copy in place. The default has to be
     * "not acknowledged", because the cost of guessing wrong in the other
     * direction is the user's data.
     */
    return exchange.answer['ok'] === true ? { state: 'acknowledged' } : { state: 'refused' };
  }

  /**
   * Ask for something, and believe the answer only if it proves itself.
   *
   * The reply is verified exactly as a request would be — recipient, MAC,
   * freshness, replay — and then bound to this question by id, so a genuine
   * reply to a different question cannot be spliced in as the answer to this
   * one.
   *
   * The scope check is given the one scope that was asked for, and only for
   * this reply. This side holds no standing grant and does not acquire one
   * here: "accept nothing unasked" is not the same rule as "accept nothing",
   * and this was asked.
   */
  async ask(scope: LinkScope, body: unknown, signal?: AbortSignal): Promise<AskOutcome> {
    const exchange = await this.#exchange(scope, 'task', body, signal);
    if ('state' in exchange) return exchange;
    if (exchange.answer['ok'] !== true) return { state: 'refused' };

    const reply = exchange.answer['reply'];
    if (reply === undefined) return { state: 'nothing' };

    const verdict = await verifyEnvelope(reply, {
      self: this.#options.self,
      key: this.#options.key,
      grant: new Set([scope]),
      memory: this.#seen,
      now: (this.#options.now ?? (() => Date.now()))(),
    });
    if (!verdict.ok) return { state: 'untrusted', detail: verdict.reason };

    const { from, kind, body: carried } = verdict.envelope;
    if (from !== this.#options.peer || kind !== 'result') {
      return { state: 'untrusted', detail: 'not a reply from the other side' };
    }
    if (typeof carried !== 'object' || carried === null) {
      return { state: 'untrusted', detail: 'a reply with nothing in it' };
    }
    const { inReplyTo, data } = carried as ReplyBody;
    if (inReplyTo !== exchange.id) {
      return { state: 'untrusted', detail: 'a reply to a different question' };
    }
    return { state: 'answered', body: data };
  }

  /** One signed request and whatever JSON came back, or why there was none. */
  async #exchange(
    scope: LinkScope,
    kind: LinkKind,
    body: unknown,
    signal?: AbortSignal,
  ): Promise<
    | Exchange
    | { readonly state: 'unreachable'; readonly detail: string }
    | { readonly state: 'cancelled' }
  > {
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

    return {
      id: envelope.id,
      answer:
        typeof answer === 'object' && answer !== null ? (answer as Record<string, unknown>) : {},
    };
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
