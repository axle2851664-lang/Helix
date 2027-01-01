import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { Lab } from '../../molecular/Lab.js';
import type { Atom, Molecule } from '../../molecular/molecule.js';
import { endsOf } from '../../molecular/outdoors/pull.js';
import { airOf, besideSilk, inWeather, months, num, press, pulledOf, rainOf, sunOf, sureOf, tipsFor, verdictOf, weigh, windOf } from '../../molecular/outdoors/say.js';
import type { PullTest, Trial } from '../../molecular/outdoors/Trial.js';
import { BOUNDS, type Weather } from '../../molecular/outdoors/weather.js';
import { MoleculeView } from './MoleculeView.js';
import { drawOutside, drawStretch } from './outside.js';
import type { Style } from './painter.js';
import { From } from './panels.js';

const useTrial = (trial: Trial) => useSyncExternalStore(trial.subscribe, () => trial.version);
const NONE: readonly number[] = [];
/** Where the sphere is, at the right. */
const SPHERE = 150;
/** Under what is said of it. */
const TOP = 232;
/** As long as is ever let go by. */
const YEARS = 120;

export function OutsideStage({ trial, inset, insetRight: asked, still, style, onPull }: { trial: Trial; inset: number; insetRight: number; still: boolean; style: Style; onPull: () => void }) {
  useTrial(trial);
  const insetRight = Math.max(asked, SPHERE);
  const canvas = useRef<HTMLCanvasElement>(null);
  const latest = useRef({ trial, inset, insetRight, still });
  latest.current = { trial, inset, insetRight, still };
  const pulling = trial.view === 'pull' && trial.chain !== null;
  const stretching = trial.view === 'stretch';
  useEffect(() => {
    const it = canvas.current;
    const on = it?.getContext('2d');
    if (!it || !on || pulling) return;
    let [request, wall, before, seen, size] = [0, 0, performance.now(), -1, ''];
    const paint = (now: number) => {
      request = requestAnimationFrame(paint);
      const { trial: mine, inset: from, insetRight: to, still: calm } = latest.current;
      const key = `${it.clientWidth}x${it.clientHeight} ${from} ${to}`;
      wall += Math.min(60, now - before) / 1_000;
      before = now;
      if (calm && seen === mine.version && size === key) return;
      seen = mine.version;
      const sharp = Math.min(2, window.devicePixelRatio || 1);
      if (size !== key) { size = key; it.width = Math.round(it.clientWidth * sharp); it.height = Math.round(it.clientHeight * sharp); }
      on.setTransform(sharp, 0, 0, sharp, 0, 0);
      on.clearRect(0, 0, it.clientWidth, it.clientHeight);
      (mine.view === 'stretch' ? drawStretch : drawOutside)(on, [from + 16, TOP, Math.max(200, it.clientWidth - from - to - 32), Math.max(150, it.clientHeight - TOP - 96)], mine, wall, calm);
    };
    request = requestAnimationFrame(paint);
    return () => cancelAnimationFrame(request);
  }, [pulling]);
  const { material, how, out, pull } = trial;
  const said = verdictOf(material, how, out);
  const shown = pull?.shown ?? null;
  return (
    <>
      {pulling ? <Pulling pull={pull} inset={inset} insetRight={insetRight} still={still} style={style} /> : <canvas ref={canvas} className="hx-galaxy__canvas" role="img" aria-label={`${said} ${inWeather(material, how)}.`} />}
      <div className="hx-mol__pairhead" style={{ left: inset, right: insetRight }}>
        <p style={{ paddingRight: Math.max(0, 370 - insetRight) }}>{pulling ? `One chain of ${trial.chain?.name.toLowerCase()}, pulled apart` : stretching ? `${material.name}, stretched` : `${material.name}, outside`}</p>
        <strong className="hx-mol__clock" aria-live="off">{pulling ? shown === null ? '' : `${Math.max(0, shown.force).toFixed(1)} nN` : stretching ? trial.reading.snapped ? 'Snapped' : `${num(trial.reading.stretch)}% longer` : how.months < 0.05 ? 'New' : months(how.months)}</strong>
        <div className="hx-mol__play">
          <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={!pulling && !stretching} onClick={() => trial.look('outside')}>Outside</button>
          <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={stretching} title="Held between two grips and pulled until it snaps" onClick={() => { trial.pause(); trial.look('stretch'); trial.stretch(); }}>Stretch it</button>
          {trial.chain === null ? null : <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={pulling} onClick={() => { trial.pause(); trial.look('pull'); }}>Pull its chain apart</button>}
          {pulling ? (
            <>
              {pull?.phase === 'building' || pull?.phase === 'pulling' ? <span role="status">{pull.phase === 'building' ? 'Building the chain' : `Pulling, ${['first', 'second', 'third'][pull.run] ?? 'next'} time`}</span> : null}
              {pull !== null && pull.phase === 'done' && pull.frames.length > 1 ? <><button type="button" className="hx-btn hx-btn--quiet" onClick={() => (pull.replaying ? pull.seek(pull.cursor ?? 0) : pull.replay())}>{pull.replaying ? 'Hold' : 'Play back'}</button><span className="hx-mol__track"><input type="range" min={0} max={pull.frames.length - 1} step={1} value={pull.cursor ?? pull.frames.length - 1} aria-label="Through the pull" aria-valuetext={`${(shown?.force ?? 0).toFixed(1)} nanonewtons`} onChange={(event) => pull.seek(Number(event.target.value))} /></span></> : null}
              {pull === null || pull.phase === 'done' || pull.phase === 'failed' ? <button type="button" className="hx-btn hx-btn--quiet" onClick={onPull}>{pull === null ? 'Pull it' : 'Pull it again'}</button> : null}
            </>
          ) : stretching ? (
            <>
              <button type="button" className="hx-btn hx-btn--quiet" onClick={() => (trial.stretching ? trial.stretchTo(trial.pulled) : trial.stretch())}>{trial.stretching ? 'Hold' : trial.reading.snapped ? 'Again' : 'Pull'}</button>
              <span className="hx-mol__track"><input type="range" min={0} max={1.08} step={0.002} value={trial.pulled} aria-label="How far it is stretched" aria-valuetext={`${num(trial.reading.stretch)}% longer`} onChange={(event) => trial.stretchTo(Number(event.target.value))} /></span>
            </>
          ) : (
            <>
              <button type="button" className="hx-btn hx-btn--quiet" onClick={() => (trial.playing ? trial.pause() : trial.play())}>{trial.playing ? 'Pause' : 'Let years pass'}</button>
              <span className="hx-mol__track"><input type="range" min={0} max={YEARS} step={0.5} value={Math.min(YEARS, how.months)} aria-label="Time outside in the sun" aria-valuetext={months(how.months)} onChange={(event) => trial.change({ months: Number(event.target.value) })} /></span>
            </>
          )}
        </div>
        <p className="hx-mol__now" style={{ whiteSpace: 'normal', fontSize: 14 }}>{pulling ? pull?.phase === 'failed' ? pull.why : shown?.gone != null ? 'It has snapped.' : pull?.phase === 'pulling' ? 'Each bond stretches, and the weakest place goes first.' : '' : stretching ? trial.reading.snapped ? `It snapped at about ${num(trial.reading.stretch)}% longer, by the middle of its range. One piece would go sooner and another later.` : `It pulls back with ${num(trial.reading.stress)} MPa, which for this thickness is the weight of ${weigh(trial.reading.kilos)}.` : said}</p>
      </div>
    </>
  );
}

/** Turned so that the pull is from side to side, and with the bond gone once it is. */
function Pulling({ pull, inset, insetRight, still, style }: { pull: PullTest | null; inset: number; insetRight: number; still: boolean; style: Style }) {
  const [cannot, setCannot] = useState<string | null>(null);
  const molecule = pull?.molecule ?? null;
  const ends = useMemo(() => (molecule === null ? null : endsOf(molecule)), [molecule]);
  const shown = pull?.shown ?? null;
  const frame = useMemo<Molecule | null>(() => {
    if (molecule === null || ends === null) return null;
    const at = (i: number, k: 0 | 1 | 2) => (shown === null ? [molecule.atoms[i]!.x, molecule.atoms[i]!.y, molecule.atoms[i]!.z][k] : shown.at[i * 3 + k]) ?? 0;
    const from = ([0, 1, 2] as const).map((k) => (at(ends.a, k) + at(ends.b, k)) / 2) as [number, number, number];
    const along = ([0, 1, 2] as const).map((k) => at(ends.b, k) - at(ends.a, k)) as [number, number, number];
    const long = Math.hypot(...along) || 1;
    const [ux, uy, uz] = along.map((one) => one / long) as [number, number, number];
    // The least turn that lays it from left to right (Rodrigues).
    const by = 1 / (1 + Math.max(-0.999, ux));
    const turn = (x: number, y: number, z: number) => { const d = uy * y + uz * z; return { x: ux * x + d, y: -uy * x + y - by * uy * d, z: -uz * x + z - by * uz * d }; };
    return { ...molecule, bonds: molecule.bonds.filter((_, i) => i !== shown?.gone), atoms: molecule.atoms.map((atom, i) => ({ ...atom, ...turn(at(i, 0) - from[0], at(i, 1) - from[1], at(i, 2) - from[2]) })) };
  }, [molecule, ends, shown]);
  // Room for it at its longest, so that it is not seen from further and further off.
  const room = useMemo<readonly Atom[]>(() => { const first = molecule?.atoms[0]; if (first === undefined || ends === null) return []; const reach = ends.way.length * 0.82; return [{ ...first, x: -reach, y: 0, z: 0 }, { ...first, x: reach, y: 0, z: 0 }]; }, [molecule, ends]);
  const first = useMemo(() => (frame === null ? null : { ...frame, bonds: molecule?.bonds ?? [] }), [molecule, ends]);
  if (cannot !== null) return <p className="hx-mol__empty" role="alert">{cannot} What came of it is still here. <button type="button" className="hx-btn" onClick={() => setCannot(null)}>Try again</button></p>;
  if (frame === null || first === null) return <p className="hx-mol__empty">{pull === null ? 'It has not been pulled yet.' : ''}</p>;
  return <MoleculeView molecule={first} frame={frame} also={room} level style={style} atoms={NONE} bond={null} part={null} measures={false} spinning={false} still={still} inset={inset} insetRight={insetRight} onPick={() => undefined} onFail={setCannot} />;
}

/** How hard it pulled back, by how far it was stretched. */
function Curve({ pull }: { pull: PullTest }) {
  const one = pull.runs[0];
  if (one === undefined || one.curve.length < 3) return null;
  const [w, h] = [292, 120];
  const most = Math.max(...one.curve.map(([, y]) => y));
  const far = Math.max(...one.curve.map(([x]) => x));
  const point = ([x, y]: readonly [number, number]) => `${(30 + (Math.max(0, x) / far) * (w - 40)).toFixed(1)},${(h - 20 - (Math.max(0, y) / most) * (h - 34)).toFixed(1)}`;
  return (
    <svg className="hx-mol__curve" viewBox={`0 0 ${w} ${h}`} role="img" aria-label={`It pulled back with up to ${most.toFixed(1)} nanonewtons, stretched by ${Math.round(far * 100)}%, and then snapped.`}>
      <path d={`M30,10V${h - 20}H${w - 8}`} />
      <polyline points={one.curve.map(point).join(' ')} />
      <circle cx={w - 10} cy={14} r={3.5} />
      <text x={34} y={12}>{most.toFixed(1)} nN</text><text x={w - 10} y={h - 6} textAnchor="end">stretched {Math.round(far * 100)}%</text>
    </svg>
  );
}

/** Anything at all, with its size and weather if they like: "2 mm nylon in a storm". What is open can be picked. */
export function TestBox({ lab, focus = false, auto = false }: { lab: Lab; focus?: boolean; /** What is open is tried by itself, where nothing here knows it. */ auto?: boolean }) {
  useSyncExternalStore(lab.subscribe, () => lab.state);
  const [words, setWords] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [trouble, setTrouble] = useState<string | null>(null);
  const { testables, tested } = lab;
  const { mix } = lab.state;
  const test = (what: string) => {
    if (what.trim() === '' || busy !== null) return;
    setBusy(what);
    setTrouble(null);
    void lab.test(what).then((why) => { setTrouble(why); if (why === null) setWords(''); }, () => setTrouble('That did not work. Try it again.')).finally(() => setBusy(null));
  };
  const first = testables[0];
  useEffect(() => { if (auto && first !== undefined && testables.length === 1) test(first); }, []);
  return (
    <form className="hx-mol__testbox" onSubmit={(event) => { event.preventDefault(); test(words); }}>
      {testables.length < 2 ? null : <div className="hx-mol__groups" role="group" aria-label="Which to test">{testables.map((one) => <button key={one} type="button" className="hx-btn hx-btn--quiet" disabled={busy !== null} aria-pressed={tested?.toLowerCase() === one.toLowerCase()} onClick={() => test(one)}>{mix === null ? one : one === mix.name ? 'The mix, once solid' : one === mix.blend.spill?.name ? 'The mix, still wet' : one}</button>)}{mix === null && lab.state.pair === null && lab.state.reaction === null ? <button type="button" className="hx-btn" onClick={() => lab.askFromBench()}>Mix them together</button> : null}</div>}
      <input className="hx-input" autoFocus={focus} value={words} onChange={(event) => setWords(event.target.value)} placeholder="Test anything: petrol, a phone, silk" aria-label="Anything to test in the real world" autoComplete="off" />
      <button type="submit" className="hx-btn" disabled={busy !== null}>Test</button>
      {busy === null ? null : <p className="hx-mol__note" role="status">Finding out about {busy}{'\u2026'}</p>}
      {trouble === null ? null : <p className="hx-mol__status hx-mol__status--bad" role="alert">{trouble}</p>}
    </form>
  );
}

const nice = (n: number) => (n >= 10 ? Math.round(n) : n >= 1 ? Math.round(n * 10) / 10 : Number(n.toPrecision(2)));
export function OutsidePanel({ trial, depth, onPull }: { trial: Trial; depth: number; onPull: () => void }) {
  useTrial(trial);
  const { material: it, how, out, pull } = trial;
  const change = (given: Partial<Weather>) => trial.change(given);
  const slide = (label: string, key: 'thick' | 'long' | 'wind' | 'celsius' | 'load', unit: string, curve = 1, most: number = BOUNDS[key][1]) => {
    const least: number = BOUNDS[key][0];
    const value = how[key];
    return <label className="hx-mol__set"><span>{label}</span><input type="range" min={0} max={1} step={0.002} value={Math.min(1, Math.max(0, (value - least) / (most - least))) ** (1 / curve)} aria-valuetext={`${nice(value)} ${unit}`} onChange={(event) => change({ [key]: nice(least + (most - least) * Number(event.target.value) ** curve) })} /><b>{nice(value)} {unit}</b></label>;
  };
  const pulled = pulledOf(trial);
  const tips = tipsFor(it, how, out);
  const bad = /snaps$/.test(out.verdict) || out.verdict === 'falls apart' || out.left.heat < 0.02;
  return (
    <>
      <p className="hx-mol__verdict" data-verdict={bad ? 'refused' : out.verdict === 'might snap' ? 'none' : 'established'}>{verdictOf(it, how, out)}</p>
      <h3 className="hx-mol__head">The line and its weather</h3>
      {slide('How thick', 'thick', 'mm', 3, 20)}
      {slide('How long', 'long', 'm', 2, 100)}
      {slide('Wind', 'wind', 'km/h', 1, 300)}
      {slide('Weight on it', 'load', 'kg', 3, 1_000)}
      {slide('How warm', 'celsius', '\u00b0C')}
      <div className="hx-mol__groups" role="group" aria-label="Rain">
        <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={!how.wet} onClick={() => change({ wet: false })}>Dry</button>
        <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={how.wet} onClick={() => change({ wet: true })}>Soaked</button>
        <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={how.wind === 100} onClick={() => change({ wind: 100 })}>Storm</button>
        <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={how.wind === 160} onClick={() => change({ wind: 160 })}>Hurricane</button>
      </div>
      <h3 className="hx-mol__head">How strong it is</h3>
      <table className="hx-mol__pairtable"><tbody>
        <tr><th scope="row">Tensile strength</th><td>{press(it.strength)}</td></tr>
        <tr><th scope="row">Stretches before it breaks</th><td>{num(it.stretch[0])} to {num(it.stretch[1])}%</td></tr>
        <tr><th scope="row">This one takes</th><td>about {weigh(out.holds)}</td></tr>
        <tr><th scope="row">Trust it with</th><td>{weigh(out.safe)}</td></tr>
        <tr><th scope="row">Strength left</th><td>{Math.round(out.left.all * 100)}%</td></tr>
      </tbody></table>
      {it.name === 'Spider silk' ? null : <p className="hx-mol__text">{besideSilk(it)}</p>}
      {([['Wind', windOf(how, out)], ['Air resistance', airOf(how, out)], ['Sun', sunOf(it, how, out)], ['Rain', rainOf(it)], ['Heat', it.heat]] as const).map(([head, text]) => <div key={head}><h3 className="hx-mol__head">{head}</h3><p className="hx-mol__text">{text}</p></div>)}
      {trial.chain === null ? null : (
        <>
          <h3 className="hx-mol__head">Its chain, pulled apart</h3>
          {pulled !== null ? <p className="hx-mol__text">{pulled}</p> : <p className="hx-mol__note" role="status">{pull === null ? 'It has not been pulled yet.' : pull.phase === 'failed' ? `That did not work. ${pull.why ?? ''}` : 'It is being pulled now. It takes under a minute.'}</p>}
          {pull === null ? <div className="hx-mol__groups"><button type="button" className="hx-btn hx-btn--quiet" onClick={onPull}>Pull it apart</button></div> : <Curve pull={pull} />}
          {pulled === null ? null : <From source={{ origin: 'computed', name: 'simulated here, atom by atom', note: 'Bonds give way by Morse\u2019s curve, with known bond energies. It is pulled far faster than a real thread, which is allowed for by how heat breaks bonds over time.' }} />}
        </>
      )}
      {tips.length === 0 ? null : (
        <>
          <h3 className="hx-mol__head">What would make it last</h3>
          <ul className="hx-mol__tips">{tips.map((one) => <li key={one.what}><b>{one.what}</b><span>{one.why}</span>{one.change === null ? null : <button type="button" className="hx-btn hx-btn--quiet" onClick={() => change(one.change as Partial<Weather>)}>Try it</button>}</li>)}</ul>
        </>
      )}
      <p className="hx-mol__evidence"><b>How sure: {it.read === undefined ? 'fair.' : 'rough.'}</b> {sureOf(it)}</p>
      {depth < 2 ? null : <p className="hx-mol__note">The wind blows steadily and straight across. Knots take up to half of its strength, and gusts, chafing and sharp edges are not in it. Nothing here is fit for trusting a life to.</p>}
      {it.read === undefined ? <From source={{ origin: 'theory', name: 'handbook ranges, and the physics of a hanging line' }} /> : it.read.map((one) => <From key={one.url} source={{ origin: 'database', name: one.title, url: one.url }} />)}
    </>
  );
}
