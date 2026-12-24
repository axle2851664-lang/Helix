import { announcement, worthAnnouncing, type StatusCode } from './codes.js';

/**
 * Deciding when Victor says a code out loud.
 *
 * The brief's section 5 gives each code a different kind of
 * announcement; your later instruction says the words are always "we
 * have a code X" and nothing more. Both are kept by separating WHAT
 * is said from WHEN it is said: the sentence never varies, and the
 * urgency shows in whether Victor speaks at all.
 *
 * WHY THIS IS NOT "SPEAK ON EVERY CHANGE". A machine that reads out
 * every state transition becomes background noise within a day, and
 * the codes that matter are then the ones you have trained yourself
 * to ignore. So:
 *
 * - White is never spoken. It is the ordinary condition of a working
 *   machine, and announcing it would mean Victor talking every time
 *   anything finished.
 * - A code is spoken once. Returning to it later - red, then white,
 *   then red again - is a new condition and is spoken again, but a
 *   code that merely stays live says nothing further.
 * - Blue is the quietest and is not spoken at all unless nothing else
 *   is going on. Information should never interrupt.
 */

export interface AnnounceDecision {
  speak: boolean;
  text: string;
}

/** Codes Victor speaks even while something else is already live. */
const ALWAYS_SPEAK: ReadonlySet<StatusCode> = new Set<StatusCode>([
  'red',
  'purple',
  'orange',
]);

export function decideAnnouncement(options: {
  /** The code now in force. */
  code: StatusCode;
  /** What was in force when Victor last spoke, or null if he has not. */
  lastSpoken: StatusCode | null;
}): AnnounceDecision {
  const { code, lastSpoken } = options;
  const silent: AnnounceDecision = { speak: false, text: '' };

  if (!worthAnnouncing(code)) return silent;

  // Already said. Staying in a state is not news.
  if (code === lastSpoken) return silent;

  /*
    Blue is information and must not interrupt. It is spoken only
    when it IS the state - that is, when it is the highest code - and
    even then it is the quietest thing Victor says. Since `code` is
    already the highest live code, reaching here means exactly that.
  */
  if (!ALWAYS_SPEAK.has(code) && lastSpoken !== null && lastSpoken !== 'white') {
    // Something louder was already announced and has not cleared.
    // Adding a second sentence about a quieter condition is noise.
    return silent;
  }

  return { speak: true, text: announcement(code) };
}
