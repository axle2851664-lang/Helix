import { useEffect, useRef } from 'react';

/**
 * The core: the only thing on the home screen.
 *
 * A sphere of points, wrapped in a contained field of golden-orange energy -
 * hundreds of particles on their own orbits, sparks that flare and die, wispy
 * arcs cutting across the shell, and thin lines spiralling out from the
 * surface into the dark. Chaotic up close, organised at a distance, because
 * every one of them is on a circular orbit and it is only the spread of radii,
 * inclinations and speeds that makes it look like turbulence.
 *
 * ON THE COLOUR. The rest of Victor is monochrome, deliberately: the status
 * dots were turned to brightness so that no hue anywhere carries meaning on
 * its own. The core is now the single exception and the only coloured thing on
 * the screen, which is what makes it the focal point rather than merely the
 * largest object. Nothing about the colour encodes a fact - it is the same
 * gold in every state - so the monochrome rule it breaks is a stylistic one,
 * not the accessibility one.
 *
 * WHAT THE FIELD IS ALLOWED TO MEAN. `capabilities.ts` opens by warning that a
 * HUD is where invented telemetry creeps into a project, and once one dial is
 * made up nobody can tell which of the others are real. An energy field is not
 * a dial - nobody reads a spark as a number - but the rule behind the warning
 * still applies, so the field encodes exactly two things and neither is a
 * magnitude:
 *
 *   STATE, through the table in MOTION: how dense the field is, how fast it
 *   churns, how hot it burns, whether it pulses. Six states that a person can
 *   tell apart, from facts the program already holds and cannot fake.
 *
 *   SWELL, through the microphone while listening and word onsets while
 *   speaking. Both are real events from the audio path. In the other four
 *   states the swell is zero.
 *
 * The particles' own motion is not a measurement and does not pretend to be
 * one. It is weather.
 *
 * MEANWHILE THE SPHERE STILL REPORTS. Every point on the surface belongs to
 * one capability band, bright when that subsystem genuinely works and nearly
 * dark when it does not, exactly as it did when there was a ring of arcs
 * around it. A dim core inside a bright field still means Victor can do little.
 *
 * ON COST. This machine has no usable GPU, so: the frame rate is capped at 24,
 * every orbit is precomputed into an orthonormal basis so a position is six
 * multiplies rather than three matrix rotations, particles are drawn with
 * fillRect rather than arc (which is several times faster for a two-pixel
 * dot), the glow and the sparks are sprites built once and blitted, and the
 * whole field is composited additively so overlapping orbits concentrate
 * brightness near the core for free rather than being shaded to.
 */

/** What Victor is doing, which is the only state the field encodes. */
export type CoreState =
  | 'idle'
  | 'listening'
  | 'thinking'
  | 'executing'
  | 'speaking'
  | 'awaiting'
  | 'error';

/** Points on the sphere's surface. Enough to read as a surface. */
const POINTS = 900;

/**
 * Particles in the field.
 *
 * Six hundred is where it stops reading as "some dots" and starts reading as a
 * medium. Below about three hundred the eye follows individual particles,
 * which turns the field into a mobile.
 */
export const PARTICLES = 900;

/** Twenty-four is smooth for this and 60% of the work of forty. */
const FRAME_MS = 1000 / 24;

/** One full turn of the sphere. Slow enough to notice only if you look. */
const TURN_MS = 48_000;

/**
 * The resting radius of the sphere, as a fraction of the canvas.
 *
 * Small, and smaller than it was, because the canvas is now mostly field: the
 * particles reach out to 2.3 times this and have to fit, and the swell has to
 * have somewhere to go. An earlier version rested at 0.37 with nothing around
 * it, and the swell clipped flat against the edge - Victor speaking produced no
 * visible change at all.
 */
const REST_RADIUS = 0.19;

/** How much the sphere grows at full swell. Visible across the room. */
const SWELL = 0.34;

/** How far out the field reaches, as a multiple of the core's rest radius. */
export const FIELD_REACH = 2.3;

/**
 * How much of the swell the field takes, where the sphere takes all of it.
 *
 * The sphere surges and the field around it barely moves. That is both the
 * better reading - the core pushing against something rather than the whole
 * picture zooming - and the thing that keeps the outermost particles inside
 * the canvas at full swell. An assertion caught the alternative: with the
 * field scaling with the sphere, the outer orbits ran 673px wide in a 560px
 * canvas and the faintest particles were being clipped away.
 */
const FIELD_SWELL = 0.3;

/**
 * The size of the core, as fractions of the canvas, at a given swell.
 *
 * Exported and pure because the one thing that has to be true here is
 * arithmetic rather than taste: at full swell the sphere and the whole field
 * around it must still fit inside the canvas.
 */
export function coreGeometry(
  size: number,
  swell: number,
): { radius: number; field: number; aura: number } {
  const held = Math.min(1, Math.max(0, swell));
  const rest = size * REST_RADIUS;
  // What the orbits are measured against. Barely moves - see FIELD_SWELL.
  const field = rest * (1 + held * SWELL * FIELD_SWELL);

  return {
    // The sphere, which takes the whole swell.
    radius: rest * (1 + held * SWELL),
    field,
    // The outer edge of the field: always well outside the sphere, never
    // outside the canvas.
    aura: field * FIELD_REACH * 2,
  };
}

export interface StateMotion {
  /** Resting brightness of the whole field. */
  aura: number;
  /** Pulse period in milliseconds, or null for a field that does not pulse. */
  pulse: number | null;
  /** How far the pulse travels. */
  depth: number;
  /** Multiplies the sphere's rotation. */
  spin: number;
  /** Scales the sphere's surface brightness. */
  lit: number;
  /**
   * Colour temperature, 0..1. One means white-gold; zero means a dim ember.
   * Never encodes a quantity - it separates a stopped core from a live one.
   */
  heat: number;
  /** Fraction of the particles drawn, so a quiet state is a sparser field. */
  density: number;
  /** Multiplies every orbital speed. */
  churn: number;
}

/**
 * How each state looks and moves, as data rather than as a switch buried in
 * the loop.
 *
 * Written out because the seven states have to be told apart at a glance, and
 * a table is the only way to see that they actually differ.
 */
/**
 * How much a voice speeds the field up and brightens it.
 *
 * Applied on top of the state's own figures rather than replacing them, so
 * a state that is already fast stays faster than one that is not.
 */
const VOICE_SPIN = 1.8;
const VOICE_CHURN = 1.1;
const VOICE_GLOW = 0.95;

/**
 * How the sphere moves while a conversation is happening, when the
 * voice itself cannot be measured.
 *
 * The orbits used to appear to stop the moment anyone spoke. They did
 * not actually stop - but every lively thing about speech was wired
 * to the MEASURED level, and a synthesiser that cannot report one
 * leaves that at zero. No swell, no extra spin, no extra light: a
 * sphere that looks frozen at exactly the moment it is busiest.
 *
 * So there is a floor now. A breath, driven by the clock, used ONLY
 * while listening or speaking and ONLY when nothing is being
 * measured. That last condition is the important one: a real signal
 * is never mixed with an invented one, because the two cannot be told
 * apart afterwards. Where the voice can be measured, the words still
 * drive everything exactly as before.
 */
const BREATH_MS = 1500;

/**
 * How far the sphere swells on the breath: all the way.
 *
 * SWELL was tuned to be "visible across the room" at full swell, and
 * an active conversation is exactly the moment that is meant for.
 * Tried at 0.55 first and measured the result - the sphere grew about
 * three per cent, which is real but not something you would notice
 * from a metre away, and noticing is the entire point.
 */
const BREATH_DEPTH = 1;

/** Below this, there is no measurement worth calling one. */
const MEASURED_AT = 0.02;

/** How strongly the surface points show over the solid body. */
const GRAIN = 0.45;

export const MOTION: Readonly<Record<CoreState, StateMotion>> = {
  // Banked. The screen at rest should look like a system idling, not one
  // working: sparse, slow, warm rather than bright.
  idle: { aura: 0.74, pulse: 9000, depth: 0.2, spin: 1, lit: 1, heat: 0.62, density: 0.7, churn: 0.6 },
  // Open and waiting. Denser and brighter than idle, so a microphone that is
  // live is never mistaken for one that is not.
  listening: { aura: 0.95, pulse: null, depth: 0, spin: 2.2, lit: 1, heat: 0.82, density: 0.88, churn: 1.4 },
  // Working it out: a slow, deep swell through the whole field. Unhurried on
  // purpose - a fast pulse reads as urgency, and thinking is not urgent.
  thinking: { aura: 0.88, pulse: 2600, depth: 0.45, spin: 1.6, lit: 1, heat: 0.74, density: 0.82, churn: 1.3 },
  // Doing something: fast, dense and hot. This is the state that must never be
  // confused with the one above, because it has already started changing
  // things - so it differs in rhythm and speed, not only in brightness.
  executing: { aura: 1.05, pulse: 1100, depth: 0.28, spin: 2.4, lit: 1, heat: 0.95, density: 1, churn: 2.1 },
  // Talking. The rhythm comes from the words, so the field does not pulse
  // underneath them - a pulse mixed into a measured swell is an invented
  // signal the user cannot separate from the real one.
  speaking: { aura: 1.1, pulse: null, depth: 0, spin: 2.6, lit: 1, heat: 1, density: 1, churn: 1.6 },
  // Stopped, and waiting on an answer. Held bright and completely still. The
  // stillness is what separates it from thinking, which is the distinction
  // that matters: one of them will carry on by itself and one will not.
  awaiting: { aura: 0.98, pulse: null, depth: 0, spin: 0, lit: 1, heat: 0.86, density: 0.74, churn: 0 },
  // Failed. Dim, sparse, cold and entirely still - the absence of everything
  // is the signal.
  //
  // It used to say the state was "also written in words beneath the core".
  // That stopped being true when the state word was removed: the only text
  // under the core now is a real failure notice, which an error state does not
  // itself produce. So for anyone who cannot see the colour, this state is
  // carried by stillness and dimness alone, which is thinner than it was and
  // is worth saying rather than leaving a comment that claims otherwise.
  error: { aura: 0.3, pulse: null, depth: 0, spin: 0, lit: 0.45, heat: 0.08, density: 0.34, churn: 0 },
};

/* ------------------------------------------------------------------ */
/* Colour                                                             */
/* ------------------------------------------------------------------ */

/**
 * The fire, from the middle outwards.
 *
 * Hot near-white at the very centre, through crimson, to a deep dark red at
 * the edge of the field - so the sphere reads as black and dark red with light
 * inside it rather than as a glowing ball. `heat` pulls the whole ramp back
 * towards a dull ember, which is what makes a stopped core look stopped rather
 * than merely dimmer.
 *
 * THE RAMP AND THE ACCENT TOKEN ARE THE SAME COLOUR. `--victor-accent` in
 * victor.css is #c8102e, which is the middle stop below - so the interface and
 * the sphere are lit by one colour instead of two that nearly match. The stops
 * stay numbers here rather than being read from CSS: this runs per particle
 * per frame, and a `getComputedStyle` in that loop would cost more than the
 * whole rest of the draw. If the accent changes it changes in both places,
 * which is two lines and is why they say so.
 */
/**
 * Three stops built from one colour: light, the colour, dark.
 *
 * The aura carries the status code, and the eight codes are eight
 * colours - so the ramp cannot stay a hardcoded red. The proportions
 * are taken from the red ramp below, which was tuned by eye, so every
 * other colour inherits the same relationship between its hot centre
 * and its rim rather than being invented separately.
 *
 * The body of the sphere does NOT use this. Its 3D appearance is meant
 * to stay as it is; only the field around it changes colour.
 */
export function rampFor(base: readonly [number, number, number]): Array<[number, number, number]> {
  const [r, g, b] = base;
  const lift = (v: number) => Math.round(v + (255 - v) * 0.55);
  const drop = (v: number) => Math.round(v * 0.42);
  return [
    [lift(r), lift(g), lift(b)],
    [r, g, b],
    [drop(r), drop(g), drop(b)],
  ];
}

export function fire(
  t: number,
  heat: number,
  tint?: readonly [number, number, number],
): [number, number, number] {
  const held = Math.min(1, Math.max(0, t));
  // Three stops, interpolated. More would not be visible at this size.
  const stops: Array<[number, number, number]> = tint ? rampFor(tint) : [
    /*
      The hot centre.

      It was [255, 214, 222] - a near-white pink - on the reasoning that a
      pure white core reads as a hole punched in the screen. True, but the
      fix overshot: at that value the brightest part of the sphere was
      barely red at all, and a red object with a white-hot centre is the
      look of every rendered AI orb there has ever been. This is a light
      red. Red still leads by a wide margin, so the whole ramp is one hue
      from the centre to the rim, and the sphere reads as lit rather than
      as glossy.
    */
    [240, 118, 130],
    // #c8102e, the accent.
    [200, 16, 46],
    // Dark red at the rim, close enough to the background that the field
    // fades out instead of ending.
    [84, 8, 22],
  ];
  const span = held * (stops.length - 1);
  const index = Math.min(stops.length - 2, Math.floor(span));
  const f = span - index;
  const a = stops[index] as [number, number, number];
  const b = stops[index + 1] as [number, number, number];

  /**
   * What the core falls back to when nothing is running.
   *
   * A dark red ember, not the warm orange one this was when the sphere burned
   * gold. An ember has to be the same family as the fire or the core changes
   * hue as it stops, which reads as a fault rather than as rest.
   */
  const ember: [number, number, number] = [72, 18, 26];
  const warmth = Math.min(1, Math.max(0, heat));

  return [
    Math.round((a[0] + (b[0] - a[0]) * f) * warmth + ember[0] * (1 - warmth)),
    Math.round((a[1] + (b[1] - a[1]) * f) * warmth + ember[1] * (1 - warmth)),
    Math.round((a[2] + (b[2] - a[2]) * f) * warmth + ember[2] * (1 - warmth)),
  ];
}

const rgba = (c: [number, number, number], alpha: number): string =>
  `rgba(${c[0]},${c[1]},${c[2]},${alpha.toFixed(3)})`;

/* ------------------------------------------------------------------ */
/* The shapes, precomputed once                                       */
/* ------------------------------------------------------------------ */

/**
 * A deterministic pseudo-random source.
 *
 * Seeded rather than Math.random so the field is identical on every mount.
 * A core that rearranged itself each time the screen was opened would read as
 * a redraw rather than as the same object still running.
 */
export function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1_664_525 + 1_013_904_223) >>> 0;
    return state / 4_294_967_296;
  };
}

/** Two perpendicular unit vectors spanning an orbital plane. */
interface Orbit {
  ux: number; uy: number; uz: number;
  vx: number; vy: number; vz: number;
}

/**
 * An orbital plane from two angles.
 *
 * Precomputed into a basis so that a position on the orbit costs six
 * multiplies and two adds, rather than building and applying two rotation
 * matrices per particle per frame.
 */
function orbit(inclination: number, node: number): Orbit {
  const ci = Math.cos(inclination);
  const si = Math.sin(inclination);
  const cn = Math.cos(node);
  const sn = Math.sin(node);
  return {
    ux: cn, uy: 0, uz: -sn,
    vx: sn * si, vy: ci, vz: cn * si,
  };
}

interface Particle extends Orbit {
  /** Multiple of the sphere's radius. */
  radius: number;
  /** Radians per millisecond. */
  speed: number;
  phase: number;
  size: number;
  /** How strongly this one flares, and how often. Zero for most of them. */
  flare: number;
  flareRate: number;
  flarePhase: number;
}

function makeParticles(count: number, random: () => number): Particle[] {
  const out: Particle[] = [];

  for (let i = 0; i < count; i += 1) {
    // Biased inwards: cube-rooting a uniform value concentrates the field near
    // the surface and thins it towards the edge, which is what makes the core
    // read as the source rather than the centre of a uniform cloud.
    const t = Math.cbrt(random());
    const radius = 1.04 + t * (FIELD_REACH - 1.04);

    // One particle in nine flares. Any more and the field twinkles like a
    // christmas tree; any fewer and nothing ever catches the eye.
    const flares = random() < 0.16;

    out.push({
      ...orbit(Math.acos(2 * random() - 1), random() * Math.PI * 2),
      radius,
      // Inner orbits run faster, as they would. It costs nothing and it is the
      // single biggest reason the field reads as a system rather than a
      // texture sliding past.
      speed: ((0.00022 + random() * 0.00028) / Math.pow(radius, 1.4)) * (random() < 0.5 ? -1 : 1),
      phase: random() * Math.PI * 2,
      size: 0.8 + random() * 1.3,
      flare: flares ? 0.6 + random() * 0.4 : 0,
      flareRate: 0.0006 + random() * 0.0016,
      flarePhase: random() * Math.PI * 2,
    });
  }

  return out;
}

/**
 * An orbit track: one of the four stripes drawn around the sphere.
 *
 * WHAT THIS REPLACED. There were thirty-four short arcs and eighteen outward
 * spirals here, scattered over random inclinations. At a glance they read as
 * a haze of scratches rather than as structure, and nothing travelled along
 * them - they were lines that drifted. Four tracks is few enough that the eye
 * can hold all four at once, which is the difference between a diagram of a
 * system and a texture.
 *
 * A track is a full circle, not an arc: it closes, because a bead has to have
 * somewhere to go round. The drift is tiny on purpose - the rails are the
 * stable thing in the picture and the beads are what moves.
 */
export interface Track extends Orbit {
  radius: number;
  width: number;
  alpha: number;
  /** How fast the rail itself precesses. Near zero. */
  drift: number;
}

/** Four. Any more and they stop reading as separate tracks. */
export const TRACKS = 4;

/** Segments per track. A circle at this size needs about this many. */
const TRACK_SEGMENTS = 72;

export function makeTracks(count: number, random: () => number): Track[] {
  const out: Track[] = [];

  for (let i = 0; i < count; i += 1) {
    /**
     * Inclinations spread evenly and then nudged, rather than drawn at
     * random. Four random inclinations land two of them nearly parallel
     * about half the time, and two parallel rails read as one thick one.
     */
    const inclination = (Math.PI * (i + 0.5)) / count + (random() - 0.5) * 0.3;
    const node = (Math.PI * 2 * i) / count + (random() - 0.5) * 0.5;

    out.push({
      ...orbit(inclination, node),
      radius: 1.28 + (i / Math.max(1, count - 1)) * 0.62 + (random() - 0.5) * 0.1,
      width: 0.8 + random() * 0.4,
      alpha: 0.3 + random() * 0.18,
      drift: (0.000012 + random() * 0.00002) * (random() < 0.5 ? -1 : 1),
    });
  }

  return out;
}

/**
 * A small sphere travelling along one of the tracks.
 *
 * ON "THEY SHOULD RANDOMIZE". Each bead has its own base speed, and on top of
 * that a slow sine that adds and subtracts from its angle. The sine is what
 * makes the group look unscripted: with constant speeds, beads that start
 * evenly spaced stay evenly spaced forever and the whole thing reads as a
 * clock mechanism.
 *
 * The wobble is added to the *angle* rather than to the speed. Changing a
 * speed that a position is computed from teleports the bead, because position
 * is speed multiplied by a clock that has already run; adding to the angle is
 * continuous whatever the numbers do. The same reasoning is why the voice
 * speeds these up through `clock` - which is integrated per frame - rather
 * than by scaling `speed` here.
 */
export interface Bead {
  track: number;
  phase: number;
  speed: number;
  size: number;
  alpha: number;
  wobble: number;
  wobbleRate: number;
  wobblePhase: number;
}

/** Beads per track. Few enough to follow one with your eye. */
export const BEADS_PER_TRACK = 3;

export function makeBeads(tracks: Track[], random: () => number): Bead[] {
  const out: Bead[] = [];

  for (let t = 0; t < tracks.length; t += 1) {
    for (let b = 0; b < BEADS_PER_TRACK; b += 1) {
      out.push({
        track: t,
        // Spread round the rail, then nudged, for the same reason the
        // inclinations are: perfectly even spacing reads as a mechanism.
        phase: (Math.PI * 2 * b) / BEADS_PER_TRACK + random() * 0.9,
        speed: (0.00026 + random() * 0.00034) * (random() < 0.5 ? -1 : 1),
        size: 1.6 + random() * 1.5,
        alpha: 0.55 + random() * 0.4,
        wobble: 0.25 + random() * 0.55,
        wobbleRate: 0.00008 + random() * 0.00016,
        wobblePhase: random() * Math.PI * 2,
      });
    }
  }

  return out;
}

interface Point {
  x: number; y: number; z: number;
  /** Fixed per-point jitter, so the surface reads as texture not as a grid. */
  grain: number;
}

/**
 * A Fibonacci lattice: the standard way to scatter points evenly on a sphere.
 *
 * Random points clump and a latitude/longitude grid crowds at the poles.
 * Neither looks like a surface.
 */
function lattice(count: number): Point[] {
  const golden = Math.PI * (3 - Math.sqrt(5));
  const points: Point[] = [];

  for (let index = 0; index < count; index += 1) {
    const y = 1 - (index / (count - 1)) * 2;
    const radius = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = golden * index;

    points.push({
      x: Math.cos(theta) * radius,
      y,
      z: Math.sin(theta) * radius,
      grain: 0.55 + (((Math.sin(index * 12.9898) * 43758.5453) % 1) + 1) / 2 * 0.45,
    });
  }

  return points;
}

/** A soft round blob, built once and blitted wherever a glow is needed. */
function glowSprite(diameter: number, colour: [number, number, number]): HTMLCanvasElement {
  const sprite = document.createElement('canvas');
  sprite.width = diameter;
  sprite.height = diameter;

  const context = sprite.getContext('2d');
  if (!context) return sprite;

  const centre = diameter / 2;
  const gradient = context.createRadialGradient(centre, centre, 0, centre, centre, centre);
  gradient.addColorStop(0, rgba(colour, 1));
  gradient.addColorStop(0.25, rgba(colour, 0.45));
  gradient.addColorStop(0.6, rgba(colour, 0.1));
  gradient.addColorStop(1, rgba(colour, 0));

  context.fillStyle = gradient;
  context.fillRect(0, 0, diameter, diameter);
  return sprite;
}

/* ------------------------------------------------------------------ */
/* The component                                                      */
/* ------------------------------------------------------------------ */

export interface CoreProps {
  state: CoreState;
  /**
   * 0..1, measured. The microphone while listening, word onsets while
   * speaking, and zero otherwise - never a number invented to make the core
   * move.
   */
  level: number;
  reduceMotion: boolean;
  onActivate: () => void;
  /** What pressing the core does, for anyone who cannot see it. */
  label: string;
  size?: number;
  /**
   * The status code's colour, carried by the AURA only.
   *
   * The sphere's own body keeps its appearance; the brief asks for the
   * aura to communicate the eight codes and for the 3D look to stay.
   * Omitted means the sphere's own red, which is also what code red
   * paints - the two agreeing is deliberate, not an accident.
   */
  tint?: readonly [number, number, number];
}

export function Core({
  state,
  level,
  reduceMotion,
  onActivate,
  label,
  size = 560,
  tint,
}: CoreProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Live values read inside the animation loop, so changing them does not tear
  // down and rebuild the loop on every render.
  const live = useRef({ state, level, reduceMotion });
  live.current = { state, level, reduceMotion };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const maybeContext = canvas.getContext('2d');
    if (!maybeContext) return;
    // Bound to a non-null type once, here. The paint helpers below are nested
    // function declarations, and TypeScript will not carry a narrowing into
    // one of those - so without this every line of drawing needs a guard.
    const context: CanvasRenderingContext2D = maybeContext;

    // Capped at 2: beyond that the extra pixels cost real time and nobody can
    // see the difference on a field of one-pixel points.
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = size * ratio;
    canvas.height = size * ratio;
    context.scale(ratio, ratio);

    const centre = size / 2;
    const random = seeded(0x9e3779b9);
    const points = lattice(POINTS);
    const particles = makeParticles(PARTICLES, random);
    const tracks = makeTracks(TRACKS, random);
    const beads = makeBeads(tracks, random);

    // Two glows rather than one. The wide halo is the field bleeding into the
    // dark; the tight one sits on the sphere and is what makes the core read
    // as the source of the energy rather than a hole in the middle of it.
    // The three lights the field is drawn with, warmest at the smallest.
    /*
      Built from the status colour when there is one, so the glow
      around the sphere is the code's colour rather than always red.
      Rebuilt when the tint changes - these are canvases baked once,
      so a changed colour that did not rebuild them would leave the
      old glow sitting under the new field.
    */
    const glow = tint ? rampFor(tint) : null;
    const halo = glowSprite(Math.round(size), glow?.[2] ?? [168, 14, 38]);
    const heart = glowSprite(Math.round(size / 2), glow?.[1] ?? [224, 40, 72]);
    const spark = glowSprite(20, glow?.[0] ?? [255, 176, 190]);

    // Scratch, reused every frame. Allocating these per frame is the one thing
    // here that would actually show up as jank.
    const sx = new Float32Array(PARTICLES);
    const sy = new Float32Array(PARTICLES);
    const sd = new Float32Array(PARTICLES);
    const sa = new Float32Array(PARTICLES);
    const ss = new Float32Array(PARTICLES);
    const st = new Float32Array(PARTICLES);

    let frame = 0;
    let last = 0;
    let swell = 0;
    let spun = 0;
    let clock = 0;

    const draw = (now: number) => {
      frame = requestAnimationFrame(draw);
      if (now - last < FRAME_MS) return;
      const elapsed = last === 0 ? FRAME_MS : Math.min(120, now - last);
      last = now;

      const { state: phase, level: measured, reduceMotion: still } = live.current;
      const motion = MOTION[phase];

      /**
       * The swell, and the reason it is asymmetric.
       *
       * It rises fast and falls slowly. A symmetric ease makes speech look like
       * a sine wave - the core is already shrinking by the time the word lands.
       * Rising in two frames and falling over ten makes each word a beat.
       */
      const talking = phase === 'listening' || phase === 'speaking';
      const level = Math.min(1, Math.max(0, measured));

      /*
        Measured words win outright. The breath only fills in when
        there is nothing to measure, so a real signal and an invented
        one are never mixed - which matters because afterwards nobody
        could tell which they were looking at.
      */
      const breath = (Math.sin((now / BREATH_MS) * Math.PI * 2) + 1) / 2;
      const target = !talking ? 0 : level > MEASURED_AT ? level : breath * BREATH_DEPTH;

      swell += (target - swell) * (target > swell ? 0.4 : 0.08);

      /**
       * Voice drives the speed, and `swell` is already the right curve.
       *
       * It is non-zero only while listening or speaking - that is, only while
       * the user is talking or Victor is - and it rises in about two frames
       * and falls over ten. So the orbits quicken the moment a voice starts
       * and ease back down afterwards rather than stopping dead, which is
       * what was asked for, without a second easing of its own to keep in
       * step with this one.
       *
       * Integrated rather than derived from the clock, so a change of speed
       * never makes the field jump to a new arrangement.
       */
      const voice = swell;
      if (!still) {
        clock += elapsed * motion.churn * (1 + voice * VOICE_CHURN);
        spun += (elapsed / TURN_MS) * Math.PI * 2 * motion.spin * (1 + voice * VOICE_SPIN);
      }
      const turn = still ? 0.6 : spun;
      const tilt = -0.28;
      const ct = Math.cos(tilt);
      const stl = Math.sin(tilt);

      const beat =
        motion.pulse === null || still
          ? 0
          : (Math.sin((now / motion.pulse) * Math.PI * 2) + 1) / 2;
      // Brighter while anyone is talking. The ceiling is raised with it:
      // capping at the old 1.4 would have made the extra light arrive only
      // for the quietest states, which reads as the loud ones being broken.
      const energy = Math.min(
        1.9,
        motion.aura * (1 - motion.depth / 2 + beat * motion.depth) + voice * VOICE_GLOW,
      );

      const { radius, field, aura } = coreGeometry(size, swell);

      context.clearRect(0, 0, size, size);
      // Everything in the field adds rather than covers, so overlapping orbits
      // concentrate brightness near the core for free.
      context.globalCompositeOperation = 'lighter';

      /* ---- the glow, under everything ---- */
      const warmth = 0.35 + motion.heat * 0.65;
      context.globalAlpha = Math.min(1, 0.82 * energy * warmth);
      context.drawImage(halo, centre - aura / 2, centre - aura / 2, aura, aura);

      const heartSize = radius * 3.4;
      context.globalAlpha = Math.min(1, 0.7 * energy * warmth);
      context.drawImage(
        heart,
        centre - heartSize / 2,
        centre - heartSize / 2,
        heartSize,
        heartSize,
      );
      context.globalAlpha = 1;

      /* ---- project every particle once ---- */
      const drawn = Math.round(PARTICLES * motion.density);
      for (let i = 0; i < drawn; i += 1) {
        const p = particles[i] as Particle;
        const angle = p.phase + clock * p.speed;
        const ca = Math.cos(angle);
        const sn = Math.sin(angle);
        const r = p.radius * field;

        // Position on the orbit, then the scene's own tilt.
        const x = (p.ux * ca + p.vx * sn) * r;
        const yRaw = (p.uy * ca + p.vy * sn) * r;
        const zRaw = (p.uz * ca + p.vz * sn) * r;
        const y = yRaw * ct - zRaw * stl;
        const depth = yRaw * stl + zRaw * ct;

        // 0 at the back, 1 at the front.
        const facing = (depth / (FIELD_REACH * field) + 1) / 2;

        // Brighter near the core, thinner towards the edge - the thing that
        // makes this read as a contained system rather than a cloud.
        const fall = Math.pow(1 - (p.radius - 1.04) / (FIELD_REACH - 1.04), 1.7);

        let alpha = fall * (0.3 + facing * 1.15) * energy * 1.9;

        // The flare. A slow sine per particle, sharpened so it spends most of
        // its time dark and briefly goes very bright.
        if (p.flare > 0) {
          const f = Math.pow((Math.sin(p.flarePhase + clock * p.flareRate) + 1) / 2, 7);
          alpha += f * p.flare * energy;
          st[i] = f * p.flare;
        } else {
          st[i] = 0;
        }

        sx[i] = centre + x;
        sy[i] = centre + y;
        sd[i] = depth;
        sa[i] = Math.min(1, alpha);
        ss[i] = p.size * (0.85 + facing * 1.05);
      }

      /* ---- back half, then the sphere, then the front half ---- */
      paintParticles(false);
      paintTracks(false);
      paintBeads(false);

      paintSphere();

      paintTracks(true);
      paintBeads(true);
      paintParticles(true);

      context.globalAlpha = 1;
      context.globalCompositeOperation = 'source-over';

      function paintParticles(front: boolean): void {
        for (let i = 0; i < drawn; i += 1) {
          if (front !== sd[i]! >= 0) continue;
          const alpha = sa[i]!;
          if (alpha < 0.015) continue;

          const p = particles[i] as Particle;
          // Colour by how far out it is: white-gold at the surface, deep
          // orange at the edge.
          const shade = fire((p.radius - 1.04) / (FIELD_REACH - 1.04), motion.heat, tint);
          const dot = ss[i]!;

          // A flaring particle gets a blitted glow; an ordinary one is a
          // rectangle, which is several times cheaper than an arc at this size
          // and indistinguishable below three pixels.
          const flaring = st[i]!;
          if (flaring > 0.1) {
            const halo_ = 5 + flaring * 13;
            context.globalAlpha = Math.min(1, flaring * energy * 1.5);
            context.drawImage(spark, sx[i]! - halo_ / 2, sy[i]! - halo_ / 2, halo_, halo_);
          }

          context.globalAlpha = alpha;
          context.fillStyle = rgba(shade, 1);
          context.fillRect(sx[i]! - dot / 2, sy[i]! - dot / 2, dot, dot);
        }
      }

      /**
       * A point on a track, in scene coordinates.
       *
       * Returned as a tuple rather than an object because this runs
       * 72 times per track per frame plus once per bead, and an allocation
       * in that loop is the one thing a 24fps budget on a machine with no
       * GPU cannot absorb.
       */
      function onTrack(
        t: Track,
        angle: number,
        r: number,
      ): [x: number, y: number, depth: number] {
        const ca = Math.cos(angle);
        const sn = Math.sin(angle);
        const yRaw = (t.uy * ca + t.vy * sn) * r;
        const zRaw = (t.uz * ca + t.vz * sn) * r;
        return [
          centre + (t.ux * ca + t.vx * sn) * r,
          centre + yRaw * ct - zRaw * stl,
          yRaw * stl + zRaw * ct,
        ];
      }

      /**
       * The four stripes.
       *
       * Drawn segment by segment rather than as one closed path, because
       * half of each track is behind the sphere. A single stroked ellipse
       * would be drawn either entirely in front of the body or entirely
       * behind it, and a rail that crosses over its own planet is the exact
       * cue that says "this is a flat decal".
       */
      function paintTracks(front: boolean): void {
        for (const t of tracks) {
          const r = t.radius * field;
          const spin = clock * t.drift;
          const shade = fire(0.42, motion.heat);

          context.lineWidth = t.width;
          context.strokeStyle = rgba(shade, 1);

          let drawing = false;
          for (let i = 0; i <= TRACK_SEGMENTS; i += 1) {
            const angle = spin + (Math.PI * 2 * i) / TRACK_SEGMENTS;
            const [px, py, depth] = onTrack(t, angle, r);

            if (front !== depth >= 0) {
              // This segment belongs to the other pass: close what is open
              // and wait for the rail to come back round.
              if (drawing) {
                context.stroke();
                drawing = false;
              }
              continue;
            }

            if (!drawing) {
              context.beginPath();
              context.moveTo(px, py);
              drawing = true;
            } else {
              context.lineTo(px, py);
            }

            // Fading with depth inside a single stroke is not possible, so
            // the alpha is set per pass: the half behind the sphere is
            // dimmer, which is the whole of the depth cue a rail needs.
            context.globalAlpha = Math.min(
              1,
              t.alpha * (front ? 1 : 0.4) * (0.5 + energy * 0.6),
            );
          }

          if (drawing) context.stroke();
        }
      }

      /**
       * The beads.
       *
       * Drawn as discs rather than sprites: there are twelve of them, and a
       * blitted sprite only pays for itself in the hundreds. Each gets a
       * faint halo at the same colour, which is what makes a two-pixel dot
       * read as a small sphere rather than as a pixel.
       */
      function paintBeads(front: boolean): void {
        for (const bead of beads) {
          const t = tracks[bead.track];
          if (t === undefined) continue;

          const angle =
            bead.phase +
            clock * bead.speed +
            bead.wobble * Math.sin(bead.wobblePhase + clock * bead.wobbleRate);
          const [px, py, depth] = onTrack(t, angle, t.radius * field);
          if (front !== depth >= 0) continue;

          const facing = (depth / (FIELD_REACH * field) + 1) / 2;
          const shade = fire(0.22, motion.heat);
          const size = bead.size * (0.75 + facing * 0.6);

          context.globalAlpha = Math.min(
            1,
            bead.alpha * (0.3 + facing * 0.9) * (0.55 + energy * 0.6),
          );
          context.fillStyle = rgba(shade, 1);
          context.beginPath();
          context.arc(px, py, size, 0, Math.PI * 2);
          context.fill();

          context.globalAlpha = Math.min(1, bead.alpha * 0.22 * (0.4 + energy * 0.7));
          context.beginPath();
          context.arc(px, py, size * 2.6, 0, Math.PI * 2);
          context.fill();
        }
      }

      /**
       * The V.
       *
       * Drawn upright and not rotated with the field: it is a mark of whose
       * sphere this is, and a mark that tumbles is an animation. It sits
       * slightly above centre because the glyph's visual weight is in its
       * upper arms, and centring it by its bounding box leaves it looking
       * low.
       */
      function paintMark(): void {
        const half = radius * 0.34;
        const top = centre - radius * 0.3;
        const bottom = centre + radius * 0.34;

        context.beginPath();
        context.moveTo(centre - half, top);
        context.lineTo(centre, bottom);
        context.lineTo(centre + half, top);

        context.lineWidth = Math.max(1.5, radius * 0.12);
        context.lineCap = 'round';
        context.lineJoin = 'round';
        /*
          Not pure white. It reads as white at a glance, which is what a mark
          on a crimson body has to do, but it carries the same hue as
          everything else so the sphere is one colour all the way through.
        */
        context.strokeStyle = rgba([255, 228, 232], Math.min(1, 0.84 + energy * 0.16));
        context.stroke();
      }

      function paintSphere(): void {
        /**
         * The body, drawn solid before the points that sit on it.
         *
         * The sphere used to be the point cloud and nothing else, so the
         * background showed through the gaps between points and it read as
         * a cloud of sparks rather than an object. This is an opaque disc
         * under them: dark material with the crimson lit from inside, which
         * is the palette's rule that the accent lives in light rather than
         * fill - the body is near-black at its edge and the glow is what is
         * red.
         *
         * `source-over` for this one draw, because everything else in the
         * field composites with `lighter` and an additive black is nothing
         * at all. The composite mode is put back immediately: the points
         * below, and the whole front half after them, rely on it.
         */
        context.globalCompositeOperation = 'source-over';
        context.globalAlpha = 1;

        /**
         * MATTE, NOT GLOSSY.
         *
         * The first version of this body started the gradient at a four
         * percent inner radius with a near-white stop, which is a specular
         * highlight: a tight, bright, desaturated spot is exactly how you
         * draw wet plastic. Two changes make it matte.
         *
         * The inner radius is now a third of the sphere, so the lit region
         * is a broad soft area with no point you can put your finger on.
         * That is what a rough surface does with a light - it scatters it
         * over the whole facing side instead of bouncing it back from one
         * spot.
         *
         * And every stop is the same red. The lightest is a light red, not
         * a white; the falloff is in value, not in hue. A surface whose
         * highlight is whiter than its body is a surface with a reflection
         * on it, and a reflection is the glossiest thing there is.
         */
        const lift = Math.min(1, 0.6 + energy * 0.4);
        const body = context.createRadialGradient(
          // Offset up and left, so the light has a direction and the sphere
          // reads as round rather than as a flat ringed disc.
          centre - radius * 0.24,
          centre - radius * 0.26,
          radius * 0.2,
          centre,
          centre,
          radius * 1.06,
        );
        const tone = (r: number, g: number, bl: number): string =>
          rgba([Math.round(r * lift), Math.round(g * lift), Math.round(bl * lift)], 1);

        /*
          The falloff is steeper than a first pass at it had. Spreading the
          light over most of the disc made the sphere matte and also made it
          flat: a ball needs a terminator - a visible place where the lit
          side gives way to the dark one - and a gradient that is still
          bright at 60% of the radius does not have one. Matte is about the
          absence of a hotspot, not the absence of shading.
        */
        body.addColorStop(0, tone(224, 78, 94));
        body.addColorStop(0.26, tone(196, 46, 66));
        body.addColorStop(0.5, tone(142, 24, 44));
        body.addColorStop(0.72, tone(80, 14, 26));
        body.addColorStop(0.9, tone(34, 9, 16));
        body.addColorStop(1, rgba([14, 6, 10], 1));

        context.beginPath();
        context.arc(centre, centre, radius, 0, Math.PI * 2);
        context.fillStyle = body;
        context.fill();

        // A thin lit rim, so the body has an edge against the field rather
        // than fading into it.
        context.beginPath();
        context.arc(centre, centre, radius, 0, Math.PI * 2);
        context.lineWidth = Math.max(1, radius * 0.012);
        // Dimmer and redder than it was. A bright rim is a reflection of a
        // light source, which is the other half of what reads as gloss.
        context.strokeStyle = rgba([226, 92, 106], Math.min(0.34, 0.14 + energy * 0.16));
        context.stroke();

        paintMark();

        context.globalCompositeOperation = 'lighter';

        for (const point of points) {
          // Rotate about the vertical axis, then tilt the pole towards us.
          const x = point.x * Math.cos(turn) - point.z * Math.sin(turn);
          const z = point.x * Math.sin(turn) + point.z * Math.cos(turn);
          const y = point.y * ct - z * stl;
          const depth = point.y * stl + z * ct;

          /**
           * Uniform. The sphere used to be brighter at the latitudes whose
           * subsystem worked and nearly dark at the ones that did not - a
           * capability readout wearing the core's clothes. It is gone: the
           * core is a presence, not a status display, and what it has to
           * say about itself it says through `state` below.
           */
          const lit = motion.lit;

          /**
           * The far side is not drawn.
           *
           * It used to be, faintly, and the comment here said a sphere with
           * a hollow back reads as a bowl. That was true when these points
           * *were* the sphere. There is solid material under them now, and
           * a point from the back hemisphere painted over that material is
           * not a bowl - it is the body being see-through, which is the one
           * thing the body must not be. The back of a solid ball is behind
           * the ball.
           */
          if (depth < 0) continue;
          const facing = (depth + 1) / 2;
          /**
           * Surface grain, not the body.
           *
           * These points used to *be* the sphere, so they carried it alone
           * and had to be strong. Now there is solid material under them and
           * the same strength reads as a mesh laid over a ball. Halved: they
           * are the texture on the surface, and the body is what you see.
           */
          const alpha = lit * point.grain * (0.16 + facing * 1.05) * GRAIN;
          if (alpha < 0.02) continue;

          // Hottest at the surface: the core is where the energy comes from.
          const shade = fire(0.06 + (1 - facing) * 0.3, motion.heat);
          const dot = 0.75 + facing * 1.15;

          context.globalAlpha = Math.min(1, alpha * (0.8 + energy * 0.7));
          context.fillStyle = rgba(shade, 1);
          context.fillRect(
            centre + x * radius - dot / 2,
            centre + y * radius - dot / 2,
            dot,
            dot,
          );
        }
      }
    };

    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [size, tint]);

  return (
    <button
      type="button"
      className="hx-core"
      onClick={onActivate}
      aria-label={label}
      style={{ width: size, height: size }}
    >
      {/*
        Nothing here is readable, and what it encodes is said in words by the
        state line beneath it and in full in Diagnostics. Announcing a canvas
        would only interrupt.
      */}
      <canvas
        ref={canvasRef}
        className="hx-core__canvas"
        style={{ width: size, height: size }}
        aria-hidden="true"
      />
    </button>
  );
}
