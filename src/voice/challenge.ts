import type { Passcode } from '../security/passcode.js';
import type { VoiceGuard } from './VoiceGuard.js';

/**
 * Answering a voice challenge.
 *
 * The rule, in the order it was asked for: a voice that does not match
 * asks for the passcode; the right passcode carries on; the wrong one
 * signs Victor out and it has to be unlocked again.
 *
 * WHAT HAPPENS WHEN THERE IS NO PASSCODE. Nothing. A challenge with
 * nothing to answer it would be a dialog whose only button is "let me
 * in", and it would lock a person out of their own assistant with no way
 * back. The voice check is a reason to ask for the passcode, so without
 * one there is no check - said here, and said on the panel.
 *
 * ONE ATTEMPT, BY DESIGN. The lock screen already rate-limits and already
 * allows as many tries as it allows; this is not a second place to guess
 * a passcode with different rules. A wrong answer here hands the person
 * to the lock screen, which is the thing that actually decides.
 */

export type ChallengeOutcome =
  /** Right passcode. Carry on as before. */
  | { outcome: 'continued' }
  /** Wrong passcode. Victor is locked and the lock screen takes over. */
  | { outcome: 'locked'; reason: string }
  /** There is no passcode set, so there is nothing to ask. */
  | { outcome: 'no-passcode' };

export interface AnswerOptions {
  passcode: Passcode;
  guard: VoiceGuard;
  entry: string;
}

export async function answerChallenge({
  passcode,
  guard,
  entry,
}: AnswerOptions): Promise<ChallengeOutcome> {
  if (!(await passcode.isSet())) {
    // Clear the pending challenge too: leaving it set would wedge the
    // prompt open with no way to answer it.
    guard.answered(true);
    return { outcome: 'no-passcode' };
  }

  const result = await passcode.unlock(entry);

  if (result.ok) {
    guard.answered(true);
    return { outcome: 'continued' };
  }

  /*
    Lock before telling anyone.

    If the message came first and locking failed or was slow, there would
    be a moment where Victor had announced it was locked and was not.
  */
  guard.answered(false);
  await passcode.lock();

  return { outcome: 'locked', reason: inWords(result.reason) };
}

/**
 * The passcode's own reasons are codes for the log, not sentences.
 *
 * Shown raw, a person would be told "wrong" or "too-many", which reads
 * as a fault in the program rather than an answer to what they typed.
 */
function inWords(reason: 'not-set' | 'wrong' | 'too-many'): string {
  switch (reason) {
    case 'too-many':
      return 'Too many attempts. Victor is locked until the wait is over.';
    case 'not-set':
      return 'There is no passcode set.';
    case 'wrong':
    default:
      return 'That passcode was not right. Victor is locked.';
  }
}
