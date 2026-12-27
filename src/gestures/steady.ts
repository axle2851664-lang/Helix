import type { Handedness, Point3D } from './types.js';

/**
 * Hands that stay the same hand, and stop shaking.
 *
 * The tracker says where hands are in one picture at a time. It has no memory
 * worth relying on: with two in view it may list either first, and a hand held
 * perfectly still moves a few pixels every frame. Dragged from that, an object
 * trembled, and changed hands.
 *
 * Smoothing is the usual trade between shaking and lagging, made separately at
 * every moment: slow, where shaking is all there is to see, it is heavy, and
 * fast, where lag is, it all but goes away (the "one euro" filter).
 */
export interface RawHand {
  readonly handedness: Handedness;
  readonly confidence: number | null;
  readonly landmarks: readonly Point3D[];
  readonly world: readonly Point3D[] | null;
}

export interface SteadyHand extends RawHand {
  /** The same for as long as it is the same hand. */
  readonly id: number;
  /** In sight now. False while it has only just been lost. */
  readonly seen: boolean;
}

export interface Smoothing {
  /** Slowest it responds, in cycles a second. Lower is steadier. */
  readonly still: number;
  /** How quickly it gives way to movement, in palms a second. */
  readonly give: number;
}
export const SMOOTHING: Smoothing = { still: 1.2, give: 3 };

/** Slower than this, in palms a second, is a hand holding still. */
const TREMOR = 0.5;

/** A hand gone for less than this is blinking, not leaving. */
export const LOST_MS = 220;
/** Further than this in one frame, in palms, and it is a different hand. */
const TOO_FAR = 2.6;

const ease = (cycles: number, dt: number) => {
  const r = 2 * Math.PI * cycles * dt;
  return r / (r + 1);
};

interface Kept {
  id: number;
  handedness: Handedness;
  /** Which hand it has been called, counted, since one frame can be wrong. */
  votes: number;
  confidence: number | null;
  landmarks: Point3D[];
  world: Point3D[] | null;
  /** Per point, in palms a second, itself smoothed. */
  speed: Array<{ x: number; y: number }>;
  at: number;
  seen: boolean;
}

const centre = (points: readonly Point3D[], aspect: number) => {
  const palm = [0, 5, 9, 13, 17].map((index) => points[index] as Point3D);
  return { x: (palm.reduce((sum, p) => sum + p.x, 0) / 5) * aspect, y: palm.reduce((sum, p) => sum + p.y, 0) / 5 };
};
const size = (points: readonly Point3D[], aspect: number) => {
  const [wrist, middle, little, index] = [0, 9, 17, 5].map((at) => points[at] as Point3D) as [Point3D, Point3D, Point3D, Point3D];
  const away = (a: Point3D, b: Point3D) => Math.hypot((a.x - b.x) * aspect, a.y - b.y, ((a.z ?? 0) - (b.z ?? 0)) * aspect);
  return Math.max(0.01, (away(wrist, middle) + away(wrist, little) + away(wrist, index)) / 3);
};

export class SteadyHands {
  #kept: Kept[] = [];
  #next = 1;
  readonly #smoothing: Smoothing;

  constructor(smoothing: Smoothing = SMOOTHING) {
    this.#smoothing = smoothing;
  }

  reset(): void {
    this.#kept = [];
  }

  /** `at` in milliseconds. Hands come back in the order they first appeared. */
  push(hands: readonly RawHand[], at: number, aspect: number): SteadyHand[] {
    const free = [...hands];
    const taken = new Map<Kept, RawHand>();
    // Nearest first, over all of them, so that two hands passing close to one
    // another are not handed out in whatever order they were listed.
    const pairs = this.#kept.flatMap((kept) => {
      const was = centre(kept.landmarks, aspect);
      const across = size(kept.landmarks, aspect);
      return hands.map((hand) => {
        const now = centre(hand.landmarks, aspect);
        const other = hand.handedness !== 'unknown' && kept.handedness !== 'unknown' && hand.handedness !== kept.handedness;
        return { kept, hand, far: Math.hypot(now.x - was.x, now.y - was.y) / across + (other ? 0.7 : 0) };
      });
    }).sort((a, b) => a.far - b.far);
    for (const { kept, hand, far } of pairs) {
      if (far > TOO_FAR || taken.has(kept) || !free.includes(hand)) continue;
      taken.set(kept, hand);
      free.splice(free.indexOf(hand), 1);
    }

    for (const kept of this.#kept) {
      const hand = taken.get(kept);
      kept.seen = hand !== undefined;
      if (hand !== undefined) this.#follow(kept, hand, at, aspect);
    }
    this.#kept = this.#kept.filter((kept) => kept.seen || at - kept.at <= LOST_MS);
    for (const hand of free) {
      this.#kept.push({
        id: this.#next++, handedness: hand.handedness, votes: 1, confidence: hand.confidence,
        landmarks: hand.landmarks.map((p) => ({ ...p })), world: hand.world?.map((p) => ({ ...p })) ?? null,
        speed: hand.landmarks.map(() => ({ x: 0, y: 0 })), at, seen: true,
      });
    }
    return this.#kept.map(({ id, handedness, confidence, landmarks, world, seen }) => ({ id, handedness, confidence, landmarks, world, seen }));
  }

  #follow(kept: Kept, hand: RawHand, at: number, aspect: number): void {
    const dt = Math.min(0.2, Math.max(0.001, (at - kept.at) / 1000));
    const across = size(hand.landmarks, aspect);
    const { still, give } = this.#smoothing;
    const settle = ease(2.2, dt);
    // The whole hand's speed as well as each point's. Fingertips shake far
    // more than a palm does, and should not be believed on their own.
    const was = centre(kept.landmarks, aspect);
    const now = centre(hand.landmarks, aspect);
    const whole = Math.hypot(now.x - was.x, now.y - was.y) / across / dt;

    kept.landmarks = hand.landmarks.map((point, index) => {
      const from = kept.landmarks[index] as Point3D;
      const speed = kept.speed[index] as { x: number; y: number };
      speed.x += settle * (((point.x - from.x) * aspect) / across / dt - speed.x);
      speed.y += settle * ((point.y - from.y) / across / dt - speed.y);
      const moving = Math.min(Math.hypot(speed.x, speed.y), whole * 1.5 + 1.2);
      const follow = ease(still + give * Math.max(0, moving - TREMOR), dt);
      return { x: from.x + follow * (point.x - from.x), y: from.y + follow * (point.y - from.y), z: point.z === null ? null : (from.z ?? point.z) + follow * (point.z - (from.z ?? point.z)) };
    });
    // Shape is not position: the fingers of a hand held still can close in a
    // tenth of a second, so this is smoothed lightly and evenly.
    const shape = ease(7, dt);
    const world = kept.world;
    kept.world = hand.world === null || world === null ? hand.world?.map((p) => ({ ...p })) ?? null : hand.world.map((point, index) => {
      const from = world[index] as Point3D;
      return { x: from.x + shape * (point.x - from.x), y: from.y + shape * (point.y - from.y), z: (from.z ?? 0) + shape * ((point.z ?? 0) - (from.z ?? 0)) };
    });

    if (hand.handedness === kept.handedness) kept.votes = Math.min(8, kept.votes + 1);
    else if ((kept.votes -= 1) <= 0) {
      kept.handedness = hand.handedness;
      kept.votes = 1;
    }
    kept.confidence = hand.confidence;
    kept.at = at;
  }
}
