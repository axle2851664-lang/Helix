import { LANDMARK, buildHand, isPinching, midpoint, recognize } from './recognize.js';
import { SteadyHands, type RawHand } from './steady.js';
import type { GestureFrame, Point2D, TrackedHand } from './types.js';

/**
 * From what the tracker saw in each picture to what the hands are doing.
 *
 * What is kept from one frame to the next is kept here: which hand is which,
 * which of them is pinching, and which one everything else should follow.
 */

/** So plainly closed, or open, that there is no waiting for a second frame. */
const PLAINLY_SHUT = 0.3;
const PLAINLY_OPEN = 0.85;
/** Fingers go on closing for about this long after they count as closed. */
const CLOSING_MS = 130;
/** The gap has grown by this much over how it was held: they are parting. */
const PARTING = 0.1;
/** If they have not let go by now they were not going to. */
const PARTING_MS = 260;
/**
 * A palm that goes less than this while the fingers part has not gone
 * anywhere, in palms. The tracker moves it that much for a hand that is only
 * changing shape.
 */
const STAYED = 0.3;
/** How soon the palm's size and slant are believed, in seconds. */
const WAVER_S = 0.35;

interface Pinch {
  on: boolean;
  /** The other way for how many frames. One is not enough to go by. */
  against: number;
  since: number;
  /** How far apart they are being held. */
  gap: number;
  partingSince: number | null;
  /** What is held, from the palm, in palms: while the fingers are moving. */
  onPalm: Point2D | null;
  /** And from the fingertips, while they are not. */
  onTips: Point2D | null;
  /** Where it was when they last were not. */
  firm: Point2D | null;
  /** The palm's size and which way up, slowly: opening a hand makes both waver. */
  size: number;
  up: Point2D;
  at: number;
}

const fresh = (on: boolean, at: number, gap: number): Pinch => ({ on, against: 0, since: at, gap, partingSince: null, onPalm: null, onTips: null, firm: null, size: 0, up: { x: 0, y: 0 }, at });

/** `from`, until `to` is further away than `within`, and then after it. */
const stay = (from: Point2D, to: Point2D, within: number): Point2D => {
  const [dx, dy] = [to.x - from.x, to.y - from.y];
  const share = Math.max(0, 1 - within / Math.max(1e-6, Math.hypot(dx, dy)));
  return { x: from.x + dx * share, y: from.y + dy * share };
};

/** The palm as something to hang things from: where, which way up, how big. */
function frameOf(hand: TrackedHand, aspect: number): { x: number; y: number; cos: number; sin: number; size: number } | null {
  const wrist = hand.landmarks[LANDMARK.WRIST];
  const middle = hand.landmarks[LANDMARK.MIDDLE_MCP];
  if (wrist === undefined || middle === undefined || hand.shape === null) return null;
  const dx = (middle.x - wrist.x) * aspect;
  const dy = middle.y - wrist.y;
  const long = Math.max(1e-6, Math.hypot(dx, dy));
  return { x: hand.palm.x * aspect, y: hand.palm.y, cos: dx / long, sin: dy / long, size: hand.shape.size };
}

export class HandReader {
  readonly #steady = new SteadyHands();
  #pinches = new Map<number, Pinch>();
  #leading: number | null = null;

  reset(): void {
    this.#steady.reset();
    this.#pinches.clear();
    this.#leading = null;
  }

  read(raw: readonly RawHand[], at: number, aspect: number): GestureFrame {
    const hands = this.#steady.push(raw, at, aspect).flatMap((hand) => {
      const built = buildHand(hand.landmarks, hand.handedness, hand.confidence, { world: hand.world, aspect, id: hand.id, seen: hand.seen });
      if (built === null) return [];
      built.pinching = this.#pinch(built, at);
      return [built];
    });
    const here = new Set(hands.map((hand) => hand.id));
    for (const id of [...this.#pinches.keys()]) if (!here.has(id)) this.#pinches.delete(id);

    const first = this.#lead(hands);
    const ordered = first === undefined ? hands : [first, ...hands.filter((hand) => hand !== first)];
    const anchor = first === undefined ? null : this.#anchor(first, aspect, at);
    return recognize(ordered, { timestamp: at, ...(anchor == null ? {} : { anchor }) });
  }

  /**
   * The hand everything follows. A hand that is holding something goes on
   * being it, whatever the other one does; otherwise it is whichever starts.
   */
  #lead(hands: readonly TrackedHand[]): TrackedHand | undefined {
    const before = hands.find((hand) => hand.id === this.#leading);
    const holding = hands.filter((hand) => hand.pinching === true).sort((a, b) => (this.#pinches.get(a.id)?.since ?? 0) - (this.#pinches.get(b.id)?.since ?? 0));
    const first = before?.pinching === true ? before : (holding[0] ?? before ?? hands[0]);
    this.#leading = first?.id ?? null;
    return first;
  }

  #pinch(hand: TrackedHand, at: number): boolean {
    const pinch = this.#pinches.get(hand.id) ?? fresh(false, at, 1);
    this.#pinches.set(hand.id, pinch);
    // Blinked. Whatever it was holding, it still is.
    if (!hand.seen || hand.shape === null) return pinch.on;

    const { gap } = hand.shape;
    const now = isPinching(hand.shape, pinch.on);
    pinch.against = now === pinch.on ? 0 : pinch.against + 1;
    const plainly = now ? gap < PLAINLY_SHUT : gap > PLAINLY_OPEN;
    if (pinch.against >= 2 || (pinch.against === 1 && plainly)) {
      Object.assign(pinch, fresh(now, at, gap));
    }
    return pinch.on;
  }

  /**
   * Where a pinch is while it lasts, for whatever it is holding.
   *
   * It goes with the fingertips, which is what people watch. But fingertips go
   * on moving after they have met, and begin to before they have parted, and
   * what was held went with that too: it shifted as it was picked up and was
   * nudged as it was put down. So for just those moments it goes with the palm.
   */
  #anchor(hand: TrackedHand, aspect: number, at: number): Point2D | null {
    const pinch = this.#pinches.get(hand.id);
    const thumb = hand.landmarks[LANDMARK.THUMB_TIP];
    const index = hand.landmarks[LANDMARK.INDEX_TIP];
    const palm = frameOf(hand, aspect);
    if (pinch?.on !== true || thumb === undefined || index === undefined || palm === null) return null;

    const dt = Math.max(0.001, (at - pinch.at) / 1000);
    const slowly = pinch.size === 0 ? 1 : dt / (dt + WAVER_S);
    pinch.at = at;
    pinch.size += (palm.size - pinch.size) * slowly;
    pinch.up = { x: pinch.up.x + (palm.cos - pinch.up.x) * slowly, y: pinch.up.y + (palm.sin - pinch.up.y) * slowly };
    const long = Math.max(1e-6, Math.hypot(pinch.up.x, pinch.up.y));
    const [cos, sin] = [pinch.up.x / long, pinch.up.y / long];
    const middle = midpoint(thumb, index);
    const tips = { x: middle.x * aspect, y: middle.y };
    const fromPalm = (at: Point2D): Point2D => {
      const [dx, dy] = [(at.x - palm.x) / pinch.size, (at.y - palm.y) / pinch.size];
      return { x: dx * cos + dy * sin, y: -dx * sin + dy * cos };
    };
    pinch.onPalm ??= fromPalm(tips);
    const palmSays = { x: palm.x + (pinch.onPalm.x * cos - pinch.onPalm.y * sin) * pinch.size, y: palm.y + (pinch.onPalm.x * sin + pinch.onPalm.y * cos) * pinch.size };

    const gap = hand.shape?.gap ?? pinch.gap;
    const closing = at - pinch.since < CLOSING_MS;
    if (closing) pinch.gap = Math.min(pinch.gap, gap);
    const parted = !closing && gap > pinch.gap + PARTING;
    pinch.partingSince = parted ? (pinch.partingSince ?? at) : null;
    if (pinch.partingSince !== null && at - pinch.partingSince > PARTING_MS) {
      // Holding on more loosely, then.
      pinch.gap = gap;
      pinch.partingSince = null;
    }
    if (closing || pinch.partingSince !== null) {
      pinch.onTips = null;
      const kept = stay((pinch.firm ??= palmSays), palmSays, STAYED * pinch.size);
      return { x: kept.x / aspect, y: kept.y };
    }
    // Firmly held. It picks up from wherever the palm had it.
    pinch.gap += (Math.min(gap, pinch.gap + PARTING) - pinch.gap) * 0.15;
    if (pinch.onTips === null) {
      const kept = stay(pinch.firm ?? palmSays, palmSays, STAYED * pinch.size);
      pinch.onTips = { x: kept.x - tips.x, y: kept.y - tips.y };
    }
    const now = { x: tips.x + pinch.onTips.x, y: tips.y + pinch.onTips.y };
    pinch.onPalm = fromPalm(now);
    pinch.firm = now;
    return { x: now.x / aspect, y: now.y };
  }
}
