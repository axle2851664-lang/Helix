import { giveBack } from '../graphics/keepDrawing.js';
import type { View } from '../../earth/EarthDesk.js';
import { overhead } from '../../earth/sun.js';

const RAD = Math.PI / 180;
/** Of half the picture's height, how far off the eye's plane is: about 40 degrees from bottom to top. */
export const LENS = 2.747;
const RADIUS = 6_371;
/** From the middle of the Earth to the eye, where the Earth is one across. */
export const awayOf = (tall: number): number => 1 + (tall * LENS) / (2 * RADIUS);
export const spotOn = (latitude: number, longitude: number): readonly [number, number, number] => [Math.cos(latitude * RAD) * Math.sin(longitude * RAD), Math.sin(latitude * RAD), Math.cos(latitude * RAD) * Math.cos(longitude * RAD)];
export interface Cam { readonly right: readonly number[]; readonly up: readonly number[]; readonly back: readonly number[]; readonly away: number }
export function camOf({ latitude, longitude, tall }: View): Cam {
  const back = spotOn(latitude, longitude);
  return { back, right: [Math.cos(longitude * RAD), 0, -Math.sin(longitude * RAD)], up: [-Math.sin(latitude * RAD) * Math.sin(longitude * RAD), Math.cos(latitude * RAD), -Math.sin(latitude * RAD) * Math.cos(longitude * RAD)], away: awayOf(tall) };
}
/** Where a place is on the picture, in half-heights from its middle. Null round the other side. */
export function seenAt(cam: Cam, latitude: number, longitude: number, high = 1): readonly [number, number] | null {
  const p = spotOn(latitude, longitude).map((one) => one * high);
  const dot = (v: readonly number[]) => p[0]! * v[0]! + p[1]! * v[1]! + p[2]! * v[2]!;
  const towards = dot(cam.back);
  if (towards * cam.away < 1 && high * high - towards * towards < 1) return null;
  const deep = cam.away - towards;
  return [(dot(cam.right) / deep) * LENS, (dot(cam.up) / deep) * LENS];
}
/** What place is under a point of the picture. Null out in space. */
export function placeAt(cam: Cam, x: number, y: number): { readonly latitude: number; readonly longitude: number } | null {
  const size = Math.hypot(x, y, LENS);
  const d = [0, 1, 2].map((i) => (cam.right[i]! * x + cam.up[i]! * y - cam.back[i]! * LENS) / size);
  const o = cam.back.map((one) => one * cam.away);
  const b = o[0]! * d[0]! + o[1]! * d[1]! + o[2]! * d[2]!;
  const h = b * b - (cam.away * cam.away - 1);
  if (h < 0) return null;
  const t = -b - Math.sqrt(h);
  const p = [0, 1, 2].map((i) => o[i]! + d[i]! * t);
  return { latitude: Math.asin(Math.max(-1, Math.min(1, p[1]!))) / RAD, longitude: Math.atan2(p[0]!, p[2]!) / RAD };
}

const INK = `#version 300 es
precision highp float;
out vec4 ink;
uniform vec4 view; // middle across and up, half its height, clouds
uniform vec3 right, up, back, sun;
uniform float away, drift, spark;
uniform sampler2D day, night, high, water, cloud;
const float PI = 3.14159265;
float hash(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
/** Where the picture's two edges meet, a naive step across would be the whole world wide. */
struct Map { vec2 at, dx, dy; };
Map lay(vec3 p) { vec2 a = vec2(atan(p.x, p.z) / (2.0 * PI) + 0.5, 0.5 - asin(clamp(p.y, -1.0, 1.0)) / PI); float b = fract(a.x + 0.5) - 0.5; vec2 dx = dFdx(a), dy = dFdy(a); float ex = dFdx(b), ey = dFdy(b); if (abs(ex) < abs(dx.x)) dx.x = ex; if (abs(ey) < abs(dy.x)) dy.x = ey; return Map(a, dx, dy); }
vec3 look(sampler2D s, Map m) { return textureGrad(s, m.at, m.dx, m.dy).rgb; }
void main() {
  vec2 q = (gl_FragCoord.xy - view.xy) / view.z;
  vec3 d = normalize(right * q.x + up * q.y - back * ${LENS}), o = back * away;
  float b = dot(o, d), c = dot(o, o) - 1.0, h = b * b - c;
  vec3 near = o - d * b; float miss = length(near);
  vec3 p = h > 0.0 ? normalize(o + d * (-b - sqrt(h))) : normalize(near);
  Map m = lay(p);
  vec3 colour;
  if (h > 0.0) {
    float face = dot(p, -d), lit = dot(p, sun);
    float e = 1.0 / 1024.0;
    float here = textureGrad(high, m.at, m.dx, m.dy).r;
    vec3 east = normalize(vec3(p.z, 0.0, -p.x) + 1e-6), north = cross(p, east);
    // Where the land rises it catches the light on one side. It is drawn steeper than it is.
    vec2 slope = vec2(textureGrad(high, m.at + vec2(e, 0.0), m.dx, m.dy).r - here, textureGrad(high, m.at - vec2(0.0, e), m.dx, m.dy).r - here) * 5.5;
    vec3 n = normalize(p - east * slope.x - north * slope.y);
    vec3 ground = pow(look(day, m), vec3(2.2)) * 1.25;
    float wet = look(water, m).r;
    float light = smoothstep(-0.10, 0.22, lit), shade = mix(light, max(0.0, dot(n, sun)) * 1.15 + 0.06, 0.55) * smoothstep(-0.12, 0.05, lit);
    Map w = m; w.at.x += drift;
    float over = look(cloud, w).r * view.w;
    Map s = w; s.at += vec2(dot(east, sun), -dot(north, sun)) * -0.0016;
    ground *= 1.0 - 0.45 * look(cloud, s).r * view.w;
    colour = ground * shade;
    vec3 halfway = normalize(sun - d);
    colour += vec3(1.0, 0.86, 0.66) * wet * (pow(max(0.0, dot(n, halfway)), 70.0) * 0.42 + pow(max(0.0, dot(p, halfway)), 12.0) * 0.05) * light;
    colour = mix(colour, vec3(0.94, 0.95, 0.97) * (shade * 1.05 + 0.012), over * 0.92);
    // The lamps come on as it gets dark.
    // Only what is yellow is a lamp. Snow and sand are blue in that picture, by the light of the moon.
    vec3 lamp = look(night, m); float glow = max(0.0, lamp.r - lamp.b * 0.72);
    colour += (vec3(1.0, 0.66, 0.30) * pow(glow, 1.5) * 3.4 + vec3(0.012, 0.018, 0.036) * look(day, m).g) * smoothstep(0.08, -0.14, lit) * (1.0 - over * 0.8);
    float dusk = exp(-90.0 * lit * lit);
    colour += vec3(0.55, 0.13, 0.05) * dusk * 0.10;
    float haze = pow(1.0 - max(0.0, face), 3.2);
    colour = mix(colour, mix(vec3(0.010, 0.016, 0.040), vec3(0.20, 0.43, 0.95), smoothstep(-0.25, 0.35, lit)), haze * 0.82);
  } else {
    float up_ = miss - 1.0, lit = dot(p, sun);
    float air = exp(-up_ * 62.0) * smoothstep(-0.30, 0.30, lit) + exp(-up_ * 240.0) * 0.5 * smoothstep(-0.6, 0.0, lit);
    colour = mix(vec3(0.16, 0.38, 0.95), vec3(0.90, 0.34, 0.14), exp(-26.0 * (lit + 0.06) * (lit + 0.06)) * 0.75) * air * 0.85;
    vec3 cell = floor(d * 210.0); float star = step(0.9984, hash(cell)) * smoothstep(0.62, 0.0, length(fract(d * 210.0) - 0.5) * 1.5);
    colour += star * (0.25 + 0.75 * hash(cell + 3.0)) * mix(vec3(1.0, 0.82, 0.74), vec3(0.75, 0.85, 1.0), hash(cell + 9.0)) * spark;
    colour += vec3(0.055, 0.004, 0.012) * exp(-1.4 * length(q - vec2(0.9, -0.5)));
  }
  colour = clamp((colour * (2.51 * colour + 0.03)) / (colour * (2.43 * colour + 0.59) + 0.14), 0.0, 1.0);
  ink = vec4(pow(colour, vec3(1.0 / 2.2)) + (hash(vec3(gl_FragCoord.xy, 1.0)) - 0.5) / 200.0, 1.0);
}`;
const LINES = `#version 300 es
layout(location=0) in vec2 at; uniform vec3 right, up, back; uniform vec4 frame; uniform float away; out float face;
void main() { vec2 r = at * ${RAD}; vec3 p = vec3(cos(r.y) * sin(r.x), sin(r.y), cos(r.y) * cos(r.x)) * 1.0006; float deep = away - dot(p, back); face = dot(p, back) - 1.0 / away; gl_Position = vec4((dot(p, right) * ${LENS} * frame.z + frame.x * deep) , (dot(p, up) * ${LENS} * frame.w + frame.y * deep), 0.0, deep); }`;
const LINES_INK = `#version 300 es
precision highp float; in float face; uniform vec4 colour; out vec4 ink; void main() { if (face < 0.0) discard; ink = vec4(colour.rgb * colour.a, colour.a) * smoothstep(0.0, 0.08, face); }`;

type Gl = WebGL2RenderingContext;
function program(gl: Gl, vertex: string, fragment: string): { readonly it: WebGLProgram; readonly at: (name: string) => WebGLUniformLocation | null } {
  const it = gl.createProgram()!;
  for (const [type, text] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) { const one = gl.createShader(type)!; gl.shaderSource(one, text); gl.compileShader(one); gl.attachShader(it, one); }
  gl.linkProgram(it);
  if (gl.getProgramParameter(it, gl.LINK_STATUS) !== true && !gl.isContextLost()) throw new Error(`The graphics card would not take it. ${[gl.getProgramInfoLog(it), ...(gl.getAttachedShaders(it) ?? []).map((one) => gl.getShaderInfoLog(one))].filter((one) => one).join(' ').slice(0, 500)}`);
  const had = new Map<string, WebGLUniformLocation | null>();
  return { it, at: (name) => { if (!had.has(name)) had.set(name, gl.getUniformLocation(it, name)); return had.get(name) ?? null; } };
}
/** A list of lines, each from one point to the next, for drawing all at once. */
export function pairs(lines: readonly Float32Array[]): Float32Array<ArrayBuffer> {
  const out = new Float32Array(lines.reduce((sum, one) => sum + Math.max(0, one.length - 2) * 2, 0));
  let k = 0;
  // Not along the edge of a shape that is closed over a pole, which is nobody's border.
  for (const line of lines) for (let i = 0; i + 3 < line.length; i += 2) { if (Math.abs(line[i + 1]!) > 89.99 || Math.abs(line[i + 3]!) > 89.99) continue; out[k] = line[i]!; out[k + 1] = line[i + 1]!; out[k + 2] = line[i + 2]!; out[k + 3] = line[i + 3]!; k += 4; }
  return out.slice(0, k);
}

/** The Earth as it is at this moment: which side the sun is on, and the lamps on the other. */
export class Globe {
  readonly #gl: Gl;
  readonly #ground; readonly #lines;
  readonly #square: WebGLVertexArrayObject;
  readonly #borders: { array: WebGLVertexArrayObject; buffer: WebGLBuffer; count: number }[] = [];
  readonly #pictures: readonly WebGLTexture[];
  /** How many of the five pictures are in. */
  loaded = 0;
  constructor(canvas: HTMLCanvasElement, onLoad: () => void) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: true, powerPreference: 'high-performance' });
    if (gl === null) throw new Error('This computer\u2019s graphics cannot draw in 3D here.');
    this.#gl = gl;
    this.#ground = program(gl, '#version 300 es\nlayout(location=0) in vec2 at; void main() { gl_Position = vec4(at, 0.0, 1.0); }', INK);
    this.#lines = program(gl, LINES, LINES_INK);
    this.#square = gl.createVertexArray()!;
    gl.bindVertexArray(this.#square);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    const fine = gl.getExtension('EXT_texture_filter_anisotropic');
    this.#pictures = ['day', 'night', 'height', 'water', 'clouds'].map((name) => {
      const it = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, it);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(name === 'day' ? [8, 14, 30, 255] : [0, 0, 0, 255]));
      const image = new Image();
      image.onload = () => {
        if (gl.isContextLost()) return;
        gl.bindTexture(gl.TEXTURE_2D, it);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
        gl.generateMipmap(gl.TEXTURE_2D);
        for (const [key, to] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.REPEAT], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]] as const) gl.texParameteri(gl.TEXTURE_2D, key, to);
        if (fine !== null) gl.texParameteri(gl.TEXTURE_2D, fine.TEXTURE_MAX_ANISOTROPY_EXT, 8);
        this.loaded += 1;
        onLoad();
      };
      image.src = `./earth/${name}.jpg`;
      return it;
    });
  }
  dispose(): void { giveBack(this.#gl); }
  /** Borders, as 0, and the one that is chosen, as 1. */
  lines(which: 0 | 1, all: Float32Array<ArrayBuffer>): void {
    const gl = this.#gl;
    const had = this.#borders[which];
    const [array, buffer] = had === undefined ? [gl.createVertexArray()!, gl.createBuffer()!] : [had.array, had.buffer];
    gl.bindVertexArray(array);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, all, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    this.#borders[which] = { array, buffer, count: all.length / 2 };
  }
  paint(view: View, frame: { readonly wide: number; readonly high: number; /** The middle of the free room, and half of how tall it is. */ readonly middle: number; readonly up: number; readonly half: number }, when: Date, { clouds, borders }: { readonly clouds: boolean; readonly borders: boolean }): void {
    const gl = this.#gl;
    const cam = camOf(view);
    gl.viewport(0, 0, frame.wide, frame.high);
    const both = (it: { readonly at: (name: string) => WebGLUniformLocation | null }) => { for (const key of ['right', 'up', 'back'] as const) gl.uniform3f(it.at(key), cam[key][0]!, cam[key][1]!, cam[key][2]!); gl.uniform1f(it.at('away'), cam.away); };
    gl.disable(gl.BLEND);
    gl.useProgram(this.#ground.it);
    both(this.#ground);
    const sun = overhead(when);
    gl.uniform3f(this.#ground.at('sun'), ...spotOn(sun.latitude, sun.longitude));
    gl.uniform4f(this.#ground.at('view'), frame.middle, frame.high - frame.up, frame.half, clouds ? Math.max(0, Math.min(1, (view.tall - 3_200) / 4_500)) : 0);
    gl.uniform1f(this.#ground.at('drift'), (when.getTime() / 8.64e7 / 9) % 1);
    gl.uniform1f(this.#ground.at('spark'), 1);
    this.#pictures.forEach((one, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, one); gl.uniform1i(this.#ground.at(['day', 'night', 'high', 'water', 'cloud'][i]!), i); });
    gl.bindVertexArray(this.#square);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(this.#lines.it);
    both(this.#lines);
    gl.uniform4f(this.#lines.at('frame'), (frame.middle / frame.wide) * 2 - 1, 1 - (frame.up / frame.high) * 2, (frame.half * 2) / frame.wide, (frame.half * 2) / frame.high);
    this.#borders.forEach((one, which) => {
      if (one.count === 0 || (which === 0 && !borders)) return;
      if (which === 0) gl.uniform4f(this.#lines.at('colour'), 1, 0.92, 0.9, 0.26); else gl.uniform4f(this.#lines.at('colour'), 1, 0.22, 0.3, 1);
      gl.bindVertexArray(one.array);
      gl.drawArrays(gl.LINES, 0, one.count);
    });
    gl.bindVertexArray(null);
  }
}
