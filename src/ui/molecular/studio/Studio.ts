import { giveBack } from '../../graphics/keepDrawing.js';
import { NUMBERS, FOCAL, POINTS, sourceOf, type SceneName } from './shaders.js';

export type Point4 = readonly [number, number, number, number];
/** All that a scene is drawn from. */
export interface Scene { readonly name: SceneName; readonly points: readonly Point4[]; readonly numbers: readonly Point4[] }
/** From how high, from which side, from how far, and what is looked at. */
export interface Look { readonly turn: number; readonly tilt: number; readonly away: number; readonly at: readonly [number, number, number] }
/** Where on the canvas there is room for it, in its own pixels. */
export interface Frame { readonly middle: number; readonly up: number; readonly half: number; readonly width: number; readonly height: number }

export function eyeOf({ turn, tilt, away, at }: Look): { readonly eye: readonly [number, number, number]; readonly cam: readonly number[] } {
  const back = [Math.sin(turn) * Math.cos(tilt), Math.sin(tilt), Math.cos(turn) * Math.cos(tilt)] as const;
  const right = [Math.cos(turn), 0, -Math.sin(turn)] as const;
  const up = [back[1] * right[2] - back[2] * right[1], back[2] * right[0] - back[0] * right[2], back[0] * right[1] - back[1] * right[0]] as const;
  return { eye: [at[0] + back[0] * away, at[1] + back[1] * away, at[2] + back[2] * away], cam: [...right, ...up, ...back] };
}
/** Where a place in the scene is on the screen, for what is written beside it. */
export function onScreen(look: Look, frame: Frame, [x, y, z]: readonly [number, number, number]): readonly [number, number] {
  const { eye, cam } = eyeOf(look);
  const v = [x - eye[0], y - eye[1], z - eye[2]] as const;
  const of = (k: number) => v[0] * cam[k]! + v[1] * cam[k + 1]! + v[2] * cam[k + 2]!;
  const deep = Math.max(0.01, -of(6));
  return [frame.middle + ((of(0) / deep) * FOCAL) * frame.half, frame.up - ((of(3) / deep) * FOCAL) * frame.half];
}

const MOST = 1;
const LEAST = 0.3;
/** Thirty pictures in a second, and something to spare. */
const WANTED_MS = 24;
type Gl = WebGL2RenderingContext;
interface Made { readonly it: WebGLProgram; readonly at: Map<string, WebGLUniformLocation | null>; ready: boolean }

/** One canvas, drawn on by the graphics card. Throws where that cannot be. */
export class Studio {
  readonly #gl: Gl;
  readonly #canvas: HTMLCanvasElement;
  readonly #made = new Map<SceneName, Made>();
  readonly #aside: { readonly COMPLETION_STATUS_KHR: number } | null;
  readonly #timer: { readonly TIME_ELAPSED_EXT: number; readonly GPU_DISJOINT_EXT: number } | null;
  #asked: WebGLQuery | null = null;
  /** Of the screen's own sharpness. Less where the card is slow. */
  sharp = 0.75;
  /** Milliseconds that the last ones took, evened out. Null until it is known. */
  took: number | null = null;
  constructor(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'high-performance', failIfMajorPerformanceCaveat: false });
    if (gl === null) throw new Error('This computer\u2019s graphics cannot draw in 3D here.');
    this.#gl = gl;
    this.#canvas = canvas;
    this.#aside = gl.getExtension('KHR_parallel_shader_compile') as never;
    this.#timer = gl.getExtension('EXT_disjoint_timer_query_webgl2') as never;
    const square = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, square);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  }
  dispose(): void { giveBack(this.#gl); }
  /** Whether it can be drawn yet. The card is told of it, and is not waited for. */
  ready(name: SceneName): boolean {
    const gl = this.#gl;
    let made = this.#made.get(name);
    if (made === undefined) {
      const it = gl.createProgram()!;
      for (const [type, text] of [[gl.VERTEX_SHADER, '#version 300 es\nlayout(location=0) in vec2 at; void main() { gl_Position = vec4(at, 0.0, 1.0); }'], [gl.FRAGMENT_SHADER, sourceOf(name)]] as const) { const one = gl.createShader(type)!; gl.shaderSource(one, text); gl.compileShader(one); gl.attachShader(it, one); }
      gl.linkProgram(it);
      made = { it, at: new Map(), ready: false };
      this.#made.set(name, made);
    }
    if (made.ready) return true;
    if (gl.isContextLost() || (this.#aside !== null && gl.getProgramParameter(made.it, this.#aside.COMPLETION_STATUS_KHR) !== true)) return false;
    if (gl.getProgramParameter(made.it, gl.LINK_STATUS) !== true) throw new Error(`The graphics card would not take it. ${[gl.getProgramInfoLog(made.it), ...(gl.getAttachedShaders(made.it) ?? []).map((one) => gl.getShaderInfoLog(one))].filter((one) => one !== null && one !== '').join(' ').slice(0, 600)}`);
    return (made.ready = true);
  }
  #clocked(): void {
    const gl = this.#gl;
    if (this.#timer === null || this.#asked === null || gl.getQueryParameter(this.#asked, gl.QUERY_RESULT_AVAILABLE) !== true) return;
    if (gl.getParameter(this.#timer.GPU_DISJOINT_EXT) !== true) this.tell(Number(gl.getQueryParameter(this.#asked, gl.QUERY_RESULT)) / 1e6);
    gl.deleteQuery(this.#asked);
    this.#asked = null;
  }
  /** How long one took. It is drawn finer or coarser by that. */
  tell(ms: number): void {
    this.took = this.took === null ? ms : this.took * 0.8 + ms * 0.2;
    const by = Math.sqrt(WANTED_MS / Math.max(1, this.took));
    if (by < 0.9 || by > 1.25) { this.sharp = Math.max(LEAST, Math.min(MOST, this.sharp * Math.max(0.7, Math.min(1.12, by)))); this.took = null; }
  }
  /** It is as coarse as it gets, and still too slow to be worth it. */
  get slow(): boolean { return this.sharp <= LEAST && this.took !== null && this.took > 140; }
  paint(scene: Scene, look: Look, frame: Frame, time: number, finest = false): void {
    const gl = this.#gl;
    const made = this.#made.get(scene.name);
    if (made?.ready !== true) return;
    this.#clocked();
    const sharp = finest ? 1 : this.sharp;
    const [wide, high] = [Math.max(1, Math.round(frame.width * sharp)), Math.max(1, Math.round(frame.height * sharp))];
    if (this.#canvas.width !== wide || this.#canvas.height !== high) { this.#canvas.width = wide; this.#canvas.height = high; }
    gl.viewport(0, 0, wide, high);
    gl.useProgram(made.it);
    const at = (name: string) => { let it = made.at.get(name); if (it === undefined) { it = gl.getUniformLocation(made.it, name); made.at.set(name, it); } return it; };
    const { eye, cam } = eyeOf(look);
    gl.uniform2f(at('size'), wide, high);
    gl.uniform4f(at('view'), frame.middle * sharp, (frame.height - frame.up) * sharp, frame.half * sharp, 0.35 / (frame.half * sharp * FOCAL));
    gl.uniform1f(at('time'), time % 600);
    gl.uniformMatrix3fv(at('cam'), false, cam);
    gl.uniform3f(at('eye'), ...eye);
    const fill = (all: readonly Point4[], many: number) => { const out = new Float32Array(many * 4); all.slice(0, many).forEach((one, i) => out.set(one, i * 4)); return out; };
    gl.uniform4fv(at('P'), fill(scene.points, POINTS));
    gl.uniform1i(at('many'), Math.min(POINTS, scene.points.length));
    gl.uniform4fv(at('A'), fill(scene.numbers, NUMBERS));
    const clocked = this.#timer !== null && this.#asked === null && !finest;
    if (clocked) { this.#asked = gl.createQuery(); gl.beginQuery(this.#timer.TIME_ELAPSED_EXT, this.#asked!); }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (clocked) gl.endQuery(this.#timer.TIME_ELAPSED_EXT);
  }
  /** No way of asking the card how long it took, so the clock on the wall has to do. */
  get untimed(): boolean { return this.#timer === null; }
}
