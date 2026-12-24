/**
 * Victor's eight status codes.
 *
 * An operational language, not a colour theme. A code is raised because
 * a condition exists and cleared because that condition has gone; there
 * is no path in this module that produces a colour from anything else.
 *
 * THE RULE THAT SHAPES EVERYTHING HERE: acknowledging is not resolving.
 * Reading an alert changes what Victor shows you about it. It does not
 * change whether the thing is still broken. Two separate timestamps,
 * and only one of them returns the sphere to white.
 */

export type StatusCode =
  | 'red'
  | 'purple'
  | 'orange'
  | 'black'
  | 'yellow'
  | 'green'
  | 'blue'
  | 'white';

/**
 * What each code means, in one line.
 *
 * Kept for the dashboard, and deliberately NOT used in the alert line.
 * The alert says "We have a code red" and stops: you asked for the
 * code to be announced, not explained.
 */
export const CODE_MEANING: Readonly<Record<StatusCode, string>> = {
  red: 'Security alert',
  purple: 'System failure',
  orange: 'Action required',
  black: 'Restricted access',
  yellow: 'Warning',
  green: 'Review required',
  blue: 'Information',
  white: 'Operational',
};

/**
 * Highest priority first, exactly as specified.
 *
 * Note that this is NOT severity order. Orange outranks black and
 * yellow because it is the one state that will never clear on its own:
 * Victor is stopped, waiting for a person, and burying that under a
 * warning means waiting forever.
 */
export const PRIORITY: readonly StatusCode[] = [
  'red',
  'purple',
  'orange',
  'black',
  'yellow',
  'green',
  'blue',
  'white',
];

/** The colour each code paints, for the sphere and the alert. */
export const CODE_COLOUR: Readonly<Record<StatusCode, string>> = {
  red: '#e0243c',
  purple: '#8b4fd4',
  orange: '#e08a24',
  // Near-black with a grey lift, so it is visible AS a colour against a
  // black background rather than reading as a hole in the screen.
  black: '#2a2428',
  yellow: '#e3c024',
  green: '#35c759',
  blue: '#4ba3e3',
  white: '#f3eef0',
};

/** Lower number wins. Unknown codes sort last rather than throwing. */
export function rank(code: StatusCode): number {
  const at = PRIORITY.indexOf(code);
  return at === -1 ? PRIORITY.length : at;
}

/** Which of two codes the sphere should show. */
export function moreUrgent(left: StatusCode, right: StatusCode): StatusCode {
  return rank(left) <= rank(right) ? left : right;
}

/**
 * What Victor says when a code is raised.
 *
 * Your words: it "should not explain the code or what it does it
 * should just say 'we have a code (what the code is)'". So this is the
 * whole sentence. The explanation lives behind the click, where
 * somebody has asked for it.
 */
export function announcement(code: StatusCode): string {
  return `We have a code ${code}.`;
}

/**
 * Whether a code is worth saying out loud.
 *
 * White is the ordinary state of a working machine. Announcing it would
 * mean Victor speaking every time anything finished, which trains a
 * person to ignore him - and the codes that matter are the ones that
 * then get ignored too.
 */
export function worthAnnouncing(code: StatusCode): boolean {
  return code !== 'white';
}
