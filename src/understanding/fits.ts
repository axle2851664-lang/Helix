/**
 * How much of a conversation goes to the model.
 *
 * It was the last twelve messages, whatever they were: twelve one-word replies
 * filled it, and something agreed ten minutes ago was gone. A model on a
 * service reads tens of thousands of words in an instant, so it now gets as
 * much as fits. One on this computer reads every word before its first, so it
 * still gets a little.
 */
export interface Room {
  /** Messages. */
  readonly most: number;
  /** Letters in all of them together. About four to a token. */
  readonly letters: number;
  /** Letters in any one that is not the newest. */
  readonly each: number;
}

export const ON_A_SERVICE: Room = { most: 80, letters: 60_000, each: 8_000 };
export const ON_THIS_COMPUTER: Room = { most: 6, letters: 6_000, each: 2_000 };

/** The newest that fit, oldest first. The very newest is never cut. */
export function thatFit<T extends { readonly content: string }>(messages: readonly T[], room: Room): T[] {
  const kept: T[] = [];
  let left = room.letters;
  for (const message of messages.slice(-room.most).reverse()) {
    const newest = kept.length === 0;
    const content = newest || message.content.length <= room.each ? message.content : `${message.content.slice(0, room.each)}\u2026`;
    if (!newest && content.length > left) break;
    left -= content.length;
    kept.push(content === message.content ? message : { ...message, content });
  }
  return kept.reverse();
}
