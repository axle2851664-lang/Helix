import { STRAIGHT } from './measure.js';
import { PINCH_ENGAGE } from './recognize.js';
import { MIN_SIZE } from './stability.js';
import { readFist, readOpenPalm, readPalmForward, readPinch, readPoint, readTwoFinger } from './vocabulary.js';
import type { TrackedHand } from './types.js';

/**
 * The raw numbers a hand produces, for a person to read off the screen.
 *
 * This exists because of a bug I could not have found here. Pinching did
 * nothing in the real application while every test passed, because the
 * synthetic hand in `hands.ts` drew a pinch with the index fully extended -
 * which nobody does - and the guard written against that model rejected
 * every real pinch. The fixtures agreed with the code because both were
 * wrong in the same way.
 *
 * No amount of further synthetic testing fixes that. The only thing that
 * does is seeing what a real hand actually reports, so this puts the
 * measurements on screen next to the thresholds they are compared against.
 * When a gesture does not fire, the number that is in the wrong place is
 * visible rather than guessed at.
 *
 * Pure: a hand in, labelled numbers out.
 */

export interface Reading {
  label: string;
  /** The measured value. */
  value: number;
  /** What it has to beat, and in which direction, when there is one. */
  threshold?: number;
  direction?: 'below' | 'above';
  /** Whether the measurement currently satisfies its threshold. */
  pass?: boolean;
}

export interface HandReport {
  handedness: string;
  readings: Reading[];
  /** Which named shapes read as present on this frame. */
  present: string[];
}

function check(reading: Reading): Reading {
  if (reading.threshold === undefined) return reading;
  const pass =
    reading.direction === 'below'
      ? reading.value < reading.threshold
      : reading.value >= reading.threshold;
  return { ...reading, pass };
}

export function describeHand(hand: TrackedHand): HandReport {
  const { shape } = hand;
  if (shape === null) return { handedness: hand.handedness, readings: [], present: [] };
  const straight = (label: string, value: number): Reading => check({ label, value, threshold: STRAIGHT, direction: 'above' });

  const readings: Reading[] = [
    check({ label: 'Hand size', value: shape.size, threshold: MIN_SIZE, direction: 'above' }),
    check({ label: 'Pinch gap', value: shape.gap, threshold: PINCH_ENGAGE, direction: 'below' }),
    straight('Index straight', shape.reach[0]),
    straight('Middle straight', shape.reach[1]),
    straight('Ring straight', shape.reach[2]),
    straight('Little straight', shape.reach[3]),
    { label: 'Facing', value: shape.facing },
  ];

  const present: string[] = [];
  if (readPinch(hand).present) present.push('pinch');
  if (readOpenPalm(hand).present) present.push('open palm');
  if (readFist(hand).present) present.push('fist');
  if (readPoint(hand).present) present.push('point');
  if (readTwoFinger(hand).present) present.push('two fingers');
  if (readPalmForward(hand).present) present.push('palm to camera');

  return { handedness: hand.handedness, readings, present };
}
