import { midway } from '../../molecular/md/plan.js';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { bySymbol } from '../../molecular/elements.js';
import { labelsFor, type LabelMode } from '../../molecular/labels.js';
import type { Molecule } from '../../molecular/molecule.js';
import type { Simulation } from '../../molecular/md/Simulation.js';
import { momentOfSimulation } from '../../molecular/aware/moment.js';
import { MomentPanel } from './MomentPanel.js';
import { From, Rows } from './panels.js';
import { waysOf, type Ways } from '../../molecular/md/ways.js';
import { WaysFields } from './WaysFields.js';
import { MoleculeView, type MoleculeViewHandle, type Moving } from './MoleculeView.js';
import type { Style } from './painter.js';

const NONE: readonly number[] = [];
const useRun = (run: Simulation) => useSyncExternalStore(run.subscribe, () => run.version);
const things = (n: number) => (n >= 10 ? Math.round(n).toString() : n.toFixed(1));

/** What is in the box, and where each of it is by now. The caller has to hear the run for itself. */
export function useBox(run: Simulation, around: boolean, still: boolean): { molecule: Molecule; moving: Moving; front: number } {
  const { world, guest, medium } = run.plan;
  const shown = useRef<{ now: Float32Array; box: number; was: number } | null>(null);
  const target = useRef<{ at: Float32Array; box: number } | null>(null);
  const front = world.groups[world.guests - 1]?.[1] ?? 0;
  const count = around ? world.atoms.length : front;
  const molecule = useMemo<Molecule>(() => ({ name: `${guest.name} in ${midway(medium.name)}`, shape: guest.source, atoms: world.atoms.slice(0, count).map((atom, i) => ({ ...atom, x: world.at[i * 3] ?? 0, y: world.at[i * 3 + 1] ?? 0, z: world.at[i * 3 + 2] ?? 0 })), bonds: world.bonds.filter((bond) => bond.a < count) }), [world, count, guest, medium]);
  target.current = run.shown;
  useEffect(() => { shown.current = null; }, [count]);
  const moving = useMemo<Moving>(() => ({
    front, crowd: medium.state === 'l',
    box: () => shown.current?.box ?? world.final,
    next: (now) => {
      const to = target.current;
      if (to === null) return null;
      const had = shown.current;
      if (had === null) { shown.current = { now: to.at.slice(0, count * 3), box: to.box, was: now }; return shown.current.now; }
      const by = still ? 1 : 1 - Math.exp(-Math.min(80, now - had.was) / 70);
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
  }), [front, count, still, world, medium]);
  return { molecule, moving, front };
}

/** The box, alive. It eases from one frame to the next, since they come slower than the screen is painted. */
export function SimulationStage({ run, onAgain, insetRight, style, labels, onLabels, spinning, still, view, onFail }: { run: Simulation; onAgain: () => void; insetRight: number; style: Style; labels: LabelMode; onLabels: (left: number, behind: number) => void; spinning: boolean; still: boolean; view: React.RefObject<MoleculeViewHandle | null>; onFail: (why: string) => void }) {
  useRun(run);
  const { world, guest, medium } = run.plan;
  const [around, setAround] = useState(true);
  const { molecule, moving, front } = useBox(run, around, still);
  const written = useMemo(() => {
    const groups = around ? world.groups : world.groups.slice(0, world.guests);
    const parts = groups.map(([from, to], g) => {
      const atoms = Array.from({ length: to - from }, (_, i) => from + i);
      const only = atoms.length === 1 ? world.atoms[from] : undefined;
      return { atoms, name: only !== undefined && only.charge !== 0 ? `${bySymbol(only.symbol)?.name ?? only.symbol} ion` : g < world.guests ? guest.name : medium.name };
    });
    // The letters of a crowd of water would hide what it is a crowd round.
    return labelsFor(molecule, labels, { parts, only: (i) => i < front });
  }, [molecule, labels, around, world, guest, medium, front]);
  const last = Math.max(0, run.frames.length - 1);
  return (
    <>
      <MoleculeView ref={view} molecule={molecule} moving={moving} style={style} atoms={NONE} bond={null} part={null} labels={written} onLabels={onLabels} measures={false} spinning={spinning} still={still} inset={360} insetRight={insetRight} onPick={() => undefined} onFail={onFail} />
      <div className="hx-mol__equation">
        <p>{guest.name} in {midway(medium.name)}</p>
        <div className="hx-mol__play">
          {run.phase === 'settling' ? <><span role="status">Letting them settle</span><progress max={1} value={run.part} /></> : null}
          {run.phase === 'running' ? <button type="button" className="hx-btn hx-btn--quiet" onClick={() => run.pause()}>Pause</button> : null}
          {run.phase === 'paused' ? <button type="button" className="hx-btn hx-btn--quiet" onClick={() => run.resume()}>Go on</button> : null}
          {run.phase === 'done' || run.phase === 'paused' ? <button type="button" className="hx-btn hx-btn--quiet" onClick={() => (run.replaying ? run.pause() : run.replay())}>{run.replaying ? 'Hold' : 'Play back'}</button> : null}
          {run.frames.length < 2 ? null : (
            <span className="hx-mol__track">
              <input type="range" min={0} max={last} step={1} value={run.cursor ?? last} aria-label="Through the simulation" aria-valuetext={`${(run.shown?.seen.ps ?? 0).toFixed(1)} picoseconds`} onChange={(event) => run.seek(Number(event.target.value))} />
              {run.events.map((one, i) => { const most = run.last?.seen.ps ?? 1; return one.kind === null ? null : <i key={i} style={{ left: `${Math.min(100, (one.at / most) * 100)}%` }} title={`${one.at.toFixed(1)} ps: ${one.what}`} />; })}
            </span>
          )}
          {run.shown === null ? null : <span>{run.shown.seen.ps.toFixed(1)} ps{run.phase === 'running' ? ', live' : ''}</span>}
          {run.phase === 'running' || run.phase === 'paused' ? <button type="button" className="hx-btn hx-btn--quiet" onClick={() => run.stop()}>Finish here</button> : null}
          {run.phase !== 'done' ? null : run.saved === null ? <button type="button" className="hx-btn hx-btn--quiet" onClick={() => run.more()}>One more minute</button> : <button type="button" className="hx-btn hx-btn--quiet" title="From the beginning, as a new experiment" onClick={onAgain}>Run it again</button>}
          <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={around} onClick={() => setAround(!around)}>Show the {midway(medium.name)}</button>
        </div>
      </div>
    </>
  );
}

export function SimulationPanel({ run, depth, spelt, rule, onOpen, onAgain }: { run: Simulation; depth: number; spelt: readonly string[]; rule: string | null; onOpen: (name: string) => void; onAgain: (ways: Ways) => void }) {
  useRun(run);
  const { guest, medium, copies, notes, world, how } = run.plan;
  const [ways, setWays] = useState<Ways>(() => waysOf(how));
  const seen = run.shown?.seen;
  const finding = run.finding;
  // Twice a second is as often as anybody can read, while it runs. Held still, it is always of this frame.
  const tick = run.phase === 'running' ? Math.floor(run.seen.length / 6) : run.version;
  const moment = useMemo(() => momentOfSimulation(run), [run, tick, run.cursor, run.phase]);
  return (
    <>
      {spelt.length === 0 ? null : <p className="hx-mol__note">I took that as {spelt.join(' and ')}.</p>}
      {run.why === null ? null : <p className="hx-mol__warn" role="alert">It broke off: {run.why}</p>}
      {run.saved !== 'part' ? null : <p className="hx-mol__note">This was closed before it had finished, {(run.last?.seen.ps ?? 0).toFixed(1)} picoseconds in. It is kept as far as it got.</p>}
      {finding === null ? <p className="hx-mol__text" role="status">{run.saved !== null ? 'It had not come to anything yet. Run it again to see it to the end.' : run.phase === 'settling' ? 'Putting them in a box and letting them find their places\u2026' : 'Every atom is being moved by the forces on it, 2.5 femtoseconds at a time. What it all comes to is written here at the end.'}</p> : (
        <>
          <p className="hx-mol__verdict" data-verdict={finding.how === 'takes no notice' ? 'none' : 'established'}>{finding.headline}</p>
          {finding.reasons.filter((one) => depth > 1 || !/kJ\/mol/.test(one)).map((one) => <p key={one} className="hx-mol__text">{one}</p>)}
          <From source={{ origin: 'computed', name: 'counted from this simulation', note: finding.figures.runs === undefined || finding.figures.runs < 2 ? 'Averages over the later part of it.' : `Averages over the later part of ${finding.figures.runs} runs, each begun differently.` }} />
        </>
      )}
      <MomentPanel moment={moment} depth={depth} onSeek={(ps) => run.seekTime(ps)} />
      {rule === null ? null : <><h3 className="hx-mol__head">By the rules of chemistry</h3><p className="hx-mol__text">{rule}</p></>}
      {depth < 2 ? null : <><h3 className="hx-mol__head">At this moment</h3>
      <Rows of={seen === undefined ? [] : [
        ['Time', `${seen.ps.toFixed(1)} picoseconds`], ['Temperature', `Kept at ${Math.round(how.celsius)} \u00b0C`], ['Pressure', medium.state !== 'l' ? null : how.atm < 1.01 ? 'Ordinary air' : `${Math.round(how.atm).toLocaleString('en-GB')} atmospheres`], how.field > 0 ? ['Electric field', `${how.field} V/nm`] : null, ['Pull between them', `${Math.round(-seen.pull)} kJ/mol`], ['Hydrogen bonds', seen.links], [`${medium.name} touching`, `${seen.touching} of ${copies.medium}`],
        seen.together === null ? null : [guest.pieces.length > 1 ? 'Ions touching each ion' : 'Of its own touching each', things(seen.together)],
      ]} />
      </>}
      <h3 className="hx-mol__head">In the box</h3>
      <Rows of={[[guest.name, `${copies.guest}${guest.pieces.length > 1 ? ` units, as ${world.guests} ions` : ''}`], [medium.name, copies.medium], ['Atoms', world.atoms.length], ['Box', `${((run.shown?.box ?? world.final) / 10).toFixed(2)} nanometres across`], finding?.figures.density == null || medium.density === null ? null : ['How dense it came out', `${finding.figures.density.toFixed(2)} g/cm\u00b3. ${medium.name} by itself is ${medium.density.toFixed(2)} in a laboratory, at room temperature.`]]} />
      <h3 className="hx-mol__head">Run it another way</h3>
      <WaysFields ways={ways} onChange={setWays} glass={false} />
      <button type="button" className="hx-btn" onClick={() => onAgain(ways)}>Run it this way</button>
      <div className="hx-mol__groups">{[guest, medium].map((one) => <button key={one.name} type="button" className="hx-btn hx-btn--quiet" onClick={() => onOpen(one.name)}>{one.name}</button>)}</div>
      {[...guest.notes, ...medium.notes, ...notes].map((one) => <p key={one} className="hx-mol__note">{one}</p>)}
      <h3 className="hx-mol__head">What this is</h3>
      <p className="hx-mol__note">Molecular dynamics, atom by atom, with {world.topology.rule?.every((one) => one === 1) === true ? 'the OPLS-AA force field, which was fitted to real liquids' : 'a general force field (GAFF and AMBER sizes, charges worked out from the bonds), since one fitted to real liquids has no numbers for everything in here'}{/^(?:water|ice)$/i.test(medium.name) || /^(?:water|ice)$/i.test(guest.name) ? ', and the SPC/E model of water' : ''}. It shows how things mix, stick and move. It cannot show bonds breaking or forming, so it cannot find a reaction, and it covers trillionths of a second.</p>
      <From source={{ origin: 'computed', name: 'worked out on this computer' }} />
    </>
  );
}
