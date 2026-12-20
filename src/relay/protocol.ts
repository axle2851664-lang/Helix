/**
 * The names on the wire between Victor and the phone, and how they change.
 *
 * Two markers cross this boundary. `victor-key:` leads a message the user
 * sends *to* Victor, so that an arbitrary mail landing in the relay mailbox
 * cannot command anything. `victor-do:` leads a line Victor sends *to* the
 * phone, which an iOS Shortcut matches on and acts upon.
 *
 * Both were called `helix-` until this file existed, and renaming them is not
 * like renaming a database. The other end of this protocol is not code that
 * ships with Victor: it is a Shortcut the user built by hand on their phone,
 * and instructions they may have written down. Victor cannot migrate either.
 * So the rename happens here in the open, in three parts that each fail safe:
 *
 * - **Reading accepts every generation.** A message leading with either name
 *   is understood. Widening what is accepted cannot break anything that
 *   already worked.
 *
 * - **Scrubbing removes every generation.** This is the security half. Model
 *   prose is stripped of anything that looks like a directive before it is
 *   sent, because a reply explaining the directive format would otherwise be
 *   executed by the phone that read it. A scrubber that knew only the new name
 *   would quietly stop covering the old one while phones still obeyed it, so
 *   this list is the one place that must never be narrowed early.
 *
 * - **Writing picks exactly one, and the user chooses when.** This is the half
 *   that can break: a Shortcut matching `helix-do:` sees nothing at all if
 *   Victor starts sending `victor-do:`, and the failure is silence - the phone
 *   simply never acts, with no error anywhere to explain it. So the written
 *   name is a setting, it defaults to the generation an existing Shortcut was
 *   built against, and the pairing guide shows whichever is in force so that
 *   what the user copies always matches what Victor sends.
 *
 * Retiring a generation later is one edit: drop it from the list below. Doing
 * that stops Victor understanding phones still using it, which is why it waits
 * until the user says their Shortcut has moved.
 */

/**
 * Every generation of the key marker, newest first.
 *
 * Read, never written - the user types this one, Victor only looks for it.
 */
export const KEY_MARKERS = ['victor-key', 'helix-key'] as const;

/** Every generation of the directive marker, newest first. */
export const DIRECTIVE_MARKERS = ['victor-do', 'helix-do'] as const;

export type DirectiveMarker = (typeof DIRECTIVE_MARKERS)[number];

/**
 * The generation Victor writes unless told otherwise.
 *
 * Deliberately the older one. A Shortcut built before the rename matches
 * `helix-do:`, and defaulting to the new name would break it on the next
 * update with nothing on screen to say why. The new name is one setting away,
 * and the pairing guide says so.
 */
export const DEFAULT_DIRECTIVE_MARKER: DirectiveMarker = 'helix-do';

/**
 * Matches the key marker of any generation leading a field, capturing the key.
 *
 * Built from the list rather than written out, so a generation cannot be added
 * to one and forgotten in the other. Anchored and prefix-shaped for the same
 * reason it always was: stripping it must not be able to remove a word from
 * the instruction that merely looks like the marker.
 */
export function keyPattern(): RegExp {
  return new RegExp(`^\\s*(?:${KEY_MARKERS.join('|')}):\\s*(\\S+)\\s*`, 'i');
}

/** The names, as a reader would list them: `victor-key:` or `helix-key:`. */
export function markerList(markers: readonly string[]): string {
  return markers.map((marker) => `${marker}:`).join(' or ');
}

/**
 * Is this line a directive of any generation?
 *
 * Every generation, always - see the note above about why this list is the one
 * that must not be narrowed first.
 */
export function isDirectiveLine(line: string): boolean {
  const start = line.trim().toLowerCase();
  return DIRECTIVE_MARKERS.some((marker) => start.startsWith(`${marker}:`));
}

/**
 * What a defused marker is rendered as.
 *
 * Readable, so a sentence explaining the format still says something useful,
 * and matched by nothing on the phone.
 */
export const DEFUSED_MARKER = '[directive]';

/**
 * Render any marker mention harmless, leaving the rest of the line intact.
 *
 * For the mentions `isDirectiveLine` does not catch: a marker in the middle of
 * a sentence rather than at the head of a line. Dropping the whole line would
 * delete the answer; leaving the literal in place assumes the Shortcut matches
 * the start of a line, and that assumption was never written down anywhere the
 * user could have agreed to it. So the marker is replaced and the sentence
 * survives.
 */
export function defuseMarkers(line: string): string {
  return line.replace(new RegExp(`(?:${DIRECTIVE_MARKERS.join('|')}):`, 'gi'), DEFUSED_MARKER);
}

/** What Victor writes in front of a directive, for the generation in force. */
export function directivePrefix(marker: DirectiveMarker = DEFAULT_DIRECTIVE_MARKER): string {
  return `${marker}:`;
}
