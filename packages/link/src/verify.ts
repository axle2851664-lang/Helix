import { authorise, NO_SCOPES, type ScopeGrant } from './authorise.js';
import {
  LINK_IDENTITIES,
  LINK_KINDS,
  LINK_SCOPES,
  LINK_VERSION,
  type LinkEnvelope,
  type LinkIdentity,
} from './envelope.js';
import { macIsValid, type LinkKey } from './sign.js';
import { ReplayMemory, withinWindow } from './replay.js';

/**
 * The one entry point a receiver calls, and the order the checks run in.
 *
 * Shape, then version, then recipient, then MAC, then freshness, then replay,
 * then scope. The order is not arbitrary: everything before the MAC is cheap
 * and cannot be influenced into doing work, and everything after it is only
 * reached by a sender who already proved they hold the key. In particular the
 * nonce is recorded *after* the MAC is checked, so an unauthenticated flood
 * cannot fill the replay memory.
 */

/** Why an envelope was refused. Local only - see `wireAnswer`. */
export type RefusalReason =
  | 'malformed'
  | 'unsupported-version'
  | 'wrong-recipient'
  | 'bad-mac'
  | 'expired'
  | 'future-dated'
  | 'replayed'
  | 'scope-not-granted';

export interface Refused {
  ok: false;
  reason: RefusalReason;
  /** One sentence for the local log. Never sent back. */
  detail: string;
  /** Present once the envelope parsed far enough to have one. */
  id?: string;
}

export interface Accepted {
  ok: true;
  envelope: LinkEnvelope;
}

export type Verdict = Accepted | Refused;

export interface VerifyOptions {
  /** Which side is checking. An envelope addressed elsewhere is refused. */
  self: LinkIdentity;
  key: LinkKey;
  /** Scopes this side has granted the other. Defaults to none, deliberately. */
  grant?: ScopeGrant;
  /** Shared across calls, or replay defence does not exist. */
  memory: ReplayMemory;
  /** Injected so freshness is testable without waiting. */
  now?: number;
  windowMs?: number;
}

function refuse(reason: RefusalReason, detail: string, id?: string): Refused {
  return id === undefined ? { ok: false, reason, detail } : { ok: false, reason, detail, id };
}

/** Structural check. Everything after this may assume the fields exist. */
function shapeOf(candidate: unknown): LinkEnvelope | null {
  if (typeof candidate !== 'object' || candidate === null) return null;
  const record = candidate as Record<string, unknown>;

  const strings = ['id', 'from', 'to', 'nonce', 'scope', 'kind', 'mac'] as const;
  for (const field of strings) {
    const value = record[field];
    if (typeof value !== 'string' || value.length === 0) return null;
  }
  if (typeof record['v'] !== 'number') return null;
  if (typeof record['issued'] !== 'number' || !Number.isFinite(record['issued'])) return null;
  if (!(LINK_IDENTITIES as readonly string[]).includes(record['from'] as string)) return null;
  if (!(LINK_IDENTITIES as readonly string[]).includes(record['to'] as string)) return null;
  if (!(LINK_KINDS as readonly string[]).includes(record['kind'] as string)) return null;
  // `scope` is checked against the grant, not here: an unknown scope is a
  // refusal with a reason, not a malformed envelope, and the difference matters
  // in a log read by someone wiring the two sides together.
  if (!('body' in record)) return null;
  if (record['from'] === record['to']) return null;

  return record as unknown as LinkEnvelope;
}

export async function verifyEnvelope(
  candidate: unknown,
  options: VerifyOptions,
): Promise<Verdict> {
  const now = options.now ?? Date.now();
  const grant = options.grant ?? NO_SCOPES;

  const envelope = shapeOf(candidate);
  if (!envelope) {
    return refuse('malformed', 'Not a link envelope, or a required field was missing.');
  }

  if (envelope.v !== LINK_VERSION) {
    return refuse(
      'unsupported-version',
      'Declared protocol version ' + String(envelope.v) + '; this build speaks ' + String(LINK_VERSION) + '.',
      envelope.id,
    );
  }

  if (envelope.to !== options.self) {
    return refuse(
      'wrong-recipient',
      'Addressed to "' + envelope.to + '", and this side is "' + options.self + '".',
      envelope.id,
    );
  }

  if (!(await macIsValid(envelope, options.key))) {
    return refuse('bad-mac', 'The signature does not match this envelope and this key.', envelope.id);
  }

  // Authenticated from here on. Only now is it safe to spend memory.
  const freshness = withinWindow(envelope.issued, now, options.windowMs);
  if (freshness === 'expired') {
    return refuse(
      'expired',
      'Issued ' + String(now - envelope.issued) + 'ms ago, outside the window.',
      envelope.id,
    );
  }
  if (freshness === 'future-dated') {
    return refuse(
      'future-dated',
      'Issued ' + String(envelope.issued - now) + 'ms in the future; check the clock on the other side.',
      envelope.id,
    );
  }

  if (!options.memory.admit(envelope.nonce, envelope.issued, now)) {
    return refuse('replayed', 'This nonce has already been accepted inside the window.', envelope.id);
  }

  const decision = authorise(envelope.scope, grant);
  if (!decision.granted) {
    return refuse(
      'scope-not-granted',
      'Asked for "' + decision.scope + '". ' + decision.detail,
      envelope.id,
    );
  }

  return { ok: true, envelope };
}

/**
 * What a refused sender is told.
 *
 * One answer for every refusal, and it says nothing about which check failed.
 * Telling a sender *why* builds an oracle: anyone can then send envelopes and
 * learn, one refusal at a time, whether they have the right key, whether a
 * scope exists, or whether a nonce was accepted. `relay/command.ts` answers
 * nothing at all for exactly this reason, and `listen.rs` says the same. Here
 * the two sides are machines that need to distinguish "refused" from "offline",
 * so there is an answer - it just carries no information.
 */
export const WIRE_REFUSAL = 'refused' as const;

export function wireAnswer(verdict: Verdict): { ok: true } | { ok: false; answer: 'refused' } {
  return verdict.ok ? { ok: true } : { ok: false, answer: WIRE_REFUSAL };
}

/** Everything a transfer log needs, on either side. No body, ever. */
export interface TransferRecord {
  at: number;
  id: string | undefined;
  from: LinkIdentity | undefined;
  scope: string | undefined;
  kind: string | undefined;
  outcome: 'accepted' | RefusalReason;
  detail: string | undefined;
}

/**
 * Turn a verdict into a log line.
 *
 * The body is deliberately absent. A log that records what crossed the link is
 * a log that has to be protected as carefully as the data it describes, and
 * the questions a user actually asks - what was asked for, under what scope,
 * what happened - are all answerable without it.
 */
export function recordOf(verdict: Verdict, candidate: unknown, at: number): TransferRecord {
  const record =
    typeof candidate === 'object' && candidate !== null
      ? (candidate as Record<string, unknown>)
      : {};
  const text = (value: unknown): string | undefined =>
    typeof value === 'string' ? value : undefined;

  return {
    at,
    id: verdict.ok ? verdict.envelope.id : (verdict.id ?? text(record['id'])),
    from: verdict.ok
      ? verdict.envelope.from
      : ((LINK_IDENTITIES as readonly string[]).includes(record['from'] as string)
          ? (record['from'] as LinkIdentity)
          : undefined),
    scope: verdict.ok ? verdict.envelope.scope : text(record['scope']),
    kind: verdict.ok ? verdict.envelope.kind : text(record['kind']),
    outcome: verdict.ok ? 'accepted' : verdict.reason,
    detail: verdict.ok ? undefined : verdict.detail,
  };
}

/** The scopes this build defines, for a settings screen to render. */
export const ALL_SCOPES = LINK_SCOPES;
