/**
 * Whether the running interface and the running shell came from the same
 * commit, and what to do when they did not.
 *
 * WHY THIS EXISTS. Victor's desktop window loads its interface from
 * `http://localhost:5173`, hard-coded in `src-tauri/tauri.conf.json`. In
 * development that address is a Vite dev server. A dev server left running
 * from an earlier session keeps that port, keeps serving the commit it
 * started with, and `strictPort` makes the new one refuse to start rather
 * than quietly move aside. The window then opens a frontend from one
 * commit against a shell compiled from another.
 *
 * That failure is invisible and vicious. Every symptom points at the
 * application - a login that will not take, buttons that do nothing,
 * general glitchiness - and none of it is the application. The code being
 * read is not the code being run. It cost a full day twice, and no test
 * can catch it, because nothing is wrong with the code.
 *
 * So Victor checks it himself, and says so in words.
 */

export type BuildMatch =
  | { kind: 'match' }
  | { kind: 'unknown'; why: string }
  | { kind: 'mismatch'; ui: string; shell: string; advice: string };

/**
 * Enough of each commit to tell them apart, which is the whole job.
 *
 * Seven characters is the usual courtesy, but two different commits can
 * share a seven-character prefix - and a banner that insists the builds
 * differ while printing the same seven characters twice reads as a bug in
 * the banner. So the prefix grows until the two actually differ.
 */
function distinguish(left: string, right: string): { ui: string; shell: string } {
  for (let length = 7; length < Math.max(left.length, right.length); length += 1) {
    if (left.slice(0, length) !== right.slice(0, length)) {
      return { ui: left.slice(0, length), shell: right.slice(0, length) };
    }
  }
  return { ui: left, shell: right };
}

/** A stamp that says nothing. Treated as unknown, never as a mismatch. */
function missing(stamp: string | null): boolean {
  return stamp === null || stamp.trim() === '' || stamp.trim() === 'unknown';
}

/**
 * Compare the two stamps.
 *
 * Silence is the right answer whenever either side cannot say what it was
 * built from. Accusing working code of a mismatch sends someone hunting a
 * bug that is not there, which is the exact harm this module exists to
 * prevent - so an unknown stamp is never reported as a mismatch.
 */
export function compareBuilds(ui: string | null, shell: string | null): BuildMatch {
  if (missing(ui) && missing(shell)) {
    return { kind: 'unknown', why: 'Neither the interface nor the shell was stamped with a commit.' };
  }
  if (missing(ui)) {
    return { kind: 'unknown', why: 'This interface was not stamped with a commit.' };
  }
  if (missing(shell)) {
    return { kind: 'unknown', why: 'This shell was not stamped with a commit.' };
  }

  const left = (ui as string).trim();
  const right = (shell as string).trim();
  if (left === right) return { kind: 'match' };

  const seen = distinguish(left, right);
  return {
    kind: 'mismatch',
    ui: seen.ui,
    shell: seen.shell,
    advice:
      'A dev server from an earlier run is probably still holding port 5173. ' +
      'Stop every Victor and dev server, check that nothing is listening on ' +
      '5173, then start Victor once.',
  };
}

/** One line a person can act on, for a banner or a log. */
export function describeMismatch(match: BuildMatch): string | null {
  if (match.kind !== 'mismatch') return null;
  return (
    `This window is running interface ${match.ui} against shell ${match.shell}. ` +
    `They are different commits, so what you see is not what was built. ${match.advice}`
  );
}
