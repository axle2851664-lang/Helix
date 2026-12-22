/**
 * @hx/tailnet — joining a private network from a drive, without overstating it.
 *
 * Transport only. What travels over the connection is `@hx/link`'s business and
 * is deliberately kept separate: the protocol is pure and testable without a
 * network, and this is the part that cannot be.
 */
export type {
  NodeState,
  PeerReachability,
  NodeFailure,
  TailnetStatus,
} from './state.js';
export { IDLE, describeStatus, LOST_DRIVE_REMEDY } from './state.js';

export type { HelperProcess, SessionEffects, SessionOptions } from './session.js';
export { TailnetSession } from './session.js';
