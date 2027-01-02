import { midway } from '../../molecular/md/plan.js';
import type { Molecule } from '../../molecular/molecule.js';
import type { Simulation } from '../../molecular/md/Simulation.js';
import type { Moving } from './MoleculeView.js';

/** What is in the box, and how it gets from one frame to the next, since they come slower than the screen is painted. */
export function boxOf(run: Simulation, count: number, still: () => boolean): { readonly molecule: Molecule; readonly moving: Moving; readonly front: number } {
  const { world, guest, medium } = run.plan;
  const front = world.groups[world.guests - 1]?.[1] ?? 0;
  let shown: { now: Float32Array; box: number; was: number } | null = null;
  const molecule: Molecule = { name: `${guest.name} in ${midway(medium.name)}`, shape: guest.source, atoms: world.atoms.slice(0, count).map((atom, i) => ({ ...atom, x: world.at[i * 3] ?? 0, y: world.at[i * 3 + 1] ?? 0, z: world.at[i * 3 + 2] ?? 0 })), bonds: world.bonds.filter((bond) => bond.a < count) };
  const moving: Moving = {
    front, crowd: medium.state === 'l',
    box: () => shown?.box ?? world.final,
    next: (now) => {
      const to = run.shown;
      if (to === null) return null;
      const had = shown;
      if (had === null) { shown = { now: to.at.slice(0, count * 3), box: to.box, was: now }; return shown.now; }
      const by = still() ? 1 : 1 - Math.exp(-Math.min(80, now - had.was) / 70);
      had.was = now;
      had.box = to.box;
      let most = 0;
      for (const [from, end] of world.groups) {
        if (from >= count) break;
        // Half way across at once is not movement: it went out at one side of
        // the box and in at the other. A molecule does so as a whole, or it
        // would be drawn stretched from the one side to the other.
        const jumped = [0, 1, 2].some((k) => Math.abs((to.at[from * 3 + k] ?? 0) - (had.now[from * 3 + k] ?? 0)) > to.box * 0.45);
        for (let k = from * 3; k < end * 3; k += 1) { const d = (to.at[k] ?? 0) - (had.now[k] ?? 0); most = Math.max(most, Math.abs(d)); had.now[k] = (had.now[k] ?? 0) + (jumped ? d : d * by); }
      }
      return most < 0.004 ? null : had.now;
    },
  };
  return { molecule, moving, front };
}
