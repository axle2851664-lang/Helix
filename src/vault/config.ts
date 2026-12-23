/**
 * THE ONLY FILE THAT DECIDES BETWEEN DEMO AND REAL DATA.
 *
 * Everything else in Victor asks this module which vault to load and never
 * inspects the environment itself. One switch, one place, so it is
 * impossible to half-enable real data by editing the wrong file.
 *
 * The mode used to come from a build-time environment variable, with a
 * header claiming the default was demo and that reading real folders
 * must never happen "because a default was left unset". The code did the
 * reverse: anything that was not the exact string 'demo' meant real, and
 * nothing set the variable, so unset - the only case - meant real. The
 * comment described a protection that did not exist.
 *
 * It is a setting now, and that is the fix. Not because real was the
 * wrong default - it is the right one, it is what Victor has been doing
 * and what it should do - but because a default nobody can see is not a
 * decision anyone made. It sits in Settings next to the folder list,
 * where both halves of "what may Victor read" are in one place and
 * either can be checked at a glance.
 *
 * Where the real protection lives, now that it is honest about it: the
 * folder list. Victor reads the folders you listed and nothing else.
 * That is an opt-in you can see and change, which is what the old
 * comment wanted and never had.
 */

export type VaultMode = 'demo' | 'real';

/**
 * Limits on reading, for whichever folders the setting names.
 *
 * `roots` used to live here too. It does not any more: the folders are
 * the `vaultFolders` setting, and leaving a copy here would be a second
 * answer to the same question, which is how one of them silently
 * becomes wrong.
 */
export interface RealVaultConfig {
  /** Files above this are skipped regardless of type. */
  maxFileBytes: number;
  /** Directory names never descended into. */
  ignoredDirectories: string[];
}

export const REAL_VAULT: RealVaultConfig = {
  maxFileBytes: 2 * 1024 * 1024,
  ignoredDirectories: ['node_modules', '.git', 'dist', 'build', '.cache', 'venv', '__pycache__'],
};

/**
 * Resolve the mode from the stored setting.
 *
 * Takes the value rather than reading settings itself, so this module
 * stays the one that DECIDES and never becomes one that also fetches.
 * An unrecognised value is real: the setting is an enum validated on the
 * way in, so a surprise here means something is already wrong, and
 * quietly showing a demo vault would hide it behind fake data.
 */
export function vaultMode(configured: string | undefined): VaultMode {
  return configured === 'demo' ? 'demo' : 'real';
}

/** True when Victor is running on invented fixtures. Safe to screen-record. */
export function isDemo(configured: string | undefined): boolean {
  return vaultMode(configured) === 'demo';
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
