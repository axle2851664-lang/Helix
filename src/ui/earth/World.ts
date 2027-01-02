import { boundOf, camOf, LENS, RADIUS, spotOn, squaresFor, type Cam, type Pose, type Room, type Square, type V3 } from '../../earth/camera.js';
import { metresIn, openView, placeIn, ROOF, standIn, TREE, WALL, type City, type Name } from '../../earth/city.js';
import { MAPS, type MapKind } from '../../earth/EarthDesk.js';
import { skyAt, smoothly } from '../../earth/light.js';
import { CELLS, gridOf, highAt, partOf, shapeOf, SIDE, type Relief } from '../../earth/relief.js';
import { lastDay, Squares, type Fetch } from '../../earth/Squares.js';
import { overhead } from '../../earth/sun.js';
import { giveBack } from '../graphics/keepDrawing.js';
import { checked, program, type Gl, type Program } from './gl.js';
import { GroundAside } from './groundWork.js';
import { groundAt, GROUND_INK, linesAt, LINES_INK, NO_INK, roofAt, ROOF_INK, ROOF_SHADE, SKY_AT, skyInk, treeAt, TREE_INK, TREE_SHADE, wallAt, WALL_INK, WALL_SHADE } from './shaders.js';
import { treeShape } from './tree.js';

const log = (x: number): number => Math.log10(Math.max(1e-4, x));
/** From one height to another, evenly for the eye: none at the first and all at the second. */
const from = (tall: number, a: number, b: number): number => smoothly(log(a), log(b), log(tall));
const dot = (a: readonly number[], b: readonly number[]): number => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
const unit = (a: readonly number[]): V3 => { const n = Math.hypot(a[0]!, a[1]!, a[2]!) || 1; return [a[0]! / n, a[1]! / n, a[2]! / n]; };
const cross = (a: readonly number[], b: readonly number[]): V3 => [a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!];
const less = (a: readonly number[], b: readonly number[], by = 1): V3 => [(a[0]! - b[0]!) * by, (a[1]! - b[1]!) * by, (a[2]! - b[2]!) * by];

/** In points of the picture: how large it is, where the middle of the free room is, and half of how tall it is. */
export interface Frame { readonly wide: number; readonly high: number; readonly middle: number; readonly up: number; readonly half: number }
export interface Scene {
  readonly pose: Pose; readonly kind: MapKind; readonly frame: Frame; readonly when: Date;
  /** Lit as in the morning, whatever time it is there. */ readonly daylight: boolean;
  readonly clouds: boolean; readonly borders: boolean;
  /** While it flies: what will be seen on the way, the last of them where it comes down. Nothing else is asked for then. */ readonly coming: readonly Pose[] | null;
  /** Seconds since the last one. */ readonly passed: number;
}
interface Closes { gone: boolean; close(): void }
interface Picture extends Closes { bitmap: ImageBitmap | null; texture: WebGLTexture | null }
interface Hill extends Closes { readonly relief: Relief; texture: WebGLTexture | null }
interface Town extends Closes { readonly city: City; since: number; walls: WebGLVertexArrayObject | null; roofs: WebGLVertexArrayObject | null; /** Near, and further off, where nobody can count their sides. */ trees: readonly WebGLVertexArrayObject[]; readonly buffers: WebGLBuffer[] }
interface Paint { state: 'coming' | 'here' | 'none'; colour: WebGLTexture | null; what: WebGLTexture | null; bitmaps: readonly ImageBitmap[]; used: number; readonly town: Town }
interface Shown { readonly picture: Picture; readonly key: string; readonly square: Square }
interface Patch { readonly square: Square; readonly middle: V3; array: WebGLVertexArrayObject; buffer: WebGLBuffer; shape: string; first: Shown | null; second: Shown | null; since: number; used: number; paint: string | null; paintSince: number }
const keyOf = ({ z, x, y }: Square): string => `${z} ${x} ${y}`;
const over = ({ z, x, y }: Square, up: number): Square => ({ z: z - up, x: x >> up, y: y >> up });
/** The finest that heights come in, and the one size that towns do. */
const HILLS = 13;
const TOWNS = 14;
const SHADE = 2_048;
const FADE = 0.34;

/** The Earth from space down to a street, drawn all the way by the same few lines. */
export class World {
  readonly #gl: Gl;
  readonly #sky: Program; readonly #ground: Program; readonly #wall: Program; readonly #roof: Program; readonly #lines: Program; readonly #wallShade: Program; readonly #roofShade: Program; readonly #tree: Program; readonly #treeShade: Program;
  readonly #shapes: ReadonlyArray<{ readonly corners: WebGLBuffer; readonly order: WebGLBuffer; readonly many: number }>;
  readonly #sheet: WebGLVertexArrayObject;
  readonly #corners: WebGLBuffer; readonly #order: WebGLBuffer; readonly #many: number;
  readonly #whole: readonly WebGLTexture[];
  readonly #none: WebGLTexture;
  readonly #borders: { array: WebGLVertexArrayObject; buffer: WebGLBuffer; count: number }[] = [];
  readonly #pictures: Squares<Picture> | null; readonly #hills: Squares<Hill> | null; readonly #towns: Squares<Town> | null;
  readonly #aside: GroundAside | null;
  readonly #patches = new Map<string, Patch>();
  readonly #paints = new Map<string, Paint>();
  readonly #shade: { readonly texture: WebGLTexture; readonly into: WebGLFramebuffer };
  readonly #fine: EXT_texture_filter_anisotropic | null;
  readonly #told: () => void;
  #shadeKey = '';
  #frame = 0;
  #time = 0;
  #sun: V3 | null = null;
  #land = 0;
  #settled = false;
  #leaned = 1;
  #spread = 0;
  #left = { pictures: 0, hills: 0, towns: 0 };
  /** Something is still coming in or fading, so it has to be drawn again. */
  more = false;
  cam: Cam = camOf({ latitude: 0, longitude: 0, tall: 16_500 });
  /** How much higher than it is the land is drawn. Seen from far off, a mountain as it is would be flat. */
  rise = 1;
  /** How many of the pictures of the whole of it are in. */
  loaded = 0;
  /** How much of the town is standing, for whoever writes its names. */
  grown = 0;
  constructor(canvas: HTMLCanvasElement, { fetch, told, dimmed, plain, light = false }: { /** Null where nothing outside can be asked. */ readonly fetch: Fetch | null; readonly told: () => void; readonly dimmed: (blob: Blob, kind: string) => Promise<ImageBitmap>; /** The map that is on this computer. */ readonly plain: (square: Square) => ImageBitmap | null; readonly light?: boolean }) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: !light, powerPreference: 'high-performance' });
    if (gl === null) throw new Error('This computer\u2019s graphics cannot draw in 3D here.');
    this.#gl = gl;
    this.#told = told;
    this.#sky = program(gl, SKY_AT, skyInk(LENS));
    this.#ground = program(gl, groundAt(LENS), GROUND_INK);
    this.#wall = program(gl, wallAt(LENS), WALL_INK);
    this.#roof = program(gl, roofAt(LENS), ROOF_INK);
    this.#lines = program(gl, linesAt(LENS), LINES_INK);
    this.#wallShade = program(gl, WALL_SHADE, NO_INK);
    this.#roofShade = program(gl, ROOF_SHADE, NO_INK);
    this.#tree = program(gl, treeAt(LENS), TREE_INK);
    this.#treeShade = program(gl, TREE_SHADE, NO_INK);
    checked(gl, [this.#sky, this.#ground, this.#wall, this.#roof, this.#lines, this.#wallShade, this.#roofShade, this.#tree, this.#treeShade]);
    this.#shapes = [1, 0].map((fine) => { const { corners, order } = treeShape(fine); const [a, b] = [gl.createBuffer()!, gl.createBuffer()!]; gl.bindVertexArray(null); gl.bindBuffer(gl.ARRAY_BUFFER, a); gl.bufferData(gl.ARRAY_BUFFER, corners, gl.STATIC_DRAW); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, b); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, order, gl.STATIC_DRAW); return { corners: a, order: b, many: order.length }; });
    this.#sheet = gl.createVertexArray()!;
    gl.bindVertexArray(this.#sheet);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    const { corners, order } = gridOf();
    this.#many = order.length;
    this.#corners = gl.createBuffer()!; gl.bindBuffer(gl.ARRAY_BUFFER, this.#corners); gl.bufferData(gl.ARRAY_BUFFER, corners, gl.STATIC_DRAW);
    this.#order = gl.createBuffer()!; gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.#order); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, order, gl.STATIC_DRAW);
    this.#fine = gl.getExtension('EXT_texture_filter_anisotropic');
    this.#none = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.#none);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
    this.#whole = ['day', 'night', 'height', 'water', 'clouds'].map((name) => {
      const it = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, it);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(name === 'day' ? [8, 14, 30, 255] : [0, 0, 0, 255]));
      const image = new Image();
      image.onload = () => {
        if (gl.isContextLost()) return;
        gl.bindTexture(gl.TEXTURE_2D, it);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
        gl.generateMipmap(gl.TEXTURE_2D);
        this.#how(gl.LINEAR_MIPMAP_LINEAR, gl.REPEAT);
        this.loaded += 1;
        told();
      };
      image.src = `./earth/${name}.jpg`;
      return it;
    });
    const texture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SHADE, SHADE);
    for (const [key, to] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL]] as const) gl.texParameteri(gl.TEXTURE_2D, key, to);
    const into = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, into);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, texture, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.#shade = { texture, into };
    const asked: Fetch = (kind, z, x, y, date) => (kind === 'plain' || fetch === null ? Promise.resolve(new Blob([])) : fetch(kind, z, x, y, date));
    const made = async (blob: Blob, kind: string, z: number, x: number, y: number): Promise<Picture> => {
      const bitmap = kind === 'plain' ? plain({ z, x, y }) : await dimmed(blob, kind);
      const it: Picture = { bitmap, texture: null, gone: false, close: () => { it.gone = true; it.bitmap?.close(); it.bitmap = null; if (it.texture !== null) gl.deleteTexture(it.texture); it.texture = null; } };
      return it;
    };
    this.#pictures = new Squares<Picture>(asked, made, told, { atOnce: 8, most: light ? 140 : 300 });
    if (fetch === null || light) { this.#hills = null; this.#towns = null; this.#aside = null; return; }
    const aside = new GroundAside();
    this.#aside = aside;
    this.#hills = new Squares<Hill>(fetch, async (blob, _, z, x, y) => { const relief = await aside.height(await blob.arrayBuffer(), { z, x, y }); const it: Hill = { relief, texture: null, gone: false, close: () => { it.gone = true; if (it.texture !== null) gl.deleteTexture(it.texture); it.texture = null; } }; return it; }, told, { atOnce: 6, most: 110 });
    this.#towns = new Squares<Town>(fetch, async (blob, _, z, x, y) => {
      const city = await aside.city(await blob.arrayBuffer(), { z, x, y }, this.#hillOver({ z, x, y })?.relief ?? null);
      const it: Town = { city, since: -1, walls: null, roofs: null, trees: [], buffers: [], gone: false, close: () => { it.gone = true; aside.forget({ z, x, y }); for (const one of it.buffers) gl.deleteBuffer(one); for (const one of [it.walls, it.roofs, ...it.trees]) if (one !== null) gl.deleteVertexArray(one); for (const [key, paint] of this.#paints) if (paint.town === it) this.#dropPaint(key, paint); } };
      return it;
    }, told, { atOnce: 3, most: 14 });
  }
  /** Why what was asked for from outside did not come, when it did not. */
  get why(): string | null { return this.#pictures?.why ?? this.#towns?.why ?? this.#hills?.why ?? null; }
  get coming(): number { return (this.#pictures?.coming ?? 0) + (this.#hills?.coming ?? 0) + (this.#towns?.coming ?? 0); }
  dispose(): void { for (const it of [this.#pictures, this.#hills, this.#towns]) it?.dispose(); this.#aside?.dispose(); giveBack(this.#gl); }

  /** The street map is to be lighter or darker, so it is fetched from the disk again. */
  dim(): void { this.#pictures?.forget('streets'); this.more = true; }

  /* ------------------------------------------------ what is known of a place ------------------------------------------------ */

  #squareAt(latitude: number, longitude: number, z: number): { readonly square: Square; readonly across: number; readonly down: number } {
    const many = 2 ** z;
    const la = (Math.max(-85, Math.min(85, latitude)) * Math.PI) / 180;
    const [x, y] = [(((longitude + 180) / 360) % 1 + 1) % 1 * many, (0.5 - Math.log(Math.tan(Math.PI / 4 + la / 2)) / (2 * Math.PI)) * many];
    const square = { z, x: Math.min(many - 1, Math.floor(x)), y: Math.min(many - 1, Math.floor(y)) };
    return { square, across: x - square.x, down: y - square.y };
  }
  #hillOver(square: Square): Hill | null { if (this.#hills === null) return null; for (let z = Math.min(HILLS, square.z); z >= 5; z -= 1) { const up = over(square, square.z - z); const had = this.#hills.get('height', up.z, up.x, up.y, '', false); if (had !== null) return had; } return null; }
  /** Kilometres over the sea, as far as it is known. */
  heightAt(latitude: number, longitude: number): number {
    const { square, across, down } = this.#squareAt(latitude, longitude, HILLS);
    const hill = this.#hillOver(square);
    if (hill === null) return 0;
    const part = partOf(square, hill.relief.square);
    return Math.max(0, highAt(hill.relief, part.across + across * part.size, part.down + down * part.size)) / 1_000;
  }
  #townAt(latitude: number, longitude: number): Town | null { const { square } = this.#squareAt(latitude, longitude, TOWNS); return this.#towns?.get('city', TOWNS, square.x, square.y, '', false) ?? null; }
  /** Whether it is known what stands there, if anything does. There is nothing to wait for then. */
  knows(latitude: number, longitude: number): boolean { const { square } = this.#squareAt(latitude, longitude, TOWNS); return this.#towns === null || this.#townAt(latitude, longitude) !== null || this.#towns.failed('city', TOWNS, square.x, square.y, ''); }
  /** The nearest street, and which way along it: the way that was asked for, unless that is a wall. Null where the town is not in yet, or there is none near. */
  street(latitude: number, longitude: number, facing: number | null = null): { readonly latitude: number; readonly longitude: number; readonly heading: number; readonly off: number } | null {
    const town = this.#townAt(latitude, longitude);
    if (town === null) return null;
    const [east, north] = metresIn(town.city.square, latitude, longitude);
    const at = standIn(town.city, east, north, facing);
    return at === null ? null : { ...placeIn(town.city.square, at.east, at.north), heading: at.heading, off: at.off };
  }
  /** What is called what in the towns that are open. */
  *names(): Generator<Name> { for (const town of this.#standing) yield* town.city.names; }
  #sights = new Map<Name, boolean>();
  #sightsFrom = '';
  /** Whether there is a house between the eye and it. For one who stands in a street. */
  behind(name: Name, latitude: number, longitude: number): boolean {
    const from_ = `${latitude.toFixed(5)} ${longitude.toFixed(5)}`;
    if (from_ !== this.#sightsFrom) { this.#sightsFrom = from_; this.#sights.clear(); }
    const had = this.#sights.get(name);
    if (had !== undefined) return had;
    const town = this.#townAt(latitude, longitude);
    let hidden = false;
    if (town !== null) { const [[ax, ay], [bx, by]] = [metresIn(town.city.square, latitude, longitude), metresIn(town.city.square, name.latitude, name.longitude)]; const far = Math.hypot(bx - ax, by - ay); hidden = openView(town.city.walls, ax, ay, (Math.atan2(bx - ax, by - ay) * 180) / Math.PI, far) < far - 6; }
    this.#sights.set(name, hidden);
    return hidden;
  }
  #standing: readonly Town[] = [];
  /** How many houses are on the picture, and how many of them nobody has measured. */
  get houses(): { readonly all: number; readonly guessed: number } { return this.#standing.reduce((sum, one) => ({ all: sum.all + one.city.houses, guessed: sum.guessed + one.city.guessed }), { all: 0, guessed: 0 }); }

  /* ------------------------------------------------ putting things on the card ------------------------------------------------ */

  #how(small: number, edge: number): void { const gl = this.#gl; for (const [key, to] of [[gl.TEXTURE_MIN_FILTER, small], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, edge], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]] as const) gl.texParameteri(gl.TEXTURE_2D, key, to); if (this.#fine !== null && small === gl.LINEAR_MIPMAP_LINEAR) gl.texParameteri(gl.TEXTURE_2D, this.#fine.TEXTURE_MAX_ANISOTROPY_EXT, 8); }
  #texture(bitmap: ImageBitmap): WebGLTexture { const gl = this.#gl; const it = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, it); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bitmap); gl.generateMipmap(gl.TEXTURE_2D); this.#how(gl.LINEAR_MIPMAP_LINEAR, gl.CLAMP_TO_EDGE); return it; }
  /** Only so many in one picture, or the one in which they all arrive would be late. */
  #pictureReady(it: Picture): boolean { if (it.texture !== null) return true; if (it.bitmap === null) return false; if (this.#left.pictures <= 0) { this.more = true; return false; } this.#left.pictures -= 1; it.texture = this.#texture(it.bitmap); it.bitmap.close(); it.bitmap = null; return true; }
  #hillReady(it: Hill): boolean { if (it.texture !== null) return true; if (this.#left.hills <= 0) { this.more = true; return false; } this.#left.hills -= 1; const gl = this.#gl; it.texture = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, it.texture); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, SIDE, SIDE, 0, gl.RGBA, gl.FLOAT, it.relief.slopes); this.#how(gl.LINEAR, gl.CLAMP_TO_EDGE); return true; }
  #townReady(it: Town): boolean {
    if (it.walls !== null) return true;
    if (this.#left.towns <= 0) { this.more = true; return false; }
    this.#left.towns -= 1;
    const gl = this.#gl;
    const { city } = it;
    const buffer = (data: ArrayBufferView<ArrayBufferLike>, what: number = gl.ARRAY_BUFFER) => { const one = gl.createBuffer()!; it.buffers.push(one); gl.bindBuffer(what, one); gl.bufferData(what, data as ArrayBufferView<ArrayBuffer>, gl.STATIC_DRAW); };
    it.walls = gl.createVertexArray()!;
    gl.bindVertexArray(it.walls);
    buffer(city.walls);
    for (const [place, size, at] of [[0, 4, 0], [1, 4, 16], [2, 2, 32]] as const) { gl.enableVertexAttribArray(place); gl.vertexAttribPointer(place, size, gl.FLOAT, false, WALL * 4, at); gl.vertexAttribDivisor(place, 1); }
    buffer(city.wallInk);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 4, gl.UNSIGNED_BYTE, true, 4, 0); gl.vertexAttribDivisor(3, 1);
    it.roofs = gl.createVertexArray()!;
    gl.bindVertexArray(it.roofs);
    buffer(city.roofs);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, ROOF * 4, 0);
    buffer(city.roofInk);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.UNSIGNED_BYTE, true, 8, 0);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.BYTE, true, 8, 4);
    buffer(city.roofOrder, gl.ELEMENT_ARRAY_BUFFER);
    gl.bindVertexArray(null);
    if (city.trees.length > 0) {
      buffer(city.trees);
      const stood = it.buffers.at(-1)!;
      it.trees = this.#shapes.map(({ corners, order }) => {
        const array = gl.createVertexArray()!;
        gl.bindVertexArray(array);
        gl.bindBuffer(gl.ARRAY_BUFFER, corners);
        gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, stood);
        for (const [place, size, at] of [[1, 4, 0], [2, 1, 16]] as const) { gl.enableVertexAttribArray(place); gl.vertexAttribPointer(place, size, gl.FLOAT, false, TREE * 4, at); gl.vertexAttribDivisor(place, 1); }
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, order);
        gl.bindVertexArray(null);
        return array;
      });
    }
    return true;
  }
  #dropPaint(key: string, it: Paint): void { for (const one of [it.colour, it.what]) if (one !== null) this.#gl.deleteTexture(one); for (const one of it.bitmaps) one.close(); this.#paints.delete(key); }
  /** The streets and the grass of a square of a town, once they are painted. */
  #paintFor(square: Square, ask: boolean): { readonly key: string; readonly it: Paint; readonly square: Square } | null {
    for (let z = square.z; z >= TOWNS; z -= 1) {
      const up = over(square, square.z - z);
      const key = keyOf(up);
      const had = this.#paints.get(key);
      if (had !== undefined) {
        had.used = this.#frame;
        if (had.state === 'here') { if (had.colour === null) { if (this.#left.pictures <= 0) { this.more = true; continue; } this.#left.pictures -= 1; had.colour = this.#texture(had.bitmaps[0]!); had.what = this.#texture(had.bitmaps[1]!); for (const one of had.bitmaps) one.close(); had.bitmaps = []; } return { key, it: had, square: up }; }
        continue;
      }
      if (!ask || (z !== square.z && z !== TOWNS)) continue;
      const home = over(square, square.z - TOWNS);
      const town = this.#towns?.get('city', TOWNS, home.x, home.y, '', false) ?? null;
      if (town === null || [...this.#paints.values()].filter((one) => one.state === 'coming').length > 5) continue;
      const it: Paint = { state: 'coming', colour: null, what: null, bitmaps: [], used: this.#frame, town };
      this.#paints.set(key, it);
      void this.#aside!.paint(up, 512).then((painted) => { if (painted === null) { it.state = 'none'; return; } if (this.#paints.get(key) !== it) { painted.colour.close(); painted.what.close(); return; } it.bitmaps = [painted.colour, painted.what]; it.state = 'here'; this.#told(); });
    }
    return null;
  }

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

  /* ------------------------------------------------ what is asked for ------------------------------------------------ */

  /** The finest there is of it, and that is a picture already. */
  #best(square: Square, kind: MapKind, date: string, ask: boolean): Shown | null {
    const most = MAPS[kind].most;
    const own = square.z > most ? over(square, square.z - most) : square;
    for (let up = 0; up <= Math.min(9, own.z); up += 1) {
      const it = over(own, up);
      const had = this.#pictures!.get(kind, it.z, it.x, it.y, date, ask && up === 0);
      if (had !== null && this.#pictureReady(had)) return { picture: had, key: `${kind} ${keyOf(it)}`, square: it };
    }
    return null;
  }
  /** A large and coarse one first, where there is nothing at all, since one of those is as good as sixty-four. */
  #coarse(all: readonly Square[], kind: MapKind, date: string): void {
    const asked = new Set<string>();
    for (const square of all) { const z = Math.min(square.z, MAPS[kind].most) - 3; if (z < 2) continue; const it = over(square, square.z - z); const key = keyOf(it); if (asked.has(key)) continue; asked.add(key); let had = false; for (let up = 0; up < 4 && !had && up <= it.z; up += 1) { const one = over(it, up); had = this.#pictures!.get(kind, one.z, one.x, one.y, date, false) !== null; } if (!had) this.#pictures!.get(kind, it.z, it.x, it.y, date, true); }
  }
  #patchFor(square: Square, shown: Shown | null, hill: Hill | null): Patch {
    const gl = this.#gl;
    const key = keyOf(square);
    let it = this.#patches.get(key);
    const shape = hill === null ? '' : keyOf(hill.relief.square);
    if (it === undefined) {
      const [array, buffer] = [gl.createVertexArray()!, gl.createBuffer()!];
      gl.bindVertexArray(array);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, (CELLS + 3) ** 2 * 16, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.#corners);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.#order);
      gl.bindVertexArray(null);
      it = { square, middle: boundOf(square).middle, array, buffer, shape: '-', first: null, second: null, since: -9, used: 0, paint: null, paintSince: -9 };
      this.#patches.set(key, it);
    }
    if (it.shape !== shape) { it.shape = shape; gl.bindBuffer(gl.ARRAY_BUFFER, it.buffer); gl.bufferSubData(gl.ARRAY_BUFFER, 0, shapeOf(square, hill?.relief ?? null)); }
    if (it.first?.picture.gone === true) it.first = null;
    if (it.second?.picture.gone === true) it.second = null;
    if (shown !== null && shown.key !== it.second?.key) {
      // What is seen there now stays underneath until the new one has come all the way in.
      it.first = it.second ?? this.#seenBefore(shown);
      it.second = shown;
      it.since = it.first === null && this.#frame < 3 ? -9 : this.#time;
    }
    it.used = this.#frame;
    return it;
  }
  /** What a new piece of ground was a part of a moment ago. */
  #seenBefore(shown: Shown): Shown | null { const kind = shown.key.slice(0, shown.key.indexOf(' ')) as MapKind; for (let up = 1; up <= Math.min(7, shown.square.z); up += 1) { const it = over(shown.square, up); const had = this.#pictures!.get(kind, it.z, it.x, it.y, kind === 'today' ? lastDay() : '', false); if (had !== null && had.texture !== null) return { picture: had, key: `${kind} ${keyOf(it)}`, square: it }; } return null; }

  /* ------------------------------------------------ one picture ------------------------------------------------ */

  paint(scene: Scene): void {
    const gl = this.#gl;
    const { frame, kind } = scene;
    this.#frame += 1;
    this.#time += scene.passed;
    this.more = false;
    this.#left = { pictures: 10, hills: 3, towns: 1 };
    const { pose } = scene;
    const { tall } = pose;
    const date = kind === 'today' ? lastDay(scene.when) : '';
    this.rise = 1 + 0.9 * from(tall, 25, 900);
    // The land under what is looked at comes in by pieces, and it is not jumped up to.
    const land = this.heightAt(pose.latitude, pose.longitude);
    const ease = 1 - Math.exp(-scene.passed * 7);
    this.#land = !this.#settled || tall > 900 ? land : this.#land + (land - this.#land) * ease;
    this.#settled = true;
    if (Math.abs(land - this.#land) > 0.0004) this.more = true;
    const ground = this.#land * this.rise;
    // Never into the side of a hill: it stands up more until it is clear of it.
    let wanted = 1;
    let cam = camOf({ ...pose, ground });
    const clear = (one: Cam): boolean => { const far = Math.hypot(...one.eye); const lat = (Math.asin(one.eye[1] / far) * 180) / Math.PI; const lon = (Math.atan2(one.eye[0], one.eye[2]) * 180) / Math.PI; return one.high * RADIUS > this.heightAt(lat, lon) * this.rise + Math.min(0.0013, tall * 0.1); };
    if (tall < 900 && this.#hills !== null) while (wanted > 0.06 && !clear(camOf({ ...pose, lean: (pose.lean ?? 0) * wanted, ground }))) wanted *= 0.9;
    this.#leaned = this.#leaned > wanted ? this.#leaned + (wanted - this.#leaned) * Math.min(1, ease * 2.5) : this.#leaned + (wanted - this.#leaned) * ease * 0.6;
    if (Math.abs(this.#leaned - wanted) > 0.004) this.more = true;
    if (this.#leaned < 0.999) cam = camOf({ ...pose, lean: (pose.lean ?? 0) * this.#leaned, ground });
    this.cam = cam;

    const high = cam.high * RADIUS;
    const top = unit(cam.eye);
    const overhead_ = overhead(scene.when);
    const sunWanted = scene.daylight ? spotOn(Math.max(-22, Math.min(22, pose.latitude * 0.4)), pose.longitude + 38) : spotOn(overhead_.latitude, overhead_.longitude);
    this.#sun = this.#sun === null || tall > 9_000 && !scene.daylight ? sunWanted : unit(this.#sun.map((one, i) => one + (sunWanted[i]! - one) * (1 - Math.exp(-scene.passed * 5)) + (one * sunWanted[i]! < -0.99 ? 0.01 : 0)));
    if (dot(this.#sun, sunWanted) < 0.99998) this.more = true;
    const sun = this.#sun;
    const sunHigh = dot(top, sun);
    const nearness = 1 - from(tall, 60, 1_600);
    const night = smoothly(0.06, -0.14, sunHigh) * nearness;
    const moon: V3 = [0.115, 0.145, 0.215].map((one) => one * (0.05 + 0.95 * nearness) * smoothly(0.1, -0.1, sunHigh)) as unknown as V3;
    // The eye opens wider where there is less light, as anybody's does.
    const expo = 0.205 * (1 + 2.1 * night + 1.1 * nearness * (1 - night) * (1 - smoothly(0.02, 0.42, sunHigh)));
    const damp = 1;
    const [skyTop, skyRim] = [skyAt(Math.min(high, 60), 1, sunHigh, sunHigh), skyAt(Math.min(high, 60), 0.06, sunHigh, sunHigh * 0.06)].map((one) => one.map((v, i) => v + moon[i]! * 0.6) as unknown as V3) as [V3, V3];

    /* what is there */
    const maps = this.#pictures !== null && (kind === 'plain' || this.#hills !== null || this.#aside === null);
    const pictured = maps ? 1 - from(tall, 2_000, 5_400) : 0;
    const room: Room = { left: frame.middle / frame.half, right: (frame.wide - frame.middle) / frame.half, top: frame.up / frame.half, bottom: (frame.high - frame.up) / frame.half, half: frame.half };
    const ask = scene.coming === null;
    const streets = this.#towns !== null && (kind === 'ground' || kind === 'streets');
    for (const it of [this.#pictures, this.#hills, this.#towns]) it?.begin();
    const limits = { most: kind === 'ground' && tall < 7 ? (tall < 0.35 ? 19 : 18) : Math.min(19, MAPS[kind].most + 1), least: 3, wanted: kind === 'streets' ? 300 : 430, limit: 190, high: (this.#spread * this.rise * 1.1 + 0.03) / RADIUS, ground: ground / RADIUS };
    const squares = pictured > 0 ? squaresFor(cam, room, limits) : [];
    if (pictured > 0) {
      const middle = this.#hillOver(this.#squareAt(pose.latitude, pose.longitude, Math.min(HILLS, 9)).square);
      if (middle !== null && tall < 900) { let [low, top_] = [Infinity, -Infinity]; for (let i = 3; i < middle.relief.slopes.length; i += 4 * 37) { const h = Math.max(0, middle.relief.slopes[i]!); low = Math.min(low, h); top_ = Math.max(top_, h); } this.#spread = Math.max(top_ - this.#land, this.#land - low, 0); } else this.#spread = 0;
      if (ask) this.#coarse(squares, kind, date);
    }
    if (scene.coming !== null && maps) for (const [i, one] of scene.coming.entries()) {
      if (one.tall > 5_000) continue;
      const there = squaresFor(camOf({ ...one, ground }), room, { ...limits, most: MAPS[kind].most, limit: 400 }).slice(0, i === scene.coming.length - 1 ? 24 : 7);
      for (const square of there) { this.#pictures!.get(kind, square.z, square.x, square.y, date, true); const up = this.#hillSquare(square); if (up !== null) this.#hills?.get('height', up.z, up.x, up.y, '', true); }
      if (i === scene.coming.length - 1 && one.tall < 8 && streets) this.#askTowns(one, room, camOf({ ...one, ground }), true);
    }
    const drawn: Array<{ readonly patch: Patch; readonly hill: Hill | null; readonly off: V3 }> = [];
    const wantedHills = tall < 1_600;
    for (const square of squares) {
      const shown = this.#best(square, kind, date, ask);
      let hill: Hill | null = null;
      if (this.#hills !== null && wantedHills) { const own = this.#hillSquare(square); if (own !== null) { hill = this.#hills.get('height', own.z, own.x, own.y, '', ask) ?? this.#hillOver(own); if (hill !== null && !this.#hillReady(hill)) hill = null; } }
      const patch = this.#patchFor(square, shown, hill);
      drawn.push({ patch, hill, off: less(patch.middle, cam.eye, RADIUS) });
    }
    const towns = streets && tall < 9 ? this.#askTowns(pose, room, cam, ask) : [];
    for (const it of [this.#pictures, this.#hills, this.#towns]) it?.end();

    /* how near the far things are */
    const under = (() => { const far = Math.hypot(...cam.eye); return this.heightAt((Math.asin(cam.eye[1] / far) * 180) / Math.PI, (Math.atan2(cam.eye[0], cam.eye[2]) * 180) / Math.PI) * this.rise; })();
    const deepness: readonly [number, number] = [Math.max(0.0003, (high - under) * (tall < 6 ? 0.06 : 0.3)), Math.sqrt(high * (2 * RADIUS + high)) + 120 + Math.min(260, this.#spread * 120)];
    const grow = streets ? (1 - from(tall, 2.3, 5.6)) * (kind === 'streets' ? smoothly(12, 34, cam.pitch) : 1) : 0;
    this.grown = grow;
    const reach: readonly [number, number] = [Math.max(0.9, Math.min(4.2, 0.7 + tall * 1.1)) * 0.72, Math.max(0.9, Math.min(4.2, 0.7 + tall * 1.1)) + cam.high * RADIUS * 0.6];
    const standing = grow > 0 ? towns.filter((one) => this.#townReady(one)) : [];
    this.#standing = streets && tall < 6 ? towns : [];
    for (const one of standing) { if (one.since < 0) one.since = this.#time; if (this.#time - one.since < 1.1) this.more = true; }
    const grownOf = (one: Town) => grow * smoothly(0, 1, (this.#time - one.since) / 1.05);
    const shade = this.#throwShade(standing, pose, cam, sun, sunHigh, grownOf, reach);

    /* drawing it */
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, frame.wide, frame.high);
    gl.clearDepth(1);
    gl.depthMask(true);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    const clouds = scene.clouds ? from(tall, 800, 4_200) : 0;
    const farness = from(tall, 430, 2_400);
    const lampsFar = from(tall, 30, 420);
    const place = [(frame.middle / frame.wide) * 2 - 1, 1 - (frame.up / frame.high) * 2, (frame.half * 2) / frame.wide, (frame.half * 2) / frame.high] as const;
    const common = ({ at }: Program): void => {
      for (const [key, v] of [['right', cam.right], ['up', cam.up], ['back', cam.back], ['top', top], ['sun', sun], ['moon', moon], ['skyTop', skyTop], ['skyRim', skyRim]] as const) { const where = at(key); if (where !== null) gl.uniform3f(where, v[0], v[1], v[2]); }
      for (const [key, v] of [['H', high], ['damp', damp], ['expo', expo], ['lamps', 1], ['lampsFar', lampsFar], ['rise', this.rise], ['awake', 0.44]] as const) { const where = at(key); if (where !== null) gl.uniform1f(where, v); }
      gl.uniform4f(at('frame'), ...place);
      gl.uniform2f(at('deepness'), ...deepness);
      gl.uniform2f(at('clouds'), clouds, (scene.when.getTime() / 8.64e7 / 9) % 1);
      this.#whole.forEach((one, i) => { const where = at(['day', 'night', 'rough', 'water', 'cloud'][i]!); if (where === null) return; gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, one); gl.uniform1i(where, i); });
      const where = at('shade');
      if (where !== null) { gl.activeTexture(gl.TEXTURE10); gl.bindTexture(gl.TEXTURE_2D, this.#shade.texture); gl.uniform1i(where, 10); gl.uniform4f(at('shadeIs'), shade === null ? 0 : 1, shade?.wide ?? 1, (shade?.wide ?? 1) * 0.0022, 1 / SHADE); if (shade !== null) { gl.uniform3f(at('shadeFrom'), ...shade.from); gl.uniform3f(at('shadeRight'), ...shade.right); gl.uniform3f(at('shadeUp'), ...shade.up); } }
    };
    if (drawn.length > 0) {
      const { it, at } = this.#ground;
      gl.useProgram(it);
      common(this.#ground);
      const painted = kind === 'ground' ? 1 - from(tall, 2.6, 7.2) : 0;
      for (const [key, v] of [['pictured', pictured], ['farness', farness], ['steep', kind === 'ground' ? 0.8 : 1.15], ['near', 1 - from(tall, 3, 14)], ['painted', painted], ['still', this.#time], ['mapped', kind === 'ground' || kind === 'marble' ? 0 : 1]] as const) gl.uniform1f(at(key), v);
      gl.uniform1i(at('fine'), high > 260 ? 1 : 0);
      for (const [i, key] of (['first', 'second', 'relief', 'paint', 'what'] as const).entries()) gl.uniform1i(at(key), 5 + i);
      const put = (slot: number, key: string, texture: WebGLTexture | null, square: Square, of: Square | null, much = 1) => { gl.activeTexture(gl.TEXTURE5 + slot); gl.bindTexture(gl.TEXTURE_2D, texture ?? this.#none); if (texture === null || of === null) { gl.uniform4f(at(key), 0, 0, 1, 0); return; } const part = partOf(square, of); gl.uniform4f(at(key), part.across, part.down, part.size, much); };
      for (const { patch, hill, off } of drawn) {
        const { square, first, second } = patch;
        const fade = Math.min(1, (this.#time - patch.since) / FADE);
        if (fade < 1 && second !== null) this.more = true;
        if (fade >= 1 && first !== null) patch.first = null;
        put(0, 'firstAt', first?.picture.texture ?? null, square, first?.square ?? null);
        put(1, 'secondAt', second?.picture.texture ?? null, square, second?.square ?? null);
        put(2, 'reliefAt', hill?.texture ?? null, square, hill?.relief.square ?? null);
        const paint = painted > 0 && square.z >= TOWNS ? this.#paintFor(square, ask) : null;
        if (paint !== null && patch.paint === null) patch.paintSince = this.#time;
        patch.paint = paint?.key ?? null;
        const come = paint === null ? 0 : smoothly(0, 1, (this.#time - patch.paintSince) / 0.5);
        if (paint !== null && come < 1) this.more = true;
        put(3, 'paintAt', paint?.it.colour ?? null, square, paint?.square ?? null, come);
        gl.activeTexture(gl.TEXTURE9); gl.bindTexture(gl.TEXTURE_2D, paint?.it.what ?? this.#none);
        gl.uniform1f(at('fade'), smoothly(0, 1, fade));
        gl.uniform3f(at('from'), ...off);
        gl.uniform3f(at('middle'), ...patch.middle);
        gl.uniform1f(at('hang'), Math.min(24, (boundOf(square).wide * RADIUS) * 0.045));
        gl.bindVertexArray(patch.array);
        gl.drawElements(gl.TRIANGLES, this.#many, gl.UNSIGNED_SHORT, 0);
      }
    }
    for (const which of ['walls', 'roofs'] as const) {
      if (standing.length === 0) break;
      const prog = which === 'walls' ? this.#wall : this.#roof;
      gl.useProgram(prog.it);
      common(prog);
      gl.uniform2f(prog.at('reach'), ...reach);
      for (const town of standing) {
        this.#standAt(prog, town, cam.eye, grownOf(town));
        if (which === 'roofs') {
          const { square } = town.city;
          const shown = this.#best(square, kind === 'ground' ? kind : 'ground', '', false);
          gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, shown?.picture.texture ?? this.#none); gl.uniform1i(prog.at('first'), 5);
          const part = shown === null ? null : partOf(square, shown.square);
          gl.uniform4f(prog.at('firstAt'), part?.across ?? 0, part?.down ?? 0, part?.size ?? 1, part === null ? 0 : 1);
          const wide = boundOf(square).wide * RADIUS * 1_000;
          gl.uniform2f(prog.at('size'), wide, wide);
          gl.bindVertexArray(town.roofs);
          gl.drawElements(gl.TRIANGLES, town.city.roofOrder.length, gl.UNSIGNED_INT, 0);
        } else { gl.bindVertexArray(town.walls); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, town.city.walls.length / WALL); }
      }
    }
    if (standing.some((one) => one.trees.length > 0)) {
      gl.useProgram(this.#tree.it);
      common(this.#tree);
      gl.uniform2f(this.#tree.at('reach'), ...reach);
      const here = spotOn(pose.latitude, pose.longitude);
      for (const town of standing) {
        if (town.trees.length === 0) continue;
        this.#standAt(this.#tree, town, cam.eye, grownOf(town));
        const near = tall < 1.1 && Math.hypot(...less(boundOf(town.city.square).middle, here, RADIUS)) < 1.5 ? 0 : 1;
        gl.bindVertexArray(town.trees[near]!);
        gl.drawElementsInstanced(gl.TRIANGLES, this.#shapes[near]!.many, gl.UNSIGNED_SHORT, 0, town.city.trees.length / TREE);
      }
    }
    gl.useProgram(this.#sky.it);
    common(this.#sky);
    gl.uniform4f(this.#sky.at('view'), frame.middle, frame.high - frame.up, frame.half, scene.clouds ? nearness : 0);
    if (nearness > 0.5 && scene.clouds) gl.uniform2f(this.#sky.at('clouds'), 1, 0);
    const eastward = unit(cross([0, 1, 0], top));
    gl.uniform3f(this.#sky.at('eastward'), ...eastward);
    const eyeLat = Math.asin(top[1]);
    gl.uniform2f(this.#sky.at('under'), ((Math.atan2(top[0], top[2]) * RADIUS * Math.cos(eyeLat)) % 900) + this.#time * 0.004, (eyeLat * RADIUS) % 900);
    gl.uniform1f(this.#sky.at('stars'), 1);
    gl.bindVertexArray(this.#sheet);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    const seen = kind === 'plain' ? 0 : from(tall, 260, 900);
    if (seen > 0) {
      gl.disable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      const { it, at } = this.#lines;
      gl.useProgram(it);
      common(this.#lines);
      gl.uniform3f(at('eye'), ...cam.eye);
      gl.uniform3f(at('high'), ...top);
      this.#borders.forEach((one, which) => {
        if (one.count === 0 || (which === 0 && !scene.borders)) return;
        if (which === 0) gl.uniform4f(at('colour'), 1, 0.92, 0.9, 0.24 * seen); else gl.uniform4f(at('colour'), 1, 0.22, 0.3, seen);
        gl.bindVertexArray(one.array);
        gl.drawArrays(gl.LINES, 0, one.count);
      });
    }
    gl.bindVertexArray(null);
    this.#tidy();
  }
  #hillSquare(square: Square): Square | null { const z = Math.min(HILLS, square.z - 1); return z < 5 ? null : over(square, square.z - z); }
  /** The towns round what is looked at, the nearest first. */
  #askTowns(pose: Pose, room: Room, cam: Cam, ask: boolean): readonly Town[] {
    const reach = Math.max(0.9, Math.min(4.2, 0.7 + pose.tall * 1.1));
    const ahead = Math.hypot(...less(cam.eye, spotOn(pose.latitude, pose.longitude), RADIUS));
    const { square } = this.#squareAt(pose.latitude, pose.longitude, TOWNS);
    const all: Array<{ readonly x: number; readonly y: number; readonly off: number }> = [];
    for (let dy = -3; dy <= 3; dy += 1) for (let dx = -3; dx <= 3; dx += 1) {
      const one = { z: TOWNS, x: (square.x + dx + 2 ** TOWNS) % 2 ** TOWNS, y: square.y + dy };
      if (one.y < 0 || one.y >= 2 ** TOWNS) continue;
      const { middle, reach: wide } = boundOf(one);
      const q = less(middle, cam.eye, RADIUS);
      const off = Math.hypot(...q) - wide * RADIUS;
      if (off > Math.max(reach, ahead * 1.15)) continue;
      const deep = -dot(q, cam.back);
      const r = wide * RADIUS + 0.2;
      if (deep < -r || ([[room.left, cam.right, -1], [room.right, cam.right, 1], [room.top, cam.up, 1], [room.bottom, cam.up, -1]] as const).some(([far, way, sign]) => (sign * dot(q, way) * LENS - far * deep) / Math.hypot(LENS, far) > r)) continue;
      all.push({ x: one.x, y: one.y, off: Math.hypot(...less(middle, spotOn(pose.latitude, pose.longitude), RADIUS)) * 0.6 + Math.max(0, off) });
    }
    all.sort((a, b) => a.off - b.off);
    const out: Town[] = [];
    for (const { x, y } of all.slice(0, 9)) {
      // A house stands on the land, so that is wanted first.
      const up = over({ z: TOWNS, x, y }, 1);
      const known = this.#hills!.get('height', up.z, up.x, up.y, '', ask) !== null || this.#hills!.failed('height', up.z, up.x, up.y, '');
      const had = this.#towns!.get('city', TOWNS, x, y, '', ask && known);
      if (had !== null) out.push(had);
    }
    return out;
  }
  #standAt({ at }: Program, town: Town, eye: V3, grow: number): void {
    const gl = this.#gl;
    const { middle } = boundOf(town.city.square);
    const east = unit(cross([0, 1, 0], middle));
    gl.uniform3f(at('from'), ...less(middle, eye, RADIUS));
    gl.uniform3f(at('E_'), ...east);
    gl.uniform3f(at('N_'), ...cross(middle, east));
    gl.uniform3f(at('U_'), ...middle);
    gl.uniform1f(at('grow'), grow);
  }
  /** What stands in the way of the sun, seen from where it is. */
  #throwShade(standing: readonly Town[], pose: Pose, cam: Cam, sun: V3, sunHigh: number, grownOf: (one: Town) => number, reach: readonly [number, number]): { readonly wide: number; readonly from: V3; readonly right: V3; readonly up: V3 } | null {
    if (standing.length === 0 || sunHigh < 0.02) return null;
    const gl = this.#gl;
    const land = 1 + (this.#land * this.rise) / RADIUS;
    const wide = Math.max(0.12, Math.min(2.6, 0.1 + pose.tall * 0.95));
    const middle = spotOn(pose.latitude, pose.longitude).map((one) => one * land);
    const right = unit(cross(Math.abs(sun[1]) > 0.95 ? [1, 0, 0] : [0, 1, 0], sun));
    const up = cross(sun, right);
    // It moves by whole points of its own picture, or the edges of the shade would crawl.
    const step = (wide * 2) / SHADE;
    const fixed = (v: V3) => { const at = dot(middle, v) * RADIUS; return (Math.round(at / step) * step - at) / RADIUS; };
    const [dx, dy] = [fixed(right), fixed(up)];
    const centre = middle.map((one, i) => one + right[i]! * dx + up[i]! * dy);
    const out = { wide, from: less(centre, cam.eye, RADIUS), right, up };
    const key = `${wide.toFixed(3)} ${centre.map((one) => one.toFixed(8)).join()} ${sun.map((one) => one.toFixed(4)).join()} ${standing.map((one) => `${keyOf(one.city.square)}:${grownOf(one).toFixed(3)}`).join()} ${reach.map((one) => one.toFixed(2)).join()}`;
    if (key === this.#shadeKey) return out;
    this.#shadeKey = key;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.#shade.into);
    gl.viewport(0, 0, SHADE, SHADE);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.clearDepth(1);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1.4, 3);
    for (const [prog, which] of [[this.#wallShade, 'walls'], [this.#roofShade, 'roofs'], [this.#treeShade, 'trees']] as const) {
      gl.useProgram(prog.it);
      gl.uniform3f(prog.at('eye'), ...out.from); gl.uniform3f(prog.at('shadeRight'), ...right); gl.uniform3f(prog.at('shadeUp'), ...up); gl.uniform3f(prog.at('sunward'), ...sun);
      gl.uniform1f(prog.at('wide'), wide); gl.uniform1f(prog.at('rise'), this.rise); gl.uniform2f(prog.at('reach'), ...reach);
      for (const town of standing) { this.#standAt(prog, town, cam.eye, grownOf(town)); if (which === 'trees') { if (town.trees.length === 0) continue; gl.bindVertexArray(town.trees[1]!); gl.drawElementsInstanced(gl.TRIANGLES, this.#shapes[1]!.many, gl.UNSIGNED_SHORT, 0, town.city.trees.length / TREE); continue; } gl.bindVertexArray(town[which]); if (which === 'walls') gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, town.city.walls.length / WALL); else gl.drawElements(gl.TRIANGLES, town.city.roofOrder.length, gl.UNSIGNED_INT, 0); }
    }
    gl.disable(gl.POLYGON_OFFSET_FILL);
    return out;
  }
  /** What has not been looked at for a while is given back. */
  #tidy(): void {
    const gl = this.#gl;
    if (this.#patches.size > 260) for (const [key, one] of this.#patches) if (this.#frame - one.used > 40) { gl.deleteVertexArray(one.array); gl.deleteBuffer(one.buffer); this.#patches.delete(key); }
    if (this.#paints.size > 44) for (const [key, one] of [...this.#paints].sort((a, b) => a[1].used - b[1].used).slice(0, this.#paints.size - 36)) if (one.state !== 'coming' && this.#frame - one.used > 20) this.#dropPaint(key, one);
  }
}
