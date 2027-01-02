import { StudioCanvas, useStudio, type Under } from './studio/StudioCanvas.js';
import { drawAir } from './outside.js';
import { useEffect, useRef, useSyncExternalStore, useState } from 'react';
import { lasting } from '../../molecular/real/conditions.js';
import { inAir, MOST, sureOfYard, UNIT, type Air, type Yard } from '../../molecular/outdoors/yard.js';
import { From } from './panels.js';
import { drawYard } from './yardArt.js';

const useYard = (yard: Yard) => useSyncExternalStore(yard.subscribe, () => yard.version);
/** Where the sphere is, at the right. */
const SPHERE = 150;
const TOP = 266;

export function YardStage({ yard, inset, insetRight: asked, still, onHang }: { yard: Yard; inset: number; insetRight: number; still: boolean; /** To what it dries to, with weights on it. Null where it never sets. */ onHang: (() => void) | null }) {
  useYard(yard);
  const insetRight = Math.max(asked, SPHERE);
  const studio = useStudio();
  const under = useRef<Under | null>(null);
  const [deep, setDeep] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const latest = useRef({ yard, inset, insetRight, still });
  latest.current = { yard, inset, insetRight, still };
  useEffect(() => {
    const it = canvas.current;
    const on = it?.getContext('2d');
    if (!it || !on) return;
    let [request, wall, before, seen, size] = [0, 0, performance.now(), '', ''];
    const paint = (now: number) => {
      request = requestAnimationFrame(paint);
      const { yard: mine, inset: from, insetRight: to, still: calm } = latest.current;
      const key = `${it.clientWidth}x${it.clientHeight} ${from} ${to}`;
      wall += Math.min(60, now - before) / 1_000;
      before = now;
      const at = `${mine.profile.name} ${mine.version}`;
      if (calm && seen === `${at} ${under.current !== null}` && size === key) return;
      seen = `${at} ${under.current !== null}`;
      const sharp = Math.min(2, window.devicePixelRatio || 1);
      if (size !== key) { size = key; it.width = Math.round(it.clientWidth * sharp); it.height = Math.round(it.clientHeight * sharp); }
      on.setTransform(sharp, 0, 0, sharp, 0, 0);
      on.clearRect(0, 0, it.clientWidth, it.clientHeight);
      const below = under.current;
      if (below !== null) { const room = [from + 16, TOP, Math.max(200, it.clientWidth - from - to - 32), Math.max(150, it.clientHeight - TOP - 96)] as const; on.save(); on.beginPath(); on.rect(...room); on.clip(); drawAir(on, room, mine.how, wall, calm); on.restore(); return; }
      drawYard(on, [from + 16, TOP, Math.max(200, it.clientWidth - from - to - 32), Math.max(150, it.clientHeight - TOP - 96)], mine, wall, calm);
    };
    request = requestAnimationFrame(paint);
    return () => cancelAnimationFrame(request);
  }, []);
  const { profile, how, report, at, playing } = yard;
  const timed = report.ends > 0;
  return (
    <>
      {studio && profile.kind !== 'thing' ? <StudioCanvas of={(motion) => motion.yard(latest.current.yard)} moving={() => latest.current.yard.playing || latest.current.yard.how.wind > 1 || latest.current.yard.how.wet} version={() => `${latest.current.yard.profile.name} ${latest.current.yard.version}`} room={(w, h) => { const { inset: a, insetRight: b } = latest.current; return [a + 16, TOP - 10, Math.max(200, w - a - b - 32), Math.max(150, h - TOP - 70)]; }} still={still} under={under} onOff={setDeep} /> : null}
      <canvas ref={canvas} className={`hx-galaxy__canvas${deep ? ' hx-galaxy__canvas--over' : ''}`} role="img" aria-label={`${report.verdict} ${inAir(profile, how)}.`} />
      <div className="hx-mol__pairhead" style={{ left: inset, right: insetRight }}>
        <p style={{ paddingRight: Math.max(0, 370 - insetRight) }}>{profile.name}, outside</p>
        {!timed || profile.kind === 'thing' || profile.kind === 'gas' ? null : <strong className="hx-mol__clock" aria-live="off">{at <= 0 ? 'Now' : lasting(at)}</strong>}
        <div className="hx-mol__play">
          {!timed ? report.does === 'stays' ? <span>Nothing happens to it in this weather. Try more wind, heat or rain.</span> : null : (
            <>
              <button type="button" className="hx-btn hx-btn--quiet" onClick={() => (playing ? yard.pause() : yard.play())}>{playing ? 'Pause' : yard.part >= 1 ? 'Again' : 'Play'}</button>
              <span className="hx-mol__track"><input type="range" min={0} max={1} step={0.002} value={yard.part} aria-label="Through the test" aria-valuetext={lasting(at)} onChange={(event) => yard.seek(Number(event.target.value))} /></span>
            </>
          )}
        </div>
        {profile.kind === 'thing' ? null : <div className="hx-mol__play"><button type="button" className="hx-btn hx-btn--quiet" disabled={onHang === null} onClick={onHang ?? undefined}>Hang weights</button><span>{onHang === null ? 'Only something solid can carry weights.' : 'On what it dries to.'}</span></div>}
        <p className="hx-mol__now" style={{ whiteSpace: 'normal', fontSize: 14 }}>{report.verdict}</p>
      </div>
    </>
  );
}

const nice = (n: number) => (n >= 10 || n <= -10 ? Math.round(n) : Math.round(n * 10) / 10);
export function YardPanel({ yard, depth }: { yard: Yard; depth: number }) {
  useYard(yard);
  const { profile: it, how, report } = yard;
  const change = (given: Partial<Air>) => { yard.change(given); yard.play(); };
  const slide = (label: string, key: 'wind' | 'celsius' | 'amount', [least, most]: readonly [number, number], unit: string, curve = 1) => (
    <label className="hx-mol__set"><span>{label}</span><input type="range" min={0} max={1} step={0.002} value={Math.min(1, Math.max(0, (how[key] - least) / (most - least))) ** (1 / curve)} aria-valuetext={`${nice(how[key])} ${unit}`} onChange={(event) => change({ [key]: nice(least + (most - least) * Number(event.target.value) ** curve) })} /><b>{nice(how[key]).toLocaleString('en')} {unit}</b></label>
  );
  return (
    <>
      <p className="hx-mol__verdict" data-verdict={report.tone === 'bad' ? 'refused' : report.tone === 'care' ? 'none' : 'established'}>{report.verdict}</p>
      {it.warns.length === 0 ? null : <p className="hx-mol__warn">{it.warns.join(' ')}</p>}
      {it.from !== 'guess' ? null : <p className="hx-mol__warn">This goes by a guess. Nobody I asked has measured figures for it.</p>}
      <h3 className="hx-mol__head">The weather</h3>
      {slide('Wind', 'wind', [0, 300], 'km/h')}
      {slide('How warm', 'celsius', [-50, 120], '\u00b0C')}
      {it.kind === 'thing' ? null : slide(it.kind === 'gas' ? 'Size of balloon' : 'How much', 'amount', [MOST[it.kind][0], it.kind === 'gas' ? 1_000 : 10_000], UNIT[it.kind], 3)}
      <div className="hx-mol__groups" role="group" aria-label="Sky">
        <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={how.sunny && !how.wet} onClick={() => change({ wet: false, sunny: true })}>Sun</button>
        <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={!how.sunny && !how.wet} onClick={() => change({ wet: false, sunny: false })}>Shade</button>
        <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={how.wet} onClick={() => change({ wet: true })}>Rain</button>
        <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={how.wind === 100} onClick={() => change({ wind: 100 })}>Storm</button>
        <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={how.wind === 160} onClick={() => change({ wind: 160 })}>Hurricane</button>
      </div>
      <h3 className="hx-mol__head">What it is like</h3>
      <table className="hx-mol__pairtable"><tbody>{report.figures.map(([what, value]) => <tr key={what}><th scope="row">{what}</th><td>{value}</td></tr>)}</tbody></table>
      {report.parts.map(([what, says]) => <div key={what}><h3 className="hx-mol__head">{what}</h3><p className="hx-mol__text">{says}</p></div>)}
      <p className="hx-mol__evidence"><b>How sure: {it.from === 'guess' ? 'a guess.' : 'fair.'}</b> {[sureOfYard(it), ...it.notes].join(' ')}</p>
      {depth < 2 ? null : <p className="hx-mol__note">The wind blows steadily, as a forecast gives it, and the ground is flat and dry. Gusts, walls and slopes are not in it.</p>}
      <From source={it.from === 'guess' ? { origin: 'theory', name: 'a guess by the AI model, and physics from there' } : it.from === 'PubChem' ? { origin: 'database', name: 'PubChem, and physics from there' } : { origin: 'theory', name: 'handbook figures, and physics from there' }} />
    </>
  );
}
