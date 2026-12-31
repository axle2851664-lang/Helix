import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { clock, lasting } from '../../molecular/real/conditions.js';
import type { Experiments } from '../../molecular/saved/Experiments.js';
import type { Simulation } from '../../molecular/md/Simulation.js';
import type { Molecule } from '../../molecular/molecule.js';
import { conditionsOf, stageOf, type Mode, type Pair, type Side } from '../../molecular/saved/pair.js';
import { drawGlass } from './glass.js';
import { MoleculeView, type Moving, type Together } from './MoleculeView.js';
import type { Style } from './painter.js';
import { From } from './panels.js';
import { useBox } from './SimulationStage.js';

const usePair = (pair: Pair) => useSyncExternalStore(pair.subscribe, () => pair.version);
/** Under the clock, and under what is said above each glass. */
const TOP = 318;
/** The sphere is at the right, and nothing is put behind it. */
const SPHERE = 150;
const NONE: readonly number[] = [];
const MODES: Readonly<Record<Mode, string>> = { atoms: 'Atoms', life: 'Real life', own: '' };

/** Both of them, by one clock where they have one, so that a second is a second in either. */
export function PairStage({ pair, inset, insetRight: asked, still, style }: { pair: Pair; inset: number; insetRight: number; still: boolean; style: Style | null }) {
  usePair(pair);
  const insetRight = Math.max(asked, SPHERE);
  /** Turned as one, once either is. */
  const together = useMemo<Together>(() => ({ turn: null, reach: 0 }), [pair]);
  const [around, setAround] = useState(true);
  const [cannot, setCannot] = useState<string | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const latest = useRef({ pair, inset, insetRight, still });
  latest.current = { pair, inset, insetRight, still };
  const goes = pair.ends > 0;
  useEffect(() => {
    if (!goes || still) return;
    const soon = setTimeout(() => { if (pair.at === 0 && !pair.playing) pair.play(); }, 700);
    return () => clearTimeout(soon);
  }, [pair, pair.mode, goes, still]);
  useEffect(() => {
    const it = canvas.current;
    const on = it?.getContext('2d');
    if (!it || !on) return;
    let [request, wall, before, seen, size] = [0, 0, performance.now(), -1, ''];
    const paint = (now: number) => {
      request = requestAnimationFrame(paint);
      const { pair: mine, inset: from, insetRight: to, still: calm } = latest.current;
      const key = `${it.clientWidth}x${it.clientHeight} ${from} ${to}`;
      const passed = Math.min(60, now - before) / 1_000;
      before = now;
      if (!mine.playing && seen === mine.version && size === key) return;
      if (mine.playing) wall += passed;
      seen = mine.version;
      const sharp = Math.min(2, window.devicePixelRatio || 1);
      if (size !== key) { size = key; it.width = Math.round(it.clientWidth * sharp); it.height = Math.round(it.clientHeight * sharp); }
      on.setTransform(sharp, 0, 0, sharp, 0, 0);
      on.clearRect(0, 0, it.clientWidth, it.clientHeight);
      const room = (it.clientWidth - from - to) / 2;
      // Narrow, what is said above each takes another line or two.
      const top = room < 300 ? TOP + 36 : TOP;
      const high = Math.max(120, Math.min(it.clientHeight - top - 120, (room - 36) / 0.8, 460));
      [mine.left, mine.right].forEach((side, i) => {
        const { real } = side;
        if (real === null || mine.shows(side) !== 'glass') return;
        const { it: one } = real;
        drawGlass(on, from + room * (i + 0.5), top, high, { look: one.look(Math.min(mine.atOf(side), one.ends)), kind: one.kind, colour: one.colour, grains: one.grains, wall, stirred: { still: 0.12, stirred: 2.2, shaken: 5 }[one.how.mixing], still: calm });
      });
    };
    request = requestAnimationFrame(paint);
    return () => cancelAnimationFrame(request);
  }, []);
  const half = (i: number) => ({ left: `calc(${inset}px + (100% - ${inset + insetRight}px) * ${i / 2})`, width: `calc((100% - ${inset + insetRight}px) / 2)` });
  const where = pair.mode === 'atoms' ? `${Math.min(pair.at, pair.ends).toFixed(1)} ps` : pair.mode === 'life' ? clock(pair.at, pair.ends) : null;
  const aloud = pair.mode === 'atoms' ? `${pair.at.toFixed(1)} picoseconds` : pair.mode === 'life' ? lasting(pair.at) : `${Math.round(pair.place * 100)}%`;
  const both = [pair.left, pair.right];
  return (
    <>
      <canvas ref={canvas} className="hx-galaxy__canvas" role="img" aria-label={`${pair.title}. ${goes ? `${aloud} in.` : ''}`} />
      {both.map((side, i) => {
        const shows = pair.shows(side);
        const shared = { together, style, still, onFail: setCannot };
        return cannot !== null || (shows !== 'atoms' && shows !== 'molecule') ? null : (
          <div key={side.id} className="hx-mol__pairbox" style={{ ...half(i), width: `calc((100% - ${inset + insetRight}px) / 2 - 6px)` }}>
            {side.run !== null && shows === 'atoms' ? <Atoms run={side.run} around={around} {...shared} /> : side.molecule !== null ? <Still molecule={side.molecule} {...shared} /> : null}
          </div>
        );
      })}
      <div className="hx-mol__pairhead" style={{ left: inset, right: insetRight }}>
        {/* Clear of the box where he is asked things, at the top right. */}
        <p title={pair.title} style={{ paddingRight: Math.max(0, 370 - insetRight) }}>{pair.title}</p>
        {where === null ? null : <strong className="hx-mol__clock" aria-live="off">{where}</strong>}
        <div className="hx-mol__play">
          {pair.modes.length < 2 ? null : pair.modes.map((mode) => <button key={mode} type="button" className="hx-btn hx-btn--quiet" aria-pressed={pair.mode === mode} onClick={() => pair.look(mode)}>{MODES[mode]}</button>)}
          {!goes ? null : (
            <>
              <button type="button" className="hx-btn hx-btn--quiet" onClick={() => (pair.playing ? pair.pause() : pair.play())}>{pair.playing ? 'Pause' : pair.at >= pair.ends ? 'Again' : 'Play'}</button>
              <span className="hx-mol__track">
                <input type="range" min={0} max={1} step={0.002} value={pair.place} aria-label="Through time, for both" aria-valuetext={aloud} onChange={(event) => pair.seekPlace(Number(event.target.value))} />
              </span>
              <span>{pair.mode === 'own' ? 'each by its own clock' : 'one clock for both'}</span>
            </>
          )}
          {both.some((side) => pair.shows(side) === 'atoms') ? <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={around} onClick={() => setAround(!around)}>Show what is round them</button> : null}
        </div>
        {cannot === null ? null : <p className="hx-mol__note" role="alert">{cannot} The figures are still here. <button type="button" className="hx-btn" onClick={() => setCannot(null)}>Try again</button></p>}
      </div>
      {both.map((side, i) => <Caption key={side.id} pair={pair} side={side} style={half(i)} />)}
    </>
  );
}
interface Shared { together: Together; style: Style | null; still: boolean; onFail: (why: string) => void }
function Atoms({ run, around, ...rest }: Shared & { run: Simulation; around: boolean }) {
  useSyncExternalStore(run.subscribe, () => run.version);
  const { molecule, moving } = useBox(run, around, rest.still);
  return <Still molecule={molecule} moving={moving} {...rest} />;
}
function Still({ molecule, moving, together, style, still, onFail }: Shared & { molecule: Molecule; moving?: Moving }) {
  return <MoleculeView molecule={molecule} {...(moving === undefined ? {} : { moving })} together={together} style={style ?? 'ball'} atoms={NONE} bond={null} part={null} measures={false} spinning={false} still={still} inset={0} onPick={() => undefined} onFail={onFail} />;
}
function Caption({ pair, side, style }: { pair: Pair; side: Side; style: React.CSSProperties }) {
  const shows = pair.shows(side);
  const it = shows === 'glass' ? side.real?.it : undefined;
  const now = it === undefined ? null : stageOf(it, pair.atOf(side));
  return (
    <div className="hx-mol__pairside" style={style} data-over={now?.over === true}>
      <b title={side.label}>{side.label}</b>
      <small>{shows === 'glass' ? conditionsOf(side) : shows === 'atoms' && pair.mode === 'atoms' && side.run?.last != null && pair.at > side.run.last.seen.ps + 0.05 ? `Recorded for ${side.run.last.seen.ps.toFixed(1)} ps, so this is its last moment` : ''}</small>
      <p>{it === undefined ? side.result ?? (shows === 'words' ? 'There is nothing to be drawn of this one.' : '') : now?.over === true && it.takes !== null ? `Done, after about ${lasting(it.takes.likely)}` : now?.says}</p>
    </div>
  );
}

export function PairPanel({ pair, saved }: { pair: Pair; saved: Experiments }) {
  const { list } = useSyncExternalStore(saved.subscribe, () => saved.state);
  const both = [pair.left, pair.right].map((side) => ({ side, one: list.find(({ id }) => id === side.id) }));
  return (
    <>
      <p className="hx-mol__verdict" data-verdict="established">{pair.says[0]}</p>
      {pair.safety.length === 0 ? null : <p className="hx-mol__warn">{pair.safety.join(' ')}</p>}
      {pair.says.slice(1).map((one) => <p key={one} className="hx-mol__text">{one}</p>)}
      {pair.rows.length === 0 ? null : (
        <table className="hx-mol__pairtable">
          <thead><tr><td />{both.map(({ side }, i) => <th key={side.id} scope="col">{i === 0 ? 'Left' : 'Right'}</th>)}</tr></thead>
          <tbody>{pair.rows.map((row) => <tr key={row.what} data-differs={row.differs}><th scope="row">{row.what}</th><td>{row.left}</td><td>{row.right}</td></tr>)}</tbody>
        </table>
      )}
      {both.every(({ one }) => one?.notes === undefined) ? null : (
        <>
          <h3 className="hx-mol__head">What you wrote</h3>
          {both.map(({ side, one }) => (one?.notes === undefined ? null : <p key={side.id} className="hx-mol__text hx-mol__pairnotes"><b>{side.label}</b>{'\n'}{one.notes.trim()}</p>))}
        </>
      )}
      <div className="hx-mol__groups">{both.map(({ side, one }) => <button key={side.id} type="button" className="hx-btn hx-btn--quiet" disabled={one === undefined} onClick={() => void saved.open(side.id)}>Open {one === undefined ? side.label : one.name ?? side.label}</button>)}</div>
      {pair.left.real === null && pair.right.real === null ? null : <From source={{ origin: 'computed', name: 'worked out again for both' }} />}
    </>
  );
}
