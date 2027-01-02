import { describe, expect, it } from 'vitest';
import { measure, struck } from './measure.js';
import { kindOf, openSolid } from './open.js';
import { build, HOW, readRecipe, skinOf } from './recipe.js';
import { relief } from './relief.js';
import { asGlb, asStl } from './save.js';
import { posed, through } from './solid.js';

const bytes = (words: string) => new TextEncoder().encode(words);
const made = (parts: readonly object[], name = 'It') => { const it = readRecipe(JSON.stringify({ name, parts })); if (typeof it === 'string') throw new Error(it); return build(it, 90); };
const CUBE = 'v 0 0 0\nv 2 0 0\nv 2 3 0\nv 0 3 0\nv 0 0 4\nv 2 0 4\nv 2 3 4\nv 0 3 4\nf 4 3 2 1\nf 5 6 7 8\nf 1 2 6 5\nf 2 3 7 6\nf 3 4 8 7\nf 4 1 5 8\n';

describe('files of things in 3D', () => {
  it('opens an OBJ, and measures it exactly', () => {
    const it_ = openSolid('Cube.obj', bytes(CUBE));
    const m = measure(it_);
    expect(it_.name).toBe('Cube');
    expect(it_.mm).toBeNull();
    expect(m.holds).toBeCloseTo(24, 5);
    expect(m.skin).toBeCloseTo(52, 5);
    expect([m.faces, m.open, m.joined]).toEqual([12, 0, 0]);
    expect(m.high).toEqual([2, 3, 4]);
    expect(m.middle.map((v) => Math.round(v * 100) / 100)).toEqual([1, 1.5, 2]);
  });
  it('takes its colours from the file beside it, and says when that is not there', () => {
    const words = bytes(`mtllib a.mtl\nusemtl Red\n${CUBE}`);
    expect(openSolid('c.obj', words, new Map([['A.MTL', bytes('newmtl Red\nKd 1 0 0\nPm 1\nd 0.5')]])).pieces[0]!.skin).toMatchObject({ name: 'Red', tint: [1, 0, 0], metal: 1, through: 0.5 });
    expect(openSolid('c.obj', words).notes.join()).toMatch(/a\.mtl/);
  });
  it('says that one with a hole in it is open, and does not say what it holds', () => { const m = measure(openSolid('c.obj', bytes(CUBE.replace('f 5 6 7 8\n', '')))); expect(m.open).toBe(4); expect(m.holds).toBeNull(); });
  it('opens what it saved, as STL and as GLB, the same size', () => {
    const cube = openSolid('c.obj', bytes(CUBE));
    const stl = openSolid('x.stl', asStl(cube, 10));
    expect(measure(stl).holds).toBeCloseTo(24_000, 0);
    const glb = openSolid('x.glb', asGlb(cube, 1_000));
    expect(measure(glb).holds).toBeCloseTo(24, 4);
    expect(glb.mm).toBe(1_000);
  });
  it('reads an STL that is written in words', () => { const words = 'solid a\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid'; expect(measure(openSolid('a.stl', bytes(words))).skin).toBeCloseTo(0.5, 6); });
  it('reads a PLY, in words and not', () => {
    const head = (how: string) => `ply\nformat ${how} 1.0\nelement vertex 3\nproperty float x\nproperty float y\nproperty float z\nelement face 1\nproperty list uchar int vertex_indices\nend_header\n`;
    expect(measure(openSolid('a.ply', bytes(`${head('ascii')}0 0 0\n2 0 0\n0 2 0\n3 0 1 2\n`))).skin).toBeCloseTo(2, 6);
    const body = new DataView(new ArrayBuffer(36 + 13)); [0, 0, 0, 2, 0, 0, 0, 2, 0].forEach((v, i) => body.setFloat32(i * 4, v, true)); body.setUint8(36, 3); [0, 1, 2].forEach((v, i) => body.setInt32(37 + i * 4, v, true));
    const top = bytes(head('binary_little_endian')); const all = new Uint8Array(top.length + 49); all.set(top); all.set(new Uint8Array(body.buffer), top.length);
    expect(measure(openSolid('a.ply', all)).skin).toBeCloseTo(2, 6);
    expect(() => openSolid('a.ply', bytes('ply\nformat ascii 1.0\nelement vertex 1\nproperty float x\nproperty float y\nproperty float z\nend_header\n0 0 0\n'))).toThrow(/cloud of points/);
  });
  it('moves the parts of a glTF as it says', () => {
    const data = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, /* times */ 0, 2, /* places */ 0, 0, 0, 4, 0, 0]);
    const uri = `data:application/octet-stream;base64,${Buffer.from(data.buffer).toString('base64')}`;
    const words = JSON.stringify({ asset: { version: '2.0' }, scenes: [{ nodes: [0] }], nodes: [{ children: [1], translation: [10, 0, 0] }, { mesh: 0, name: 'Arm' }], meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }], buffers: [{ uri, byteLength: data.byteLength }], bufferViews: [{ buffer: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: 8 }, { buffer: 0, byteOffset: 44, byteLength: 24 }], accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }, { bufferView: 1, componentType: 5126, count: 2, type: 'SCALAR' }, { bufferView: 2, componentType: 5126, count: 2, type: 'VEC3' }], animations: [{ name: 'Slide', channels: [{ sampler: 0, target: { node: 1, path: 'translation' } }], samplers: [{ input: 1, output: 2 }] }] });
    const it_ = openSolid('arm.gltf', bytes(words));
    expect(it_.motions).toMatchObject([{ name: 'Slide', long: 2 }]);
    expect(through(posed(it_, it_.motions[0]!, 1)[1]!, 0, 0, 0)).toEqual([12, 0, 0]);
    expect(through(posed(it_, null, 0)[1]!, 0, 0, 0)).toEqual([10, 0, 0]);
  });
  it('says plainly what it cannot open', () => {
    expect(() => openSolid('a.fbx', bytes('x'))).toThrow(/GLB, glTF, OBJ, STL and PLY/);
    expect(() => openSolid('a.glb', new Uint8Array())).toThrow(/nothing in that file/);
    expect(() => openSolid('a.gltf', bytes('{'))).toThrow(/broken/);
    expect(() => openSolid('a.gltf', bytes(JSON.stringify({ asset: { version: '2.0' }, extensionsRequired: ['KHR_draco_mesh_compression'] })))).toThrow(/Draco/);
    expect(() => openSolid('a.gltf', bytes(JSON.stringify({ asset: { version: '2.0' }, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }], meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }], accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }], bufferViews: [{ buffer: 0, byteLength: 36 }], buffers: [{ uri: 'https://elsewhere.example/x.bin', byteLength: 36 }] })))).toThrow(/another file, x\.bin/);
    expect(() => openSolid('a.obj', bytes('v 0 0 0\nf 1 2 3'))).toThrow(/corner that is not there/);
    expect(kindOf('A.STL')).toBe('stl');
  });
});

describe('things made from shapes', () => {
  it('are the size that was asked for, with sharp edges, and closed', () => {
    const m = measure(made([{ shape: 'box', size: [20, 30, 40], at: [0, 15, 0] }]));
    expect(m.holds! / 24_000).toBeCloseTo(1, 2);
    expect([m.open, m.joined]).toEqual([0, 0]);
    expect(m.high[1]).toBeCloseTo(30, 1);
    expect(m.low[1]).toBeCloseTo(0, 1);
    // A box whose corners had been worn off would have less skin than this.
    expect(m.skin / 5_200).toBeGreaterThan(0.99);
  });
  it.each([['ball', [20], (4 / 3) * Math.PI * 1_000], ['can', [20, 30], Math.PI * 100 * 30], ['cone', [20, 30, 10], (Math.PI * 30 * (100 + 50 + 25)) / 3], ['ring', [40, 8], 2 * Math.PI ** 2 * 16 * 16], ['pill', [10, 40], Math.PI * 25 * 30 + (4 / 3) * Math.PI * 125], ['prism', [20, 30], 30 * (3 * Math.sqrt(3) / 2) * 100]] as const)('a %s holds what it should', (shape, size, holds) => { const m = measure(made([{ shape, size }])); expect(m.holds! / holds).toBeGreaterThan(0.985); expect(m.holds! / holds).toBeLessThan(1.015); expect(m.open).toBe(0); });
  it('have holes cut in them, and parts set round', () => {
    const block = 40 * 20 * 40;
    expect(measure(made([{ shape: 'box', size: [40, 20, 40] }, { shape: 'can', size: [10, 30], cut: true }])).holds! / (block - Math.PI * 25 * 20)).toBeCloseTo(1, 2);
    expect(measure(made([{ shape: 'box', size: [40, 20, 40] }, { shape: 'can', size: [5, 30], at: [12, 0, 0], times: 4, cut: true }])).holds! / (block - 4 * Math.PI * 6.25 * 20)).toBeCloseTo(1, 2);
  });
  it('turn about x, then y, then z', () => { const m = measure(made([{ shape: 'can', size: [6, 40], turn: [0, 0, 90] }])); expect(m.high[0]).toBeCloseTo(20, 0); expect(m.high[1]).toBeCloseTo(3, 0); const n = measure(made([{ shape: 'can', size: [6, 40], turn: [90, 90, 0] }])); expect(n.high[0]).toBeCloseTo(20, 0); });
  it('can be the mug that the model is shown, which would hold a drink', () => { const it_ = readRecipe(HOW.slice(HOW.indexOf('{"name":"Mug"'))); if (typeof it_ === 'string') throw new Error(it_); const m = measure(build(it_)); expect(m.open).toBe(0); expect(m.high[1] - m.low[1]).toBeCloseTo(95, 0); expect(m.holds! / 1_000).toBeGreaterThan(80); expect(m.holds! / 1_000).toBeLessThan(200); });
  it('faces outwards everywhere', () => { const { at, faces } = skinOf((x, y, z) => Math.hypot(x, y, z) - 5, [-5, -5, -5], [5, 5, 5], 24); for (let f = 0; f < faces.length; f += 3) { const [a, b, c] = [0, 1, 2].map((k) => [0, 1, 2].map((w) => at[faces[f + k]! * 3 + w]!)) as [number[], number[], number[]]; const n = [(b[1]! - a[1]!) * (c[2]! - a[2]!) - (b[2]! - a[2]!) * (c[1]! - a[1]!), (b[2]! - a[2]!) * (c[0]! - a[0]!) - (b[0]! - a[0]!) * (c[2]! - a[2]!), (b[0]! - a[0]!) * (c[1]! - a[1]!) - (b[1]! - a[1]!) * (c[0]! - a[0]!)]; expect(n[0]! * a[0]! + n[1]! * a[1]! + n[2]! * a[2]!).toBeGreaterThanOrEqual(0); } });
  it('are checked before they are made', () => {
    for (const [said, why] of [['no', /no shape/], ['{"parts":[]}', /no shape/], ['{"parts":[{"shape":"teapot","size":[1]}]}', /teapot/], ['{"parts":[{"shape":"box","size":[1,2]}]}', /made no sense/], ['{"parts":[{"shape":"ball","size":["1e9"]}]}', /made no sense/], ['{"parts":[{"shape":"ball","size":[5],"cut":true}]}', /all holes/], [`{"parts":[${Array.from({ length: 70 }, () => '{"shape":"ball","size":[5]}').join()}]}`, /70 parts/]] as const) expect(readRecipe(said), said.slice(0, 60)).toMatch(why);
    expect(readRecipe('Here it is:\n```json\n{"name":"A","parts":[{"shape":"ball","size":[5],"colour":"red","times":9999}]}\n```')).toMatchObject({ name: 'A', parts: [{ colour: '#b9b2b5', times: 48 }] });
  });
});
describe('a picture stood up', () => {
  it('is closed, and as thick as it is light', () => { const wide = 30, high = 20; const m = measure(relief('P', { wide, high, light: new Float32Array(600).fill(1) }, { across: 58, deep: 4, base: 2, dark: false })); expect(m.open).toBe(0); expect(m.holds).toBeCloseTo(58 * 38 * 6, -1); const dark = measure(relief('P', { wide, high, light: new Float32Array(600).fill(1) }, { across: 58, deep: 4, base: 2, dark: true })); expect(dark.holds).toBeCloseTo(58 * 38 * 2, -1); });
});
it('finds what a pointer is on, and not what has been cut away', () => { const cube = openSolid('c.obj', bytes(CUBE)); const mats = posed(cube, null, 0); expect(struck(cube, mats, [1, 1.5, 10], [0, 0, -1])!.at[2]).toBeCloseTo(4, 6); expect(struck(cube, mats, [1, 1.5, 10], [0, 0, -1], (_, __, z) => z < 2)!.at[2]).toBeCloseTo(0, 6); expect(struck(cube, mats, [9, 9, 10], [0, 0, -1])).toBeNull(); });

describe('eggs, and the same again on the other side', () => {
  const made = (parts: unknown[]) => { const it2 = readRecipe(JSON.stringify({ name: 'x', parts })); if (typeof it2 === 'string') throw new Error(it2); return measure(build(it2, 70)); };
  it('an egg is as wide, as high and as deep as it was said to be', () => { const { low, high, holds, open } = made([{ shape: 'ball', size: [40, 60, 90], at: [0, 30, 0] }]); [40, 60, 90].forEach((wide, k) => expect(high[k]! - low[k]!).toBeCloseTo(wide, 0)); expect(open).toBe(0); expect(holds! / ((4 / 3) * Math.PI * 20 * 30 * 45)).toBeCloseTo(1, 1); });
  it('one that is mirrored is there twice', () => { const one = made([{ shape: 'ball', size: [20], at: [30, 10, 0] }]); const both = made([{ shape: 'ball', size: [20], at: [30, 10, 0], mirror: true }]); expect(both.holds! / one.holds!).toBeCloseTo(2, 1); expect(both.low[0]!).toBeCloseTo(-40, 0); expect(both.high[0]!).toBeCloseTo(40, 0); });
  it('a hole that is mirrored is cut twice', () => { const whole = made([{ shape: 'box', size: [100, 20, 40], at: [0, 10, 0] }]); const cut = made([{ shape: 'box', size: [100, 20, 40], at: [0, 10, 0] }, { shape: 'can', size: [20, 60], at: [30, 10, 0], cut: true, mirror: true }]); expect((whole.holds! - cut.holds!) / (2 * Math.PI * 100 * 20)).toBeCloseTo(1, 1); });
});
