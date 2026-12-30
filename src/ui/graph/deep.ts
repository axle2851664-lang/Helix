import { HALF, type Body, type Camera, type Lens, type Point, type Space } from '../../galaxy/space.js';
import { hashUnit } from '../../vault/layout.js';
import { rgb, tile } from './sky.js';

/**
 * The galaxy in three dimensions, painted by the graphics card.
 *
 * Every star is one point in one list that the card is given once. Turning the
 * whole of it is then a matter of telling the card where the eye is, so it
 * costs this page the same whether there are fifty or six thousand.
 */
const SHARED = `#version 300 es
precision highp float;
uniform vec3 eye, right, up, ahead;
uniform vec4 view; // width, height, focal, shift
uniform float time, ratio;
vec4 place(vec3 at, out float deep) {
  vec3 from = at - eye;
  deep = dot(from, ahead);
  float x = (dot(from, right) * view.z / max(deep, 1.0) + view.w) * 2.0 / view.x;
  float y = dot(from, up) * view.z / max(deep, 1.0) * 2.0 / view.y;
  float near = 4.0, far = 60000.0;
  float z = (far + near) / (far - near) - 2.0 * far * near / ((far - near) * max(deep, near));
  return deep < near ? vec4(2.0, 2.0, 2.0, 1.0) : vec4(x, y, z, 1.0);
}`;

const STARS = `${SHARED}
layout(location=0) in vec3 at;
layout(location=1) in vec3 colour;
layout(location=2) in vec4 kind; // radius, what it is, which picture, phase
layout(location=3) in float dim;
uniform float solid, far0;
flat out vec4 what; out vec3 tint; out float light;
void main() {
  float deep; gl_Position = place(at, deep);
  float r = kind.x * view.z / max(deep, 1.0);
  float twinkle = 0.8 + 0.2 * sin(time * (0.9 + kind.w * 1.7) + kind.w * 40.0);
  float fade = clamp(1.35 - deep / far0, 0.35, 1.0);
  bool body = kind.y > 0.5 && (kind.y < 1.5 || r > (kind.y > 2.5 ? 6.0 : 3.4));
  float size;
  if (solid > 0.5) {
    size = body ? 2.0 * max(r, kind.y < 1.5 ? 3.2 : r) : 0.0;
    light = dim > 0.5 ? 0.16 : 1.0;
  } else {
    size = body ? max(r, 3.2) * (kind.y < 1.5 ? 5.4 : 4.6) : max(3.6, r * 5.4);
    light = (dim > 0.5 ? 0.09 : (body ? 0.55 : r < 1.2 ? 0.8 : 1.0)) * twinkle * fade;
    if (r > 60.0) light *= 60.0 / r;
  }
  what = vec4(kind.yz, body ? 1.0 : 0.0, dim);
  tint = colour;
  if (size <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  gl_PointSize = min(size * ratio, 1000.0);
}`;
const STARS_INK = `#version 300 es
precision highp float;
flat in vec4 what; in vec3 tint; in float light;
uniform float solid; uniform sampler2D pictures;
out vec4 ink;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float d = length(p);
  if (d > 1.0) discard;
  if (solid > 0.5) {
    float edge = 1.0 - smoothstep(0.93, 1.0, d);
    vec3 c;
    float depth = sqrt(max(0.0, 1.0 - d * d));
    if (what.x < 1.5) {
      // A small sun, lit from up and to the left, with a bright rim.
      float lit = max(0.0, dot(vec3(p.x, -p.y, depth), normalize(vec3(-0.5, 0.6, 0.65))));
      c = tint * (0.22 + 0.95 * lit) + vec3(1.0) * pow(lit, 14.0) * 0.8 + tint * pow(1.0 - depth, 3.0) * 0.5;
    } else {
      vec2 cell = vec2(mod(what.y, 16.0), floor(what.y / 16.0));
      vec4 t = texture(pictures, (cell + gl_PointCoord) / 16.0);
      c = t.rgb * (0.82 + 0.25 * depth); edge *= t.a;
    }
    if (edge < 0.02) discard;
    // One seen through because it was not searched for is not solid either.
    edge *= light;
    ink = vec4(c * edge, edge);
    return;
  }
  float halo = pow(1.0 - d, 2.6);
  float core = what.z > 0.5 ? 0.0 : 1.0 - smoothstep(0.1, 0.24, d);
  ink = vec4((tint * halo * 0.8 + mix(tint, vec3(1.0), 0.62) * core * 0.9) * light, 0.0);
}`;

const GAS = `${SHARED}
layout(location=0) in vec2 corner;
layout(location=1) in vec4 at; // and how wide
layout(location=2) in vec4 colour; // and how strong
layout(location=3) in float seed;
out vec2 p; out vec4 tint; flat out float s;
void main() {
  float deep; vec4 middle = place(at.xyz, deep);
  float r = at.w * view.z / max(deep, 1.0);
  // Close to, it is only a colour over everything, so it thins out.
  float close = smoothstep(at.w * 0.25, at.w * 1.6, deep);
  p = corner; s = seed; tint = vec4(colour.rgb, colour.a * close);
  gl_Position = close <= 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : vec4(middle.xy + corner * r * 2.0 / view.xy, 0.999, 1.0);
}`;
const GAS_INK = `#version 300 es
precision highp float;
in vec2 p; in vec4 tint; flat in float s;
uniform sampler2D noise; uniform float time, sun;
out vec4 ink;
void main() {
  float d = length(p);
  if (d > 1.0) discard;
  if (sun > 0.5) {
    float a = atan(p.y, p.x);
    float rays = texture(noise, vec2(a * 0.318, time * 0.012 + d * 0.15)).r;
    float glow = pow(1.0 - d, 2.4) * (0.75 + 0.7 * rays);
    // The body of it, solid, with the light round it and not over it.
    float body = 1.0 - smoothstep(0.135, 0.15, d);
    float depth = sqrt(max(0.0, 1.0 - d * d * 44.0));
    float lit = max(0.0, dot(vec3(p * 6.6, depth), normalize(vec3(-0.45, 0.6, 0.7))));
    vec3 orb = tint.rgb * (0.4 + 0.75 * lit) + vec3(1.0) * pow(lit, 16.0) * 0.55 + vec3(1.0, 0.5, 0.45) * pow(1.0 - depth, 3.0) * 0.7;
    ink = vec4(mix(tint.rgb * glow * 1.25, orb, body) * tint.a, body);
    return;
  }
  vec2 q = p * 0.26 + vec2(s, s * 1.7);
  float n = texture(noise, q).r * 0.7 + texture(noise, q * 2.7 - time * 0.0012).r * 0.3;
  float body = smoothstep(1.0, 0.0, d);
  float cloud = body * body * smoothstep(0.3, 0.8, n + body * 0.18);
  ink = vec4(tint.rgb * cloud * tint.a, 0.0);
}`;

const LINES = `${SHARED}
layout(location=0) in vec3 at;
layout(location=1) in vec4 colour;
uniform float strength;
out vec4 tint;
void main() { float deep; gl_Position = place(at, deep); tint = colour * strength; }`;
const LINES_INK = `#version 300 es
precision highp float;
in vec4 tint; out vec4 ink;
void main() { ink = vec4(tint.rgb * tint.a, 0.0); }`;

type Gl = WebGL2RenderingContext;
const TILES = new Set(['google', 'bookmark', 'site', 'extension', 'tab']);
const GOOGLE_FOUR = ['#4285f4', '#ea4335', '#fbbc04', '#34a853'];
const bright = (hex: string): [number, number, number] => rgb(hex).map((part) => part / 255) as [number, number, number];

function program(gl: Gl, vertex: string, fragment: string): { it: WebGLProgram; at: (name: string) => WebGLUniformLocation | null } {
  const it = gl.createProgram() as WebGLProgram;
  for (const [type, text] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(type) as WebGLShader;
    gl.shaderSource(shader, text);
    gl.compileShader(shader);
    gl.attachShader(it, shader);
  }
  gl.linkProgram(it);
  if (gl.getProgramParameter(it, gl.LINK_STATUS) !== true && !gl.isContextLost()) {
    const why = [gl.getProgramInfoLog(it), ...(gl.getAttachedShaders(it) ?? []).map((shader) => gl.getShaderInfoLog(shader))].filter((one) => one !== null && one !== '').join(' ');
    throw new Error(`The graphics card would not take the galaxy. ${why}`);
  }
  const known = new Map<string, WebGLUniformLocation | null>();
  return { it, at: (name) => known.get(name) ?? (known.set(name, gl.getUniformLocation(it, name)), known.get(name) ?? null) };
}

/** Smooth noise that joins up with itself on every side: large shapes, with smaller ones in them. */
function clouds(size: number): Uint8Array<ArrayBuffer> {
  const sum = new Float32Array(size * size);
  for (const [cells, much] of [[4, 0.5], [8, 0.27], [16, 0.14], [32, 0.09]] as const) {
    const grid = Array.from({ length: cells * cells }, (_, i) => hashUnit(`cloud:${cells}`, i * 7 + 1));
    const at = (x: number, y: number) => grid[(y % cells) * cells + (x % cells)] ?? 0;
    for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) {
      const [u, v] = [(x / size) * cells, (y / size) * cells];
      const [i, j] = [Math.floor(u), Math.floor(v)];
      const soft = (t: number) => t * t * (3 - 2 * t);
      const [a, b] = [soft(u - i), soft(v - j)];
      sum[y * size + x] = (sum[y * size + x] ?? 0) + much * ((at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b);
    }
  }
  const out = new Uint8Array(size * size * 4);
  sum.forEach((value, i) => out.fill(Math.round(Math.min(1, value) * 255), i * 4, i * 4 + 4));
  return out;
}

interface List {
  readonly array: WebGLVertexArrayObject;
  readonly buffers: WebGLBuffer[];
  readonly count: number;
}

export class Deep {
  readonly #gl: Gl;
  readonly #stars;
  readonly #gas;
  readonly #lines;
  readonly #noise: WebGLTexture;
  readonly #pictures: WebGLTexture;
  readonly #cells = new Map<string, number>();
  readonly #far: List;
  readonly #corner: WebGLBuffer;
  #bodies: List | null = null;
  #dim: WebGLBuffer | null = null;
  #dust: List | null = null;
  #clouds: List | null = null;
  #links: List | null = null;
  #sun: List | null = null;
  #reach = 1;

  constructor(canvas: HTMLCanvasElement, light = false) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: light ? 'default' : 'high-performance' });
    if (gl === null) throw new Error('There is no WebGL 2 here.');
    this.#gl = gl;
    this.#stars = program(gl, STARS, STARS_INK);
    this.#gas = program(gl, GAS, GAS_INK);
    this.#lines = program(gl, LINES, LINES_INK);
    this.#noise = this.#texture();
    const size = 256;
    const cloud = clouds(size);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, cloud);
    this.#pictures = this.#texture();
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1024, 1024, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.#corner = this.#buffer(new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]));
    this.#far = this.#points(Array.from({ length: 3_200 }, (_, i) => {
      const u = (salt: number) => hashUnit(`far:${i}`, salt);
      const [z, a] = [u(1) * 2 - 1, u(2) * Math.PI * 2];
      const out = Math.sqrt(1 - z * z);
      return { x: Math.cos(a) * out * 22_000, y: Math.sin(a) * out * 22_000, z: z * 22_000, r: u(3) ** 3 * 12, kind: 0, picture: 0, phase: u(4), colour: u(5) > 0.86 ? '#ffc2b8' : u(5) > 0.7 ? '#bcd4ff' : '#ffffff', faint: 0.25 + u(6) * 0.55 };
    }));
  }

  get lost(): boolean {
    return this.#gl.isContextLost();
  }

  #texture(): WebGLTexture {
    const gl = this.#gl;
    const it = gl.createTexture() as WebGLTexture;
    gl.bindTexture(gl.TEXTURE_2D, it);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    return it;
  }
  #buffer(data: Float32Array<ArrayBuffer>, often = false): WebGLBuffer {
    const gl = this.#gl;
    const it = gl.createBuffer() as WebGLBuffer;
    gl.bindBuffer(gl.ARRAY_BUFFER, it);
    gl.bufferData(gl.ARRAY_BUFFER, data, often ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
    return it;
  }
  /** Each given as the numbers of one thing, and how they are split up. */
  #list(rows: readonly number[][], parts: readonly number[], each = 0): List {
    const gl = this.#gl;
    const array = gl.createVertexArray() as WebGLVertexArrayObject;
    gl.bindVertexArray(array);
    const buffers: WebGLBuffer[] = [];
    if (each > 0) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.#corner);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    }
    const wide = parts.reduce((sum, one) => sum + one, 0);
    const data = new Float32Array(rows.length * wide);
    rows.forEach((row, i) => data.set(row, i * wide));
    buffers.push(this.#buffer(data));
    let from = 0;
    parts.forEach((part, i) => {
      const slot = i + (each > 0 ? 1 : 0);
      gl.enableVertexAttribArray(slot);
      gl.vertexAttribPointer(slot, part, gl.FLOAT, false, wide * 4, from * 4);
      if (each > 0) gl.vertexAttribDivisor(slot, 1);
      from += part;
    });
    gl.bindVertexArray(null);
    return { array, buffers, count: rows.length };
  }
  #points(all: ReadonlyArray<Point & { r: number; kind: number; picture: number; phase: number; colour: string; faint?: number }>): List {
    return this.#list(all.map((one) => [one.x, one.y, one.z, ...bright(one.colour).map((part) => part * (one.faint ?? 1)), one.r, one.kind, one.picture, one.phase]), [3, 3, 4]);
  }
  #drop(list: List | null): void {
    if (list === null) return;
    this.#gl.deleteVertexArray(list.array);
    for (const one of list.buffers) this.#gl.deleteBuffer(one);
  }

  /** Which square of the sheet has this picture, painted there if need be. */
  #picture(key: string, paint: () => HTMLCanvasElement): number {
    const known = this.#cells.get(key);
    if (known !== undefined) return known;
    // Full. The last square is as good as any for one that is one too many.
    const cell = Math.min(255, this.#cells.size);
    this.#cells.set(key, cell);
    const small = document.createElement('canvas');
    small.width = small.height = 64;
    const on = small.getContext('2d') as CanvasRenderingContext2D;
    on.imageSmoothingQuality = 'high';
    on.drawImage(paint(), 0, 0, 64, 64);
    const gl = this.#gl;
    gl.bindTexture(gl.TEXTURE_2D, this.#pictures);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, (cell % 16) * 64, Math.floor(cell / 16) * 64, gl.RGBA, gl.UNSIGNED_BYTE, small);
    return cell;
  }

  /** Give the card everything there is. Only when that has changed. */
  load(space: Space, icons: ReadonlyMap<string, HTMLImageElement>): void {
    for (const list of [this.#bodies, this.#dust, this.#clouds, this.#links, this.#sun]) this.#drop(list);
    if (this.#dim !== null) this.#gl.deleteBuffer(this.#dim);
    const gl = this.#gl;
    this.#reach = space.reach;
    const others = space.bodies.filter((one) => one.depth > 0);
    // Real icons first, since there is only so much room for pictures.
    const dressed = others.map((one) => {
      const { star } = one;
      if (star.kind === 'folder') return { ...one, kind: 1, picture: 0 };
      if (TILES.has(star.kind)) {
        const icon = star.host === undefined ? null : (icons.get(star.host) ?? null);
        const letter = star.title.slice(0, 1).toUpperCase();
        const key = icon === null ? `${one.colour}|${letter}` : `host:${star.host ?? ''}`;
        return { ...one, kind: 2, picture: this.#picture(key, () => tile(icon === null ? one.colour : key, one.colour, letter, icon)) };
      }
      const ending = /\.([a-z0-9]{1,4})$/i.exec(star.title)?.[1]?.toUpperCase() ?? '';
      return { ...one, kind: 3, picture: this.#picture(`${one.colour}|${ending}`, () => tile(`${one.colour}|${ending}`, one.colour, ending, null)) };
    });
    this.#bodies = this.#points(dressed);
    gl.bindVertexArray(this.#bodies.array);
    this.#dim = this.#buffer(new Float32Array(dressed.length), true);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 1, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    const furthest = Math.max(700, space.reach);
    this.#dust = this.#points(Array.from({ length: 5_000 }, (_, i) => {
      const u = (salt: number) => hashUnit(`dust:${i}`, salt);
      const turn = u(1) * (Math.log(furthest / 120) / 0.24 + 0.6);
      const out = 120 * Math.exp(0.24 * turn);
      const angle = turn + (i % 2) * Math.PI;
      const wide = 40 + out * 0.3;
      const off = (salt: number) => (u(salt) + u(salt + 1) + u(salt + 2) - 1.5) * wide;
      return { x: Math.cos(angle) * out + off(2), y: Math.sin(angle) * out * 0.8 + off(5), z: off(8) * 0.42, r: 0.5 + u(11) * 1.1, kind: 0, picture: 0, phase: u(12), colour: u(13) > 0.7 ? '#ffb7a4' : u(13) > 0.5 ? '#a9c4ff' : '#ffe9e4', faint: 0.2 + u(14) * 0.6 };
    }));

    const clouds: number[][] = [];
    const puff = (at: Point, r: number, colour: string, strength: number, many: number, name: string) => {
      for (let i = 0; i < many; i += 1) {
        const u = (salt: number) => hashUnit(`${name}:${i}`, salt) - 0.5;
        clouds.push([at.x + u(1) * r * 1.1, at.y + u(2) * r * 1.1, at.z + u(3) * r * 0.6, r * (0.95 + u(4)), ...bright(colour), strength, u(5) * 9]);
      }
    };
    puff({ x: 0, y: 0, z: 0 }, 420, '#ff2f4a', 0.42, 3, 'middle');
    for (const one of space.families) {
      if (one.depth !== 1) continue;
      const r = Math.max(170, one.reach * 1.45);
      if (one.star.realm === 'google') GOOGLE_FOUR.forEach((colour, i) => puff({ x: one.middle.x + Math.cos(i * 1.57) * one.reach * 0.6, y: one.middle.y + Math.sin(i * 1.57) * one.reach * 0.6, z: one.middle.z }, r * 0.8, colour, 0.3, 1, colour));
      else puff(one.middle, r, one.star.realm === 'chrome' ? '#2f6bff' : (['#d81e3f', '#ff6a2b', '#a01d6b', '#e0243c'][Math.floor(hashUnit(one.star.id, 9) * 4)] ?? '#e0243c'), 0.34, 2, one.star.id);
    }
    this.#clouds = this.#list(clouds, [4, 4, 1], 1);
    const sun = space.bodies[0];
    this.#sun = sun === undefined ? null : this.#list([[sun.x, sun.y, sun.z, sun.r * 7, 1, 0.13, 0.23, 1, 0]], [4, 4, 1], 1);

    const lines: number[][] = [];
    const between = (a: Point, b: Point, from: number[], to: number[]) => lines.push([a.x, a.y, a.z, ...from], [b.x, b.y, b.z, ...to]);
    for (const one of space.families) {
      const parent = one.star.parent === null ? undefined : space.at.get(one.star.parent);
      if (parent === undefined) continue;
      const [near, far] = [one, parent].map((end) => bright(end.colour));
      const steps = one.depth === 1 ? 26 : 1;
      const long = Math.hypot(one.x - parent.x, one.y - parent.y);
      const along = (t: number): Point => {
        // Arched up out of the disc, and round a little as well.
        const lift = Math.sin(t * Math.PI) * (one.depth === 1 ? 1 : 0);
        return { x: parent.x + (one.x - parent.x) * t - (one.y - parent.y) * lift * 0.12, y: parent.y + (one.y - parent.y) * t + (one.x - parent.x) * lift * 0.12, z: parent.z + (one.z - parent.z) * t + lift * long * 0.09 };
      };
      const shade = (t: number) => [0, 1, 2].map((i) => (far?.[i] ?? 1) * (1 - t) + (near?.[i] ?? 1) * t);
      for (let i = 0; i < steps; i += 1) between(along(i / steps), along((i + 1) / steps), [...shade(i / steps), one.depth === 1 ? 0.5 : 0.28], [...shade((i + 1) / steps), one.depth === 1 ? 0.5 : 0.28]);
      if (one.depth !== 1) continue;
      // Its orbit, lying in the disc, which is what shows that there is one.
      const lean = (hashUnit(one.star.id, 14) - 0.5) * 0.5;
      const round = (i: number): Point => {
        const angle = (i / 72) * Math.PI * 2;
        return { x: one.middle.x + Math.cos(angle) * one.reach, y: one.middle.y + Math.sin(angle) * one.reach, z: one.middle.z + Math.sin(angle) * one.reach * lean };
      };
      const ring = [...bright(one.colour), 0.42];
      for (let i = 0; i < 72; i += 1) between(round(i), round(i + 1), ring, ring);
    }
    this.#links = this.#list(lines, [3, 4]);
  }

  /** Which of them went dark, in the order that they were given. */
  darken(space: Space, dark: (one: Body) => boolean): void {
    if (this.#dim === null) return;
    const gl = this.#gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.#dim);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, Float32Array.from(space.bodies.filter((one) => one.depth > 0), (one) => (dark(one) ? 1 : 0)));
  }

  paint(options: { camera: Camera; through: Lens; width: number; height: number; shift: number; ratio: number; time: number; quiet: boolean; plain: boolean }): void {
    const gl = this.#gl;
    const { camera, through, width, height, ratio, time, quiet, plain } = options;
    if (this.#bodies === null || gl.isContextLost()) return;
    const use = ({ it, at }: { it: WebGLProgram; at: (name: string) => WebGLUniformLocation | null }) => {
      gl.useProgram(it);
      for (const name of ['eye', 'right', 'up', 'ahead'] as const) gl.uniform3f(at(name), through[name].x, through[name].y, through[name].z);
      gl.uniform4f(at('view'), width, height, height / 2 / HALF, options.shift);
      gl.uniform1f(at('time'), time);
      gl.uniform1f(at('ratio'), ratio);
      return at;
    };
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.clearColor(0.024, 0.012, 0.02, 1);
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.BLEND);
    // Light is added, and what is solid covers: both, by how each is inked.
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.disable(gl.DEPTH_TEST);

    let at = use(this.#stars);
    gl.uniform1f(at('solid'), 0);
    gl.uniform1f(at('far0'), 1e9);
    gl.vertexAttrib1f(3, 0);
    gl.bindVertexArray(this.#far.array);
    gl.drawArrays(gl.POINTS, 0, this.#far.count);

    at = use(this.#gas);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.#noise);
    gl.uniform1f(at('sun'), 0);
    if (this.#clouds !== null && !plain) {
      gl.bindVertexArray(this.#clouds.array);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.#clouds.count);
    }

    at = use(this.#lines);
    gl.uniform1f(at('strength'), quiet ? 0.25 : 1);
    if (this.#links !== null) {
      gl.bindVertexArray(this.#links.array);
      gl.drawArrays(gl.LINES, 0, this.#links.count);
    }

    at = use(this.#stars);
    gl.uniform1f(at('far0'), camera.away + this.#reach);
    gl.bindTexture(gl.TEXTURE_2D, this.#pictures);
    // Solid ones first, and then the light, which they can stand in front of.
    gl.enable(gl.DEPTH_TEST);
    gl.uniform1f(at('solid'), 1);
    gl.bindVertexArray(this.#bodies.array);
    gl.drawArrays(gl.POINTS, 0, this.#bodies.count);
    gl.depthMask(false);
    gl.uniform1f(at('solid'), 0);
    if (this.#dust !== null) {
      gl.bindVertexArray(this.#dust.array);
      gl.vertexAttrib1f(3, quiet ? 1 : 0);
      gl.drawArrays(gl.POINTS, 0, this.#dust.count);
    }
    gl.bindVertexArray(this.#bodies.array);
    gl.drawArrays(gl.POINTS, 0, this.#bodies.count);

    if (this.#sun !== null) {
      at = use(this.#gas);
      gl.disable(gl.DEPTH_TEST);
      gl.bindTexture(gl.TEXTURE_2D, this.#noise);
      gl.uniform1f(at('sun'), 1);
      gl.bindVertexArray(this.#sun.array);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, 1);
    }
    gl.bindVertexArray(null);
  }

  dispose(): void {
    this.#gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
