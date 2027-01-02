/**
 * @hx/link — the Axum ↔ Victor protocol, pure and transport-free.
 *
 * Nothing here opens a socket, reads a file or knows a hostname. The protocol
 * has to be completely testable before anything depends on it, and a protocol
 * whose tests need a network is a protocol whose edge cases are untested. A
 * transport sits on top: loopback first, then the existing mesh-VPN listener,
 * then a cloud relay that carries envelopes it cannot read, then nothing — and
 * "nothing" is a state to report, never to fake.
 *
 * The two rules this package exists to hold:
 *
 * 1. **A signature proves who, not what they may do.** Authentication and
 *    authorisation are separate files, checked in that order, and the scope
 *    grant defaults to empty.
 * 2. **The body is data.** It is never interpolated into a prompt. A `task`
 *    reaches the receiver the way a typed instruction does, and gets the same
 *    scrutiny.
 */
export {
  LINK_VERSION,
  LINK_IDENTITIES,
  LINK_SCOPES,
  LINK_KINDS,
  canonicalJson,
  canonicalEncoding,
} from './envelope.js';
export type {
  LinkIdentity,
  LinkScope,
  LinkKind,
  UnsignedEnvelope,
  LinkEnvelope,
} from './envelope.js';

export { importLinkKey, signEnvelope, macIsValid, macsMatch } from './sign.js';
export type { LinkKey } from './sign.js';

export { REPLAY_WINDOW_MS, MAX_REMEMBERED, withinWindow, ReplayMemory } from './replay.js';
export type { WindowVerdict } from './replay.js';

export {
  NO_SCOPES,
  grantScopes,
  isLinkScope,
  authorise,
  OUTWARD_ACTION_WORDS,
} from './authorise.js';
export type { ScopeGrant, ScopeDecision, ScopeRefusal } from './authorise.js';

export { verifyEnvelope, wireAnswer, recordOf, WIRE_REFUSAL, ALL_SCOPES } from './verify.js';
export type { Verdict, Accepted, Refused, RefusalReason, VerifyOptions, TransferRecord } from './verify.js';

export type { PullTicket, TicketDecision, TicketRefusal } from './policy.js';
export { standingGrantFor, TicketBook, TICKET_LIFETIME_MS } from './policy.js';
export type { ScopeAllowed } from './policy.js';

export type { SharedNote, NoteCheck, NoteRejection } from './notes.js';
export { checkBatch, acceptReturned, RETURN_TAG } from './notes.js';

export type { PairingFault, Decoded } from './pairing.js';
export {
  KEY_BYTES,
  CHECKSUM_CHARS,
  FINGERPRINT_CHARS,
  newLinkKey,
  fingerprint,
  encodeKey,
  decodeKey,
  readOrigin,
} from './pairing.js';
