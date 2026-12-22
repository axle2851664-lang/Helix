import type { Logger } from '../core/Logger.js';
import type { MemoryManager } from '../memory/MemoryManager.js';
import type { KeyValueStore } from '../storage/KeyValueStore.js';
import type { Habit } from './habits.js';
import type { RoutineMemory } from './RoutineMemory.js';

/**
 * Writing a habit down where you can read it.
 *
 * `RoutineMemory` has always found habits; they lived only in its own
 * store, were used to colour a brief, and vanished from view the moment
 * they stopped qualifying. That is a system that knows things about you
 * which you cannot see, correct, or delete - which is exactly the shape of
 * thing worth being nervous about, and the reason the rule against
 * unprompted memories existed in the first place.
 *
 * This moves each habit, once, into long-term memory as an `observed`
 * record: visible in the same list as everything else, marked as a guess,
 * carrying the evidence it rests on, and deletable.
 *
 * ON WRITING IT ONCE. A marker is kept per capability, and it is the marker
 * rather than the memory's own existence that decides. Reading the memory
 * list instead would be simpler and wrong: deleting one would mean it came
 * straight back the next time the habit still held, so disagreeing with
 * Victor would achieve nothing. A deletion has to stick.
 *
 * This deliberately does NOT use the `routine` namespace. That one belongs
 * to `RoutineMemory`, whose observations and confirmed preferences live
 * under it, and a second writer in there is how one subsystem's cleanup
 * quietly deletes another's data.
 */

const NAMESPACE = 'habit-memories';

interface Marker {
  writtenAt: number;
  memoryId: string | null;
  hour: number;
}

export interface RememberHabitsOptions {
  routine: RoutineMemory;
  memory: MemoryManager;
  store: KeyValueStore;
  logger: Logger;
  now?: () => number;
}

/** What Victor would say he has noticed, in words rather than a record. */
export function phraseHabit(habit: Habit): string {
  const clock = `${String(habit.hour).padStart(2, '0')}:${String(habit.minute).padStart(2, '0')}`;
  const when = habit.weekdaysOnly ? `around ${clock} on weekdays` : `around ${clock}`;
  return `You usually use ${habit.capability} ${when}.`;
}

/** The evidence, so the claim can be argued with rather than only deleted. */
export function evidenceFor(habit: Habit): string {
  return (
    `Used ${habit.occurrences} times across ${habit.days} separate days, ` +
    `clustered within about ${Math.round(habit.spreadMinutes)} minutes.`
  );
}

/**
 * How sure to be, from how much was seen.
 *
 * Rises with the number of days and falls with how scattered the times
 * were, and stops well short of certain however much is seen: no amount of
 * watching turns a guess about somebody into something they told you.
 */
export function confidenceFor(habit: Habit): number {
  const fromDays = Math.min(0.35, habit.days * 0.03);
  const fromTightness = habit.spreadMinutes <= 30 ? 0.15 : 0.05;
  return Math.min(0.75, 0.3 + fromDays + fromTightness);
}

export async function rememberHabits(options: RememberHabitsOptions): Promise<number> {
  const { routine, memory, store, logger } = options;
  const now = options.now ?? (() => Date.now());

  let written = 0;

  for (const habit of await routine.habits()) {
    const marker = await store.get<Marker>(NAMESPACE, habit.capability);
    if (marker !== undefined) continue;

    try {
      const saved = await memory.save({
        content: phraseHabit(habit),
        category: 'preference',
        source: 'observed',
        observedFrom: evidenceFor(habit),
        confidence: confidenceFor(habit),
      });
      await store.set<Marker>(NAMESPACE, habit.capability, {
        writtenAt: now(),
        memoryId: saved.id,
        hour: habit.hour,
      });
      written += 1;
    } catch (error) {
      /*
        A refusal here is ordinary and is not escalated.

        The switch being off is the commonest reason and is the system
        working. The marker is deliberately not written, so turning the
        setting back on later picks the habit up rather than skipping it
        forever.
      */
      logger.debug('Did not store a noticed habit.', {
        capability: habit.capability,
        reason: error instanceof Error ? error.message : String(error),
      });
    }
  }

  if (written > 0) logger.info('Wrote down what Victor has noticed.', { written });
  return written;
}
