import { describe, expect, it } from 'vitest';

import { HABIT_RULES, describeHabit, findHabits, type Observation } from './habits.js';

/** Local time, so these are the same test in every time zone. */
const at = (day: number, hour: number, minute = 0): number =>
  new Date(2026, 10, day, hour, minute).getTime();

const NOW = new Date(2026, 10, 30, 12, 0).getTime();

const uses = (capability: string, times: Array<[number, number, number?]>): Observation[] =>
  times.map(([day, hour, minute]) => ({ capability, at: at(day, hour, minute ?? 0) }));

describe('finding a habit', () => {
  it('finds one from four mornings at roughly the same time', () => {
    const habits = findHabits(
      uses('weather', [
        [23, 8, 5],
        [24, 8, 20],
        [25, 7, 55],
        [26, 8, 10],
      ]),
      NOW,
    );

    expect(habits).toHaveLength(1);
    expect(habits[0]!.capability).toBe('weather');
    expect(habits[0]!.hour).toBe(8);
    expect(habits[0]!.occurrences).toBe(4);
    expect(habits[0]!.days).toBe(4);
  });

  /**
   * The rule the occurrence count alone misses, and the one that matters
   * most: six uses in one afternoon is an afternoon. Without this it is the
   * strongest signal in the data.
   */
  it('refuses to call one busy afternoon a habit', () => {
    const habits = findHabits(
      uses('notepad', [
        [24, 14, 0],
        [24, 14, 12],
        [24, 14, 25],
        [24, 14, 31],
        [24, 14, 44],
        [24, 14, 58],
      ]),
      NOW,
    );

    expect(habits).toHaveLength(0);
  });

  it('refuses two occurrences however well they line up', () => {
    const habits = findHabits(
      uses('weather', [
        [24, 8, 0],
        [25, 8, 0],
      ]),
      NOW,
    );

    expect(habits).toHaveLength(0);
  });

  /**
   * Something done daily at scattered hours is a thing this person does, not
   * a thing they do at a time - and only the second is worth Victor acting
   * on without being asked.
   */
  it('refuses a capability used daily but at no particular hour', () => {
    const habits = findHabits(
      uses('notepad', [
        [22, 7, 0],
        [23, 13, 0],
        [24, 19, 0],
        [25, 1, 0],
        [26, 11, 0],
      ]),
      NOW,
    );

    expect(habits).toHaveLength(0);
  });

  it('drops a habit that stopped weeks ago', () => {
    const stale = findHabits(
      [
        { capability: 'weather', at: new Date(2026, 9, 1, 8, 0).getTime() },
        { capability: 'weather', at: new Date(2026, 9, 2, 8, 5).getTime() },
        { capability: 'weather', at: new Date(2026, 9, 3, 7, 58).getTime() },
        { capability: 'weather', at: new Date(2026, 9, 4, 8, 2).getTime() },
      ],
      NOW,
    );

    expect(stale).toHaveLength(0);
  });

  it('ignores observations from before the window entirely', () => {
    const observations: Observation[] = [
      // Last year, at a very consistent hour.
      ...[1, 2, 3, 4, 5].map((d) => ({
        capability: 'weather',
        at: new Date(2025, 10, d, 8, 0).getTime(),
      })),
    ];

    expect(findHabits(observations, NOW)).toHaveLength(0);
  });

  it('never reports an observation from the future', () => {
    const habits = findHabits(
      uses('weather', [
        [23, 8],
        [24, 8],
        [25, 8],
        [26, 8],
      ]),
      // "Now" is before any of them happened.
      new Date(2026, 10, 1, 0, 0).getTime(),
    );

    expect(habits).toHaveLength(0);
  });
});

describe('times of day are angles', () => {
  /**
   * 23:40 and 00:20 are forty minutes apart. Subtract them as numbers and
   * they are twenty-three hours and twenty minutes apart, which hides every
   * habit that straddles midnight.
   */
  it('finds a habit that straddles midnight', () => {
    const habits = findHabits(
      [
        { capability: 'timer', at: at(23, 23, 50) },
        { capability: 'timer', at: at(25, 0, 10) },
        { capability: 'timer', at: at(26, 23, 40) },
        { capability: 'timer', at: at(28, 0, 20) },
      ],
      NOW,
    );

    expect(habits).toHaveLength(1);
    // The centre is midnight, reported as hour 0 or hour 23 with high
    // minutes - either is the same instant, so check the distance instead.
    const centre = habits[0]!.hour * 60 + habits[0]!.minute;
    const fromMidnight = Math.min(centre, 1440 - centre);
    expect(fromMidnight).toBeLessThan(20);
    expect(habits[0]!.spreadMinutes).toBeLessThan(HABIT_RULES.maxSpreadMinutes);
  });

  it('reports times spread evenly round the clock as no cluster at all', () => {
    const habits = findHabits(
      [
        { capability: 'notepad', at: at(22, 0) },
        { capability: 'notepad', at: at(23, 6) },
        { capability: 'notepad', at: at(24, 12) },
        { capability: 'notepad', at: at(25, 18) },
      ],
      NOW,
    );

    expect(habits).toHaveLength(0);
  });
});

describe('weekdays only', () => {
  /**
   * Observed Monday to Friday, every habit is "weekdays only" - there was no
   * weekend for it not to happen on. The claim needs the chance to be false.
   */
  it('does not claim weekdays only without a weekend in the span', () => {
    // 2026-11-23 is a Monday; 23-26 is Mon-Thu.
    const habits = findHabits(
      uses('weather', [
        [23, 8],
        [24, 8],
        [25, 8],
        [26, 8],
      ]),
      NOW,
    );

    expect(habits[0]!.weekdaysOnly).toBe(false);
  });

  it('claims it once a weekend has gone by without the habit', () => {
    // Mon 23, Tue 24, then Mon 30 and Tue 1 Dec: the 28th and 29th are a
    // weekend inside the span and nothing happened on them.
    const habits = findHabits(
      [
        { capability: 'weather', at: at(23, 8) },
        { capability: 'weather', at: at(24, 8, 10) },
        { capability: 'weather', at: at(25, 7, 55) },
        { capability: 'weather', at: new Date(2026, 11, 1, 8, 5).getTime() },
      ],
      new Date(2026, 11, 2, 12, 0).getTime(),
    );

    expect(habits).toHaveLength(1);
    expect(habits[0]!.weekdaysOnly).toBe(true);
  });

  it('does not claim it when the habit happens at weekends too', () => {
    const habits = findHabits(
      [
        { capability: 'weather', at: at(23, 8) },
        { capability: 'weather', at: at(25, 8) },
        { capability: 'weather', at: at(28, 8) },
        { capability: 'weather', at: at(29, 8) },
      ],
      NOW,
    );

    expect(habits[0]!.weekdaysOnly).toBe(false);
  });
});

describe('describing a habit', () => {
  it('always says "around", because a cluster centre is not an appointment', () => {
    const habits = findHabits(
      uses('weather', [
        [23, 8, 5],
        [24, 8, 20],
        [25, 7, 55],
        [26, 8, 10],
      ]),
      NOW,
    );

    const sentence = describeHabit(habits[0]!);
    expect(sentence).toContain('around 08:');
    expect(sentence).toContain('4 times over 4 days');
  });
});
