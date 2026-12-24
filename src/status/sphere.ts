import { CODE_COLOUR, type StatusCode } from './codes.js';

/**
 * How the sphere moves for each status code.
 *
 * The brief asks for a unique animation per status, not eight shades
 * of the same motion. Colour alone is not enough: it is the one
 * channel that fails entirely for a colour-blind person and partly
 * for everybody in bright light. So each code also has a rhythm, and
 * the rhythms are chosen to be distinguishable with the colour
 * removed.
 *
 * `pulse` is the period in milliseconds, or null for no pulse at all.
 * Stillness is a signal in its own right and is used deliberately:
 * orange and black do not move, because both mean Victor has stopped.
 */
export interface SphereStatusMotion {
  /** Milliseconds per pulse; null means hold steady. */
  pulse: number | null;
  /** How far the aura swells, 0..1. */
  depth: number;
  /** Aura brightness multiplier. */
  aura: number;
}

export const STATUS_MOTION: Readonly<Record<StatusCode, SphereStatusMotion>> = {
  // Fast and hard. The only code that should be able to pull your eye
  // across a room.
  red: { pulse: 700, depth: 0.55, aura: 1.15 },
  // Irregular enough to read as broken rather than busy: slow, deep,
  // and dimmer than working - something has stopped functioning.
  purple: { pulse: 1800, depth: 0.6, aura: 0.9 },
  // Completely still and bright. Victor is waiting for you and will
  // wait forever; motion would suggest he is getting on with it.
  orange: { pulse: null, depth: 0, aura: 1.05 },
  // Still and dim. A wall, not an emergency.
  black: { pulse: null, depth: 0, aura: 0.55 },
  // A slow breath. Something is developing, nothing has broken.
  yellow: { pulse: 2600, depth: 0.35, aura: 0.95 },
  // A gentle double-time breath, distinct from yellow's single one.
  green: { pulse: 1400, depth: 0.3, aura: 0.9 },
  // Barely there. Information should not compete with a problem.
  blue: { pulse: 3400, depth: 0.22, aura: 0.85 },
  // The resting state, and the same slow idle the sphere always had.
  white: { pulse: 9000, depth: 0.2, aura: 0.74 },
};

/**
 * Victor's own colour, worn whenever nothing has happened.
 *
 * White is the operational code, and the brief calls for a soft white
 * aura. Tried that way and changed on Vice's call: crimson is Victor's
 * colour, and a sphere that looks unusual ONLY when something has
 * actually happened is a stronger signal than one that looks unusual
 * all the time. White as a resting glow spends the signal on nothing.
 *
 * The other seven codes are unaffected - they still each paint their
 * own colour, which is where the meaning lives.
 */
const RESTING: [number, number, number] = [224, 36, 60];

/** The code's colour as RGB, for the aura. */
export function tintFor(code: StatusCode): [number, number, number] {
  if (code === 'white') return [...RESTING];
  const hex = CODE_COLOUR[code];
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
}

/**
 * Whether two codes are told apart by motion alone.
 *
 * Used by the tests rather than at runtime. The guarantee only means
 * anything if something checks it, and "each status has a unique
 * animation" is exactly the kind of claim that quietly stops being
 * true when a value is copied.
 */
export function motionSignature(code: StatusCode): string {
  const motion = STATUS_MOTION[code];
  return `${motion.pulse ?? 'still'}:${motion.depth}:${motion.aura}`;
}
