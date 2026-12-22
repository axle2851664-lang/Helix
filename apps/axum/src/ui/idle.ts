/**
 * How long AXUM stays unlocked with nobody touching it.
 *
 * A drive has a natural end to a session: it gets pulled out. A browser tab
 * has none — left open on a borrowed computer it stays unlocked until someone
 * closes it, which could be days, and the person who borrowed the machine next
 * is the one who benefits.
 *
 * So the page locks itself. Fifteen minutes is a default rather than a
 * finding: long enough that reading a long reply and coming back to it does
 * not cost a passphrase, short enough that walking away from a shared desk
 * does.
 */
export const IDLE_LOCK_MS = 15 * 60 * 1000;

/** The events that count as somebody still being there. */
export const ACTIVITY = ['pointerdown', 'keydown', 'visibilitychange'] as const;

/**
 * Just enough of an event target to watch, so this does not reach for a global.
 *
 * The first version used `document` directly and could only be tested in a
 * browser-like environment — which here would have meant adding jsdom, a
 * dependency for the sake of one function. Taking the target as an argument
 * costs a line, needs nothing new, and is the better shape anyway: a function
 * that reaches for an ambient global is a function that can only run where
 * that global happens to exist.
 */
export interface ActivitySource {
  addEventListener(type: string, listener: () => void, options?: { passive?: boolean }): void;
  removeEventListener(type: string, listener: () => void): void;
}

/**
 * Call `onIdle` once, after `afterMs` with no activity.
 *
 * Returns a function that stops watching. Deliberately one-shot: after it
 * fires the page is locked, and a locked page re-arms this when it is
 * unlocked again rather than keeping a timer running over a screen with
 * nothing on it.
 */
export function watchForIdle(
  onIdle: () => void,
  afterMs = IDLE_LOCK_MS,
  source: ActivitySource = document,
): () => void {
  let timer = setTimeout(onIdle, afterMs);

  const restart = (): void => {
    clearTimeout(timer);
    timer = setTimeout(onIdle, afterMs);
  };

  for (const event of ACTIVITY) source.addEventListener(event, restart, { passive: true });

  return () => {
    clearTimeout(timer);
    for (const event of ACTIVITY) source.removeEventListener(event, restart);
  };
}
