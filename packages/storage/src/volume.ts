/**
 * What a host reports about the volume the workspace sits on.
 *
 * This lives in the storage package rather than beside the platform adapter
 * that produces it, because it is storage vocabulary: `budget.ts` and
 * `pressure.ts` are the only things that do arithmetic on it, and an adapter
 * merely fills it in. Putting it here also keeps the two applications from
 * having to agree on a platform layer before they can agree on free space.
 */
export interface VolumeStats {
  /** Bytes free on the volume holding the workspace. */
  freeBytes: number;
  /** Total size of that volume. */
  totalBytes: number;
  /** Bytes currently consumed by the application itself. */
  usedByAppBytes: number;
  /**
   * Whether these figures describe the real volume or a sandbox quota.
   * A browser reports its origin quota, which is NOT the disk. Nothing may
   * present a quota figure as though it were free disk space.
   */
  source: 'volume' | 'origin-quota';
}
