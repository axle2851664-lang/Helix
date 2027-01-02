import { CannotOpen, facing, MOST_FACES, PLAIN, STILL, type Motion, type Node, type Piece, type Skin, type Solid, type Track } from './solid.js';

export const KINDS = ['glb', 'gltf', 'obj', 'stl', 'ply'] as const;
export const kindOf = (name: string): (typeof KINDS)[number] | null => KINDS.find((one) => name.toLowerCase().endsWith(`.${one}`)) ?? null;
const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
const many = (n: number) => { if (n > MOST_FACES) throw new CannotOpen(`It has ${Math.round(n / 1e6)} million faces, which is more than I can show without the screen stopping.`); };
const tidy = (name: string) => name.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '');
/** A piece from corners and faces, with its creases worked out where the file says nothing of them. */
function piece(name: string, at: Float32Array<ArrayBuffer>, faces: Uint32Array<ArrayBuffer>, skin: Skin, given: { out?: Float32Array<ArrayBuffer> | null; wrap?: Float32Array<ArrayBuffer> | null; node?: number } = {}): Piece {
  many(faces.length / 3);
  const node = given.node ?? 0;
  for (const one of faces) if (one >= at.length / 3) throw new CannotOpen('It is broken: one of its faces has a corner that is not there.');
  if (given.out != null && given.out.length === at.length) return { name, at, out: given.out, wrap: given.wrap ?? null, faces, skin, node };
  const it = facing(at, faces);
  const wrap = given.wrap == null ? null : Float32Array.from({ length: it.from.length * 2 }, (_, i) => given.wrap![it.from[i >> 1]! * 2 + (i & 1)] ?? 0);
  return { name, at: it.at, out: it.out, wrap, faces: it.faces, skin, node };
}
const one = (name: string, pieces: readonly Piece[], mm: number | null, notes: readonly string[] = []): Solid => { if (pieces.length === 0 || pieces.every((it) => it.faces.length === 0)) throw new CannotOpen('There is nothing in it to be seen.'); return { name: tidy(name), pieces, nodes: [STILL], motions: [], mm, notes }; };

/* ---- STL: triangles, and nothing else ---- */
function stl(name: string, bytes: Uint8Array): Solid {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = bytes.length >= 84 ? view.getUint32(80, true) : -1;
  // Some that are not words begin with "solid" all the same. How long it is tells them apart.
  if (count >= 0 && bytes.length >= 84 + count * 50 && !(84 + count * 50 !== bytes.length && /^\s*solid[\s\S]*facet/.test(text(bytes.subarray(0, 600))))) {
    many(count);
    const at = new Float32Array(count * 9);
    for (let i = 0; i < count; i += 1) for (let k = 0; k < 9; k += 1) at[i * 9 + k] = view.getFloat32(84 + i * 50 + 12 + k * 4, true);
    return one(name, [piece('Solid', at, Uint32Array.from({ length: count * 3 }, (_, i) => i), PLAIN)], 1, ['An STL file has no colours in it, and does not say what its units are. I took them as millimetres, which they nearly always are.']);
  }
  const at: number[] = [];
  for (const hit of text(bytes).matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/g)) at.push(Number(hit[1]), Number(hit[2]), Number(hit[3]));
  if (at.length < 9 || at.some((it) => !Number.isFinite(it))) throw new CannotOpen('It says it is an STL file, and I can find no faces in it.');
  const whole = at.length - (at.length % 9);
  return one(name, [piece('Solid', Float32Array.from(at.slice(0, whole)), Uint32Array.from({ length: whole / 3 }, (_, i) => i), PLAIN)], 1, ['An STL file has no colours in it, and does not say what its units are. I took them as millimetres, which they nearly always are.']);
}

/* ---- OBJ, and what its colours are in ---- */
const light = (v: number) => Math.max(0, Math.min(1, v)) ** 2.2;
export function skinsOf(mtl: string): Map<string, Skin> {
  const out = new Map<string, Skin>();
  let now: { name: string; tint: [number, number, number]; metal: number; rough: number; through: number } | null = null;
  const keep = () => { if (now !== null) out.set(now.name, { ...now }); };
  for (const line of mtl.split(/\r?\n/)) {
    const [key = '', ...rest] = line.trim().split(/\s+/);
    const n = rest.map(Number);
    if (key === 'newmtl') { keep(); now = { name: rest.join(' '), tint: [0.6, 0.6, 0.6], metal: 0, rough: 0.55, through: 0 }; }
    else if (now === null) continue;
    else if (key === 'Kd' && n.length >= 3) now.tint = [light(n[0]!), light(n[1]!), light(n[2]!)];
    else if (key === 'Ns') now.rough = Math.max(0.08, Math.min(1, Math.sqrt(2 / ((n[0] ?? 10) + 2))));
    else if (key === 'd') now.through = 1 - Math.max(0, Math.min(1, n[0] ?? 1));
    else if (key === 'Tr') now.through = Math.max(0, Math.min(1, n[0] ?? 0));
    else if (key === 'Pm') now.metal = Math.max(0, Math.min(1, n[0] ?? 0));
    else if (key === 'Pr') now.rough = Math.max(0.05, Math.min(1, n[0] ?? 0.5));
  }
  keep();
  return out;
}
function obj(name: string, bytes: Uint8Array, beside: ReadonlyMap<string, Uint8Array>): Solid {
  const [v, vn, vt]: [number[], number[], number[]] = [[], [], []];
  const skins = new Map<string, Skin>();
  const groups = new Map<string, { at: number[]; out: number[]; wrap: number[]; faces: number[]; had: Map<string, number>; skin: Skin; whole: boolean }>();
  const notes: string[] = [];
  let skin = PLAIN;
  let part = 'Solid';
  let faces = 0;
  const pick = (i: number, of: readonly number[], size: number) => (i < 0 ? of.length / size + i : i - 1);
  for (const raw of text(bytes).replace(/\\\r?\n/g, ' ').split('\n')) {
    const line = raw.trim();
    if (line === '' || line[0] === '#') continue;
    const words = line.split(/\s+/);
    const key = words[0];
    if (key === 'v') v.push(Number(words[1]), Number(words[2]), Number(words[3]));
    else if (key === 'vn') vn.push(Number(words[1]), Number(words[2]), Number(words[3]));
    else if (key === 'vt') vt.push(Number(words[1]), 1 - Number(words[2] ?? 0));
    else if (key === 'o' || key === 'g') part = words.slice(1).join(' ') || part;
    else if (key === 'mtllib') { const file = words.slice(1).join(' '); const found = [...beside].find(([at]) => at.toLowerCase() === file.toLowerCase().replace(/^.*[\\/]/, '')); if (found === undefined) notes.push(`Its colours are in another file, ${file}. Open both together to see them.`); else for (const [id, it] of skinsOf(text(found[1]))) skins.set(id, it); }
    else if (key === 'usemtl') skin = skins.get(words.slice(1).join(' ')) ?? { ...PLAIN, name: words.slice(1).join(' ') || 'Plain' };
    else if (key === 'f') {
      many(faces += words.length - 3);
      const id = `${part}\n${skin.name}`;
      let g = groups.get(id);
      if (g === undefined) { g = { at: [], out: [], wrap: [], faces: [], had: new Map(), skin, whole: true }; groups.set(id, g); }
      const corners = words.slice(1).map((word) => {
        const had = g.had.get(word);
        if (had !== undefined) return had;
        const [p = '', t = '', n = ''] = word.split('/');
        const [a, b, c] = [pick(Number(p), v, 3), t === '' ? -1 : pick(Number(t), vt, 2), n === '' ? -1 : pick(Number(n), vn, 3)];
        if (!(a >= 0) || a * 3 + 2 >= v.length) throw new CannotOpen('It is broken: one of its faces has a corner that is not there.');
        g.at.push(v[a * 3]!, v[a * 3 + 1]!, v[a * 3 + 2]!);
        if (c < 0 || c * 3 + 2 >= vn.length) g.whole = false; else g.out.push(vn[c * 3]!, vn[c * 3 + 1]!, vn[c * 3 + 2]!);
        g.wrap.push(vt[b * 2] ?? 0, vt[b * 2 + 1] ?? 0);
        const i = g.at.length / 3 - 1;
        g.had.set(word, i);
        return i;
      });
      for (let i = 2; i < corners.length; i += 1) g.faces.push(corners[0]!, corners[i - 1]!, corners[i]!);
    }
  }
  return one(name, [...groups].map(([id, g]) => piece(id.split('\n')[0]!, Float32Array.from(g.at), Uint32Array.from(g.faces), g.skin, { out: g.whole ? Float32Array.from(g.out) : null, wrap: Float32Array.from(g.wrap) })), null, [...new Set(notes), 'An OBJ file does not say what its units are. Choose them if you want its real size.']);
}

/* ---- PLY: as it comes from a scanner ---- */
const SIZES: Readonly<Record<string, readonly [number, (v: DataView, at: number, small: boolean) => number]>> = { char: [1, (v, i) => v.getInt8(i)], int8: [1, (v, i) => v.getInt8(i)], uchar: [1, (v, i) => v.getUint8(i)], uint8: [1, (v, i) => v.getUint8(i)], short: [2, (v, i, s) => v.getInt16(i, s)], int16: [2, (v, i, s) => v.getInt16(i, s)], ushort: [2, (v, i, s) => v.getUint16(i, s)], uint16: [2, (v, i, s) => v.getUint16(i, s)], int: [4, (v, i, s) => v.getInt32(i, s)], int32: [4, (v, i, s) => v.getInt32(i, s)], uint: [4, (v, i, s) => v.getUint32(i, s)], uint32: [4, (v, i, s) => v.getUint32(i, s)], float: [4, (v, i, s) => v.getFloat32(i, s)], float32: [4, (v, i, s) => v.getFloat32(i, s)], double: [8, (v, i, s) => v.getFloat64(i, s)], float64: [8, (v, i, s) => v.getFloat64(i, s)] };
function ply(name: string, bytes: Uint8Array): Solid {
  const head = text(bytes.subarray(0, 20_000));
  const end = /end_header\r?\n/.exec(head);
  const how = /format (ascii|binary_little_endian|binary_big_endian)/.exec(head)?.[1];
  if (end === null || how === undefined) throw new CannotOpen('It says it is a PLY file, and does not begin like one.');
  const parts: Array<{ name: string; count: number; has: Array<{ name: string; type: string; list: string | null }> }> = [];
  for (const line of head.slice(0, end.index).split(/\r?\n/)) { const w = line.trim().split(/\s+/); if (w[0] === 'element') parts.push({ name: w[1]!, count: Number(w[2]), has: [] }); else if (w[0] === 'property') parts.at(-1)?.has.push(w[1] === 'list' ? { name: w[4]!, type: w[3]!, list: w[2]! } : { name: w[2]!, type: w[1]!, list: null }); }
  const from = new TextEncoder().encode(head.slice(0, end.index + end[0].length)).length;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const words = how === 'ascii' ? text(bytes.subarray(from)).split(/\s+/).filter((it) => it !== '') : null;
  let [i, w] = [from, 0];
  const read = (type: string): number => { if (words !== null) return Number(words[w++]); const it = SIZES[type]; if (it === undefined || i + it[0] > bytes.length) throw new CannotOpen('It stops before it is finished.'); const got = it[1](view, i, how === 'binary_little_endian'); i += it[0]; return got; };
  const [at, out, tint, faces]: [number[], number[], number[], number[]] = [[], [], [], []];
  for (const part of parts) {
    if (part.name === 'face') many(part.count);
    for (let k = 0; k < part.count; k += 1) {
      const row: Record<string, number> = {};
      for (const it of part.has) {
        if (it.list === null) { row[it.name] = read(it.type); continue; }
        const long = read(it.list);
        const all = Array.from({ length: long }, () => read(it.type));
        if (part.name === 'face' && /vertex_ind/.test(it.name)) for (let c = 2; c < all.length; c += 1) faces.push(all[0]!, all[c - 1]!, all[c]!);
      }
      if (part.name !== 'vertex') continue;
      at.push(row['x'] ?? 0, row['y'] ?? 0, row['z'] ?? 0);
      if (row['nx'] !== undefined) out.push(row['nx'], row['ny'] ?? 0, row['nz'] ?? 0);
      if (row['red'] !== undefined) tint.push(row['red'], row['green'] ?? 0, row['blue'] ?? 0);
    }
  }
  if (faces.length === 0) throw new CannotOpen(at.length > 0 ? 'It is a cloud of points with no faces between them, which I cannot show as a solid thing.' : 'There is nothing in it to be seen.');
  const mean = [0, 1, 2].map((k) => { let sum = 0; for (let j = k; j < tint.length; j += 3) sum += tint[j]!; return tint.length === 0 ? null : light(sum / (tint.length / 3) / 255); });
  return one(name, [piece('Solid', Float32Array.from(at), Uint32Array.from(faces), mean[0] === null ? PLAIN : { ...PLAIN, tint: mean as [number, number, number] }, { out: out.length === at.length ? Float32Array.from(out) : null })], null, [...(tint.length > 0 ? ['Each of its points has a colour of its own. I show it in the average of them.'] : []), 'A PLY file does not say what its units are. Choose them if you want its real size.']);
}

/* ---- glTF, which has everything in it ---- */
interface Gltf {
  readonly asset?: { version?: string }; readonly extensionsRequired?: readonly string[]; readonly scene?: number; readonly scenes?: ReadonlyArray<{ nodes?: number[] }>;
  readonly nodes?: ReadonlyArray<{ name?: string; mesh?: number; skin?: number; children?: number[]; translation?: number[]; rotation?: number[]; scale?: number[]; matrix?: number[] }>;
  readonly meshes?: ReadonlyArray<{ name?: string; primitives: ReadonlyArray<{ attributes: Record<string, number>; indices?: number; material?: number; mode?: number; targets?: unknown }> }>;
  readonly accessors?: ReadonlyArray<{ bufferView?: number; byteOffset?: number; componentType: number; count: number; type: string; normalized?: boolean; sparse?: unknown }>;
  readonly bufferViews?: ReadonlyArray<{ buffer: number; byteOffset?: number; byteLength: number; byteStride?: number }>; readonly buffers?: ReadonlyArray<{ uri?: string; byteLength: number }>;
  readonly materials?: ReadonlyArray<{ name?: string; alphaMode?: string; emissiveFactor?: number[]; extensions?: { KHR_materials_transmission?: { transmissionFactor?: number } }; pbrMetallicRoughness?: { baseColorFactor?: number[]; metallicFactor?: number; roughnessFactor?: number; baseColorTexture?: { index: number } } }>;
  readonly textures?: ReadonlyArray<{ source?: number }>; readonly images?: ReadonlyArray<{ uri?: string; bufferView?: number; mimeType?: string }>;
  readonly animations?: ReadonlyArray<{ name?: string; channels: ReadonlyArray<{ sampler: number; target: { node?: number; path: string } }>; samplers: ReadonlyArray<{ input: number; output: number; interpolation?: string }> }>;
}
const COMPONENTS: Readonly<Record<number, readonly [size: number, read: (v: DataView, at: number) => number, full: number]>> = { 5120: [1, (v, i) => v.getInt8(i), 127], 5121: [1, (v, i) => v.getUint8(i), 255], 5122: [2, (v, i) => v.getInt16(i, true), 32_767], 5123: [2, (v, i) => v.getUint16(i, true), 65_535], 5125: [4, (v, i) => v.getUint32(i, true), 4_294_967_295], 5126: [4, (v, i) => v.getFloat32(i, true), 1] };
const WIDTH: Readonly<Record<string, number>> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
function bytesIn(uri: string, beside: ReadonlyMap<string, Uint8Array>): Uint8Array {
  const data = /^data:[^,]*?(;base64)?,/.exec(uri);
  if (data !== null) { const body = uri.slice(data[0].length); return data[1] === undefined ? new TextEncoder().encode(decodeURIComponent(body)) : Uint8Array.from(atob(body), (c) => c.charCodeAt(0)); }
  // Only what was opened with it. Nothing is fetched because a file says so.
  const wanted = decodeURIComponent(uri).replace(/^.*[\\/]/, '').toLowerCase();
  const found = [...beside].find(([at]) => at.toLowerCase() === wanted);
  if (found === undefined) throw new CannotOpen(`Part of it is in another file, ${wanted}. Open them all together.`);
  return found[1];
}
function gltf(name: string, bytes: Uint8Array, beside: ReadonlyMap<string, Uint8Array>): Solid {
  let it: Gltf;
  let inside: Uint8Array | null = null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const parse = (from: Uint8Array): Gltf => { try { return JSON.parse(text(from)) as Gltf; } catch { throw new CannotOpen('It is broken: I cannot read what is in it.'); } };
  if (bytes.length > 20 && view.getUint32(0, true) === 0x46546c67) {
    const long = view.getUint32(12, true);
    if (20 + long > bytes.length) throw new CannotOpen('It stops before it is finished.');
    it = parse(bytes.subarray(20, 20 + long));
    const next = 20 + long;
    if (next + 8 <= bytes.length) inside = bytes.subarray(next + 8, next + 8 + view.getUint32(next, true));
  } else it = parse(bytes);
  if (!(it.asset?.version ?? '').startsWith('2')) throw new CannotOpen('It is of an older kind of glTF, from before 2017, that I cannot read.');
  const cannot = (it.extensionsRequired ?? []).filter((one_) => !/^KHR_(?:materials_\w+|texture_transform|mesh_quantization|lights_punctual)$/.test(one_));
  if (cannot.length > 0) throw new CannotOpen(/draco|meshopt/i.test(cannot.join()) ? 'It is packed in a way that I cannot unpack (Draco or Meshopt). Save it again without compression.' : `It needs something that I do not have: ${cannot.join(', ')}.`);
  const buffers = new Map<number, Uint8Array>();
  const buffer = (i: number): Uint8Array => { let had = buffers.get(i); if (had === undefined) { const from = it.buffers?.[i]; if (from === undefined) throw new CannotOpen('It is broken: part of it is missing.'); had = from.uri === undefined ? inside ?? new Uint8Array() : bytesIn(from.uri, beside); buffers.set(i, had); } return had; };
  const numbers = (i: number): Float32Array<ArrayBuffer> => {
    const a = it.accessors?.[i];
    const c = a === undefined ? undefined : COMPONENTS[a.componentType];
    if (a === undefined || c === undefined) throw new CannotOpen('It is broken: part of it is missing.');
    const wide = WIDTH[a.type] ?? 1;
    many(a.count / 3);
    const out = new Float32Array(a.count * wide);
    if (a.bufferView === undefined) return out;
    const b = it.bufferViews?.[a.bufferView];
    if (b === undefined) throw new CannotOpen('It is broken: part of it is missing.');
    const from = buffer(b.buffer);
    const v = new DataView(from.buffer, from.byteOffset, from.byteLength);
    const start = (b.byteOffset ?? 0) + (a.byteOffset ?? 0);
    const step = b.byteStride ?? c[0] * wide;
    if (start + step * Math.max(0, a.count - 1) + c[0] * wide > from.length) throw new CannotOpen('It stops before it is finished.');
    for (let n = 0; n < a.count; n += 1) for (let k = 0; k < wide; k += 1) { const got = c[1](v, start + n * step + k * c[0]); out[n * wide + k] = a.normalized === true ? Math.max(-1, got / c[2]) : got; }
    return out;
  };
  const faces = (i: number): Uint32Array<ArrayBuffer> => Uint32Array.from(numbers(i));
  const skins = (it.materials ?? []).map((m): Skin => {
    const p = m.pbrMetallicRoughness ?? {};
    const [r = 1, g = 1, b = 1, a = 1] = p.baseColorFactor ?? [];
    const image = p.baseColorTexture === undefined ? undefined : it.images?.[it.textures?.[p.baseColorTexture.index]?.source ?? -1];
    let picture: Blob | undefined;
    try { if (image?.bufferView !== undefined) { const at = it.bufferViews?.[image.bufferView]; if (at !== undefined) picture = new Blob([buffer(at.buffer).slice(at.byteOffset ?? 0, (at.byteOffset ?? 0) + at.byteLength)], { type: image.mimeType ?? 'image/png' }); } else if (image?.uri !== undefined) picture = new Blob([bytesIn(image.uri, beside).slice()]); } catch { /* It is shown in its colour instead. */ }
    const glow = m.emissiveFactor?.some((one_) => one_ > 0) === true ? m.emissiveFactor as [number, number, number] : undefined;
    return { name: m.name ?? 'Material', tint: [r, g, b], metal: p.metallicFactor ?? 1, rough: Math.max(0.05, p.roughnessFactor ?? 1), through: Math.max(m.alphaMode === 'BLEND' ? 1 - a : 0, (m.extensions?.KHR_materials_transmission?.transmissionFactor ?? 0) * 0.85), ...(picture === undefined ? {} : { picture }), ...(glow === undefined ? {} : { glow }) };
  });
  const parents = new Int32Array(it.nodes?.length ?? 0).fill(-1);
  it.nodes?.forEach((node, i) => node.children?.forEach((child) => { if (child < parents.length && child !== i) parents[child] = i; }));
  const nodes: Node[] = (it.nodes ?? []).map((node, i) => {
    if (node.matrix !== undefined) { const m = node.matrix; const size = [0, 1, 2].map((c) => Math.hypot(m[c * 4]!, m[c * 4 + 1]!, m[c * 4 + 2]!) || 1); return { name: node.name ?? '', parent: parents[i]!, move: m.slice(12, 15), size, turn: turnOf(m.map((v, k) => (k % 4 < 3 && k < 12 ? v / size[(k / 4) | 0]! : v))) }; }
    return { name: node.name ?? '', parent: parents[i]!, move: node.translation ?? [0, 0, 0], turn: node.rotation ?? [0, 0, 0, 1], size: node.scale ?? [1, 1, 1] };
  });
  const notes: string[] = [];
  const pieces: Piece[] = [];
  let skinned = false;
  const seen = new Set<number>();
  const walk = (i: number): void => {
    const node = it.nodes?.[i];
    if (node === undefined || seen.has(i)) return;
    seen.add(i);
    if (node.skin !== undefined) skinned = true;
    if (node.mesh !== undefined) for (const p of it.meshes?.[node.mesh]?.primitives ?? []) {
      if ((p.mode ?? 4) !== 4 || p.attributes['POSITION'] === undefined) continue;
      const at = numbers(p.attributes['POSITION']);
      pieces.push(piece(node.name ?? it.meshes?.[node.mesh]?.name ?? 'Part', at, p.indices === undefined ? Uint32Array.from({ length: at.length / 3 }, (_, k) => k) : faces(p.indices), skins[p.material ?? -1] ?? PLAIN, { out: p.attributes['NORMAL'] === undefined ? null : numbers(p.attributes['NORMAL']), wrap: p.attributes['TEXCOORD_0'] === undefined ? null : numbers(p.attributes['TEXCOORD_0']), node: i }));
    }
    node.children?.forEach(walk);
  };
  (it.scenes?.[it.scene ?? 0]?.nodes ?? nodes.flatMap((one_, i) => (one_.parent < 0 ? [i] : []))).forEach(walk);
  if (pieces.length === 0) throw new CannotOpen('There is nothing in it to be seen.');
  const motions = (it.animations ?? []).map((a, i): Motion => {
    const tracks = a.channels.flatMap((c): Track[] => {
      const what = ({ translation: 'move', rotation: 'turn', scale: 'size' } as Record<string, Track['what'] | undefined>)[c.target.path];
      const s = a.samplers[c.sampler];
      if (what === undefined || c.target.node === undefined || s === undefined) return [];
      const [times, all] = [numbers(s.input), numbers(s.output)];
      const wide = what === 'turn' ? 4 : 3;
      // A smooth one has the slopes before and after each. Only what it comes to is used.
      const values = s.interpolation === 'CUBICSPLINE' ? Float32Array.from({ length: times.length * wide }, (_, k) => all[((k / wide) | 0) * wide * 3 + wide + (k % wide)]!) : all;
      return [{ node: c.target.node, what, times, values, jumps: s.interpolation === 'STEP' }];
    });
    return { name: a.name ?? `Movement ${i + 1}`, tracks, long: Math.max(0, ...tracks.map((t) => t.times.at(-1) ?? 0)) };
  }).filter((one_) => one_.tracks.length > 0 && one_.long > 0);
  if (skinned) notes.push('It has bones that bend it. I show it standing still, and do not bend it.');
  return { name: tidy(name), pieces, nodes: nodes.length === 0 ? [STILL] : nodes, motions: skinned ? [] : motions, mm: 1_000, notes };
}
/** A turn, from the nine numbers of one. */
function turnOf(m: readonly number[]): readonly number[] {
  const [a, b, c, d, e, f, g, h, i] = [m[0]!, m[4]!, m[8]!, m[1]!, m[5]!, m[9]!, m[2]!, m[6]!, m[10]!];
  const t = a + e + i;
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; return [(h - f) / s, (c - g) / s, (d - b) / s, s / 4]; }
  if (a > e && a > i) { const s = Math.sqrt(1 + a - e - i) * 2; return [s / 4, (b + d) / s, (c + g) / s, (h - f) / s]; }
  if (e > i) { const s = Math.sqrt(1 + e - a - i) * 2; return [(b + d) / s, s / 4, (f + h) / s, (c - g) / s]; }
  const s = Math.sqrt(1 + i - a - e) * 2; return [(c + g) / s, (f + h) / s, s / 4, (d - b) / s];
}

/** Opened, from what it is and not only from what it is called. `beside` is whatever was opened with it. */
export function openSolid(name: string, bytes: Uint8Array, beside: ReadonlyMap<string, Uint8Array> = new Map()): Solid {
  const kind = kindOf(name);
  if (bytes.length === 0) throw new CannotOpen('There is nothing in that file.');
  if (kind === null) throw new CannotOpen('I open GLB, glTF, OBJ, STL and PLY. Most programs can save as one of those.');
  const made = kind === 'stl' ? stl(name, bytes) : kind === 'obj' ? obj(name, bytes, beside) : kind === 'ply' ? ply(name, bytes) : gltf(name, bytes, beside);
  for (const each of made.pieces) for (const v of each.at) if (!Number.isFinite(v)) throw new CannotOpen('It is broken: some of its corners are nowhere.');
  return made;
}
