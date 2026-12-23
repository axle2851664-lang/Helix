/**
 * THE ONLY FILE THAT DECIDES BETWEEN DEMO AND REAL DATA.
 *
 * Everything else in Victor asks this module which vault to load and never
 * inspects the environment itself. One switch, one place, so it is impossible
 * to half-enable real data by editing the wrong file.
 *
 * THE DEFAULT IS REAL, and that is not what this comment used to say.
 *
 * It read: "The default is DEMO. Reading someone's actual folders must be
 * something they opt into deliberately, never something that happens
 * because a default was left unset." `vaultMode()` does the opposite -
 * anything that is not the exact string 'demo' resolves to real - and
 * nothing in this repository sets VITE_VICTOR_VAULT, so the unset case is
 * the only case. Victor indexes the folders in REAL_VAULT.roots.
 *
 * Recorded rather than quietly fixed either way. Flipping the default now
 * would stop Victor reading the folders it is reading today, and softening
 * the comment to match would erase a deliberate safety intent. The gap is
 * the user's to close, and they cannot decide about a gap they cannot see.
 */

export type VaultMode = 'demo' | 'real';

/**
 * Roots to index when in real mode. Empty until the user supplies paths.
 *
 * Deliberately not pre-filled with a guess: a wrong path would either index
 * nothing and look broken, or index something unintended.
 */
export interface RealVaultConfig {
  roots: string[];
  /** Files above this are skipped regardless of type. */
  maxFileBytes: number;
  /** Directory names never descended into. */
  ignoredDirectories: string[];
}

export const REAL_VAULT: RealVaultConfig = {
  roots: ['C:/Users/selam/Notes'],
  maxFileBytes: 2 * 1024 * 1024,
  ignoredDirectories: ['node_modules', '.git', 'dist', 'build', '.cache', 'venv', '__pycache__'],
};

/**
 * Resolve the mode.
 *
 * Reads `VITE_VICTOR_VAULT` at build time (Vite inlines it). Only the exact
 * string 'demo' selects demo; everything else, including unset, is real.
 * Note that this is the reverse of fail-safe: a typo exposes real folders
 * rather than hiding them. See the warning at the top of this file.
 */
export function vaultMode(): VaultMode {
  const configured =
    typeof import.meta.env !== 'undefined'
      ? (import.meta.env['VITE_VICTOR_VAULT'] as string | undefined)
      : undefined;
  return configured === 'demo' ? 'demo' : 'real';
}

/** True when Victor is running on invented fixtures. Safe to screen-record. */
export function isDemo(): boolean {
  return vaultMode() === 'demo';
}

/**
 * Why real mode cannot run yet, or null when it can.
 * Real indexing also needs filesystem access, which the browser host lacks.
 */
export function realVaultBlocker(roots: readonly string[]): string | null {
  if (roots.length === 0) {
    // Points at Settings, not at this file. The folders moved out of
    // source and the old message would send someone to edit a constant
    // that no longer decides anything.
    return 'Victor has no folders yet. Add them under Settings, "Folders Victor may read".';
  }
  return null;
}
