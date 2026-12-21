/**
 * What this person does, and when.
 *
 * Victor records which capability was used and at what time. This turns a
 * pile of those into the small number of them that are actually habits.
 *
 * THE WHOLE DIFFICULTY IS IN NOT CLAIMING ONE.
 *
 * A system that tells you "you always check the weather at eight" after you
 * have done it twice is worse than one that says nothing: it is confidently
 * wrong about you, and the next thing it says is discounted. Four rules stop
 * that, and each one exists because of a specific way the naive version is
 * wrong:
 *
 *   ENOUGH TIMES. Two is a coincidence. Four is the floor.
 *
 *   ON ENOUGH SEPARATE DAYS. This is the rule the count alone misses.
 *   Opening the notepad six times in one afternoon is one afternoon, not a
 *   habit, and without this rule it is the strongest "habit" in the data.
 *
 *   AT ROUGHLY THE SAME TIME. Something done daily at scattered hours is a
 *   thing this person does, not a thing they do *at a time*, and only the
 *   second is worth Victor acting on unprompted.
 *
 *   RECENTLY. A habit that stopped a month ago is a fact about the past. It
 *   is dropped rather than reported in the present tense.
 *
 * ON CLOCK ARITHMETIC. Times of day are angles, not numbers. 23:40 and 00:20
 * are forty minutes apart; subtract them as numbers and you get twenty-three
 * hours and twenty minutes, which would hide every habit that straddles
 * midnight and report the ones that do not as hopelessly scattered. The mean
 * and the spread here are both circular for that reason.
 */

/** One use of one capability, at one moment. */
export interface Observation {
  capability: string;
  /** Epoch milliseconds. Interpreted in the machine's local time. */
  at: number;
}

export interface Habit {
  capability: string;
  /** The local time the habit clusters around. */
  hour: number;
  minute: number;
  /** How tight that cluster is. Smaller is a stronger habit. */
  spreadMinutes: number;
  occurrences: number;
  /** Separate calendar days it happened on. */
  days: number;
  /**
   * True when it has only ever happened on a weekday *and* there was a
   * weekend in the observed span for it not to happen on. Without the second
   * half, every habit observed from Monday to Friday is "weekdays only".
   */
  weekdaysOnly: boolean;
  lastAt: number;
}

export interface HabitRules {
  minOccurrences: number;
  minDays: number;
  maxSpreadMinutes: number;
  /** A habit unseen for this long is no longer current. */
  staleDays: number;
  /** Observations older than this are not evidence of a present habit. */
  windowDays: number;
}

export const HABIT_RULES: HabitRules = {
  minOccurrences: 4,
  minDays: 3,
  // An hour and a half. Wider than this and "around four" stops being a time.
  maxSpreadMinutes: 90,
  staleDays: 21,
  windowDays: 60,
};

const DAY_MS = 86_400_000;
const MINUTES_PER_DAY = 1440;

/** Minutes since local midnight. */
function minuteOfDay(at: number): number {
  const date = new Date(at);
  return date.getHours() * 60 + date.getMinutes();
}

/** A local calendar day, as a key that cannot collide across months. */
function dayKey(at: number): string {
  const date = new Date(at);
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

function isWeekend(at: number): boolean {
  const day = new Date(at).getDay();
  return day === 0 || day === 6;
}

/**
 * The circular mean of a set of times of day, and how spread out they are.
 *
 * Each time becomes an angle on a 24-hour circle; the mean is the direction
 * of the summed unit vectors. The length of that sum, R, is how aligned they
 * are: 1 when every time is identical, 0 when they are spread evenly round
 * the clock. The standard deviation follows from R, and is reported in
 * minutes because that is what a person reads.
 */
function clockCluster(minutes: readonly number[]): { centre: number; spread: number } {
  let sumSin = 0;
  let sumCos = 0;

  for (const m of minutes) {
    const angle = (m / MINUTES_PER_DAY) * Math.PI * 2;
    sumSin += Math.sin(angle);
    sumCos += Math.cos(angle);
  }

  const meanSin = sumSin / minutes.length;
  const meanCos = sumCos / minutes.length;
  const r = Math.sqrt(meanSin * meanSin + meanCos * meanCos);

  // Spread evenly round the clock: there is no centre, so say so with a
  // spread no rule will accept rather than with a meaningless mean.
  if (r < 1e-9) return { centre: 0, spread: MINUTES_PER_DAY };

  let angle = Math.atan2(meanSin, meanCos);
  if (angle < 0) angle += Math.PI * 2;

  const centre = (angle / (Math.PI * 2)) * MINUTES_PER_DAY;
  const spread = (Math.sqrt(-2 * Math.log(Math.min(1, r))) / (Math.PI * 2)) * MINUTES_PER_DAY;

  return { centre, spread };
}

/**
 * The habits in a pile of observations, strongest cluster first.
 *
 * Pure: it is given the time rather than reading the clock, so a test can
 * place "now" wherever it needs to and the staleness rule is testable at all.
 */
export function findHabits(
  observations: readonly Observation[],
  now: number,
  rules: HabitRules = HABIT_RULES,
): Habit[] {
  const fresh = observations.filter((o) => now - o.at <= rules.windowDays * DAY_MS && o.at <= now);

  const byCapability = new Map<string, Observation[]>();
  for (const observation of fresh) {
    const bucket = byCapability.get(observation.capability);
    if (bucket) bucket.push(observation);
    else byCapability.set(observation.capability, [observation]);
  }

  const habits: Habit[] = [];

  for (const [capability, group] of byCapability) {
    if (group.length < rules.minOccurrences) continue;

    const days = new Set(group.map((o) => dayKey(o.at)));
    if (days.size < rules.minDays) continue;

    const lastAt = Math.max(...group.map((o) => o.at));
    if (now - lastAt > rules.staleDays * DAY_MS) continue;

    const { centre, spread } = clockCluster(group.map((o) => minuteOfDay(o.at)));
    if (spread > rules.maxSpreadMinutes) continue;

    const firstAt = Math.min(...group.map((o) => o.at));
    habits.push({
      capability,
      hour: Math.floor(centre / 60) % 24,
      minute: Math.round(centre % 60),
      spreadMinutes: Math.round(spread),
      occurrences: group.length,
      days: days.size,
      weekdaysOnly: group.every((o) => !isWeekend(o.at)) && spansAWeekend(firstAt, lastAt),
      lastAt,
    });
  }

  // Tightest cluster first: the habit Victor is surest of leads.
  return habits.sort((a, b) => a.spreadMinutes - b.spreadMinutes);
}

/**
 * Was there a weekend between these two moments?
 *
 * Seven days or more always contains one. Below that, the days are walked,
 * because Tuesday to Thursday does not and Friday to Monday does.
 */
function spansAWeekend(from: number, to: number): boolean {
  if (to - from >= 7 * DAY_MS) return true;

  for (let at = from; at <= to + DAY_MS; at += DAY_MS) {
    if (isWeekend(at)) return true;
  }
  return false;
}

/** A habit in a sentence, for the system prompt. Never invents precision. */
export function describeHabit(habit: Habit): string {
  const clock = `${String(habit.hour).padStart(2, '0')}:${String(habit.minute).padStart(2, '0')}`;
  // "Around" always, because the centre of a cluster is not an appointment.
  const when = habit.weekdaysOnly ? `around ${clock} on weekdays` : `around ${clock}`;
  return `${habit.capability}: ${when} (${habit.occurrences} times over ${habit.days} days)`;
}
