/**
 * Ask the desktop shell what commit it was compiled from.
 *
 * The counterpart of `uiCommit()`. See `mismatch.ts` for why the two are
 * worth comparing.
 */

/**
 * Whether a Tauri shell is actually around.
 *
 * Checked before the import, not after: `@tauri-apps/api` resolves from
 * node_modules in a plain browser too, so importing it proves nothing and
 * calling through it throws an internal error that reads like a failure
 * rather than an absence.
 */
function hasShell(): boolean {
  return '__TAURI_INTERNALS__' in globalThis;
}

export async function shellCommit(): Promise<string | null> {
  if (!hasShell()) return null;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    const commit = await invoke<string>('shell_commit');
    return typeof commit === 'string' ? commit : null;
  } catch {
    // An older shell has no such command. Unknown, not a mismatch.
    return null;
  }
}
