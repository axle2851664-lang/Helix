import { giveBack } from '../graphics/keepDrawing.js';
import { STUDIO } from '../molecular/studio/shaders.js';
import { posed, times, type Mat, type Piece, type Skin, type Solid } from '../../solid/solid.js';
import type { Style } from '../../solid/SolidDesk.js';
import { SURFACE } from './surfaces.js';

/** In half-heights: about 35 degrees from bottom to top. */
export const LENS = 3.17;
export interface Look { readonly turn: number; readonly tilt: number; readonly away: number; readonly pan: readonly [number, number] }
export interface Frame { readonly wide: number; readonly high: number; readonly middle: number; readonly up: number; readonly half: number }
/** From its own units to where half of it is one long, standing on the floor. */
export interface Fit { readonly mat: Mat; readonly by: number; readonly floor: number; readonly middle: readonly [number, number, number] }
export function fitOf(low: readonly number[], high: readonly number[]): Fit {
  const middle = [0, 1, 2].map((k) => (low[k]! + high[k]!) / 2) as [number, number, number];
  const by = 1 / (Math.hypot(high[0]! - low[0]!, high[1]! - low[1]!, high[2]! - low[2]!) / 2 || 1);
  return { by, middle, floor: ((low[1]! - high[1]!) / 2) * by, mat: Float64Array.of(by, 0, 0, 0, 0, by, 0, 0, 0, 0, by, 0, -middle[0] * by, -middle[1] * by, -middle[2] * by, 1) };
}
export function eyeOf({ turn, tilt, away, pan }: Look): { readonly eye: readonly [number, number, number]; readonly right: readonly number[]; readonly up: readonly number[]; readonly back: readonly number[] } {
  const back = [Math.sin(turn) * Math.cos(tilt), Math.sin(tilt), Math.cos(turn) * Math.cos(tilt)];
  const right = [Math.cos(turn), 0, -Math.sin(turn)];
  const up = [-Math.sin(tilt) * Math.sin(turn), Math.cos(tilt), -Math.sin(tilt) * Math.cos(turn)];
  return { back, right, up, eye: [0, 1, 2].map((k) => back[k]! * away + right[k]! * pan[0] + up[k]! * pan[1]) as [number, number, number] };
}
/** Where a place is on the picture, in its own pixels. */
export function onPicture(look: Look, frame: Frame, [x, y, z]: readonly number[]): readonly [number, number] {
  const { eye, right, up, back } = eyeOf(look);
  const v = [x! - eye[0], y! - eye[1], z! - eye[2]];
  const dot = (a: readonly number[]) => v[0]! * a[0]! + v[1]! * a[1]! + v[2]! * a[2]!;
  const deep = Math.max(1e-3, -dot(back));
  return [frame.middle + (dot(right) / deep) * LENS * frame.half, frame.up - (dot(up) / deep) * LENS * frame.half];
}

const KEY = [-0.5145, 0.7203, 0.4653] as const;
const PLACE = `#version 300 es
precision highp float;
layout(location=0) in vec3 at; layout(location=1) in vec3 out_; layout(location=2) in vec2 wrap; layout(location=3) in float open_;
uniform mat4 model, seen; out vec3 p, n, own; out vec2 uv; out float open;
void main() { vec4 q = model * vec4(at, 1.0); p = q.xyz; own = at; uv = wrap; open = open_; n = mat3(model) * out_; gl_Position = seen * q; }`;
const SHADE = `#version 300 es
precision highp float; in vec3 p; uniform vec4 cut; out vec4 ink; void main() { if (dot(p, cut.xyz) > cut.w) discard; ink = vec4(1.0); }`;
const HEAD = `#version 300 es
precision highp float;
precision highp sampler2DShadow;
precision highp sampler2D;
out vec4 ink;
uniform mat3 cam; uniform vec3 eye; uniform mat4 lamp; uniform sampler2DShadow shade; uniform vec4 view;
float sq(float x) { return x * x; }
const vec3 KEY = vec3(${KEY.join(', ')});
${STUDIO}
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.99, 78.23))) * 43758.5); }
uniform sampler2D deep;
/**
 * As from a lamp as large as a window: sharp where a thing stands on the floor, and softer
 * the further off what throws it is. How far off that is, is looked for first.
 */
float sunlit(vec3 p, vec3 n, float soft) {
  vec3 q = (lamp * vec4(p + n * 0.012, 1.0)).xyz * 0.5 + 0.5;
  if (q.x < 0.0 || q.y < 0.0 || q.x > 1.0 || q.y > 1.0 || q.z > 1.0) return 1.0;
  float a = hash(gl_FragCoord.xy) * 6.2831853, near = 0.0, many = 0.0;
  for (int i = 0; i < 12; i++) { float r = sqrt((float(i) + 0.5) / 12.0) * 0.045, t = a + float(i) * 2.3999632; float z = texture(deep, q.xy + vec2(cos(t), sin(t)) * r).r; if (z < q.z - 0.002) { near += z; many += 1.0; } }
  if (many < 0.5) return 1.0;
  float wide = clamp((q.z - near / many) * 0.34, 0.0011, 0.05) + soft * 0.12, s = 0.0;
  for (int i = 0; i < 24; i++) { float r = sqrt((float(i) + 0.5) / 24.0) * wide, t = a * 1.7 + float(i) * 2.3999632; s += texture(shade, vec3(q.xy + vec2(cos(t), sin(t)) * r, q.z - 0.0014 - wide * 0.05)); }
  return s / 24.0;
}
vec3 film(vec3 x) { return pow(clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0), vec3(1.0 / 2.2)); }`;
const THING = `${HEAD}${SURFACE}
in vec3 p, n, own; in vec2 uv; in float open;
uniform vec3 tint, glow; uniform vec4 made, cut; uniform vec2 how; uniform sampler2D picture; uniform float floor_, unit, best; uniform vec2 kind;
/** How much of a light as large as the sky comes off a surface that faces this way. */
vec3 sky(vec3 n) { return room(n, 1.0) * 0.62 + vec3(0.085, 0.078, 0.084) * (0.55 + 0.45 * n.y) + vec3(0.045, 0.016, 0.018) * max(0.0, -n.y); }
float ggx(float nh, float a) { float d = nh * nh * (a * a - 1.0) + 1.0; return a * a / (3.14159 * d * d); }
float smith(float nl, float nv, float a) { float k = a * 0.5; return 1.0 / max(1e-3, (nl * (1.0 - k) + k) * (nv * (1.0 - k) + k)) * 0.25; }
void main() {
  if (dot(p, cut.xyz) > cut.w) discard;
  vec3 d = normalize(p - eye), m = normalize(n);
  bool inside = !gl_FrontFacing;
  // The inside of its skin, seen where it is cut, is what it is filled with.
  if (inside && how.y > 0.5) { float stripe = smoothstep(0.35, 0.65, abs(fract((gl_FragCoord.x + gl_FragCoord.y) / 11.0) - 0.5) * 2.0); ink = vec4(film(mix(vec3(0.34, 0.016, 0.028), vec3(0.52, 0.035, 0.055), stripe)), 1.0); return; }
  if (dot(m, d) > 0.0) m = -m;
  Look s = Look(tint, made.x, made.y, kind.y, glow, 0.0, 0.0);
  if (how.x > 0.5) s.base *= pow(texture(picture, uv).rgb, vec3(2.2));
  float seen_ = clamp(open, 0.0, 1.0), through = made.z;
  int k = int(kind.x + 0.5);
  vec3 smooth_ = m;
  if (k > 0) {
    vec3 q = own * unit; float foot = length(fwidth(q)) * (best > 0.5 ? 0.6 : 1.7);
    dress(k, q, foot, seen_, s);
    // The slope of what stands out, and the surface leaned by that much.
    float here = high(k, q, m, foot);
    vec3 up;
    if (best > 0.5) { float e = max(0.05, foot * 0.9); up = (vec3(high(k, q + vec3(e, 0, 0), m, foot), high(k, q + vec3(0, e, 0), m, foot), high(k, q + vec3(0, 0, e), m, foot)) - here) / e; }
    // While it moves, from the points beside it on the screen, which are worked out anyway.
    else { vec3 a_ = dFdx(q), b_ = dFdy(q), r1 = cross(b_, m), r2 = cross(m, a_); float det = dot(a_, r1); up = (dFdx(here) * r1 + dFdy(here) * r2) * sign(det) / max(abs(det), 1e-6); }
    up -= m * dot(up, m); m = normalize(m - up * min(1.0, 1.1 / max(length(up), 1e-4)));
    if (dot(m, d) > -0.02) m = normalize(m - d * (dot(m, d) + 0.03));
  }
  vec3 base = s.base; float metal = s.metal, rough = clamp(s.rough, 0.03, 1.0);
  float face = clamp(-dot(m, d), 0.02, 1.0), ndl = dot(m, KEY), lit = sunlit(p, smooth_, 0.006);
  float low = smoothstep(0.0, 0.5, p.y - floor_), ao = seen_ * mix(0.55 + 0.45 * low, 1.0, max(0.0, m.y));
  // Light that has gone in comes out again a little way off, and redder for what it went through.
  vec3 into = pow(max(base, vec3(0.02)), vec3(0.45)) * s.soft, wrap = into * 0.52;
  vec3 sun = max(vec3(0.0), (vec3(ndl) + wrap) / (1.0 + wrap)) * mix(vec3(lit), vec3(lit) * 0.75 + 0.25 * sqrt(lit), s.soft);
  vec3 sun_ = LAMP * 0.92 * sun;
  // What is in a crease is lit by the crease, in its own colour, and not only dark.
  vec3 albedo = base * (1.0 - metal), deep_ = max(vec3(ao), ((ao * (2.0404 * albedo - 0.3324) + (-4.7951 * albedo + 0.6417)) * ao + (2.7552 * albedo + 0.6903)) * ao);
  vec3 c = albedo * (sun_ + sky(m) * deep_ + vec3(0.10, 0.006, 0.013) * max(0.0, dot(m, normalize(vec3(0.9, 0.2, -0.5)))) * ao);
  c += into * albedo * 0.30 * pow(max(0.0, dot(d, KEY)), 2.0) * lit;
  vec3 zero = mix(vec3(0.045), base, metal), back = reflect(d, m), half_ = normalize(KEY - d);
  float nh = max(0.0, dot(m, half_)), nl = max(0.0, ndl), a = max(0.012, rough * rough);
  vec3 fres = zero + (max(vec3(1.0 - rough), zero) - zero) * pow(1.0 - face, 5.0), keyed = zero + (1.0 - zero) * pow(1.0 - max(0.0, dot(half_, -d)), 5.0);
  // A mirror sees what is round it, and not what is in front of it, where a crease is in the way.
  float way = clamp(pow(face + ao, exp2(-16.0 * rough - 1.0)) - 1.0 + ao, 0.0, 1.0) * mix(0.35 + 0.65 * low, 1.0, smoothstep(-0.25, 0.25, back.y));
  c += fres * room(back, rough) * way + keyed * min(ggx(nh, a) * smith(nl, face, a), 24.0) * nl * lit * LAMP * 0.9;
  // A second, clear skin over it: varnish, glaze, or that it is wet.
  if (s.coat > 0.0) { float f = (0.04 + 0.96 * pow(1.0 - clamp(-dot(smooth_, d), 0.0, 1.0), 5.0)) * s.coat; vec3 w = normalize(mix(smooth_, m, 0.45)); c = c * (1.0 - f) + f * room(reflect(d, w), 0.06) * way + 0.05 * s.coat * min(ggx(max(0.0, dot(w, half_)), 0.02), 60.0) * max(0.0, dot(w, KEY)) * lit * LAMP * 0.3; }
  // Short hairs catch the light at the edge, whichever way it comes.
  if (s.fuzz > 0.0) c += base * s.fuzz * pow(1.0 - face, 3.0) * (sky(m) * 2.2 + LAMP * 0.35 * lit) * ao;
  c += s.glow;
  float cover = 1.0;
  if (through > 0.0) { cover = mix(1.0, 0.16, through) + 0.84 * pow(1.0 - face, 2.5); c = mix(c, c * 0.5 + fres * room(back, rough), through); cover = clamp(cover, 0.0, 1.0); }
  ink = vec4(film(c * 0.86) * cover, cover);
}`;
const WIRE = `#version 300 es
precision highp float; in vec3 p; uniform vec4 cut, colour; out vec4 ink; void main() { if (dot(p, cut.xyz) > cut.w) discard; ink = colour; }`;
const ROOM = `#version 300 es
layout(location=0) in vec2 at; void main() { gl_Position = vec4(at, 0.9999, 1.0); }`;
const ROOM_INK = `${HEAD}
uniform float floor_, grid;
void main() {
  vec2 q = (gl_FragCoord.xy - view.xy) / view.z;
  vec3 d = normalize(cam * vec3(q, -${LENS})), c = far(d);
  float t = d.y < -1e-4 ? (floor_ - eye.y) / d.y : -1.0;
  if (t > 0.0) {
    vec3 p = eye + d * t; float away = length(p.xz);
    float sun = sunlit(p, vec3(0.0, 1.0, 0.0), 0.012);
    vec3 g = vec3(0.020, 0.014, 0.016) * (LAMP * 0.8 * sun + 0.35) + room(reflect(d, vec3(0.0, 1.0, 0.0)), 0.5) * 0.045;
    // Squares a round number of millimetres wide, so that its size can be seen.
    vec2 w = abs(fract(p.xz / grid + 0.5) - 0.5) * grid / max(fwidth(p.xz), vec2(1e-5)); g += vec3(0.10, 0.035, 0.042) * (1.0 - smoothstep(0.0, 1.3, min(w.x, w.y))) * exp(-away * away * 0.16) * 0.55;
    c = mix(c, g, exp(-0.085 * away * away));
  }
  ink = vec4(film(c) + (hash(gl_FragCoord.xy) - 0.5) / 190.0, 1.0);
}`;
type Gl = WebGL2RenderingContext;
function program(gl: Gl, vertex: string, fragment: string) {
  const it = gl.createProgram()!;
  for (const [type, text] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) { const one = gl.createShader(type)!; gl.shaderSource(one, text); gl.compileShader(one); gl.attachShader(it, one); }
  gl.linkProgram(it);
  if (gl.getProgramParameter(it, gl.LINK_STATUS) !== true && !gl.isContextLost()) throw new Error(`The graphics card would not take it. ${[gl.getProgramInfoLog(it), ...(gl.getAttachedShaders(it) ?? []).map((one) => gl.getShaderInfoLog(one))].filter((one) => one).join(' ').slice(0, 500)}`);
  const had = new Map<string, WebGLUniformLocation | null>();
  return { it, at: (name: string) => { if (!had.has(name)) had.set(name, gl.getUniformLocation(it, name)); return had.get(name) ?? null; } };
}
interface Held { readonly piece: Piece; readonly array: WebGLVertexArrayObject; readonly count: number; readonly kind: number; readonly made: WebGLBuffer[]; lines: { readonly array: WebGLVertexArrayObject; readonly count: number } | null; picture: WebGLTexture | null; gone?: boolean }
const CLAY: Skin = { name: 'Clay', tint: [0.56, 0.47, 0.43], metal: 0, rough: 0.7, through: 0 };
const SEEN: Skin = { name: 'Glass', tint: [0.55, 0.62, 0.70], metal: 0, rough: 0.12, through: 0.8 };
const LAMPS = 2_048;

/** A thing in 3D, in a studio, with the light on it. */
export class SolidView {
  readonly #gl: Gl;
  readonly #thing; readonly #shade; readonly #wire; readonly #room;
  readonly #square: WebGLVertexArrayObject;
  readonly #far: WebGLTexture;
  readonly #under: WebGLFramebuffer;
  /** To ask the same picture how far off a thing is, and not only whether it is nearer. */
  readonly #plain: WebGLSampler;
  #held: Held[] = [];
  readonly #told: () => void;
  /** With nothing behind it and no floor, to be laid over something else. */
  readonly #bare: boolean;
  /** All that the card has, each by what it is of. */
  readonly #shelf = new Map<Solid, Held[]>();
  constructor(canvas: HTMLCanvasElement, told: () => void, bare = false) {
    this.#bare = bare;
    const gl = canvas.getContext('webgl2', { alpha: bare, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: true });
    if (gl === null) throw new Error('This computer\u2019s graphics cannot draw in 3D here.');
    this.#gl = gl;
    this.#told = told;
    this.#thing = program(gl, PLACE, THING);
    this.#shade = program(gl, PLACE, SHADE);
    this.#wire = program(gl, PLACE, WIRE);
    this.#room = program(gl, ROOM, ROOM_INK);
    this.#square = gl.createVertexArray()!;
    gl.bindVertexArray(this.#square);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    this.#far = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.#far);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, LAMPS, LAMPS, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
    for (const [key, to] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL]] as const) gl.texParameteri(gl.TEXTURE_2D, key, to);
    this.#plain = gl.createSampler()!;
    gl.samplerParameteri(this.#plain, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.samplerParameteri(this.#plain, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.samplerParameteri(this.#plain, gl.TEXTURE_COMPARE_MODE, gl.NONE);
    this.#under = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.#under);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.#far, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  dispose(): void { giveBack(this.#gl); }
  #put(data: Float32Array<ArrayBuffer>, at: number, wide: number): WebGLBuffer { const gl = this.#gl; const it = gl.createBuffer()!; gl.bindBuffer(gl.ARRAY_BUFFER, it); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, wide, gl.FLOAT, false, 0, 0); return it; }
  /** Several are kept, and this is the one to paint now. */
  use(solid: Solid): void {
    const had = this.#shelf.get(solid);
    if (had !== undefined) { this.#held = had; return; }
    this.#held = [];
    this.load(solid);
    this.#shelf.set(solid, this.#held);
  }
  /** All but these are let go of. */
  keepOnly(these: ReadonlySet<Solid>): void { for (const [solid, held] of this.#shelf) if (!these.has(solid)) { this.#shelf.delete(solid); this.#drop(held); if (this.#held === held) this.#held = []; } }
  #drop(all: readonly Held[]): void {
    const gl = this.#gl;
    for (const old of all) { old.gone = true; gl.deleteVertexArray(old.array); old.made.forEach((one) => gl.deleteBuffer(one)); if (old.lines !== null) gl.deleteVertexArray(old.lines.array); if (old.picture !== null) gl.deleteTexture(old.picture); }
  }
  load(solid: Solid): void {
    this.#drop(this.#held);
    const gl = this.#gl;
    this.#held = solid.pieces.map((piece) => {
      const array = gl.createVertexArray()!;
      gl.bindVertexArray(array);
      const made = [this.#put(piece.at, 0, 3), this.#put(piece.out, 1, 3), ...(piece.open === undefined ? [] : [this.#put(piece.open, 3, 1)]), ...(piece.wrap === null ? [] : [this.#put(piece.wrap, 2, 2)])];
      const faces = gl.createBuffer()!;
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, faces);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, piece.faces, gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      const held: Held = { piece, array, count: piece.faces.length, kind: gl.UNSIGNED_INT, made: [...made, faces], lines: null, picture: null };
      if (piece.skin.picture !== undefined && piece.wrap !== null) void createImageBitmap(piece.skin.picture).then((image) => {
        if (gl.isContextLost() || held.gone === true) return;
        held.picture = gl.createTexture()!;
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, held.picture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        this.#told();
      }, () => undefined);
      return held;
    });
  }
  #lines(held: Held): { readonly array: WebGLVertexArrayObject; readonly count: number } {
    if (held.lines !== null) return held.lines;
    const gl = this.#gl;
    const { faces } = held.piece;
    const all = new Uint32Array(faces.length * 2);
    for (let f = 0; f < faces.length; f += 3) all.set([faces[f]!, faces[f + 1]!, faces[f + 1]!, faces[f + 2]!, faces[f + 2]!, faces[f]!], f * 2);
    const array = gl.createVertexArray()!;
    gl.bindVertexArray(array);
    gl.bindBuffer(gl.ARRAY_BUFFER, held.made[0]!);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    const buffer = gl.createBuffer()!;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, all, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    held.made.push(buffer);
    return (held.lines = { array, count: all.length });
  }
  /** `cut` is a way and how far along it, where it has been fitted. `grid` is how wide a square of the floor is there. */
  paint(solid: Solid, fit: Fit, look: Look, frame: Frame, how: { readonly style: Style; readonly stuff: Skin | null; readonly cut: readonly [number, number, number, number] | null; readonly motion: number | null; readonly seconds: number; readonly grid: number; /** Held still, it is worth a moment to have it as good as it can be. */ readonly best?: boolean; /** Millimetres in one of its own units, for how large its pores and its grain are. */ readonly unit?: number }): void {
    const gl = this.#gl;
    const mats = posed(solid, how.motion === null ? null : solid.motions[how.motion] ?? null, how.seconds).map((one) => Float32Array.from(times(fit.mat, one)));
    const { eye, right, up, back } = eyeOf(look);
    const [near, far] = [Math.max(0.02, look.away - 3), look.away + 30];
    const [a, b] = [(LENS * frame.half * 2) / frame.wide, (LENS * frame.half * 2) / frame.high];
    const [sx, sy] = [(frame.middle / frame.wide) * 2 - 1, 1 - (frame.up / frame.high) * 2];
    const dot = (v: readonly number[]) => v[0]! * eye[0] + v[1]! * eye[1] + v[2]! * eye[2];
    const rows = [[a * right[0]! - sx * back[0]!, a * right[1]! - sx * back[1]!, a * right[2]! - sx * back[2]!, -a * dot(right) + sx * dot(back)], [b * up[0]! - sy * back[0]!, b * up[1]! - sy * back[1]!, b * up[2]! - sy * back[2]!, -b * dot(up) + sy * dot(back)], [0, 1, 2].map((k) => -((near + far) / (far - near)) * back[k]!).concat([((near + far) / (far - near)) * dot(back) - (2 * near * far) / (far - near)]), [-back[0]!, -back[1]!, -back[2]!, dot(back)]];
    const seen = Float32Array.from({ length: 16 }, (_, i) => rows[i % 4]![(i / 4) | 0]!);
    // From the lamp, all of it and its shadow.
    const side = [KEY[2], 0, -KEY[0]].map((v) => v / Math.hypot(KEY[0], KEY[2]));
    const over = [KEY[1] * side[2]!, KEY[2] * side[0]! - KEY[0] * side[2]!, -KEY[1] * side[0]!];
    const wide = 1.9;
    const lamp = Float32Array.of(side[0]! / wide, over[0]! / wide, -KEY[0] / 4, 0, side[1]! / wide, over[1]! / wide, -KEY[1] / 4, 0, side[2]! / wide, over[2]! / wide, -KEY[2] / 4, 0, 0, 0, 0, 1);
    const cut = how.cut ?? [0, 0, 0, 1];
    const place = (it: ReturnType<typeof program>, m: Float32Array, to: Float32Array) => { gl.uniformMatrix4fv(it.at('model'), false, m); gl.uniformMatrix4fv(it.at('seen'), false, to); gl.uniform4f(it.at('cut'), cut[0], cut[1], cut[2], cut[3]); };
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.#under);
    gl.viewport(0, 0, LAMPS, LAMPS);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.disable(gl.BLEND);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.#shade.it);
    gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.5, 3);
    for (const one of this.#held) { if (how.style === 'glass' || one.piece.skin.through > 0.5) continue; place(this.#shade, mats[one.piece.node]!, lamp); gl.bindVertexArray(one.array); gl.drawElements(gl.TRIANGLES, one.count, one.kind, 0); }
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, frame.wide, frame.high);
    gl.clearColor(0, 0, 0, this.#bare ? 0 : 1);
    gl.clear(gl.DEPTH_BUFFER_BIT | gl.COLOR_BUFFER_BIT);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.#far);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.#far);
    gl.bindSampler(2, this.#plain);
    gl.activeTexture(gl.TEXTURE0);
    // All that says nothing of it is out in the open.
    gl.vertexAttrib1f(3, 1);
    const light = (it: ReturnType<typeof program>) => { gl.useProgram(it.it); gl.uniformMatrix3fv(it.at('cam'), false, [...right, ...up, ...back]); gl.uniform3f(it.at('eye'), ...eye); gl.uniformMatrix4fv(it.at('lamp'), false, lamp); gl.uniform1i(it.at('shade'), 0); gl.uniform1i(it.at('deep'), 2); gl.uniform1f(it.at('floor_'), fit.floor); gl.uniform4f(it.at('view'), frame.middle, frame.high - frame.up, frame.half, 0); };
    light(this.#room);
    gl.uniform1f(this.#room.at('grid'), how.grid);
    gl.depthMask(false);
    gl.bindVertexArray(this.#square);
    if (!this.#bare) gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.depthMask(true);
    light(this.#thing);
    gl.uniform1i(this.#thing.at('picture'), 1);
    const skin = (one: Held): Skin => how.stuff ?? (how.style === 'clay' || how.style === 'wire' ? CLAY : how.style === 'glass' ? SEEN : one.piece.skin);
    const draw = (one: Held) => {
      const it = skin(one);
      place(this.#thing, mats[one.piece.node]!, seen);
      gl.uniform3f(this.#thing.at('tint'), ...it.tint);
      gl.uniform3f(this.#thing.at('glow'), ...(it.glow ?? [0, 0, 0]));
      gl.uniform4f(this.#thing.at('made'), it.metal, it.rough, it.through, 0);
      gl.uniform2f(this.#thing.at('kind'), it.kind ?? 0, it.soft ?? 0);
      gl.uniform1f(this.#thing.at('unit'), how.unit ?? 1);
      gl.uniform1f(this.#thing.at('best'), how.best === true ? 1 : 0);
      const wrapped = one.picture !== null && it === one.piece.skin;
      gl.uniform2f(this.#thing.at('how'), wrapped ? 1 : 0, how.cut === null || it.through > 0 ? 0 : 1);
      if (wrapped) { gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, one.picture); gl.activeTexture(gl.TEXTURE0); }
      gl.bindVertexArray(one.array);
      gl.drawElements(gl.TRIANGLES, one.count, one.kind, 0);
    };
    if (how.style !== 'wire') {
      // How near everything is first, and then what it looks like only where it is to be seen.
      gl.colorMask(false, false, false, false);
      gl.useProgram(this.#shade.it);
      for (const one of this.#held) if (skin(one).through <= 0) { place(this.#shade, mats[one.piece.node]!, seen); gl.bindVertexArray(one.array); gl.drawElements(gl.TRIANGLES, one.count, one.kind, 0); }
      gl.colorMask(true, true, true, true);
      gl.useProgram(this.#thing.it);
      for (const one of this.#held) if (skin(one).through <= 0) draw(one);
    }
    const clear = this.#held.filter((one) => skin(one).through > 0);
    if (clear.length > 0 && how.style !== 'wire') {
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); gl.enable(gl.CULL_FACE);
      // The far side of it first, and then the near.
      for (const face of [gl.FRONT, gl.BACK]) { gl.cullFace(face); clear.forEach(draw); }
      gl.disable(gl.CULL_FACE); gl.depthMask(true); gl.disable(gl.BLEND);
    }
    if (how.style === 'wire') {
      gl.useProgram(this.#wire.it);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      for (const one of this.#held) { const lines = this.#lines(one); place(this.#wire, mats[one.piece.node]!, seen); const dim = Math.max(0.16, Math.min(0.75, 9_000 / one.count)); gl.uniform4f(this.#wire.at('colour'), dim, 0.36 * dim, 0.42 * dim, dim); gl.bindVertexArray(lines.array); gl.drawElements(gl.LINES, lines.count, gl.UNSIGNED_INT, 0); }
      gl.disable(gl.BLEND);
    }
    gl.bindVertexArray(null);
  }
}
