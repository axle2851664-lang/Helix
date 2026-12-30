import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { crystalOf } from './crystals.js';
import { ELEMENTS } from './elements.js';
import { LabelPlacer, labelsFor, namesFrom, partsIn, type Spot } from './labels.js';
import { readSdf, type Molecule } from './molecule.js';
import { react } from './reactions.js';
import { colourOfElement, elementRegistry, FAMILIES, readable, toHsl } from './registry.js';
import { SAMPLES } from './samples.js';
import { between, sceneOf } from './scene.js';
import { readSpecies } from './species.js';

const kept = (name: string) => readSdf(SAMPLES.find((one) => one.name === name)?.sdf ?? '', name, { origin: 'computed', name: '' });
const wide = (text: string, size: number) => text.length * size * 0.56;
const ROOM = { left: 0, top: 0, right: 1200, bottom: 900 };
/** A plain eye, turned about the upright and as close as is asked. */
const looked = (molecule: Molecule, turn: number, scale: number, r = 0.4): Spot[] => molecule.atoms.map(({ x, y, z }) => { const [a, b] = [x * Math.cos(turn) + z * Math.sin(turn), z * Math.cos(turn) - x * Math.sin(turn)]; return { x: 600 + a * scale, y: 450 - y * scale, r: r * scale, deep: 30 - b, scale }; });

describe('what is written', () => {
  it.each(['Water', 'Methane', 'Carbon dioxide', 'Glucose', 'Caffeine', 'Benzene'])('has every atom of %s, by letter and by name', (name) => {
    const it = kept(name);
    expect(labelsFor(it, 'symbols').map((one) => one.text)).toEqual(it.atoms.map((atom) => atom.symbol));
    for (const one of labelsFor(it, 'elements')) expect(['Hydrogen', 'Carbon', 'Nitrogen', 'Oxygen']).toContain(one.text);
  });
  it('has the name of the whole, its groups and its bonds, each only when asked for', () => {
    const it = kept('Caffeine');
    const texts = (mode: Parameters<typeof labelsFor>[1]) => labelsFor(it, mode, { title: 'Caffeine' }).map((one) => one.text);
    expect(texts('molecules')).toEqual(expect.arrayContaining(['Caffeine  C\u2088H\u2081\u2080N\u2084O\u2082', 'amide', 'aromatic ring']));
    expect(texts('molecules')).not.toContain('C');
    expect(texts('bonds')).toContain('double 1.23 \u00c5');
    expect(texts('bonds')).toHaveLength(it.bonds.length);
    expect(texts('all').length).toBeGreaterThan(it.atoms.length + it.bonds.length);
    expect(texts('none')).toEqual([]);
  });
  it('says the charge of an ion', () => expect(new Set(labelsFor(crystalOf(new Map([['Na', 1], ['Cl', 1]]), 'salt')!, 'symbols').map((one) => one.text))).toEqual(new Set(['Na+', 'Cl\u2212'])));
  it('names each thing in a reaction, before and after, and nothing as whole between', () => {
    const it = react('methane + oxygen', [readSpecies('methane')!, readSpecies('oxygen')!], []);
    const scene = sceneOf(it)!;
    const names = (at: number) => { const frame = between(scene, at); return partsIn(frame, namesFrom(at < 0.5 ? it.reactants : it.products)).map((one) => one.name).sort(); };
    expect(names(0)).toEqual(['methane', 'oxygen', 'oxygen']);
    expect(names(1)).toEqual(['carbon dioxide', 'water', 'water']);
    expect(names(0.5).every((one) => / atom$/.test(one))).toBe(true);
    const salt = react('sodium + water', [readSpecies('sodium')!, readSpecies('water')!], []);
    expect(partsIn(sceneOf(salt)!.after, namesFrom(salt.products)).map((one) => one.name)).toEqual(expect.arrayContaining(['sodium ion', 'hydroxide ion', 'hydrogen']));
  });
});

describe('where it is written', () => {
  it.each([['balls', 0.4], ['space-filling', 1.5], ['sticks', 0.19], ['wires', 0.028]])('is at its atom at every angle and distance, drawn as %s', (_, r) => {
    for (const name of ['Water', 'Caffeine', 'Glucose', 'Octane']) {
      const it = kept(name);
      const labels = labelsFor(it, 'symbols');
      const placer = new LabelPlacer();
      for (let step = 0; step < 24; step += 1) for (const scale of [18, 45, 90]) {
        const spots = looked(it, step * 0.26, scale, r);
        const { placed, left, behind } = placer.place(labels, spots, ROOM, wide);
        // Each is there, or hidden behind another atom, or had no room. None is just gone.
        expect(placed.length + left + behind).toBeGreaterThanOrEqual(spots.filter((one) => one.x > 40 && one.x < 1160 && one.y > 40 && one.y < 860).length);
        for (const one of placed) { const at = spots[one.label.atoms[0]!]!; expect(Math.hypot(one.x - at.x, one.y - at.y)).toBeLessThan(at.r + one.wide / 2 + one.size + 8); expect(one.size).toBeGreaterThanOrEqual(11.5); }
        for (const [i, a] of placed.entries()) for (const b of placed.slice(i + 1)) expect(Math.abs(a.x - b.x) >= (a.wide + b.wide) / 2 || Math.abs(a.y - b.y) >= (a.size + b.size) * 0.55).toBe(true);
      }
    }
  });
  it('has room for every one of a small molecule, however thin it is drawn', () => {
    for (const r of [0.4, 0.19, 0.028]) for (const name of ['Water', 'Methane', 'Benzene', 'Carbon dioxide']) { const it = kept(name); const { placed, left, behind } = new LabelPlacer().place(labelsFor(it, 'symbols'), looked(it, 0.2, 90, r), ROOM, wide); expect(left).toBe(0); expect(placed.length + behind).toBe(it.atoms.length); expect(behind).toBeLessThanOrEqual(1); }
  });
  it('letters every atom that can be seen of one drawn space-filling, on the part that shows', () => {
    const it = kept('Caffeine');
    const spots = it.atoms.map((atom) => ({ x: 600 + atom.x * 55, y: 450 - atom.y * 55, r: ({ H: 1.1, C: 1.7, N: 1.55, O: 1.52 }[atom.symbol] ?? 1.5) * 55, deep: 30 - atom.z, scale: 55 }));
    const { placed, left } = new LabelPlacer().place(labelsFor(it, 'symbols'), spots, ROOM, wide);
    expect(left).toBe(0);
    // Seen from the front there are three hydrogens behind, and nothing else is.
    expect(placed.length).toBeGreaterThanOrEqual(20);
    for (const one of placed) {
      const depth = (i: number) => { const at = spots[i]!; const d = at.r ** 2 - (at.x - one.x) ** 2 - (at.y - one.y) ** 2; return d < 0 ? Infinity : at.deep - Math.sqrt(d) / 55; };
      const nearest = spots.map((_, i) => i).sort((a, b) => depth(a) - depth(b))[0];
      expect(nearest, `${one.text} is written on another atom`).toBe(one.label.atoms[0]);
    }
  });
  it('stays on the same side as it turns, while there is room', () => {
    const it = kept('Benzene');
    const placer = new LabelPlacer();
    let moved = 0;
    let before = new Map<string, number>();
    for (let step = 0; step < 60; step += 1) {
      const spots = looked(it, step * 0.01, 60, 0.028);
      const now = new Map(placer.place(labelsFor(it, 'elements'), spots, ROOM, wide).placed.map((one) => [one.label.key, one.x - spots[one.label.atoms[0]!]!.x]));
      for (const [key, x] of now) if (Math.abs((before.get(key) ?? x) - x) > 12) moved += 1;
      before = now;
    }
    expect(moved).toBeLessThan(6);
  });
  it('gives a chosen atom its whole name, and does not letter one that is behind another', () => {
    const it = { ...kept('Carbon monoxide'), atoms: [{ symbol: 'O', x: 0, y: 0, z: 3, charge: 0 }, { symbol: 'C', x: 0.1, y: 0, z: 0, charge: 0 }] };
    const at = looked(it, 0, 50, 1.5);
    const one = new LabelPlacer().place(labelsFor(it, 'symbols'), at, ROOM, wide);
    expect(one.placed.map((each) => each.text)).toEqual(['O']);
    expect(one.behind).toBe(1);
    expect(new LabelPlacer().place(labelsFor(it, 'symbols'), at, ROOM, wide, new Set([0])).placed[0]?.text).toBe('Oxygen');
  });
});

describe('the colour of an element', () => {
  it('is a shade of its family\u2019s, its own, and has writing that can be read on it', () => {
    const seen = new Set<string>();
    for (const { symbol, kind } of ELEMENTS) {
      const look = elementRegistry.look(symbol)!;
      const [a, b] = [toHsl(look.colour)[0], toHsl(FAMILIES[kind]!)[0]];
      expect(Math.min(Math.abs(a - b), 360 - Math.abs(a - b)), symbol).toBeLessThan(40);
      expect(seen.has(look.colour), symbol).toBe(false);
      seen.add(look.colour);
      const light = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i]!, 0);
      const [x, y] = [light(look.colour), light(look.text)].sort((p, q) => q - p) as [number, number];
      expect((x + 0.05) / (y + 0.05), symbol).toBeGreaterThan(4.5);
    }
    expect(colourOfElement('O')).toBe(FAMILIES['Nonmetal']);
    // Beside a dark atom, on black, its name is a lighter shade of the same.
    expect(readable(colourOfElement('C'))).not.toBe(colourOfElement('C'));
    expect(Math.abs(toHsl(readable(colourOfElement('C')))[0] - toHsl(colourOfElement('C'))[0])).toBeLessThan(6);
    expect(readable('#dcebff')).toBe('#dcebff');
  });
  it('can be told apart from the others that are met with it', () => {
    const rgb = (symbol: string) => [1, 3, 5].map((i) => parseInt(colourOfElement(symbol).slice(i, i + 2), 16));
    const all = ['H', 'C', 'N', 'O', 'S', 'P', 'F', 'Cl', 'Br', 'I', 'Na'];
    all.forEach((a, i) => all.slice(i + 1).forEach((b) => expect(Math.hypot(...rgb(a).map((v, k) => v - rgb(b)[k]!)), `${a} ${b}`).toBeGreaterThan(45)));
  });
  it('is changed in one place and heard of by all', () => {
    let heard = 0;
    const off = elementRegistry.subscribe(() => { heard += 1; });
    elementRegistry.set('O', '#123456');
    expect([colourOfElement('O'), elementRegistry.look('O')?.colour, elementRegistry.look('O')?.text, heard]).toEqual(['#123456', '#123456', '#ffffff', 1]);
    elementRegistry.set('O', null);
    elementRegistry.use('classic');
    expect(colourOfElement('O')).toBe('#ff2a1a');
    elementRegistry.use('table');
    off();
    expect(colourOfElement('O')).toBe(FAMILIES['Nonmetal']);
  });
  it('is written down nowhere else', () => {
    const css = readFileSync('src/ui/styles/app.css', 'utf8');
    expect(css).not.toMatch(/hx-table__cell--/);
    for (const dir of ['src/ui/molecular', 'src/molecular']) for (const file of readdirSync(dir).filter((one) => /\.tsx?$/.test(one) && !/test|registry/.test(one))) expect(readFileSync(`${dir}/${file}`, 'utf8'), file).not.toMatch(/(?:\b(?:H|C|N|O|Na|Cl)['"]?\s*[:=]\s*['"]#[0-9a-f]{6})/i);
  });
});
