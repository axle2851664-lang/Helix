import { useEffect, useRef, useSyncExternalStore } from 'react';
import { clock, lasting } from '../../molecular/real/conditions.js';
import type { Experiments } from '../../molecular/saved/Experiments.js';
import { conditionsOf, stageOf, type Pair, type Side } from '../../molecular/saved/pair.js';
import { drawGlass } from './glass.js';
import { From } from './panels.js';

const usePair = (pair: Pair) => useSyncExternalStore(pair.subscribe, () => pair.version);
/** Under the clock, and under what is said above each glass. */
const TOP = 318;

/** Both glasses, by one clock, so that a second is a second in either. */
export function PairStage({ pair, inset, insetRight, still }: { pair: Pair; inset: number; insetRight: number; still: boolean }) {
  usePair(pair);
  const canvas = useRef<HTMLCanvasElement>(null);
  const latest = useRef({ pair, inset, insetRight, still });
  latest.current = { pair, inset, insetRight, still };
  const goes = pair.ends > 0;
  useEffect(() => {
    if (!goes || still) return;
    const soon = setTimeout(() => { if (pair.at === 0 && !pair.playing) pair.play(); }, 700);
    return () => clearTimeout(soon);
  }, [pair, goes, still]);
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
      [mine.left, mine.right].forEach(({ real }, i) => {
        if (real === null || real.it.stages.length === 0) return;
        const { it: one } = real;
        drawGlass(on, from + room * (i + 0.5), top, high, { look: one.look(Math.min(mine.at, one.ends)), kind: one.kind, colour: one.colour, grains: one.grains, wall, stirred: { still: 0.12, stirred: 2.2, shaken: 5 }[one.how.mixing], still: calm });
      });
    };
    request = requestAnimationFrame(paint);
    return () => cancelAnimationFrame(request);
  }, []);
  return (
    <>
      <canvas ref={canvas} className="hx-galaxy__canvas" role="img" aria-label={`${pair.title}. ${goes ? `${lasting(pair.at)} in.` : ''}`} />
      <div className="hx-mol__pairhead" style={{ left: inset, right: insetRight }}>
        <p>{pair.title}</p>
        {!goes ? null : (
          <>
            <strong className="hx-mol__clock" aria-live="off">{clock(pair.at, pair.ends)}</strong>
            <div className="hx-mol__play">
              <button type="button" className="hx-btn hx-btn--quiet" onClick={() => (pair.playing ? pair.pause() : pair.play())}>{pair.playing ? 'Pause' : pair.at >= pair.ends ? 'Again' : 'Play'}</button>
              <span className="hx-mol__track">
                <input type="range" min={0} max={1} step={0.002} value={pair.place} aria-label="Through real time, for both" aria-valuetext={lasting(pair.at)} onChange={(event) => pair.seekPlace(Number(event.target.value))} />
              </span>
              <span>one clock for both</span>
            </div>
          </>
        )}
      </div>
      {[pair.left, pair.right].map((side, i) => <Caption key={side.id} side={side} at={pair.at} style={{ left: `calc(${inset}px + (100% - ${inset + insetRight}px) * ${i / 2})`, width: `calc((100% - ${inset + insetRight}px) / 2)` }} />)}
    </>
  );
}
function Caption({ side, at, style }: { side: Side; at: number; style: React.CSSProperties }) {
  const it = side.real?.it;
  const now = it === undefined ? null : stageOf(it, at);
  return (
    <div className="hx-mol__pairside" style={style} data-over={now?.over === true}>
      <b>{side.label}</b>
      <small>{conditionsOf(side)}</small>
      <p>{it === undefined ? side.result ?? 'There are no figures for this one in a glass.' : now?.over === true && it.takes !== null ? `Done, after about ${lasting(it.takes.likely)}` : now?.says}</p>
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
