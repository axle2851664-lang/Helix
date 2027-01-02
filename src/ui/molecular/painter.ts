import { bySymbol } from '../../molecular/elements.js';
import { colourOfElement } from '../../molecular/registry.js';
import { giveBack } from '../graphics/keepDrawing.js';
import type { Skin } from '../../molecular/quantum/cloud.js';
import { neighbours, type Atom, type Molecule } from '../../molecular/molecule.js';

/**
 * A molecule, painted by the graphics card.
 *
 * An atom is one square that the card works a perfect ball out on, with its own
 * depth, so balls pass through one another as they should however close the eye
 * comes. The card is given the molecule once. Going from one style to another
 * only changes four numbers, so nothing is made again.
 */
export type Style = 'ball' | 'space' | 'stick' | 'wire';
/** A share of the atom's own radius, a radius for all, a bond's radius, and how far two of a double bond are apart. */
export type Build = readonly [number, number, number, number];
export const BUILDS: Readonly<Record<Style, Build>> = { ball: [0.25, 0, 0.1, 0.13], space: [1, 0, 0.05, 0.05], stick: [0, 0.19, 0.19, 0.12], wire: [0, 0.028, 0.026, 0.075] };

/** Turned by `turn` (rows are right, up and towards the eye) about `target`, `away` in front. */
export interface Eye { readonly turn: readonly number[]; readonly target: readonly [number, number, number]; readonly away: number }
export const FOCAL = 2.4; // in half-heights: about 45 degrees
/** In angstroms: van der Waals, unless it is an ion or in a metal. Two, where none was measured. */
export const radiusOf = ({ symbol, radius }: Atom): number => radius ?? (bySymbol(symbol)?.vdw ?? 200) / 100;

const COMMON = `#version 300 es
precision highp float;
uniform vec3 right, up, back, target;
uniform vec4 eye; // away, width, height, shift
uniform vec4 build;
uniform float reach;
vec3 seen(vec3 p) { vec3 q = p - target; return vec3(dot(q, right), dot(q, up), dot(q, back) - eye.x); }
const float NEAR = 0.3, FAR = 3000.0;
vec4 onto(vec3 v) { return vec4(v.x * ${FOCAL} * eye.z / eye.y - v.z * eye.w * 2.0 / eye.y, v.y * ${FOCAL}, -v.z * (FAR + NEAR) / (FAR - NEAR) - 2.0 * FAR * NEAR / (FAR - NEAR), -v.z); }`;
/**
 * How shut in each place is by what is round it, and whether something stands between it
 * and the lamp: worked out from how far off everything that is seen is. Atoms that touch
 * darken where they touch, and one throws a soft shadow on another. Their colours stay.
 */
const SHUT = `#version 300 es
precision highp float;
uniform highp sampler2D far_; uniform vec4 eye, pick; uniform float wide_;
out vec4 ink;
const float NEAR = 0.3, FAR = 3000.0;
float off(vec2 uv) { return 2.0 * FAR * NEAR / ((FAR + NEAR) - (textureLod(far_, uv, 0.0).r * 2.0 - 1.0) * (FAR - NEAR)); }
vec3 at(vec2 uv) { float z = off(uv); vec2 n = uv * 2.0 - 1.0; return vec3((n.x - 2.0 * eye.w / eye.y) * z * eye.y / (eye.z * ${FOCAL}), n.y * z / ${FOCAL}, -z); }
vec2 spot(vec3 v) { return vec2(v.x * ${FOCAL} * eye.z / eye.y / -v.z + 2.0 * eye.w / eye.y, v.y * ${FOCAL} / -v.z) * 0.5 + 0.5; }
void main() {
  vec2 uv = gl_FragCoord.xy * pick.xy;
  vec3 p = at(uv);
  if (-p.z > 2000.0) { ink = vec4(1.0); return; }
  vec3 l = p - at(uv - vec2(pick.x, 0.0)), r_ = at(uv + vec2(pick.x, 0.0)) - p, d = p - at(uv - vec2(0.0, pick.y)), u = at(uv + vec2(0.0, pick.y)) - p;
  vec3 n = normalize(cross(abs(l.z) < abs(r_.z) ? l : r_, abs(d.z) < abs(u.z) ? d : u));
  vec2 cell = mod(floor(gl_FragCoord.xy), 4.0);
  float turn = fract(52.9829189 * fract(dot(cell, vec2(0.06711056, 0.00583715)))) * 6.2831853, sum = 0.0;
  float size = wide_ * ${FOCAL} * 0.5 / -p.z;
  for (int i = 0; i < 14; i++) {
    float a = (float(i) + 0.5) / 14.0, by = turn + float(i) * 2.3999632;
    vec3 v = at(uv + vec2(cos(by) * eye.z / eye.y, sin(by)) * size * a) - p;
    float k = dot(v, v);
    sum += max(0.0, dot(v, n) - 0.012 * -p.z * 0.1) / (k + 0.06) * step(k, wide_ * wide_ * 2.2);
  }
  float open = clamp(1.0 - sum * 2.0 * 0.85 / 14.0, 0.0, 1.0);
  vec3 key = normalize(vec3(-0.45, 0.7, 0.62));
  float lit = 1.0, go = (0.35 + 0.65 * fract(turn * 7.0)) * wide_ * 0.16;
  for (int i = 0; i < 12; i++) { vec3 q = p + n * 0.05 + key * go; float ahead = -q.z - off(spot(q)); if (ahead > 0.06 && ahead < wide_ * 1.5) { lit = min(lit, smoothstep(0.0, 1.0, float(i) / 12.0)); } go += wide_ * 0.17; }
  ink = vec4(open, mix(lit, 1.0, smoothstep(0.1, -0.2, dot(n, key))), 1.0, 1.0);
}`;
/** Evened out over the four by four that each is a part of, and not across an edge. */
const EVEN = `#version 300 es
precision highp float;
uniform sampler2D from; uniform highp sampler2D far_; uniform vec4 pick;
out vec4 ink;
float off(vec2 uv) { return 1.0 / (1.0002 - textureLod(far_, uv, 0.0).r); }
void main() {
  vec2 uv = gl_FragCoord.xy * pick.xy; float here = off(uv), all = 0.0; vec2 sum = vec2(0.0);
  for (int x = -2; x < 2; x++) for (int y = -2; y < 2; y++) { vec2 to = uv + (vec2(x, y) + 0.5) * pick.xy; float w = exp(-abs(off(to) - here) * 60.0 / here); sum += textureLod(from, to, 0.0).rg * w; all += w; }
  ink = vec4(sum / max(all, 1e-4), 1.0, 1.0);
}`;
const LIGHT = `
uniform sampler2D shut; uniform vec3 shutIn; // one over how wide and high, and how much of it
/*
  Its colour is the table's, over nearly all of the face of it. Lit as a real ball
  would be, four fifths of it was some other colour: darker, greyer, or the white
  of a window. Only where it turns away is it darker, so that it is still round.
*/
vec3 lit(vec3 n, vec3 to, vec3 c, float state, float deep) {
  vec3 key = normalize(vec3(-0.45, 0.7, 0.62));
  float round_ = smoothstep(-0.75, 0.2, dot(n, key));
  float shine = pow(max(0.0, dot(n, normalize(key + to))), 110.0);
  float edge = pow(1.0 - max(0.0, dot(n, to)), 2.6);
  vec2 near = shutIn.z > 0.0 ? mix(vec2(1.0), texture(shut, gl_FragCoord.xy * shutIn.xy).rg, shutIn.z) : vec2(1.0);
  vec3 out_ = c * mix(0.56, 1.0, round_) * (1.0 - 0.34 * edge) * mix(0.34, 1.0, near.x) * mix(0.62, 1.0, near.y) + vec3(1.0) * shine * 0.5 * near.y;
  // What it is all in is to be seen past. It is smaller and fainter, and its colours are the same ones.
  if (state > 2.5) out_ *= state > 3.5 ? 0.66 : 0.85;
  else if (state > 1.5) out_ *= 0.36;
  else if (state > 0.5) out_ += vec3(1.0, 0.16, 0.26) * edge * 1.3;
  float far = clamp((deep - eye.x + reach) / (2.0 * reach + 0.001), 0.0, 1.0);
  return mix(out_, vec3(0.03, 0.018, 0.026), far * far * (state > 2.5 ? 0.55 : 0.2));
}
float depthOf(float z) { return ((FAR + NEAR) / (FAR - NEAR) + 2.0 * FAR * NEAR / ((FAR - NEAR) * z)) * 0.5 + 0.5; }`;
const ATOMS = `${COMMON}
layout(location=0) in vec2 corner;
layout(location=1) in vec3 at;
layout(location=2) in vec4 kind; // colour, radius
layout(location=3) in float state;
uniform float halo;
out vec3 p; flat out vec3 c, tint; flat out float r, s; out vec2 q;
void main() {
  r = (kind.w * build.x + build.y) * (state > 3.5 ? 0.42 : state > 2.5 ? 0.7 : 1.0); s = state; tint = kind.rgb; q = corner;
  if (halo > 0.5 && (state < 0.5 || state > 1.5)) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  c = seen(at);
  float d = length(c);
  float wide = halo > 0.5 ? r * 1.25 + 0.35 : r * d / sqrt(max(d * d - r * r, 0.02)) * 1.03;
  vec3 z = c / d, x = normalize(cross(vec3(0.0, 1.0, 0.0), z)), y = cross(z, x);
  p = c + (x * corner.x + y * corner.y) * wide;
  gl_Position = onto(p);
}`;
const ATOMS_INK = `${COMMON}${LIGHT}
in vec3 p; flat in vec3 c, tint; flat in float r, s; in vec2 q;
uniform float halo;
out vec4 ink;
void main() {
  if (halo > 0.5) {
    float g = max(0.0, 1.0 - length(q));
    ink = vec4(vec3(1.0, 0.2, 0.3) * g * g * 0.45, 0.0); gl_FragDepth = depthOf(c.z + r); return;
  }
  vec3 ray = normalize(p);
  float b = dot(ray, c), inside = r * r - dot(c - ray * b, c - ray * b);
  float cover = clamp(inside / max(fwidth(inside), 1e-6) + 0.5, 0.0, 1.0);
  if (cover <= 0.0) discard;
  vec3 hit = ray * (b - sqrt(max(inside, 0.0)));
  ink = vec4(lit((hit - c) / r, -ray, tint, s, -hit.z), cover);
  gl_FragDepth = depthOf(hit.z);
}`;
const BONDS = `${COMMON}
layout(location=0) in vec3 round_; // across, across, along
layout(location=1) in vec3 from;
layout(location=2) in vec3 to;
layout(location=3) in vec3 side;
layout(location=4) in vec4 one; // colour, which of how many
layout(location=5) in vec4 two; // colour, how thick
layout(location=6) in float state;
out vec3 p, n, a, b; out float along; flat out float s;
void main() {
  vec3 axis = normalize(to - from), other = cross(axis, side);
  float thick = build.z * two.w * (state > 3.5 ? 0.4 : state > 2.5 ? 0.6 : state > 0.5 && state < 1.5 ? 1.45 : 1.0);
  vec3 normal = side * round_.x + other * round_.y;
  p = seen(mix(from, to, round_.z) + side * one.w * build.w + normal * thick);
  n = vec3(dot(normal, right), dot(normal, up), dot(normal, back));
  a = one.rgb; b = two.rgb; along = round_.z; s = state;
  gl_Position = onto(p);
}`;
const BONDS_INK = `${COMMON}${LIGHT}
in vec3 p, n, a, b; in float along; flat in float s;
out vec4 ink;
void main() {
  vec3 c = mix(a, b, smoothstep(0.5 - fwidth(along), 0.5 + fwidth(along), along));
  // A line as thin as a wire has little to catch the light with, so it is its own colour and nothing else.
  ink = vec4(mix(lit(normalize(n), normalize(-p), c, s, -p.z), c * (s > 2.5 ? 0.7 : s > 1.5 ? 0.4 : 1.0), 1.0 - smoothstep(0.03, 0.08, build.z)), 1.0); gl_FragDepth = depthOf(p.z);
}`;
/** Electrons, as tinted glass: clear where it is looked straight through, and dense at the edge. */
const SKIN = `${COMMON}
layout(location=0) in vec3 at;
layout(location=1) in vec3 out_;
layout(location=2) in vec3 tint;
out vec3 p, n, c;
void main() { p = seen(at); n = vec3(dot(out_, right), dot(out_, up), dot(out_, back)); c = tint; gl_Position = onto(p); }`;
const SKIN_INK = `${COMMON}
in vec3 p, n, c;
uniform float inner, shown;
out vec4 ink;
void main() {
  vec3 to = normalize(-p), m = normalize(n) * (inner > 0.5 ? -1.0 : 1.0);
  float edge = pow(1.0 - clamp(dot(m, to), 0.0, 1.0), 2.0);
  vec3 key = normalize(vec3(-0.45, 0.7, 0.62));
  float shine = inner > 0.5 ? 0.0 : pow(max(0.0, dot(m, normalize(key + to))), 60.0);
  vec3 colour = c * (0.45 + 0.6 * max(0.0, dot(m, key))) + c * edge * 0.55;
  float cover = (inner > 0.5 ? 0.16 : mix(0.4, 0.88, edge)) * shown;
  ink = vec4(colour * cover + vec3(shine * 0.6 * shown), cover);
}`;
const ROOM = `#version 300 es
layout(location=0) in vec2 corner; out vec2 q;
void main() { q = corner; gl_Position = vec4(corner, 1.0, 1.0); }`;
const ROOM_INK = `#version 300 es
precision highp float;
in vec2 q; uniform vec2 room; out vec4 ink;
void main() {
  vec2 p = vec2((q.x - room.y) * room.x, q.y);
  float d = length(p * vec2(0.8, 1.0));
  vec3 c = mix(vec3(0.085, 0.06, 0.074), vec3(0.014, 0.01, 0.014), smoothstep(0.0, 1.25, d));
  c += vec3(0.16, 0.012, 0.03) * pow(max(0.0, 1.0 - length((p - vec2(0.55, -0.85)) * vec2(0.6, 1.0))), 2.0);
  // A little noise, or so dark a slope shows its steps.
  c += (fract(sin(dot(gl_FragCoord.xy, vec2(12.99, 78.23))) * 43758.5) - 0.5) / 200.0;
  ink = vec4(c, 1.0);
}`;

type Gl = WebGL2RenderingContext;
function program(gl: Gl, vertex: string, fragment: string) {
  const it = gl.createProgram() as WebGLProgram;
  for (const [type, text] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(type) as WebGLShader;
    gl.shaderSource(shader, text);
    gl.compileShader(shader);
    gl.attachShader(it, shader);
  }
  gl.linkProgram(it);
  if (gl.getProgramParameter(it, gl.LINK_STATUS) !== true && !gl.isContextLost()) throw new Error(`The graphics card would not take it. ${[gl.getProgramInfoLog(it), ...(gl.getAttachedShaders(it) ?? []).map((one) => gl.getShaderInfoLog(one))].filter((one) => (one ?? '') !== '').join(' ')}`);
  return { it, at: (name: string) => gl.getUniformLocation(it, name) };
}
const colour = (symbol: string): number[] => {
  const hex = colourOfElement(symbol);
  // Just as the table has it. The light falls on it, and does not tint it.
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
};

/** Square to the bond, and in the plane of what is next to it, so a double bond lies flat as it is drawn. */
function sideOf(molecule: Molecule, near: readonly number[][], a: number, b: number): [number, number, number] {
  const p = (i: number) => { const one = molecule.atoms[i]; return [one?.x ?? 0, one?.y ?? 0, one?.z ?? 0] as const; };
  const [from, to] = [p(a), p(b)];
  const axis = [to[0] - from[0], to[1] - from[1], to[2] - from[2]] as const;
  const length = Math.hypot(...axis) || 1;
  const u = axis.map((one) => one / length) as [number, number, number];
  const tries = [...(near[a] ?? []).filter((i) => i !== b).map((i) => [p(i), from] as const), ...(near[b] ?? []).filter((i) => i !== a).map((i) => [p(i), to] as const)]
    .map(([one, base]) => [one[0] - base[0], one[1] - base[1], one[2] - base[2]] as const);
  for (const v of [...tries, [0, 0, 1], [0, 1, 0]] as ReadonlyArray<readonly [number, number, number]>) {
    const along = v[0] * u[0] + v[1] * u[1] + v[2] * u[2];
    const out = [v[0] - u[0] * along, v[1] - u[1] * along, v[2] - u[2] * along] as const;
    const size = Math.hypot(...out);
    if (size > 0.2) return [out[0] / size, out[1] / size, out[2] / size];
  }
  return [1, 0, 0];
}

interface Atoms { array: WebGLVertexArrayObject; buffers: WebGLBuffer[]; state: WebGLBuffer; count: number }
interface Bonds extends Atoms { which: number[] }
/** One molecule, as the card has it. */
export interface Aside { readonly atoms: Atoms | null; readonly bonds: Bonds | null; readonly atomData: Float32Array<ArrayBuffer>; readonly bondData: Float32Array<ArrayBuffer>; readonly ends: number[] }

export class Painter {
  readonly #gl: Gl;
  readonly #atoms;
  readonly #bonds;
  readonly #room;
  readonly #glass;
  #skin: { array: WebGLVertexArrayObject; buffers: WebGLBuffer[]; count: number } | null = null;
  readonly #square: WebGLBuffer;
  readonly #tube: WebGLBuffer;
  readonly #tubeCount: number;
  readonly #roomArray: WebGLVertexArrayObject;
  #atomList: Atoms | null = null;
  #bondList: Bonds | null = null;
  #atomData = new Float32Array(0);
  #bondData = new Float32Array(0);
  #ends: number[] = [];

  /** `bare` is with nothing behind it, to be laid over something else. */
  readonly #bare: boolean;
  constructor(canvas: HTMLCanvasElement, light = false, bare = false) {
    this.#bare = bare;
    const gl = canvas.getContext('webgl2', { alpha: bare, antialias: !light, powerPreference: light ? 'default' : 'high-performance' });
    if (gl === null) throw new Error('This computer\u2019s graphics cannot draw in 3D here.');
    this.#gl = gl;
    this.#atoms = program(gl, ATOMS, ATOMS_INK);
    this.#bonds = program(gl, BONDS, BONDS_INK);
    this.#room = program(gl, ROOM, ROOM_INK);
    this.#glass = program(gl, SKIN, SKIN_INK);
    // A card that is none, but the computer pretending to be one, has enough to do.
    const named = gl.getExtension('WEBGL_debug_renderer_info');
    const card = named === null ? '' : String(gl.getParameter(named.UNMASKED_RENDERER_WEBGL));
    const forced = typeof window !== 'undefined' && window.localStorage.getItem('victor.studio') === 'always';
    if (!light && (forced || !/swiftshader|llvmpipe|basic render|software/i.test(card))) this.#deep = { shut: program(gl, ROOM, SHUT), even: program(gl, ROOM, EVEN), made: null };
    this.#square = this.#fill(new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]));
    const tube: number[] = [];
    for (let i = 0; i <= 20; i += 1) { const by = (i / 20) * Math.PI * 2; tube.push(Math.cos(by), Math.sin(by), 0, Math.cos(by), Math.sin(by), 1); }
    this.#tube = this.#fill(new Float32Array(tube));
    this.#tubeCount = tube.length / 3;
    this.#roomArray = gl.createVertexArray() as WebGLVertexArrayObject;
    gl.bindVertexArray(this.#roomArray);
    this.#point(this.#square, 0, 2, 0, 0, 0);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
  }
  /** What is drawn first, to know how near everything is to everything else. Half as fine as the picture. */
  #deep: { readonly shut: ReturnType<typeof program>; readonly even: ReturnType<typeof program>; made: { readonly wide: number; readonly high: number; readonly far: WebGLTexture; readonly first: WebGLTexture; readonly last: WebGLTexture; readonly frames: readonly WebGLFramebuffer[] } | null } | null = null;
  #rooms(wide: number, high: number) {
    const gl = this.#gl;
    const deep = this.#deep;
    if (deep === null) return null;
    if (deep.made !== null && deep.made.wide === wide && deep.made.high === high) return deep.made;
    if (deep.made !== null) { [deep.made.far, deep.made.first, deep.made.last].forEach((one) => gl.deleteTexture(one)); deep.made.frames.forEach((one) => gl.deleteFramebuffer(one)); }
    const texture = (inner: number, format: number, type: number) => { const it = gl.createTexture() as WebGLTexture; gl.bindTexture(gl.TEXTURE_2D, it); gl.texImage2D(gl.TEXTURE_2D, 0, inner, wide, high, 0, format, type, null); const soft = format === gl.DEPTH_COMPONENT ? gl.NEAREST : gl.LINEAR; for (const [key, to] of [[gl.TEXTURE_MIN_FILTER, soft], [gl.TEXTURE_MAG_FILTER, soft], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]] as const) gl.texParameteri(gl.TEXTURE_2D, key, to); return it; };
    const [far, first, last] = [texture(gl.DEPTH_COMPONENT24, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT), texture(gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE), texture(gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE)];
    const frames = [[last, far], [first, null], [last, null]].map(([ink, depth]) => { const it = gl.createFramebuffer() as WebGLFramebuffer; gl.bindFramebuffer(gl.FRAMEBUFFER, it); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, ink as WebGLTexture, 0); if (depth !== null) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depth as WebGLTexture, 0); return it; });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return (deep.made = { wide, high, far, first, last, frames });
  }
  dispose(): void {
    giveBack(this.#gl);
  }
  #fill(data: Float32Array<ArrayBuffer>): WebGLBuffer {
    const gl = this.#gl;
    const buffer = gl.createBuffer() as WebGLBuffer;
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    return buffer;
  }
  #point(buffer: WebGLBuffer, at: number, size: number, stride: number, offset: number, each: number) {
    const gl = this.#gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, size, gl.FLOAT, false, stride * 4, offset * 4);
    gl.vertexAttribDivisor(at, each);
  }

  load(molecule: Molecule): void {
    const gl = this.#gl;
    for (const old of [this.#atomList, this.#bondList]) if (old !== null) { gl.deleteVertexArray(old.array); [...old.buffers, old.state].forEach((one) => gl.deleteBuffer(one)); }
    const atoms = this.#fill(this.#atomData = new Float32Array(molecule.atoms.flatMap((atom) => [atom.x, atom.y, atom.z, ...colour(atom.symbol), radiusOf(atom)])));
    const array = gl.createVertexArray() as WebGLVertexArrayObject;
    gl.bindVertexArray(array);
    this.#point(this.#square, 0, 2, 0, 0, 0);
    this.#point(atoms, 1, 3, 7, 0, 1);
    this.#point(atoms, 2, 4, 7, 3, 1);
    const state = this.#fill(new Float32Array(molecule.atoms.length));
    this.#point(state, 3, 1, 0, 0, 1);
    this.#atomList = { array, buffers: [atoms], state, count: molecule.atoms.length };

    const near = neighbours(molecule);
    const which: number[] = [];
    const strands = molecule.bonds.flatMap((bond, i) => {
      const [a, b] = [molecule.atoms[bond.a], molecule.atoms[bond.b]];
      if (a === undefined || b === undefined) return [];
      const side = bond.order === 1 ? sideOf({ ...molecule, atoms: molecule.atoms }, [], bond.a, bond.b) : sideOf(molecule, near, bond.a, bond.b);
      // In a crystal these mark what is next to what, and are not pairs of electrons.
      const thick = molecule.lattice === undefined && bond.pull !== true ? [1, 0.62, 0.5][bond.order - 1] ?? 1 : 0.5;
      return ([[0], [-1, 1], [-1.25, 0, 1.25]][bond.order - 1] ?? [0]).flatMap((slot) => { which.push(i); return [a.x, a.y, a.z, b.x, b.y, b.z, ...side, ...colour(a.symbol), slot, ...colour(b.symbol), thick]; });
    });
    const bonds = this.#fill(this.#bondData = new Float32Array(strands));
    this.#ends = which.flatMap((i) => [molecule.bonds[i]?.a ?? 0, molecule.bonds[i]?.b ?? 0]);
    const second = gl.createVertexArray() as WebGLVertexArrayObject;
    gl.bindVertexArray(second);
    this.#point(this.#tube, 0, 3, 0, 0, 0);
    [[1, 3, 0], [2, 3, 3], [3, 3, 6], [4, 4, 9], [5, 4, 13]].forEach(([at = 0, size = 0, offset = 0]) => this.#point(bonds, at, size, 17, offset, 1));
    const lit = this.#fill(new Float32Array(which.length));
    this.#point(lit, 6, 1, 0, 0, 1);
    this.#bondList = { array: second, buffers: [bonds], state: lit, count: which.length, which };
    gl.bindVertexArray(null);
  }

  /** What is loaded, set aside so that something else can be, and taken up again. One card, and as many molecules as there are. */
  aside(): Aside {
    const it = { atoms: this.#atomList, bonds: this.#bondList, atomData: this.#atomData, bondData: this.#bondData, ends: this.#ends };
    [this.#atomList, this.#bondList, this.#atomData, this.#bondData, this.#ends] = [null, null, new Float32Array(0), new Float32Array(0), []];
    return it;
  }
  /** It is not wanted any more. */
  forget(aside: Aside): void { const gl = this.#gl; for (const old of [aside.atoms, aside.bonds]) if (old !== null) { gl.deleteVertexArray(old.array); [...old.buffers, old.state].forEach((one) => gl.deleteBuffer(one)); } }
  take(aside: Aside): void {
    [this.#atomList, this.#bondList, this.#atomData, this.#bondData, this.#ends] = [aside.atoms, aside.bonds, aside.atomData, aside.bondData, aside.ends];
  }
  /** Something to be seen through, round the atoms. Null takes it away. */
  wrap(skin: Skin | null): void {
    const gl = this.#gl;
    if (this.#skin !== null) { gl.deleteVertexArray(this.#skin.array); this.#skin.buffers.forEach((one) => gl.deleteBuffer(one)); this.#skin = null; }
    if (skin === null || skin.faces.length === 0) return;
    const array = gl.createVertexArray() as WebGLVertexArrayObject;
    gl.bindVertexArray(array);
    const corners = this.#fill(skin.corners);
    [0, 1, 2].forEach((one) => this.#point(corners, one, 3, 9, one * 3, 0));
    const faces = gl.createBuffer() as WebGLBuffer;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, faces);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, skin.faces, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    this.#skin = { array, buffers: [corners, faces], count: skin.faces.length };
  }

  /** The same atoms somewhere else. Only where they are is sent, which a thousand can bear sixty times a second. */
  move(at: ArrayLike<number>): void {
    const gl = this.#gl;
    const [atoms, bonds] = [this.#atomData, this.#bondData];
    for (let i = 0, n = atoms.length / 7; i < n; i += 1) for (let k = 0; k < 3; k += 1) atoms[i * 7 + k] = at[i * 3 + k] ?? 0;
    for (let i = 0, n = bonds.length / 17; i < n; i += 1) {
      const o = i * 17;
      const [a, b] = [(this.#ends[i * 2] ?? 0) * 3, (this.#ends[i * 2 + 1] ?? 0) * 3];
      let along = 0;
      let long = 0;
      for (let k = 0; k < 3; k += 1) { bonds[o + k] = at[a + k] ?? 0; bonds[o + 3 + k] = at[b + k] ?? 0; const d = (at[b + k] ?? 0) - (at[a + k] ?? 0); along += d * (bonds[o + 6 + k] ?? 0); long += d * d; }
      // The side it is drawn towards is kept square to it as it turns.
      let size = 0;
      for (let k = 0; k < 3; k += 1) { const v = (bonds[o + 6 + k] ?? 0) - (((at[b + k] ?? 0) - (at[a + k] ?? 0)) * along) / (long || 1); bonds[o + 6 + k] = v; size += v * v; }
      size = Math.sqrt(size);
      if (size < 0.05) { const least = [0, 1, 2].sort((p, q) => Math.abs((at[b + p] ?? 0) - (at[a + p] ?? 0)) - Math.abs((at[b + q] ?? 0) - (at[a + q] ?? 0)))[0] ?? 0; for (let k = 0; k < 3; k += 1) bonds[o + 6 + k] = k === least ? 1 : 0; } else for (let k = 0; k < 3; k += 1) bonds[o + 6 + k] = (bonds[o + 6 + k] ?? 0) / size;
    }
    for (const [list, data] of [[this.#atomList, atoms], [this.#bondList, bonds]] as const) { const buffer = list?.buffers[0]; if (buffer === undefined) continue; gl.bindBuffer(gl.ARRAY_BUFFER, buffer); gl.bufferSubData(gl.ARRAY_BUFFER, 0, data); }
  }

  /** 0 as it is, 1 chosen, 2 put in the shade, 3 what the rest is in, 4 the same where there is a crowd of it. */
  mark(atom: (i: number) => number, bond: (i: number) => number): void {
    const gl = this.#gl;
    const write = (buffer: WebGLBuffer, data: Float32Array<ArrayBuffer>) => { gl.bindBuffer(gl.ARRAY_BUFFER, buffer); gl.bufferSubData(gl.ARRAY_BUFFER, 0, data); };
    if (this.#atomList !== null) write(this.#atomList.state, Float32Array.from({ length: this.#atomList.count }, (_, i) => atom(i)));
    if (this.#bondList !== null) write(this.#bondList.state, Float32Array.from(this.#bondList.which, (i) => bond(i)));
  }

  paint({ eye, build, width, height, shift, reach, shown = 1 }: { eye: Eye; build: Build; width: number; height: number; shift: number; reach: number; /** How far the electrons have faded in. */ shown?: number }): void {
    const gl = this.#gl;
    // A wire has nothing to throw a shadow with. Nor has anything a hundred times further off than it is wide.
    const much = Math.min(1, Math.max(0, (Math.max(build[1], build[0] * 1.6) - 0.08) / 0.12));
    const rooms = much > 0 && this.#atomList !== null ? this.#rooms(Math.max(1, gl.drawingBufferWidth >> 1), Math.max(1, gl.drawingBufferHeight >> 1)) : null;
    let drawn: typeof rooms = null;
    const use = (it: { it: WebGLProgram; at: (name: string) => WebGLUniformLocation | null }) => {
      gl.useProgram(it.it);
      ['right', 'up', 'back'].forEach((name, i) => gl.uniform3f(it.at(name), eye.turn[i * 3] ?? 0, eye.turn[i * 3 + 1] ?? 0, eye.turn[i * 3 + 2] ?? 0));
      gl.uniform3f(it.at('target'), ...eye.target);
      gl.uniform4f(it.at('eye'), eye.away, width, height, shift);
      gl.uniform4f(it.at('build'), ...build);
      gl.uniform1f(it.at('reach'), reach);
      gl.uniform1i(it.at('shut'), 0);
      gl.uniform3f(it.at('shutIn'), 1 / gl.drawingBufferWidth, 1 / gl.drawingBufferHeight, drawn === null ? 0 : much);
    };
    if (rooms !== null && this.#deep !== null && this.#atomList !== null) {
      gl.disable(gl.BLEND);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.viewport(0, 0, rooms.wide, rooms.high);
      gl.bindFramebuffer(gl.FRAMEBUFFER, rooms.frames[0]!);
      gl.depthMask(true);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      if (this.#bondList !== null && this.#bondList.count > 0) { use(this.#bonds); gl.bindVertexArray(this.#bondList.array); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, this.#tubeCount, this.#bondList.count); }
      use(this.#atoms);
      gl.uniform1f(this.#atoms.at('halo'), 0);
      gl.bindVertexArray(this.#atomList.array);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.#atomList.count);
      gl.disable(gl.DEPTH_TEST);
      gl.depthMask(false);
      gl.bindVertexArray(this.#roomArray);
      for (const [it, frame] of [[this.#deep.shut, rooms.frames[1]!], [this.#deep.even, rooms.frames[2]!]] as const) {
        gl.useProgram(it.it);
        gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
        gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, rooms.far); gl.uniform1i(it.at('far_'), 1);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, it === this.#deep.even ? rooms.first : null); gl.uniform1i(it.at('from'), 0);
        gl.uniform4f(it.at('eye'), eye.away, width, height, shift);
        gl.uniform4f(it.at('pick'), 1 / rooms.wide, 1 / rooms.high, 0, 0);
        gl.uniform1f(it.at('wide_'), 1.1 + 1.5 * build[0]);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, null);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, rooms.last);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.enable(gl.DEPTH_TEST);
      drawn = rooms;
    }
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.disable(gl.BLEND);
    gl.depthMask(false);
    if (this.#bare) { gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); } else {
      gl.useProgram(this.#room.it);
      gl.uniform2f(this.#room.at('room'), width / height, (shift * 2) / width);
      gl.bindVertexArray(this.#roomArray);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.depthMask(true);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    if (this.#bondList !== null && this.#bondList.count > 0) {
      use(this.#bonds);
      gl.bindVertexArray(this.#bondList.array);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, this.#tubeCount, this.#bondList.count);
    }
    if (this.#atomList !== null) {
      use(this.#atoms);
      gl.uniform1f(this.#atoms.at('halo'), 0);
      gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
      gl.bindVertexArray(this.#atomList.array);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.#atomList.count);
      gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.depthMask(false);
      gl.uniform1f(this.#atoms.at('halo'), 1);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.#atomList.count);
      gl.depthMask(true);
    }
    if (this.#skin !== null && shown > 0) {
      use(this.#glass);
      gl.uniform1f(this.#glass.at('shown'), shown);
      gl.bindVertexArray(this.#skin.array);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.enable(gl.CULL_FACE);
      gl.depthMask(false);
      // The far wall first and then the near one, so neither has to be sorted.
      for (const inner of [1, 0]) {
        gl.cullFace(inner === 1 ? gl.FRONT : gl.BACK);
        gl.uniform1f(this.#glass.at('inner'), inner);
        gl.drawElements(gl.TRIANGLES, this.#skin.count, gl.UNSIGNED_INT, 0);
      }
      gl.depthMask(true);
      gl.disable(gl.CULL_FACE);
    }
    gl.bindVertexArray(null);
  }
}
