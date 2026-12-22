/**
 * Being on a network, and being able to reach the other assistant, are two
 * different facts.
 *
 * This is the whole reason this file exists, and conflating the two is the
 * exact failure the brief forbids: *do not fabricate successful transfers or
 * claim that the two systems are connected until a real, authenticated
 * connection has been implemented and tested.*
 *
 * A node can be fully up on the tailnet while the other assistant's machine is
 * asleep, offline, or simply not running it. "My node is up" is a fact this
 * process can establish on its own. "The other assistant answered" is a fact
 * only the other assistant can establish, and no amount of local success
 * implies it.
 *
 * So there are two states here and no single boolean that merges them. A caller
 * that wants to say "connected" has to say which of the two it means, and the
 * only sentence that means both is one that checks both.
 */

/** This node's own state. Nothing here says anything about the other side. */
export type NodeState =
  | 'idle'
  | 'starting'
  /** A real `up` event arrived carrying at least one address. */
  | 'up'
  | 'stopped'
  | 'failed';

/**
 * Whether the other assistant has answered — a separate question.
 *
 * `unknown` is the honest default and is not a synonym for `unreachable`. Before
 * anything has been sent there is nothing to know, and reporting that as
 * "offline" would be as wrong as reporting it as "online".
 */
export type PeerReachability = 'unknown' | 'answered' | 'silent';

export type NodeFailure =
  | 'no-key'
  | 'helper-missing'
  | 'helper-died'
  | 'tailnet-timeout'
  | 'tailnet-refused';

export interface TailnetStatus {
  readonly node: NodeState;
  readonly peer: PeerReachability;
  readonly failure: NodeFailure | null;
  /** This node's tailnet addresses. Empty unless `node` is `up`. */
  readonly addresses: readonly string[];
  /**
   * The temporary directory the helper created for node state.
   *
   * Reported by the helper before anything else can fail, so it can be cleaned
   * up even when the helper is killed rather than exiting. It is host residue
   * and belongs in the residue ledger.
   */
  readonly stateDirectory: string | null;
}

export const IDLE: TailnetStatus = {
  node: 'idle',
  peer: 'unknown',
  failure: null,
  addresses: [],
  stateDirectory: null,
};

/**
 * One sentence that does not overstate either fact.
 *
 * Written here rather than in a screen for the same reason the startup sequence
 * computes its own description: a sentence written per screen is a sentence that
 * can claim more than was established.
 */
export function describeStatus(status: TailnetStatus, peerName: string): string {
  if (status.failure !== null) return FAILURE_DETAIL[status.failure];

  switch (status.node) {
    case 'idle':
      return 'Not connected to any network.';
    case 'starting':
      return 'Joining the private network.';
    case 'stopped':
      return 'Left the private network.';
    case 'up':
      break;
    case 'failed':
      // Unreachable: a failed node always carries a failure, handled above.
      return 'Not connected to any network.';
  }

  // The node is up. That is this side only, and the sentence says so.
  switch (status.peer) {
    case 'answered':
      return `On the private network, and ${peerName} is answering.`;
    case 'silent':
      return `On the private network, but ${peerName} is not answering. It may be asleep or not running.`;
    case 'unknown':
      return `On the private network. Whether ${peerName} is reachable has not been tested yet.`;
  }
}

/**
 * What to do about a lost drive — and the correction that matters.
 *
 * The plan as approved said: remove the device in Tailscale, and the key then
 * stops working. Both halves are the wrong way round, and the difference is
 * the difference between a revoked key and a usable one:
 *
 * - **Removing the device does not stop the key working.** Tailscale's own
 *   documentation is explicit that revoking a key blocks only *future* use and
 *   leaves existing nodes alone — and conversely, deleting a node does nothing
 *   to the key that enrolled it. Whoever has the drive can enrol again.
 * - **Revoking the key is the mechanism.** The key is the thing on the drive.
 *
 * And because this design deliberately keeps no node state on the drive, there
 * is usually no device to remove between sessions anyway: the ephemeral node is
 * reaped once it goes offline. So the step that was named as the remedy is the
 * one that does nothing, and the one that does the work was described as a
 * side effect.
 *
 * Stated as a function rather than a comment so it reaches the user's screen.
 */
export const LOST_DRIVE_REMEDY = [
  'Revoke the auth key in the Tailscale admin console. This is the step that matters: the key is what is stored on the drive, and revoking it is what stops whoever has the drive from joining again.',
  'Removing the device from the machine list does not revoke the key, and on its own does not help. Because no node state is kept on the drive, there is usually no device there to remove — an ephemeral node is removed once it goes offline.',
] as const;

const FAILURE_DETAIL: Readonly<Record<NodeFailure, string>> = {
  'no-key':
    'This drive has not been paired with a private network yet, so there is no key to join with.',
  'helper-missing':
    'The network helper is not on this drive for this kind of computer, so a private network cannot be joined here.',
  'helper-died': 'The network helper stopped unexpectedly.',
  'tailnet-timeout':
    'The private network did not answer in time. This network may be blocking it, which is common on guest and corporate Wi-Fi.',
  'tailnet-refused':
    'The private network refused the key. It may have been revoked, or it may have already been used if it was a single-use key.',
};
