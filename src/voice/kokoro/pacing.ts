/**
 * When to begin, so as not to stop.
 *
 * Making speech takes nearly as long as saying it. Begun as soon as there was
 * any, he said half a sentence and was silent for a second and a half until the
 * rest was made. A pause before he speaks is him thinking. One in the middle of
 * a phrase is broken.
 */
export interface Speed {
  /** Seconds of speech to a letter. */
  readonly letter: number;
  /** Seconds to make a second of it, and to make any at all. */
  readonly work: number;
  readonly fixed: number;
}

export const AT_FIRST: Speed = { letter: 0.067, work: 0.7, fixed: 0.5 };

/** Seconds yet to wait. `ready` is what is made, `left` what is not, in letters. */
export function waitFor(ready: number, left: readonly number[], speed: Speed): number {
  let made = 0;
  let said = ready;
  let wait = 0;
  for (const letters of left) {
    const seconds = letters * speed.letter;
    made += speed.fixed + seconds * speed.work;
    // It has to be made by the time that what comes before it has been said.
    wait = Math.max(wait, made - said);
    said += seconds;
  }
  return wait;
}

/** What one piece says about the rest. Leans on it, and is not ruled by it. */
export function learn(speed: Speed, letters: number, seconds: number, took: number): Speed {
  if (letters < 12 || seconds < 0.8) return speed;
  const near = (old: number, now: number, least: number, most: number) => Math.min(most, Math.max(least, old + (now - old) * 0.4));
  return { fixed: speed.fixed, letter: near(speed.letter, seconds / letters, 0.03, 0.15), work: near(speed.work, Math.max(0, took - speed.fixed) / seconds, 0.1, 4) };
}
