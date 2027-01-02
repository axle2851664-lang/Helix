import { groupsIn } from '../groups.js';
import { neighbours, type Molecule } from '../molecule.js';

/**
 * OPLS-AA (Jorgensen, Maxwell and Tirado-Rives 1996, and what was added to it).
 *
 * Its charges and sizes were fitted so that liquids came out as dense, and held
 * together as hard, as they are measured to be. Each part of a molecule carries its
 * own charge and adds up to nothing by itself, so what was fitted on a small one
 * holds in a large one. A molecule with any part that is not among these is not
 * done by halves: it is null, and gets general numbers for the whole of it.
 */
export interface Opls { readonly charge: readonly number[]; /** Half the happiest distance, and how deep. */ readonly size: ReadonlyArray<readonly [number, number]>; readonly turns: ReadonlyArray<{ readonly of: readonly [number, number, number, number]; readonly v: number; readonly n: number; readonly sign: number }> }

/** Sigma and epsilon, as they are printed. */
const S: Readonly<Record<string, readonly [number, number]>> = {
  CT: [3.5, 0.066], HC: [2.5, 0.03], H1: [2.5, 0.015], CA: [3.55, 0.07], HA: [2.42, 0.03], CM: [3.55, 0.076], HM: [2.42, 0.03], CO: [3.75, 0.105], 'O=': [2.96, 0.21], HO: [0, 0],
  OH: [3.12, 0.17], OP: [3.07, 0.17], OA: [3.0, 0.17], OS: [2.9, 0.14], OE: [3.0, 0.17], N: [3.25, 0.17], NT: [3.3, 0.17], CZ: [3.3, 0.066], NZ: [3.2, 0.17], CY: [3.3, 0.086], HY: [2.42, 0.015],
  SH: [3.6, 0.425], SS: [3.6, 0.355], SX: [3.56, 0.395], OX: [2.93, 0.28], NO: [3.25, 0.12], ON: [2.96, 0.17], F: [2.94, 0.061], Cl: [3.4, 0.3], CX: [3.47, 0.266], Br: [3.47, 0.47], C2: [2.757, 0.0559], O2: [3.033, 0.16], NA: [3.25, 0.17],
};
const half = (sigma: number) => (sigma * 2 ** (1 / 6)) / 2;

export function oplsOf(molecule: Molecule): Opls | null {
  const { atoms, bonds } = molecule;
  const near = neighbours(molecule);
  const rings = new Set(groupsIn(molecule).filter((one) => one.name === 'aromatic ring').flatMap((one) => one.atoms));
  const is = (i: number) => atoms[i]?.symbol ?? '';
  const order = (i: number, j: number) => bonds.find((one) => (one.a === i && one.b === j) || (one.a === j && one.b === i))?.order ?? 0;
  const on = (i: number) => near[i] ?? [];
  const hs = (i: number) => on(i).filter((j) => is(j) === 'H');
  const heavy = (i: number) => on(i).filter((j) => is(j) !== 'H');
  const twice = (i: number, symbol: string) => on(i).find((j) => is(j) === symbol && order(i, j) === 2);
  const n = atoms.length;
  const charge = new Array<number>(n).fill(0);
  const kind = new Array<string>(n).fill('');
  const aryl = (i: number) => is(i) === 'C' && rings.has(i);
  const sp3 = (i: number) => is(i) === 'C' && on(i).length === 4;
  const carbonyl = (i: number) => is(i) === 'C' && !aryl(i) && on(i).length === 3 && twice(i, 'O') !== undefined;
  // What a saturated carbon and its hydrogens carry together, given by what it is on.
  const owes = new Array<number>(n).fill(0);
  const give = (i: number, much: number) => { if (sp3(i) || aryl(i)) owes[i] = (owes[i] ?? 0) + much; else charge[i] = (charge[i] ?? 0) + much; };
  /** An aromatic carbon is given all of it, and is not left with the usual. */
  const taken = new Set<number>();
  const hang = (i: number, much: number) => { if (aryl(i)) { taken.add(i); charge[i] = much; } else if (sp3(i)) owes[i] = (owes[i] ?? 0) + much; else return false; return true; };
  let fine = true;
  const no = () => { fine = false; };
  const set = (i: number, type: string, q: number) => { kind[i] = type; charge[i] = (charge[i] ?? 0) + q; };

  // Carbon dioxide and its like are wholes, and not made of parts.
  if (n === 3 && atoms.every((one) => one.charge === 0) && atoms.filter((one) => one.symbol === 'O').length === 2 && atoms.some((one) => one.symbol === 'C')) {
    return { charge: atoms.map((one) => (one.symbol === 'C' ? 0.6512 : -0.3256)), size: atoms.map((one) => { const [s, e] = S[one.symbol === 'C' ? 'C2' : 'O2']!; return [half(s), e]; }), turns: [] };
  }
  /* ---- pyridine, the one ring with something in it that has numbers of its own ---- */
  const nitrogens = atoms.flatMap((one, i) => (one.symbol === 'N' && rings.has(i) ? [i] : []));
  if (nitrogens.length > 0) {
    if (n !== 11 || nitrogens.length !== 1 || atoms.filter((one) => one.symbol === 'C').length !== 5 || hs(nitrogens[0]!).length > 0) return null;
    const from = nitrogens[0]!;
    const away = new Array<number>(n).fill(-1);
    away[from] = 0;
    for (let d = 0; d < 3; d += 1) atoms.forEach((_, i) => { if (away[i] === d) for (const j of heavy(i)) if (away[j] === -1) away[j] = d + 1; });
    atoms.forEach((one, i) => { if (one.symbol === 'N') set(i, 'NA', -0.678); else if (one.symbol === 'C') set(i, 'CA', [0, 0.473, -0.447, 0.227][away[i] ?? 0] ?? 0); else set(i, 'HA', [0, 0.012, 0.155, 0.065][away[on(i)[0] ?? 0] ?? 0] ?? 0); });
    return done();
  }

  const alcohols = atoms.flatMap((one, i) => (one.symbol === 'O' && one.charge === 0 && hs(i).length === 1 && heavy(i).length === 1 && sp3(heavy(i)[0]!) ? [i] : []));
  /** With another beside it, each holds its hydrogen a little less evenly. */
  const many = (i: number) => { const c = heavy(i)[0]!; return alcohols.some((j) => j !== i && (heavy(j)[0] === c || heavy(c).includes(heavy(j)[0]!))); };

  atoms.forEach((one, i) => {
    const mine = on(i);
    const h = hs(i);
    const rest = heavy(i);
    if (one.symbol === 'O') {
      if (one.charge === -1) { const c = rest[0]; if (c !== undefined && is(c) === 'N' && atoms[c]?.charge === 1) { kind[i] = 'ON'; charge[i] = -0.37; return; } if (c === undefined || !carbonyl(c)) no(); else { kind[i] = 'O='; charge[i] = -0.8; } return; }
      if (one.charge !== 0) return no();
      if (mine.length === 1) {
        const c = mine[0]!;
        if (is(c) === 'N') { kind[i] = 'ON'; charge[i] = -0.37; return; }
        if (is(c) === 'S') { kind[i] = 'OX'; charge[i] = -0.459; return; }
        if (!carbonyl(c)) return no();
        kind[i] = 'O=';
        return; // With its carbon.
      }
      if (h.length === 1) {
        const c = rest[0]!;
        if (sp3(c)) { const both = many(i); set(i, both ? 'OP' : 'OH', both ? -0.7 : -0.683); set(h[0]!, 'HO', both ? 0.435 : 0.418); hang(c, 0.265); return; }
        if (aryl(c)) { set(i, 'OP', -0.585); set(h[0]!, 'HO', 0.435); hang(c, 0.15); return; }
        if (carbonyl(c)) { set(i, 'OA', -0.53); set(h[0]!, 'HO', 0.45); return; }
        return no();
      }
      if (rest.length !== 2) return no();
      const acid = rest.find(carbonyl);
      if (acid !== undefined) { const other = rest.find((j) => j !== acid)!; if (carbonyl(other) || !(sp3(other) || aryl(other))) return no(); set(i, 'OE', -0.33); hang(other, 0.25); return; }
      const rim = rest.filter(aryl).length;
      if (rim === 2) { set(i, 'OS', -0.17); rest.forEach((c) => hang(c, 0.085)); return; }
      if (rim === 1) { set(i, 'OS', -0.285); rest.forEach((c) => hang(c, aryl(c) ? 0.085 : 0.2)); return; }
      if (!rest.every(sp3)) return no();
      set(i, 'OS', -0.4);
      rest.forEach((c) => hang(c, 0.2));
      return;
    }
    if (one.symbol === 'N') {
      const acids = rest.filter(carbonyl);
      if (one.charge === 1 && mine.length === 3 && rest.filter((j) => is(j) === 'O').length === 2) { set(i, 'NO', 0.65); const c = rest.find((j) => is(j) === 'C'); if (c === undefined || !hang(c, 0.09)) no(); return; }
      if (one.charge === 1 && mine.length === 4 && rest.every(sp3) && h.length === 3) { set(i, 'N', -0.3); h.forEach((j) => set(j, 'HO', 0.33)); rest.forEach((c) => hang(c, 0.31)); return; }
      if (one.charge !== 0) return no();
      if (mine.length === 1) { const c = mine[0]!; if (is(c) !== 'C' || order(i, c) !== 3) return no(); set(i, 'NZ', -0.56); set(c, 'CZ', 0.46); const next = on(c).find((j) => j !== i); if (next === undefined || !hang(next, aryl(next) ? 0.035 : 0.1)) { no(); return; } if (aryl(next)) charge[c] = (charge[c] ?? 0) + 0.065; return; }
      if (mine.length !== 3 || rest.some((j) => is(j) !== 'C' || !(sp3(j) || aryl(j) || carbonyl(j)))) return no();
      if (acids.length > 1) return no();
      if (acids.length === 1) {
        const urea = on(acids[0]!).filter((j) => is(j) === 'N').length === 2;
        if (urea) { if (h.length !== 2 || on(acids[0]!).some((j) => is(j) === 'N' && hs(j).length !== 2)) return no(); set(i, 'N', -0.542); h.forEach((j) => set(j, 'HO', 0.333)); return; }
        if (h.length === 2) { set(i, 'N', -0.76); h.forEach((j) => set(j, 'HO', 0.38)); return; }
        const others = rest.filter((j) => j !== acids[0]);
        if (h.length === 1) { set(i, 'N', -0.5); set(h[0]!, 'HO', 0.3); others.forEach((c) => hang(c, 0.2)); return; }
        if (!others.every(sp3)) return no();
        set(i, 'N', -0.14);
        others.forEach((c) => hang(c, 0.07));
        return;
      }
      const [q, each, c] = ([[-0.63, 0, 0.21], [-0.78, 0.38, 0.2], [-0.9, 0.36, 0.18], [-1.02, 0.34, 0]] as const)[h.length]!;
      set(i, 'NT', q);
      h.forEach((j) => set(j, 'HO', each));
      rest.forEach((j) => hang(j, c));
      return;
    }
    if (one.symbol === 'S') {
      if (one.charge !== 0) return no();
      const ox = rest.filter((j) => is(j) === 'O');
      if (ox.length === 1 && rest.length === 3 && rest.filter(sp3).length === 2) { set(i, 'SX', 0.139); rest.filter(sp3).forEach((c) => hang(c, 0.16)); return; }
      if (mine.length !== 2 || ox.length > 0) return no();
      if (h.length === 1 && rest.every(sp3)) { set(i, 'SH', -0.335); set(h[0]!, 'HO', 0.155); rest.forEach((c) => hang(c, 0.18)); return; }
      const pair = rest.filter((j) => is(j) === 'S');
      if (pair.length === 1 && rest.filter(sp3).length === 1) { set(i, 'SS', -0.2175); rest.filter(sp3).forEach((c) => hang(c, 0.2175)); return; }
      if (rest.every(sp3)) { set(i, 'SS', -0.335); rest.forEach((c) => hang(c, 0.1675)); return; }
      return no();
    }
    if (['F', 'Cl', 'Br'].includes(one.symbol)) {
      const c = mine[0];
      if (c === undefined || one.charge !== 0) return no();
      if (aryl(c)) { const q = one.symbol === 'Cl' ? 0.18 : 0.22; set(i, one.symbol, -q); hang(c, q); return; }
      if (!sp3(c)) return no();
      const alike = on(c).filter((j) => is(j) === one.symbol).length;
      if (one.symbol === 'F') { set(i, 'F', -0.12); hang(c, 0.12); return; }
      const q = one.symbol === 'Cl' ? [0.2, 0.2, 0.25, 0.14, 0.062][alike]! : 0.2;
      set(i, one.symbol === 'Cl' && alike > 1 ? 'CX' : one.symbol, -q);
      hang(c, q);
      return;
    }
    if (one.symbol === 'C' && one.charge !== 0) return no();
    if (one.symbol !== 'C' && one.symbol !== 'H') no();
  });

  // The saturated ones last, since what they carry is what the others have left them.
  const inTurn = [...atoms.keys()].filter((i) => is(i) === 'C').sort((a, b) => Number(sp3(a)) - Number(sp3(b)));
  inTurn.forEach((i) => {
    const h = hs(i);
    if (aryl(i)) {
      kind[i] = 'CA';
      if (on(i).length !== 3) return no();
      const out = heavy(i).find((j) => !rings.has(j));
      if (h.length === 1) { charge[i] = -0.115; set(h[0]!, 'HA', 0.115); return; }
      if (taken.has(i)) return;
      if (out === undefined || aryl(out)) return; // Where two rings join, it carries nothing.
      charge[i] = -0.115;
      if (atoms[out]?.symbol !== 'C') return no();
      give(out, 0.115);
      return;
    }
    if (carbonyl(i)) {
      kind[i] = 'CO';
      const o = twice(i, 'O')!;
      const others = on(i).filter((j) => j !== o);
      const acid = others.find((j) => is(j) === 'O');
      const nitrogen = others.filter((j) => is(j) === 'N');
      if (others.some((j) => !['C', 'H', 'O', 'N'].includes(is(j)))) return no();
      if (acid !== undefined && (nitrogen.length > 0 || others.filter((j) => is(j) === 'O').length > 1)) return no();
      if (acid !== undefined && atoms[acid]?.charge === -1) { charge[i] = (charge[i] ?? 0) + 0.7; charge[o] = -0.8; others.filter(sp3).forEach((c) => { owes[c] = (owes[c] ?? 0) - 0.1; }); if (!others.some(sp3)) charge[i] = (charge[i] ?? 0) - 0.1; return; }
      const [c, q] = acid !== undefined ? (hs(acid).length === 1 ? [0.52, -0.44] : [0.51, -0.43]) : nitrogen.length === 2 ? [0.142, -0.39] : nitrogen.length === 1 ? [0.5, -0.5] : h.length > 0 ? [0.45, -0.45] : [0.47, -0.47];
      charge[i] = (charge[i] ?? 0) + c!;
      charge[o] = q!;
      // An acid is nothing by itself with the hydrogen of its alcohol, and an ester with what is on the other side.
      h.forEach((j) => set(j, 'HA', 0));
      return;
    }
    if (kind[i] === 'CZ') return;
    const tripled = on(i).some((j) => order(i, j) === 3);
    if (tripled) { kind[i] = 'CY'; if (h.length === 1) { charge[i] = -0.21; set(h[0]!, 'HY', 0.21); } return; }
    if (on(i).length === 3) {
      if (!on(i).some((j) => is(j) === 'C' && order(i, j) === 2) || heavy(i).some((j) => is(j) !== 'C')) return no();
      kind[i] = 'CM';
      charge[i] = (charge[i] ?? 0) - 0.115 * h.length;
      h.forEach((j) => set(j, 'HM', 0.115));
      return;
    }
    if (on(i).length !== 4) return no();
    kind[i] = 'CT';
    const ether = heavy(i).some((j) => is(j) === 'O' && kind[j] === 'OS');
    const ester = heavy(i).some((j) => kind[j] === 'OE');
    const sugar = ether && heavy(i).filter((j) => is(j) === 'O').length > 1;
    const each = n === 6 && alcohols.length === 1 ? 0.04 : sugar ? 0.1 : ether || ester ? 0.03 : 0.06;
    const beside = heavy(i).some((j) => ['N', 'F', 'Cl', 'Br'].includes(is(j)) || kind[j] === 'CZ');
    h.forEach((j) => set(j, beside || sugar ? 'H1' : 'HC', each));
    charge[i] = (charge[i] ?? 0) + (owes[i] ?? 0) - each * h.length;
  });
  if (!fine || kind.some((one) => S[one] === undefined)) return null;
  const whole = atoms.reduce((sum, one) => sum + one.charge, 0);
  if (Math.abs(charge.reduce((a, b) => a + b, 0) - whole) > 0.011) return null;
  return done();

  function done(): Opls {
    // A hundredth here and there, from how they were printed.
    const over = (charge.reduce((a, b) => a + b, 0) - atoms.reduce((sum, one) => sum + one.charge, 0)) / n;
    return { charge: charge.map((q) => q - over), size: kind.map((one) => { const [s, e] = S[one] as readonly [number, number]; return [half(s), e] as const; }), turns: turnsOf() };
  }
  /** What it costs to turn about a single bond. V1, V2 and V3, each as it is printed. */
  function turnsOf() {
    const out: Array<{ of: readonly [number, number, number, number]; v: number; n: number; sign: number }> = [];
    for (const { a, b, order: many2 } of bonds) {
      if (many2 !== 1 || !['CT', 'OH', 'OP', 'OS', 'SH', 'SS', 'NT'].includes(kind[a]!) || !['CT', 'OH', 'OP', 'OS', 'SH', 'SS', 'NT'].includes(kind[b]!)) continue;
      for (const i of on(a)) for (const l of on(b)) {
        if (i === b || l === a || i === l) continue;
        const way = is(i) === 'H' && is(l) !== 'H' || (is(i) === 'H') === (is(l) === 'H') && kind[a]! > kind[b]! ? [l, b, a, i] : [i, a, b, l];
        const [w, x, y, z] = way.map((k) => (kind[k]!.startsWith('H') && kind[k] !== 'HO' ? 'H' : kind[k] === 'OP' ? 'OH' : kind[k]!)) as [string, string, string, string];
        const v = V[`${w}-${x}-${y}-${z}`] ?? V[`${z}-${y}-${x}-${w}`] ?? (x === 'CT' && y === 'CT' ? [0, 0, 0.3] : [0, 0, 0.45]);
        v.forEach((one, k) => { if (one !== 0) out.push({ of: [i, a, b, l], v: one / 2, n: k + 1, sign: k === 1 ? -1 : 1 }); });
      }
    }
    return out;
  }
}
const V: Readonly<Record<string, readonly [number, number, number]>> = {
  'CT-CT-CT-CT': [1.3, -0.05, 0.2], 'H-CT-CT-H': [0, 0, 0.3], 'CT-CT-CT-H': [0, 0, 0.3], 'OH-CT-CT-H': [0, 0, 0.468], 'CT-CT-CT-OH': [1.711, -0.5, 0.663], 'OH-CT-CT-OH': [9.508, 0, 0],
  'CT-CT-OH-HO': [-0.356, -0.174, 0.492], 'H-CT-OH-HO': [0, 0, 0.352], 'CT-CT-OS-CT': [0.65, -0.25, 0.67], 'H-CT-OS-CT': [0, 0, 0.76], 'OS-CT-CT-H': [0, 0, 0.468], 'CT-CT-CT-OS': [1.711, -0.5, 0.663], 'OS-CT-CT-OS': [-0.55, 0, 0],
  'CT-CT-SH-HO': [-0.759, -0.282, 0.603], 'H-CT-SH-HO': [0, 0, 0.451], 'CT-CT-SS-CT': [0.925, -0.576, 0.677], 'H-CT-SS-CT': [0, 0, 0.647], 'CT-CT-NT-HO': [-0.19, -0.417, 0.418], 'H-CT-NT-HO': [0, 0, 0.4], 'H-CT-NT-CT': [0, 0, 0.56], 'CT-CT-NT-CT': [0.416, -0.128, 0.695],
};
