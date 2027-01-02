import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { Lab } from '../../molecular/Lab.js';
import type { Atom, Molecule } from '../../molecular/molecule.js';
import { endsOf } from '../../molecular/outdoors/pull.js';
import { hangSaid, HANG_SURE, heavy, onIt, stepsFor, thickFor } from '../../molecular/outdoors/hang.js';
import { airOf, besideSilk, inWeather, months, num, press, pulledOf, rainOf, sunOf, sureOf, tipsFor, verdictOf, weigh, windOf } from '../../molecular/outdoors/say.js';
import type { PullTest, Trial } from '../../molecular/outdoors/Trial.js';
import { PLACE_IDS, placeOf, PLACES } from '../../molecular/outdoors/places.js';
import { BOUNDS, type Weather } from '../../molecular/outdoors/weather.js';
import { MoleculeView } from './MoleculeView.js';
import { StudioCanvas, useStudio, type Under } from './studio/StudioCanvas.js';
import { drawAir, drawHang, drawOutside, drawStretch } from './outside.js';
import type { Style } from './painter.js';
import { From } from './panels.js';

const useTrial = (trial: Trial) => useSyncExternalStore(trial.subscribe, () => trial.version);
const NONE: readonly number[] = [];
/** Where the sphere is, at the right. */
const SPHERE = 150;
/** Under what is said of it. */
const TOP = 266;
/** Where what a weight weighs is written, when it is drawn in 3D: a little to the right of it. */
function beside({ scene, where }: Under): readonly [number, number] { const [x, y, z, size] = scene.name === 'line' ? [...scene.numbers[3]!.slice(0, 3), scene.numbers[0]![3]] as [number, number, number, number] : scene.numbers[0]!; return where([x + size + 0.1, y - size * 1.2, z]); }
/** As long as is ever let go by. */
const YEARS = 120;

export function OutsideStage({ trial, inset, insetRight: asked, still, style, onPull }: { trial: Trial; inset: number; insetRight: number; still: boolean; style: Style; onPull: () => void }) {
  useTrial(trial);
  const insetRight = Math.max(asked, SPHERE);
  const studio = useStudio();
  const under = useRef<Under | null>(null);
  const [deep, setDeep] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const heading = useRef<HTMLDivElement>(null);
  const latest = useRef({ trial, inset, insetRight, still });
  latest.current = { trial, inset, insetRight, still };
  const pulling = trial.view === 'pull' && trial.chain !== null;
  const stretching = trial.view === 'stretch';
  const hangs = trial.view === 'hang';
  const on = trial.hanging;
  useEffect(() => {
    const it = canvas.current;
    const on = it?.getContext('2d');
    if (!it || !on || pulling) return;
    let [request, wall, before, seen, size, flat] = [0, 0, performance.now(), -1, '', true];
    const paint = (now: number) => {
      request = requestAnimationFrame(paint);
      const { trial: mine, inset: from, insetRight: to, still: calm } = latest.current;
      const key = `${it.clientWidth}x${it.clientHeight} ${from} ${to}`;
      wall += Math.min(60, now - before) / 1_000;
      before = now;
      if (calm && seen === mine.version && size === key && flat === (under.current === null)) return;
      seen = mine.version;
      flat = under.current === null;
      const sharp = Math.min(2, window.devicePixelRatio || 1);
      if (size !== key) { size = key; it.width = Math.round(it.clientWidth * sharp); it.height = Math.round(it.clientHeight * sharp); }
      on.setTransform(sharp, 0, 0, sharp, 0, 0);
      on.clearRect(0, 0, it.clientWidth, it.clientHeight);
      // In a narrow window the buttons take up more lines.
      const top = Math.max(TOP, (heading.current?.offsetTop ?? 0) + (heading.current?.offsetHeight ?? 0) + 30);
      const room = [from + 16, top, Math.max(200, it.clientWidth - from - to - 32), Math.max(150, it.clientHeight - top - 96)] as const;
      const below = under.current;
      if (mine.view === 'stretch') drawStretch(on, room, mine, wall, calm, below !== null);
      else if (mine.view === 'hang') drawHang(on, room, mine, wall, calm, below === null ? null : beside(below));
      else if (below === null) drawOutside(on, room, mine, wall, calm);
      else { on.save(); on.beginPath(); on.rect(...room); on.clip(); if (placeOf(mine.how).id === 'earth') drawAir(on, room, mine.how, wall, calm); on.restore(); if (mine.how.load > 0) { const [x, y] = beside(below); on.fillStyle = '#f2eef0'; on.font = '600 14px Inter, system-ui, sans-serif'; on.textAlign = 'left'; on.fillText(heavy(mine.how.load), x, y); } }
    };
    request = requestAnimationFrame(paint);
    return () => cancelAnimationFrame(request);
  }, [pulling]);
  const { material, how, out, pull } = trial;
  const said = verdictOf(material, how, out);
  const shown = pull?.shown ?? null;
  return (
    <>
      {pulling ? <Pulling pull={pull} inset={inset} insetRight={insetRight} still={still} style={style} /> : <>{studio ? <StudioCanvas key={trial.view} of={(motion, passed) => (trial.view === 'hang' ? motion.hang(latest.current.trial, passed) : trial.view === 'stretch' ? motion.stretch(latest.current.trial) : motion.line(latest.current.trial, passed))} moving={() => { const { trial: mine } = latest.current; return mine.view === 'stretch' ? mine.stretching : mine.view === 'hang' ? mine.filling || performance.now() - Math.max(mine.since, mine.hungAt) < 6_000 : true; }} version={() => `${latest.current.trial.material.name} ${latest.current.trial.version}`} room={(w, h) => { const { inset: a, insetRight: b } = latest.current; const top = Math.max(TOP, (heading.current?.offsetTop ?? 0) + (heading.current?.offsetHeight ?? 0) + 12); const wide = Math.max(200, w - a - b - 32); return [a + 16, top, trial.view === 'outside' ? wide : wide * 0.56, Math.max(150, h - top - 70)]; }} still={still} under={under} onOff={setDeep} /> : null}<canvas ref={canvas} className={`hx-galaxy__canvas${deep ? ' hx-galaxy__canvas--over' : ''}`} role="img" aria-label={hangs ? hangSaid(trial) : `${said} ${inWeather(material, how)}.`} /></>}
      <div ref={heading} className="hx-mol__pairhead" style={{ left: inset, right: insetRight }}>
        <p style={{ paddingRight: Math.max(0, 370 - insetRight) }}>{pulling ? `One chain of ${trial.chain?.name.toLowerCase()}, pulled apart` : stretching ? `${material.name}, stretched` : hangs ? `${material.name}, with weights on it` : `${material.name}, outside`}</p>
        <strong className="hx-mol__clock" aria-live="off">{pulling ? shown === null ? '' : `${Math.max(0, shown.force).toFixed(1)} nN` : stretching ? trial.reading.snapped ? 'Snapped' : `${num(trial.reading.stretch)}% longer` : hangs ? on.gone ? 'Gone' : on.snapped ? 'Snapped' : on.kilos <= 0 ? 'No weight yet' : onIt(trial) : how.months < 0.05 ? 'New' : months(how.months)}</strong>
        <div className="hx-mol__play">
          <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={!pulling && !stretching && !hangs} onClick={() => trial.look('outside')}>Outside</button>
          <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={stretching} title="Held between two grips and pulled until it snaps" onClick={() => { trial.pause(); trial.look('stretch'); trial.stretch(); }}>Stretch it</button>
          <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={hangs} title="See how much weight it holds before it snaps" onClick={() => { trial.pause(); trial.look('hang'); }}>Hang weights</button>
          {trial.chain === null ? null : <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={pulling} onClick={() => { trial.pause(); trial.look('pull'); }}>Pull its chain apart</button>}
        </div>
        <div className="hx-mol__play">
          {pulling ? (
            <>
              {pull?.phase === 'building' || pull?.phase === 'pulling' ? <span role="status">{pull.phase === 'building' ? 'Building the chain' : `Pulling, ${['first', 'second', 'third'][pull.run] ?? 'next'} time`}</span> : null}
              {pull !== null && pull.phase === 'done' && pull.frames.length > 1 ? <><button type="button" className="hx-btn hx-btn--quiet" onClick={() => (pull.replaying ? pull.seek(pull.cursor ?? 0) : pull.replay())}>{pull.replaying ? 'Hold' : 'Play back'}</button><span className="hx-mol__track"><input type="range" min={0} max={pull.frames.length - 1} step={1} value={pull.cursor ?? pull.frames.length - 1} aria-label="Through the pull" aria-valuetext={`${(shown?.force ?? 0).toFixed(1)} nanonewtons`} onChange={(event) => pull.seek(Number(event.target.value))} /></span></> : null}
              {pull === null || pull.phase === 'done' || pull.phase === 'failed' ? <button type="button" className="hx-btn hx-btn--quiet" onClick={onPull}>{pull === null ? 'Pull it' : 'Pull it again'}</button> : null}
            </>
          ) : hangs ? <Weights trial={trial} /> : stretching ? (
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
        {hangs ? <div className="hx-mol__play"><Thickness trial={trial} /></div> : null}
        <p className="hx-mol__now" style={{ whiteSpace: 'normal', fontSize: 14, ...(hangs && insetRight + inset + 640 > window.innerWidth ? { minHeight: '2.7em' } : {}) }}>{hangs ? hangSaid(trial) : pulling ? pull?.phase === 'failed' ? pull.why : shown?.gone != null ? 'It has snapped.' : pull?.phase === 'pulling' ? 'Each bond stretches, and the weakest place goes first.' : '' : stretching ? trial.reading.snapped ? `It snapped at about ${num(trial.reading.stretch)}% longer, by the middle of its range. One piece would go sooner and another later.` : `It pulls back with ${num(trial.reading.stress)} MPa, which for this thickness is the weight of ${weigh(trial.reading.kilos)}.` : said}</p>
      </div>
    </>
  );
}

const UNITS = { mg: 1e-6, g: 1e-3, kg: 1, lb: 0.4536 } as const;
/** What can be put on it: a little, some or a lot for a thing as strong as this, or so much as they say. */
function Weights({ trial }: { trial: Trial }) {
  const { most, gone, kilos } = trial.hanging;
  const [words, setWords] = useState('');
  const [picked, setPicked] = useState<keyof typeof UNITS | null>(null);
  const unit = picked ?? (most >= 1 ? 'kg' : most >= 0.001 ? 'g' : 'mg');
  const given = words.trim() === '' ? Number.NaN : Number(words);
  return (
    <form className="hx-mol__weights" aria-label="Weights to hang on it" onSubmit={(event) => { event.preventDefault(); if (Number.isFinite(given)) trial.hang(given * UNITS[unit]); }}>
      {stepsFor(most).map((one) => <button key={one} type="button" className="hx-btn" disabled={gone} onClick={() => trial.add(one)}>+ {heavy(one)}</button>)}
      <input className="hx-input" value={words} inputMode="decimal" placeholder="Any weight" aria-label="Weight to hang on it" autoComplete="off" onChange={(event) => { setWords(event.target.value.replace(',', '.').replace(/[^\d.]/g, '')); setPicked(unit); }} />
      <select className="hx-input" value={unit} aria-label="Measured in" onChange={(event) => setPicked(event.target.value as keyof typeof UNITS)}>{Object.keys(UNITS).map((one) => <option key={one}>{one}</option>)}</select>
      <button type="submit" className="hx-btn" disabled={gone || !Number.isFinite(given)}>Hang it</button>
      <button type="button" className="hx-btn" disabled={gone} onClick={() => (trial.filling ? trial.hold() : trial.fill())}>{trial.filling ? 'Hold' : 'Add until it snaps'}</button>
      <button type="button" className="hx-btn hx-btn--quiet" disabled={kilos <= 0} onClick={() => trial.hang(0)}>Take it off</button>
    </form>
  );
}
function Thickness({ trial }: { trial: Trial }) {
  const [least, most] = [BOUNDS.thick[0], 20];
  const { thick } = trial.how;
  return <label className="hx-mol__thick"><span>How thick</span><input type="range" min={0} max={1} step={0.002} value={Math.min(1, (thick - least) / (most - least)) ** (1 / 3)} aria-label="How thick it is" aria-valuetext={`${nice(thick)} mm`} onChange={(event) => trial.change({ thick: nice(least + (most - least) * Number(event.target.value) ** 3) })} /><b>{nice(thick)} mm</b></label>;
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

/** What it takes, and what would let it take what is on it. */
/** Where it is. Going there sets the weather as it usually is there, and then that can be changed. */
function Where({ trial }: { trial: Trial }) {
  const at = placeOf(trial.how);
  return (
    <>
      <h3 className="hx-mol__head">Where</h3>
      <div className="hx-mol__groups" role="group" aria-label="Where it is tested">{PLACE_IDS.map((id) => <button key={id} type="button" className="hx-btn hx-btn--quiet" aria-pressed={at.id === id} onClick={() => trial.move(id)}>{PLACES[id].name}</button>)}</div>
      <p className="hx-mol__note">{at.says}{at.id === 'earth' ? '' : ` ${at.gravity} metres a second every second, where the Earth\u2019s is 9.81.`}</p>
    </>
  );
}
function HangPanel({ trial }: { trial: Trial }) {
  const { material: it, how, hanging: on } = trial;
  const wider = on.kilos > on.safe ? thickFor(it, how, on.kilos) : null;
  const many = on.kilos > on.safe && on.safe > 0 ? Math.ceil(on.kilos / on.safe) : 1;
  return (
    <>
      <p className="hx-mol__verdict" data-verdict={on.snapped || on.gone ? 'refused' : on.kilos >= on.weak ? 'none' : 'established'}>{hangSaid(trial)}</p>
      <h3 className="hx-mol__head">How much it holds</h3>
      <table className="hx-mol__pairtable"><tbody>
        <tr><th scope="row">A weak piece</th><td>{weigh(on.weak)}</td></tr>
        <tr><th scope="row">A usual piece</th><td>{weigh(on.most)}</td></tr>
        <tr><th scope="row">The best of it</th><td>{weigh(on.best)}</td></tr>
        <tr><th scope="row">Trust it with</th><td>{weigh(on.safe)}</td></tr>
      </tbody></table>
      {on.gone || on.kilos <= on.safe ? null : (
        <>
          <h3 className="hx-mol__head">To trust it with {onIt(trial)}</h3>
          <ul className="hx-mol__tips">
            {wider === null ? null : <li><b>Make it {num(wider)} mm thick</b><span>Twice as thick holds four times as much. Then even a weak piece takes five times what is on it.</span><button type="button" className="hx-btn hx-btn--quiet" onClick={() => trial.change({ thick: wider })}>Try it</button></li>}
            {many > 1_000 ? null : <li><b>Or use {many} of them side by side</b><span>Twisted or laid together, so that they share the weight.</span></li>}
          </ul>
        </>
      )}
      <Where trial={trial} />
      {placeOf(how).wet !== null ? null : <div className="hx-mol__groups" role="group" aria-label="Wet or dry">
        <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={!how.wet} onClick={() => trial.change({ wet: false })}>Dry</button>
        <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={how.wet} onClick={() => trial.change({ wet: true })}>Soaked</button>
      </div>}
      <p className="hx-mol__evidence"><b>How sure: {it.read === undefined ? 'fair.' : 'rough.'}</b> {HANG_SURE}</p>
      <From source={{ origin: 'theory', name: 'strength ranges, and how thick it is' }} />
    </>
  );
}

const nice = (n: number) => (n >= 10 ? Math.round(n) : n >= 1 ? Math.round(n * 10) / 10 : Number(n.toPrecision(2)));
/** What is being done to it, and not only that it is outside. */
export function OutsideTitle({ trial }: { trial: Trial }) {
  useTrial(trial);
  return <h2>{trial.material.name}{trial.view === 'hang' ? ', with weights on it' : trial.view === 'stretch' ? ', stretched' : ', outside'}</h2>;
}
export function OutsidePanel({ trial, depth, onPull }: { trial: Trial; depth: number; onPull: () => void }) {
  useTrial(trial);
  const { material: it, how, out, pull } = trial;
  const change = (given: Partial<Weather>) => trial.change(given);
  const slide = (label: string, key: 'thick' | 'long' | 'wind' | 'celsius' | 'load', unit: string, curve = 1, most: number = BOUNDS[key][1]) => {
    const least: number = BOUNDS[key][0];
    const value = how[key];
    const shown = key === 'load' ? heavy(value) : `${nice(value)} ${unit}`;
    return <label className="hx-mol__set"><span>{label}</span><input type="range" min={0} max={1} step={0.002} value={Math.min(1, Math.max(0, (value - least) / (most - least))) ** (1 / curve)} aria-valuetext={shown} onChange={(event) => change({ [key]: nice(least + (most - least) * Number(event.target.value) ** curve) })} /><b>{shown}</b></label>;
  };
  if (trial.view === 'hang') return <HangPanel trial={trial} />;
  const pulled = pulledOf(trial);
  const tips = tipsFor(it, how, out);
  const bad = /snaps$/.test(out.verdict) || out.verdict === 'falls apart' || out.left.heat < 0.02;
  return (
    <>
      <p className="hx-mol__verdict" data-verdict={bad ? 'refused' : out.verdict === 'might snap' ? 'none' : 'established'}>{verdictOf(it, how, out)}</p>
      <Where trial={trial} />
      <h3 className="hx-mol__head">The line and its weather</h3>
      {slide('How thick', 'thick', 'mm', 3, 20)}
      {slide('How long', 'long', 'm', 2, 100)}
      {placeOf(how).id === 'moon' ? null : slide(placeOf(how).flows, 'wind', 'km/h', placeOf(how).id === 'sea' ? 2 : 1, placeOf(how).id === 'sea' ? 40 : placeOf(how).id === 'jupiter' ? 400 : 300)}
      {slide('Weight on it', 'load', 'kg', 2, Math.min(BOUNDS.load[1], Math.max(how.load, out.holds * 1.5, 1e-4)))}
      {slide('How warm', 'celsius', '\u00b0C')}
      {placeOf(how).id !== 'earth' ? null : <div className="hx-mol__groups" role="group" aria-label="Rain">
        <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={!how.wet} onClick={() => change({ wet: false })}>Dry</button>
        <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={how.wet} onClick={() => change({ wet: true })}>Soaked</button>
        <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={how.wind === 100} onClick={() => change({ wind: 100 })}>Storm</button>
        <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={how.wind === 160} onClick={() => change({ wind: 160 })}>Hurricane</button>
      </div>}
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
