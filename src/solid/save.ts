import { standing } from './measure.js';
import { posed, type Solid } from './solid.js';

/** As a printer takes it: triangles in millimetres. `by` is how many millimetres one of its own units is. */
export function asStl(solid: Solid, by: number): Uint8Array<ArrayBuffer> {
  const mats = posed(solid, null, 0);
  const count = solid.pieces.reduce((sum, one) => sum + one.faces.length / 3, 0);
  const out = new Uint8Array(84 + count * 50);
  out.set(new TextEncoder().encode('Made by Victor, in millimetres'.padEnd(80, ' ')).subarray(0, 80));
  const view = new DataView(out.buffer);
  view.setUint32(80, count, true);
  let o = 84;
  for (const piece of solid.pieces) {
    const at = standing(piece, mats);
    for (let f = 0; f < piece.faces.length; f += 3) {
      const p = [0, 1, 2].map((k) => { const i = piece.faces[f + k]! * 3; return [at[i]! * by, at[i + 1]! * by, at[i + 2]! * by] as const; });
      const [a, b, c] = [p[0]!, p[1]!, p[2]!];
      const n = [(b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]), (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]), (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])];
      const size = Math.hypot(...n) || 1;
      n.forEach((v, k) => view.setFloat32(o + k * 4, v / size, true));
      p.forEach((v, k) => v.forEach((w, j) => view.setFloat32(o + 12 + k * 12 + j * 4, w, true)));
      o += 50;
    }
  }
  return out;
}
/** With its colours, for anything that shows things in 3D. In metres, as that kind of file is. */
export function asGlb(solid: Solid, by: number): Uint8Array<ArrayBuffer> {
  const mats = posed(solid, null, 0);
  const parts: Uint8Array[] = [];
  let long = 0;
  const views: object[] = [];
  const reads: object[] = [];
  const put = (data: Float32Array<ArrayBuffer> | Uint32Array<ArrayBuffer>, type: string, more: object = {}, target = 34_962) => { const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength); views.push({ buffer: 0, byteOffset: long, byteLength: bytes.length, target }); reads.push({ bufferView: views.length - 1, componentType: data instanceof Uint32Array ? 5125 : 5126, count: type === 'SCALAR' ? data.length : data.length / 3, type, ...more }); parts.push(bytes); long += bytes.length; return reads.length - 1; };
  const meshes = solid.pieces.map((piece) => {
    const at = standing(piece, mats).map((v) => (v * by) / 1_000);
    const m = mats[piece.node]!;
    const out = new Float32Array(piece.out.length);
    for (let i = 0; i < out.length; i += 3) { const [x, y, z] = [piece.out[i]!, piece.out[i + 1]!, piece.out[i + 2]!]; const n = [m[0]! * x + m[4]! * y + m[8]! * z, m[1]! * x + m[5]! * y + m[9]! * z, m[2]! * x + m[6]! * y + m[10]! * z]; const size = Math.hypot(...n) || 1; out.set(n.map((v) => v / size), i); }
    const [min, max] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]];
    for (let i = 0; i < at.length; i += 1) { min[i % 3] = Math.min(min[i % 3]!, at[i]!); max[i % 3] = Math.max(max[i % 3]!, at[i]!); }
    return { name: piece.name, primitives: [{ attributes: { POSITION: put(at, 'VEC3', { min, max }), NORMAL: put(out, 'VEC3') }, indices: put(piece.faces, 'SCALAR', {}, 34_963), material: solid.pieces.indexOf(piece) }] };
  });
  const json = { asset: { version: '2.0', generator: 'Victor' }, scene: 0, scenes: [{ nodes: meshes.map((_, i) => i) }], nodes: meshes.map((one, i) => ({ mesh: i, name: one.name })), meshes, accessors: reads, bufferViews: views, buffers: [{ byteLength: long }], materials: solid.pieces.map(({ skin }) => ({ name: skin.name, ...(skin.through > 0 ? { alphaMode: 'BLEND' } : {}), pbrMetallicRoughness: { baseColorFactor: [...skin.tint, 1 - skin.through * 0.8], metallicFactor: skin.metal, roughnessFactor: skin.rough } })) };
  const words = new TextEncoder().encode(JSON.stringify(json));
  const head = Math.ceil(words.length / 4) * 4;
  const out = new Uint8Array(12 + 8 + head + 8 + long);
  const view = new DataView(out.buffer);
  [0x46546c67, 2, out.length, head, 0x4e4f534a].forEach((v, i) => view.setUint32(i * 4, v, true));
  out.fill(32, 20, 20 + head);
  out.set(words, 20);
  view.setUint32(20 + head, long, true);
  view.setUint32(24 + head, 0x004e4942, true);
  let o = 28 + head;
  for (const one of parts) { out.set(one, o); o += one.length; }
  return out;
}
