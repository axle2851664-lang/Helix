import { LANDMARK, distance, fingerExtended, handSpan, palmCentre, pinchDistance } from './recognize.js';
import { readFist, readOpenPalm, readPalmForward, readPoint } from './vocabulary.js';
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

/** The pinch gap at which a grab engages, from recognize.ts. */
export const ENGAGE = 0.32;

export function describeHand(hand: TrackedHand): HandReport {
  const span = handSpan(hand.landmarks);
  const gap = pinchDistance(hand.landmarks) ?? 0;
  const palm = palmCentre(hand.landmarks);
  const tip = hand.landmarks[LANDMARK.INDEX_TIP];
  const reach = palm && tip && span > 0 ? distance(tip, palm) / span : 0;
  const indexExtended = fingerExtended(hand.landmarks, LANDMARK.INDEX_TIP, LANDMARK.INDEX_PIP);

  const readings: Reading[] = [
    check({ label: 'Hand span', value: span, threshold: 0.08, direction: 'above' }),
    check({ label: 'Pinch gap', value: gap, threshold: ENGAGE, direction: 'below' }),
    // Reported but no longer gating anything. Kept visible because it is the
    // number that was wrong, and seeing where a real hand sits on it is the
    // only way to know how wrong.
    { label: 'Index reach', value: reach },
    { label: 'Index not folded', value: indexExtended ? 1 : 0, threshold: 1, direction: 'above' },
  ];

  const present: string[] = [];
  if (gap < ENGAGE && indexExtended) present.push('pinch');
  if (readOpenPalm(hand).present) present.push('open palm');
  if (readFist(hand).present) present.push('fist');
  if (readPoint(hand).present) present.push('point');
  if (readPalmForward(hand).present) present.push('palm to camera');

  return { handedness: hand.handedness, readings, present };
}
