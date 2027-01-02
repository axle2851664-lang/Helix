/**
 * One way of looking at the Earth, from far off in space down to a street, with nothing in
 * between that changes over from the one to the other. The Earth is one across from its
 * middle. All of it is worked out in full, and only what is near to the eye is handed on to
 * the graphics card, which counts less finely.
 */
export type V3 = readonly [number, number, number];
const RAD = Math.PI / 180;
/** Of half the picture's height, how far off the eye's plane is: about 40 degrees from bottom to top. */
export const LENS = 2.747;
export const RADIUS = 6_371;
export interface Pose {
  readonly latitude: number;
  readonly longitude: number;
  /** Kilometres of ground from the bottom of the picture to the top, looked at from straight above. */
  readonly tall: number;
  /** How much it leans over when it is near: nothing for a map, one for a landscape, more to stand in it. */
  readonly lean?: number;
  /** Which way is up on the picture, in degrees from north. */
  readonly heading?: number;
  /** How high the ground in the middle is, in kilometres. */
  readonly ground?: number;
  /** Degrees that one looks up from there, or down. */
  readonly gaze?: number;
}
export interface Cam { readonly right: V3; readonly up: V3; readonly back: V3; /** From the middle of the Earth. */ readonly eye: V3; /** As far from the middle. */ readonly away: number; /** And how high above the sea, which is the same less one and is not to be had from it. */ readonly high: number; readonly pitch: number; readonly heading: number }
const smooth = (t: number): number => { const x = Math.max(0, Math.min(1, t)); return x * x * x * (x * (x * 6 - 15) + 10); };
/** From the middle of the Earth to the eye, looking straight down. */
export const awayOf = (tall: number): number => 1 + (tall * LENS) / (2 * RADIUS);
export const spotOn = (latitude: number, longitude: number): V3 => [Math.cos(latitude * RAD) * Math.sin(longitude * RAD), Math.sin(latitude * RAD), Math.cos(latitude * RAD) * Math.cos(longitude * RAD)];
/** Nobody leans over a globe, and everybody does over a town. In between it comes by itself. */
export const near = (tall: number): number => smooth((3.42 - Math.log10(Math.max(0.01, tall))) / 2.1);
/** Nearer than a few houses it comes down into the street, and stands in it. */
export const inStreet = (tall: number): number => smooth((Math.log10(0.17) - Math.log10(Math.max(0.005, tall))) / 1.02);
/** Degrees from straight down. */
export const pitchOf = (tall: number, lean: number): number => { const over = Math.max(0, lean) * 62 * near(tall); return Math.max(0, Math.min(86, over + (84.5 - over) * inStreet(tall) * Math.min(1, Math.max(0, lean)))); };
export function camOf({ latitude, longitude, tall, lean = 0, heading = 0, ground = 0, gaze = 0 }: Pose): Cam {
  const pitch = pitchOf(tall, lean);
  const turned = heading * smooth((3.42 - Math.log10(Math.max(0.01, tall))) / 0.8);
  const [la, lo, p, h] = [latitude * RAD, longitude * RAD, pitch * RAD, turned * RAD];
  const above = spotOn(latitude, longitude);
  const east: V3 = [Math.cos(lo), 0, -Math.sin(lo)];
  const north: V3 = [-Math.sin(la) * Math.sin(lo), Math.cos(la), -Math.sin(la) * Math.cos(lo)];
  const mix = (a: V3, x: number, b: V3, y: number): V3 => [a[0] * x + b[0] * y, a[1] * x + b[1] * y, a[2] * x + b[2] * y];
  const ahead = mix(north, Math.cos(h), east, Math.sin(h));
  const right = mix(east, Math.cos(h), north, -Math.sin(h));
  const back = mix(above, Math.cos(p), ahead, -Math.sin(p));
  const up = mix(ahead, Math.cos(p), above, Math.sin(p));
  // In a street one looks along it, and not at one's feet.
  const g = (gaze + 8.5 * inStreet(tall) * Math.min(1, Math.max(0, lean))) * RAD;
  const far = (tall * LENS) / (2 * RADIUS);
  const land = ground / RADIUS;
  const more = land * land + 2 * land + far * far + 2 * (1 + land) * far * Math.cos(p);
  const high = more / (Math.sqrt(1 + more) + 1);
  return { right, up: mix(up, Math.cos(g), back, Math.sin(g)), back: mix(back, Math.cos(g), up, -Math.sin(g)), eye: mix(above, 1 + land, back, far), away: 1 + high, high, pitch, heading: turned };
}
const dot = (a: readonly number[], b: readonly number[]): number => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
/** Where a place is on the picture, in half-heights from its middle. Null round the other side. */
export function seenAt(cam: Cam, latitude: number, longitude: number, high = 1): readonly [number, number] | null {
  const p = spotOn(latitude, longitude);
  // The Earth is in the way of it from where its edge is seen to where the place's own edge would be.
  const reach = Math.acos(Math.min(1, 1 / cam.away)) + Math.acos(Math.min(1, 1 / Math.max(1, high)));
  if (dot(p, cam.eye) < cam.away * Math.cos(Math.min(Math.PI, reach)) - 1e-12) return null;
  const q = [p[0] * high - cam.eye[0], p[1] * high - cam.eye[1], p[2] * high - cam.eye[2]];
  const deep = -dot(q, cam.back);
  if (deep <= 1e-9) return null;
  return [(dot(q, cam.right) / deep) * LENS, (dot(q, cam.up) / deep) * LENS];
}
/** What place is under a point of the picture. Null out in space. */
export function placeAt(cam: Cam, x: number, y: number, high = 1): { readonly latitude: number; readonly longitude: number } | null {
  const size = Math.hypot(x, y, LENS);
  const d = [0, 1, 2].map((i) => (cam.right[i]! * x + cam.up[i]! * y - cam.back[i]! * LENS) / size);
  const o = cam.eye;
  const b = dot(o, d);
  const h = b * b - (dot(o, o) - high * high);
  if (h < 0) return null;
  const t = -b - Math.sqrt(h);
  if (t < 0) return null;
  const p = [0, 1, 2].map((i) => o[i]! + d[i]! * t);
  return { latitude: Math.asin(Math.max(-1, Math.min(1, p[1]! / high))) / RAD, longitude: Math.atan2(p[0]!, p[2]!) / RAD };
}

/* ---------------------------- getting from one place to another ---------------------------- */

const RHO = 1.32;
/** Higher than this there is nothing more to be seen by going higher. */
const TOP = 14_500;
export interface Flight { readonly seconds: number; /** After this much of the time: how much of the way is behind, and how near it is. */ readonly at: (t: number) => { readonly part: number; readonly tall: number } }
/**
 * The smoothest way from one view to another (van Wijk and Nuij, 2003): up, over and down
 * as one movement, in which the ground goes by on the picture at the same speed all the time.
 */
export function flightOf(from: number, to: number, km: number): Flight {
  const [w0, w1] = [from, to];
  const ease = (t: number) => smooth(t) * 0.55 + (t * t * (3 - 2 * t)) * 0.45;
  if (km < Math.min(w0, w1) * 1e-4) {
    const s = Math.abs(Math.log(w1 / w0)) / RHO;
    return { seconds: Math.max(0.55, Math.min(4.4, s / 2.1)), at: (t) => ({ part: ease(t), tall: Math.exp(Math.log(w0) * (1 - ease(t)) + Math.log(w1) * ease(t)) }) };
  }
  const r2 = RHO * RHO;
  const b = (w: number, sign: 1 | -1) => (w1 * w1 - w0 * w0 + sign * r2 * r2 * km * km) / (2 * w * r2 * km);
  const r = (v: number) => -Math.asinh(v);
  const [r0, r1] = [r(b(w0, 1)), r(b(w1, -1))];
  const long = (r1 - r0) / RHO;
  return {
    seconds: Math.max(0.7, Math.min(4.8, long / 2.1)),
    at: (t) => {
      const s = ease(t) * long;
      const part = (w0 / r2) * (Math.cosh(r0) * Math.tanh(RHO * s + r0) - Math.sinh(r0)) / km;
      return { part: Math.max(0, Math.min(1, t >= 1 ? 1 : part)), tall: t >= 1 ? w1 : Math.min(Math.max(TOP, w0, w1), (w0 * Math.cosh(r0)) / Math.cosh(RHO * s + r0)) };
    },
  };
}

/* ---------------------------- the squares that a map comes in ---------------------------- */

export interface Square { readonly z: number; readonly x: number; readonly y: number }
export const lonOf = (x: number, z: number): number => (x / 2 ** z) * 360 - 180;
export const latOf = (y: number, z: number): number => (2 * Math.atan(Math.exp(Math.PI * (1 - (2 * y) / 2 ** z))) - Math.PI / 2) / RAD;
export const acrossOf = (longitude: number): number => longitude / 360 + 0.5;
export const downOf = (latitude: number): number => { const la = Math.max(-85.0511, Math.min(85.0511, latitude)); return 0.5 - Math.log(Math.tan(Math.PI / 4 + (la * RAD) / 2)) / (2 * Math.PI); };
/** Where its middle is, and how far its corners are from there. */
export function boundOf({ z, x, y }: Square): { readonly middle: V3; readonly reach: number; /** How wide it is, where it is widest. */ readonly wide: number } {
  const [west, east, north, south] = [lonOf(x, z), lonOf(x + 1, z), latOf(y, z), latOf(y + 1, z)];
  const middle = spotOn((north + south) / 2, (west + east) / 2);
  let reach = 0;
  for (const la of [north, south, (north + south) / 2]) for (const lo of [west, east]) { const p = spotOn(la, lo); reach = Math.max(reach, Math.hypot(p[0] - middle[0], p[1] - middle[1], p[2] - middle[2])); }
  const least = north > 0 && south < 0 ? 0 : Math.min(Math.abs(north), Math.abs(south));
  return { middle, reach, wide: ((2 * Math.PI) / 2 ** z) * Math.cos(least * RAD) };
}
export interface Room { /** Of the picture, in half-heights from where its middle is looked at: how far it goes to each side. */ readonly left: number; readonly right: number; readonly top: number; readonly bottom: number; /** Points in half of its height. */ readonly half: number }
/**
 * Which squares are to be seen, and how fine each has to be: fine close by and coarse
 * towards the horizon. `wanted` is how many points one may be stretched over before it
 * is worth fetching the four that it is made of. The nearest first.
 */
export function squaresFor(cam: Cam, room: Room, { most, least = 0, wanted = 400, limit = 220, high = 0, ground = 0 }: { readonly most: number; readonly least?: number; readonly wanted?: number; readonly limit?: number; /** As much as the land may be higher or lower than in the middle, of the Earth's radius. */ readonly high?: number; /** And how high it is there. */ readonly ground?: number }): readonly Square[] {
  const out: Array<Square & { readonly off: number }> = [];
  const edge = Math.acos(Math.min(1, 1 / cam.away)) + Math.acos(1 / (1 + ground + high + 1e-9));
  const sides = [[room.left, LENS, cam.right, -1], [room.right, LENS, cam.right, 1], [room.top, LENS, cam.up, 1], [room.bottom, LENS, cam.up, -1]] as const;
  const visit = (square: Square): void => {
    if (out.length >= limit) return;
    const { middle: on, reach, wide } = boundOf(square);
    const middle: V3 = [on[0] * (1 + ground), on[1] * (1 + ground), on[2] * (1 + ground)];
    const r = reach + high;
    const q = [middle[0] - cam.eye[0], middle[1] - cam.eye[1], middle[2] - cam.eye[2]];
    // Round the other side.
    const turn = Math.acos(Math.max(-1, Math.min(1, dot(on, cam.eye) / cam.away)));
    if (turn - 2 * Math.asin(Math.min(1, r / 2)) > edge) return;
    if (square.z > 1) {
      const deep = -dot(q, cam.back);
      if (deep < -r) return;
      for (const [far, lens, way, sign] of sides) { const n = Math.hypot(lens, far); if ((sign * dot(q, way) * lens - far * deep) / n > r) return; }
    }
    const off = Math.max(Math.hypot(...q) - r, (cam.high - ground) * 0.5, 1e-7);
    const size = (wide / off) * LENS * room.half;
    if (square.z < least || (square.z < most && size > wanted)) { for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) visit({ z: square.z + 1, x: square.x * 2 + dx, y: square.y * 2 + dy }); return; }
    out.push({ ...square, off: Math.hypot(...q) });
  };
  visit({ z: 0, x: 0, y: 0 });
  return out.sort((a, b) => a.off - b.off);
}
