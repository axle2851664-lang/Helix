/**
 * When this interface was built.
 *
 * Injected by Vite's `define` at build time. In a dev server it is the moment
 * the server started; in an installed application it is frozen at the moment
 * that installer was produced - which is exactly the distinction that matters,
 * because an installed Victor cannot be changed by pulling source.
 */
declare const __VICTOR_BUILT_AT__: string | undefined;

/**
 * The commit this interface was built from, or null.
 *
 * Also injected by Vite's `define`, and read when the config is evaluated -
 * so a dev server started before a `git reset` reports the commit it began
 * with, which is exactly the stale answer that makes the check useful.
 */
declare const __VICTOR_COMMIT__: string | null | undefined;

export function uiCommit(): string | null {
  // Absent under vitest, which does not run the application's Vite config.
  return typeof __VICTOR_COMMIT__ === 'string' ? __VICTOR_COMMIT__ : null;
}

export function builtAt(): Date | null {
  // Guarded: the constant is absent under vitest, which does not run the
  // application's Vite config, and an exception here would take the System
  // screen down over a diagnostic.
  const raw = typeof __VICTOR_BUILT_AT__ === 'string' ? __VICTOR_BUILT_AT__ : null;
  if (raw === null) return null;

  const when = new Date(raw);
  return Number.isNaN(when.getTime()) ? null : when;
}

/** "today", "yesterday", or a date - whichever makes staleness obvious. */
export function describeBuild(now: Date = new Date()): string {
  const when = builtAt();
  if (when === null) return 'unknown';

  const days = Math.floor((now.getTime() - when.getTime()) / 86_400_000);
  const time = when.toLocaleString();

  if (days < 0) return time;
  if (days === 0) return `${time} (today)`;
  if (days === 1) return `${time} (yesterday)`;
  return `${time} (${days} days ago)`;
}
