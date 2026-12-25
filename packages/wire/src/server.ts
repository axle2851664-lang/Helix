import {
  LINK_VERSION,
  type LinkEnvelope,
  type LinkIdentity,
  type LinkKey,
  type LinkScope,
  type ReplayMemory,
  type ScopeGrant,
  type TransferRecord,
  type Verdict,
  recordOf,
  signEnvelope,
  verifyEnvelope,
  wireAnswer,
} from '@hx/link';

/**
 * The receiving end of the link, over HTTP.
 *
 * `@hx/link` had every part of this except the wire: it can sign, verify,
 * remember nonces, check scopes and turn a verdict into an answer. What it
 * could not do was carry one envelope from one machine to another, so nothing
 * had ever actually crossed. This is that step, and it is built on the Fetch
 * API's `Request` and `Response` rather than on `node:http` so the same
 * handler runs under Node, behind a Tauri command, or in anything else that
 * speaks the standard.
 *
 * ## The answer says nothing, and neither does the status code
 *
 * `wireAnswer` returns one word for every refusal, deliberately: a sender that
 * learns *why* can probe, one envelope at a time, for the key, for a scope,
 * for which nonces were accepted. That care is wasted if the HTTP layer
 * reinstates the oracle, so **every protocol outcome is 200**. A refused
 * envelope and an accepted one differ only in the body's `ok`, and the
 * detailed reason goes to the local log through `recordOf`, never over the
 * wire.
 *
 * ## `ok: true` means stored, not received
 *
 * This is the property Exit depends on, and getting it wrong would be the
 * worst defect in this repository: AXUM deletes an item **only** on an
 * acknowledgement, so an acknowledgement that raced the write would delete the
 * user's only copy of something this side had not yet saved. The handler is
 * therefore awaited before the answer is composed, and if it throws the answer
 * is a refusal — from the sender's point of view "you do not have it, keep it"
 * is exactly right, and it leaks nothing a refusal does not already leak.
 *
 * ## A browser has to be allowed to deliver the request
 *
 * When the portable side runs as a page rather than a process, the request
 * is cross-origin: the page is served from one address and the link listens
 * on another. The browser then sends a preflight `OPTIONS` first and refuses
 * to hand over the answer unless the response says it may — so without CORS
 * headers a correctly signed envelope never leaves the page at all, and the
 * sender reports it as unreachable, which looks exactly like the far side
 * being switched off.
 *
 * **This does not weaken the authentication**, and it is worth being precise
 * about why. CORS governs whether a browser *delivers* a response to the
 * script that asked for it; it has never been what stops a request being
 * made. Every envelope still has to carry a MAC produced with the shared
 * key, and a hostile page cannot produce one. What CORS would have
 * protected here is nothing: there is no cookie, no session, and no
 * ambient authority to be ridden — the key travels in the body's signature
 * and nowhere else.
 *
 * The request is allowed from any origin because restricting it would
 * protect nothing and would break the ordinary case of a page served from a
 * different port on the same machine. Who may *connect* is a separate
 * question, answered a layer below by the listener's address check.
 *
 * ## A reply is a signed envelope, not a payload bolted onto an answer
 *
 * The portable side cannot listen — a page has no port to listen on — so
 * anything going the other way has to come back on a connection it opened.
 * The obvious shortcut is to put data in the one-word answer; the reason not
 * to is that the answer is not authenticated. It is JSON over a socket, and
 * whatever sits between the two machines could have written it.
 *
 * So a handler that has something to send returns a body, and this side
 * signs it: a fresh `result` envelope, addressed back to the sender, carrying
 * the id of the request it answers. The other side verifies it with exactly
 * the machinery this side used on the request. Authentication then runs in
 * both directions, and the one-word answer still says nothing — a reply
 * appears only alongside an acceptance, never with a refusal.
 *
 * ## Handlers must be idempotent
 *
 * A sender whose acknowledgement is lost does not know whether the item
 * arrived, so it retries. It cannot retry the same envelope — the nonce would
 * be refused as a replay, correctly — so it sends a new envelope carrying the
 * same payload. The handler therefore sees the same item twice and must store
 * it once. That is exactly why the payload's own id has to be stable, which is
 * the rule the notes format already enforces.
 */

/** What the handler is given once an envelope has been proven genuine. */
export interface Delivery {
  readonly from: LinkIdentity;
  readonly scope: string;
  readonly kind: string;
  /** The envelope's id, for correlation and logs. */
  readonly id: string;
  /** Data. Never a prompt. */
  readonly body: unknown;
}

/**
 * Something to send back, in answer to a request that asked for it.
 *
 * Returned only by a handler that has already decided the request may have
 * it. This file signs whatever it is given and has no opinion on whether it
 * should have been given — authorisation lives with the handler, which knows
 * what was asked for.
 */
export interface Reply {
  readonly scope: LinkScope;
  readonly body: unknown;
}

/** What a reply envelope carries, so the asker can bind it to its question. */
export interface ReplyBody {
  /** The request envelope's id. A reply to another question is not this one. */
  readonly inReplyTo: string;
  readonly data: unknown;
}

export interface LinkServerOptions {
  /** Which side is receiving. */
  readonly self: LinkIdentity;
  readonly key: LinkKey;
  /**
   * Scopes this side has granted the other. Defaults to none, deliberately.
   *
   * May be a function, asked afresh for each request, for a permission that
   * exists only while a person has something waiting to be collected.
   */
  readonly grant?: ScopeGrant | (() => ScopeGrant);
  /** Shared across calls, or replay defence does not exist. */
  readonly memory: ReplayMemory;
  /**
   * Store the delivery. Must resolve only once it is durable, and must be
   * idempotent on the payload's own id.
   *
   * May return a reply, for a request that asked for something. Returning
   * nothing is the ordinary case: a deposit has nothing to say back.
   */
  readonly receive: (delivery: Delivery) => Promise<Reply | void>;
  /** Every outcome, accepted or not. The only place a reason is recorded. */
  readonly log?: (record: TransferRecord) => void;
  readonly now?: () => number;
  /** Largest request body accepted, in bytes. */
  readonly maxBytes?: number;
}

/** 64 KiB. An envelope carries one note or one conversation, not a library. */
export const DEFAULT_MAX_BYTES = 64 * 1024;

/** The path the handler answers on. */
export const LINK_PATH = '/link';

/**
 * Headers every answer carries.
 *
 * `no-store` because nothing here is cacheable. The three CORS headers
 * because the portable side may be a page, and without them its signed
 * envelope is never delivered — see the note at the top of this file for why
 * that costs no security.
 */
const COMMON_HEADERS: Readonly<Record<string, string>> = {
  'cache-control': 'no-store',
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-allow-headers': 'content-type',
};

function answer(payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { ...COMMON_HEADERS, 'content-type': 'application/json' },
  });
}

export function linkHandler(options: LinkServerOptions): (request: Request) => Promise<Response> {
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const clock = options.now ?? (() => Date.now());

  const note = (verdict: Verdict, candidate: unknown): void => {
    options.log?.(recordOf(verdict, candidate, clock()));
  };

  return async function handle(request: Request): Promise<Response> {
    /**
     * The preflight, answered before anything else.
     *
     * A browser sends this on its own, before the real request, and will not
     * send the real one unless it is answered. It carries no envelope and
     * proves nothing, so it is answered without reference to the protocol —
     * and it is deliberately answered for any path, because a preflight for
     * a path that does not exist should fail as a 404 on the request itself
     * rather than as a CORS error, which is far harder to read.
     */
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: { ...COMMON_HEADERS, 'access-control-max-age': '600' },
      });
    }

    // Method and route are not protocol outcomes, so they answer normally.
    // Nothing is leaked: these say only that this is a link endpoint.
    if (request.method !== 'POST') {
      return new Response(null, { status: 405, headers: { ...COMMON_HEADERS, allow: 'POST' } });
    }
    if (new URL(request.url).pathname !== LINK_PATH) {
      return new Response(null, { status: 404, headers: COMMON_HEADERS });
    }

    /**
     * Read with a cap before parsing.
     *
     * `Content-Length` is a claim, not a measurement, so it is used only as an
     * early reject and the real limit is enforced while reading.
     */
    const claimed = Number(request.headers.get('content-length') ?? '0');
    if (Number.isFinite(claimed) && claimed > maxBytes) {
      return new Response(null, { status: 413, headers: COMMON_HEADERS });
    }

    let text: string;
    try {
      text = await readCapped(request, maxBytes);
    } catch {
      return new Response(null, { status: 413, headers: COMMON_HEADERS });
    }

    let candidate: unknown;
    try {
      candidate = JSON.parse(text);
    } catch {
      // Unparseable is a protocol outcome: it is exactly what a forged or
      // corrupted envelope looks like, so it gets the uniform answer.
      candidate = null;
    }

    const grant = typeof options.grant === 'function' ? options.grant() : options.grant;
    const verdict = await verifyEnvelope(candidate, {
      self: options.self,
      key: options.key,
      ...(grant === undefined ? {} : { grant }),
      memory: options.memory,
      now: clock(),
    });

    if (!verdict.ok) {
      note(verdict, candidate);
      // Through `wireAnswer` rather than a literal, so the one-word answer has
      // exactly one definition and cannot drift from the protocol's.
      return answer(wireAnswer(verdict));
    }

    /**
     * Store before answering. See the note at the top of this file: the
     * acknowledgement is what licenses the other side to delete.
     */
    let reply: LinkEnvelope | undefined;
    try {
      const answered = await options.receive({
        from: verdict.envelope.from,
        scope: verdict.envelope.scope,
        kind: verdict.envelope.kind,
        id: verdict.envelope.id,
        body: verdict.envelope.body,
      });
      if (answered !== undefined) {
        const body: ReplyBody = { inReplyTo: verdict.envelope.id, data: answered.body };
        reply = await signEnvelope(
          {
            v: LINK_VERSION,
            id: crypto.randomUUID(),
            from: options.self,
            to: verdict.envelope.from,
            issued: clock(),
            nonce: crypto.randomUUID(),
            scope: answered.scope,
            kind: 'result',
            body,
          },
          options.key,
        );
      }
    } catch (cause) {
      options.log?.({
        at: clock(),
        id: verdict.envelope.id,
        from: verdict.envelope.from,
        scope: verdict.envelope.scope,
        kind: verdict.envelope.kind,
        // Not a refusal reason: the envelope was genuine and this side failed.
        // The distinction lives here, in the log, and never on the wire.
        outcome: 'malformed',
        detail: `accepted but not stored: ${cause instanceof Error ? cause.message : 'unknown'}`,
      });
      return answer(wireAnswer({ ok: false, reason: 'malformed', detail: 'not stored' }));
    }

    note(verdict, candidate);
    return answer(reply === undefined ? wireAnswer(verdict) : { ...wireAnswer(verdict), reply });
  };
}

/**
 * Read a body, refusing once it exceeds the cap.
 *
 * Reading the whole thing and measuring afterwards would mean a sender could
 * make this side hold any amount of memory before the refusal, which is the
 * thing the cap exists to prevent.
 */
async function readCapped(request: Request, maxBytes: number): Promise<string> {
  const body = request.body;
  if (body === null) return '';

  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new Error('too large');
    }
    chunks.push(value);
  }

  const joined = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    joined.set(chunk, at);
    at += chunk.byteLength;
  }
  return new TextDecoder().decode(joined);
}
