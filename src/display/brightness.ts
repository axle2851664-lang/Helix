/**
 * What brightness to set, and - the part that actually matters - how to put it
 * back.
 *
 * Changing the brightness is one call. Changing it *back* is where this kind
 * of feature goes wrong, and it goes wrong in four distinct ways, so each one
 * is a rule here rather than a comment somewhere:
 *
 *   THE ORIGINAL MUST BE READ BEFORE THE FIRST CHANGE. Not after, not from a
 *   default, not from the last value Victor happened to set. Once the preset
 *   is applied the original is gone from the operating system and there is
 *   nowhere to read it back from.
 *
 *   A SECOND ACTIVITY MUST NOT OVERWRITE THE ORIGINAL. Start a video, then
 *   open a game on top of it, and the naive version records the video preset
 *   as "what it was before" and restores to that forever. The baseline is
 *   captured on the transition out of `none` and never again until it is
 *   restored.
 *
 *   A VALUE THE PERSON CHANGED THEMSELVES IS NOT VICTOR'S TO UNDO. If the
 *   brightness no longer reads as what Victor set, somebody moved it - the
 *   keyboard keys, the Windows slider, the monitor's own buttons. Victor
 *   forgets its baseline for that display rather than yanking it back. This
 *   is why `applied` is stored alongside `before`: without it there is no way
 *   to tell Victor's change from theirs.
 *
 *   A CRASH MUST NOT LEAVE THE SCREEN DIM. The baseline is written to durable
 *   storage before the first change rather than held in memory, so a Victor
 *   that dies mid-video can find the record on its next start and put the
 *   brightness back. That is the same code path as the activity ending: an
 *   activity of `none` with a baseline on disk.
 *
 * Nothing here talks to a display. It decides; `BrightnessMemory` remembers and
 * `src/platform/display.ts` acts. That split is deliberate - the deciding is
 * the part with the bugs in it, and it is the part that can be tested without
 * a monitor.
 */

/** What the person is doing, as far as the shell can tell. */
export type Activity = 'none' | 'media' | 'game';

/** One display's brightness as a percentage. */
export interface DisplayLevel {
  readonly display: string;
  readonly level: number;
}

/**
 * The levels to use, per activity. `null` means "leave the brightness alone" -
 * which is the shipped value, because the person has not given numbers yet.
 * A feature that guesses a brightness is worse than one that does nothing.
 */
export interface BrightnessPreset {
  readonly media: number | null;
  readonly game: number | null;
}

/** No numbers yet. Detection still runs; nothing is changed. */
export const NO_PRESET: BrightnessPreset = { media: null, game: null };

/** Brightness percentages outside this are refused rather than clamped. */
export const MIN_LEVEL = 0;
export const MAX_LEVEL = 100;

export function validLevel(level: number): boolean {
  return Number.isInteger(level) && level >= MIN_LEVEL && level <= MAX_LEVEL;
}

/**
 * What the screens were, and what Victor made them.
 *
 * Both halves are needed. `before` is where to go back to; `applied` is how to
 * know whether going back is still Victor's business.
 */
export interface Baseline {
  readonly before: readonly DisplayLevel[];
  readonly applied: readonly DisplayLevel[];
  /** The activity that was running when `before` was captured. */
  readonly activity: Activity;
  readonly at: number;
}

export type Plan =
  | { readonly kind: 'nothing'; readonly why: string }
  | { readonly kind: 'apply'; readonly set: readonly DisplayLevel[]; readonly baseline: Baseline }
  /** Write `set`, then forget the baseline. An empty `set` is "just forget". */
  | { readonly kind: 'restore'; readonly set: readonly DisplayLevel[]; readonly why: string };

export interface PlanInput {
  /** What is running now, after the watcher has made up its mind. */
  readonly activity: Activity;
  /** The stored baseline, or null when Victor has nothing applied. */
  readonly baseline: Baseline | null;
  readonly preset: BrightnessPreset;
  /** What every display reads right now. */
  readonly now: readonly DisplayLevel[];
  readonly at: number;
}

function levelOf(levels: readonly DisplayLevel[], display: string): number | null {
  for (const entry of levels) if (entry.display === display) return entry.level;
  return null;
}

function presetFor(preset: BrightnessPreset, activity: Activity): number | null {
  if (activity === 'media') return preset.media;
  if (activity === 'game') return preset.game;
  return null;
}

/**
 * Decide what to do about the brightness, given what is running and what is
 * remembered. Pure: the same inputs always give the same plan.
 */
export function plan(input: PlanInput): Plan {
  const { activity, baseline, preset, now, at } = input;

  if (activity === 'none') {
    if (baseline === null) return { kind: 'nothing', why: 'nothing is applied' };
    return restore(baseline, now);
  }

  const wanted = presetFor(preset, activity);
  if (wanted === null) {
    // Detection worked; there is simply no number to apply. Say so plainly
    // rather than inventing one.
    return { kind: 'nothing', why: `no brightness set for ${activity} yet` };
  }
  if (!validLevel(wanted)) {
    return { kind: 'nothing', why: `${wanted} is not a brightness between 0 and 100` };
  }

  if (baseline !== null && baseline.activity === activity) {
    return { kind: 'nothing', why: `already set for ${activity}` };
  }

  const target: DisplayLevel[] = now.map((entry) => ({ display: entry.display, level: wanted }));
  // Writing a display the value it already holds is a wasted round trip, and
  // over DDC/CI that round trip is slow enough to notice.
  const set = target.filter((entry) => levelOf(now, entry.display) !== entry.level);

  if (baseline !== null) {
    // A different activity started on top of this one. Keep the original
    // `before` - it is the only copy of what the screens were.
    return {
      kind: 'apply',
      set,
      baseline: { before: baseline.before, applied: target, activity, at: baseline.at },
    };
  }

  return {
    kind: 'apply',
    set,
    baseline: { before: now.map((e) => ({ ...e })), applied: target, activity, at },
  };
}

/**
 * Put back what Victor changed, and only what Victor changed.
 *
 * A display is restored when it still reads as the value Victor wrote. One
 * that reads differently was moved by the person or by their monitor, and
 * Victor drops its baseline silently - arguing with the brightness keys is
 * not a feature.
 */
function restore(baseline: Baseline, now: readonly DisplayLevel[]): Plan {
  const set: DisplayLevel[] = [];
  let moved = 0;
  let gone = 0;

  for (const was of baseline.before) {
    const current = levelOf(now, was.display);
    if (current === null) {
      // Monitor unplugged. Nothing to write to, and nothing is owed to it.
      gone += 1;
      continue;
    }
    const applied = levelOf(baseline.applied, was.display);
    if (applied !== null && current !== applied) {
      moved += 1;
      continue;
    }
    if (current === was.level) continue;
    set.push({ display: was.display, level: was.level });
  }

  const notes: string[] = [];
  if (set.length > 0) notes.push(`${set.length} back to what it was`);
  if (moved > 0) notes.push(`${moved} left alone - changed since`);
  if (gone > 0) notes.push(`${gone} no longer connected`);
  return { kind: 'restore', set, why: notes.length === 0 ? 'nothing to put back' : notes.join(', ') };
}
