/**
 * @hx/portable — running from a drive that is not the machine's own.
 *
 * What is here is the bookkeeping of what was left on a host and what may
 * honestly be removed from it. What is deliberately not here is any deletion:
 * this package decides and reports, and the host adapter acts, which is what
 * lets every decision be tested without a filesystem to ruin.
 */
export type { ArtifactKind, HostArtifact, CleanupPlan, TimeEstimate } from './residue.js';
export {
  ResidueLedger,
  isRemovable,
  estimateCleanup,
  safeToRemove,
  UNREMOVABLE_REASON,
} from './residue.js';

export type { HandoffState, HandoffItem, HandoffSummary } from './handoff.js';
export {
  HandoffLedger,
  PROFILE_KEEPS,
  ACCUMULATION_CAP_BYTES,
  overAccumulationCap,
} from './handoff.js';
