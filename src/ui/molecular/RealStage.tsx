import { StudioCanvas, useStudio, type Under } from './studio/StudioCanvas.js';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { clock, inWords, lasting, LIMITS, type Conditions, type Grain, type Mixing } from '../../molecular/real/conditions.js';
import { TRUST } from '../../molecular/real/estimate.js';
import { CURVE, type RealPlay } from '../../molecular/real/RealPlay.js';
import { drawGlass } from './glass.js';
import { From } from './panels.js';

const usePlay = (play: RealPlay) => useSyncExternalStore(play.subscribe, () => play.version);
/** Longer than this at its own speed, and nobody would sit through it. */
const WATCHABLE = 15 * 60;
/** Under the clock and what is said of it. */
const TOP = 268;

type Scale = 'atoms' | 'life' | 'world' | 'mix';
const SCALES: ReadonlyArray<readonly [Scale, string, string]> = [['mix', 'Your mix', 'What comes of it, beside what you asked for'], ['atoms', 'Atoms', 'Trillionths of a second, atom by atom'], ['life', 'In a glass', 'Real life: seconds, minutes and longer, in a glass'], ['world', 'Real world test', 'How strong it is, and what wind, air, sun, rain and heat do to it']];
export function ScaleSwitch({ scale, has, onScale }: { scale: Scale | null; has: readonly Scale[]; onScale: (scale: Scale) => void }) {
  return (
    <div className="hx-mol__levels" role="group" aria-label="Atoms or real life">
      {SCALES.filter(([id]) => has.includes(id)).map(([id, label, title]) => <button key={id} type="button" className="hx-btn hx-btn--quiet" aria-pressed={scale === id} title={title} onClick={() => onScale(id)}>{label}</button>)}
    </div>
  );
}

export function RealStage({ play, inset, insetRight, still }: { play: RealPlay; inset: number; insetRight: number; still: boolean }) {
  usePlay(play);
  const studio = useStudio();
  const under = useRef<Under | null>(null);
  const [deep, setDeep] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const latest = useRef({ play, inset, insetRight, still });
  latest.current = { play, inset, insetRight, still };
  const { it, at } = play;
  const drawn = it.stages.length > 0;
  useEffect(() => {
    if (!drawn || still) return;
    const soon = setTimeout(() => { if (play.at === 0 && !play.playing) play.play(); }, 700);
    return () => clearTimeout(soon);
  }, [play, still, drawn]);
  useEffect(() => {
    const it_ = canvas.current;
    const on = it_?.getContext('2d');
    if (!it_ || !on) return;
    let request = 0;
    let wall = 0;
    let before = performance.now();
    let seen = -1;
    let size = '';
    let flat = true;
    const paint = (now: number) => {
      request = requestAnimationFrame(paint);
      const { play: mine, inset: from, insetRight: to, still: calm } = latest.current;
      const key = `${it_.clientWidth}x${it_.clientHeight} ${from} ${to}`;
      const passed = Math.min(60, now - before) / 1_000;
      before = now;
      // Held, it stands still, as a photograph would.
      if (!mine.playing && seen === mine.version && size === key && flat === (under.current === null)) return;
      flat = under.current === null;
      if (mine.playing) wall += passed;
      seen = mine.version;
      const sharp = Math.min(2, window.devicePixelRatio || 1);
      if (size !== key) { size = key; it_.width = Math.round(it_.clientWidth * sharp); it_.height = Math.round(it_.clientHeight * sharp); }
      on.setTransform(sharp, 0, 0, sharp, 0, 0);
      on.clearRect(0, 0, it_.clientWidth, it_.clientHeight);
      if (under.current !== null) return;
      const high = Math.max(160, Math.min(it_.clientHeight - TOP - 130, (it_.clientWidth - from - to) * 0.8, 560));
      drawGlass(on, from + (it_.clientWidth - from - to) / 2, TOP, high, { look: mine.it.look(mine.at), kind: mine.it.kind, colour: mine.it.colour, grains: mine.it.grains, wall, stirred: { still: 0.12, stirred: 2.2, shaken: 5 }[mine.it.how.mixing], still: calm });
    };
    request = requestAnimationFrame(paint);
    return () => cancelAnimationFrame(request);
  }, [drawn]);
  const speed = play.live ? 1 : it.ends / 14;
  const times = speed >= 100 ? Math.round(speed / 10 ** Math.floor(Math.log10(speed))) * 10 ** Math.floor(Math.log10(speed)) : Math.round(speed);
  return (
    <>
      {drawn && studio ? <StudioCanvas of={(motion) => motion.glass(latest.current.play)} moving={() => latest.current.play.playing} version={() => `${latest.current.play.version}`} room={(w, h) => { const { inset: a, insetRight: b } = latest.current; return [a + 16, TOP - 10, Math.max(200, w - a - b - 32), Math.max(160, h - TOP - 70)]; }} still={still} under={under} onOff={setDeep} /> : null}
      {drawn ? <canvas ref={canvas} className={`hx-galaxy__canvas${deep ? ' hx-galaxy__canvas--over' : ''}`} role="img" aria-label={`${it.put} in ${it.into}, ${lasting(at)} in. ${it.stages.filter((one) => one.from <= at).at(-1)?.says ?? ''}`} /> : <p className="hx-mol__empty" style={{ left: inset + 30, right: insetRight + 30 }}>{it.takes === null && it.safety.length === 0 ? it.headline : it.safety.join(' ') || it.headline}</p>}
      <div className="hx-mol__equation">
        <p>{it.put} in {it.into}, in real life</p>
        {!drawn ? null : (
          <>
            <strong className="hx-mol__clock" aria-live="off">{clock(at, it.ends)}</strong>
            <div className="hx-mol__play">
              <button type="button" className="hx-btn hx-btn--quiet" onClick={() => (play.playing ? play.pause() : play.play())}>{play.playing ? 'Pause' : at >= it.ends ? 'Again' : 'Play'}</button>
              {it.ends > WATCHABLE ? null : <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={play.playing && play.live} title="One second for one second" onClick={() => (play.playing && play.live ? play.pause() : play.play(true))}>True speed</button>}
              <span className="hx-mol__track">
                <input type="range" min={0} max={1} step={0.002} value={play.place} aria-label="Through real time" aria-valuetext={lasting(at)} onChange={(event) => play.seekPlace(Number(event.target.value))} />
                {it.stages.map((one) => (one.from <= 0 ? null : <i key={one.from} style={{ left: `${Math.min(100, (one.from / it.ends) ** CURVE * 100)}%` }} title={`${lasting(one.from)}: ${one.says}`} />))}
              </span>
              <span>{speed > 1.5 && !play.live ? `sped up about ${times >= 1e6 ? `${times / 1e6} million` : times.toLocaleString('en')} times` : ''}</span>
            </div>
            <p className="hx-mol__now">{it.stages.filter((one) => one.from <= at + 1e-9).at(-1)?.says}</p>
          </>
        )}
      </div>
    </>
  );
}

const MIXINGS: ReadonlyArray<readonly [Mixing, string]> = [['still', 'Left still'], ['stirred', 'Stirred'], ['shaken', 'Shaken']];
const GRAINS: ReadonlyArray<readonly [Grain, string]> = [['fine', 'Powder'], ['grains', 'Grains'], ['lumps', 'Lumps']];
export function RealPanel({ play, depth, onAtoms }: { play: RealPlay; depth: number; onAtoms: () => void }) {
  usePlay(play);
  const { it } = play;
  const { how, takes } = it;
  const change = (given: Partial<Conditions>) => { play.change(given); play.seek(0); play.play(); };
  const { solid } = it;
  const slide = (label: string, value: number, [least, most]: readonly [number, number], unit: string, set: (value: number) => void, curve = 1) => (
    <label className="hx-mol__set"><span>{label}</span><input type="range" min={0} max={1} step={0.005} value={((value - least) / (most - least)) ** (1 / curve)} aria-valuetext={`${value} ${unit}`} onChange={(event) => { const n = least + (most - least) * Number(event.target.value) ** curve; set(n >= 10 ? Math.round(n) : Math.round(n * 10) / 10); }} /><b>{value >= 10 ? Math.round(value) : Math.round(value * 10) / 10} {unit}</b></label>
  );
  return (
    <>
      <p className="hx-mol__verdict" data-verdict={it.noTips !== null && (it.safety.length > 0 || it.stages.length === 0) ? 'refused' : it.kind === 'nothing' ? 'none' : 'established'}>{it.headline}</p>
      {it.safety.length === 0 ? null : <p className="hx-mol__warn">{it.safety.join(' ')}</p>}
      {it.facts.map((one) => <p key={one} className="hx-mol__text">{one}</p>)}
      {!it.usesConditions ? null : (
        <>
          <h3 className="hx-mol__head">How you do it</h3>
          {solid ? slide(`How much ${it.put}`, how.grams, LIMITS.grams, 'g', (grams) => change({ grams }), 3) : null}
          {slide(`How much ${it.into}`, how.ml, LIMITS.ml, 'ml', (ml) => change({ ml }), 3)}
          {slide('How warm', how.celsius, LIMITS.celsius, '\u00b0C', (celsius) => change({ celsius }))}
          <div className="hx-mol__groups" role="group" aria-label="Mixing">{MIXINGS.map(([id, label]) => <button key={id} type="button" className="hx-btn hx-btn--quiet" aria-pressed={how.mixing === id} onClick={() => change({ mixing: id })}>{label}</button>)}</div>
          {solid ? <div className="hx-mol__groups" role="group" aria-label="Grain">{GRAINS.map(([id, label]) => <button key={id} type="button" className="hx-btn hx-btn--quiet" aria-pressed={how.grain === id} onClick={() => change({ grain: id })}>{label}</button>)}</div> : null}
        </>
      )}
      {it.tips.length === 0 ? (it.noTips === null || it.safety.length === 0 ? null : <p className="hx-mol__note">{it.noTips}</p>) : (
        <>
          <h3 className="hx-mol__head">What you could do to improve it</h3>
          <ul className="hx-mol__tips">
            {it.tips.map((one) => (
              <li key={one.what}>
                <b>{one.what}</b>{one.then === null || takes === null ? null : <em>{lasting(takes.likely)} {'\u2192'} {lasting(one.then)}</em>}
                <span>{one.why}</span>
                {one.change === null ? null : <button type="button" className="hx-btn hx-btn--quiet" onClick={() => change(one.change as Partial<Conditions>)}>Try it</button>}
              </li>
            ))}
          </ul>
        </>
      )}
      {it.stages.length < 2 ? null : (
        <>
          <h3 className="hx-mol__head">What you would see</h3>
          <ol className="hx-mol__events">{it.stages.map((one) => <li key={one.from}><button type="button" onClick={() => play.seek(one.from)}><b>{one.from <= 0 ? 'At first' : one.from < 1 ? 'Within a second' : lasting(one.from)}</b> {one.says}</button></li>)}</ol>
        </>
      )}
      <p className="hx-mol__evidence"><b>How sure: {it.trust}{takes === null ? '.' : `, ${TRUST[it.trust]}.`}</b> {it.because}{it.usesConditions && takes !== null ? ' Time it yourself and tell Victor, such as \u201cit took 20 seconds\u201d, and he will go by that.' : ''}</p>
      {!play.tuned ? null : <div className="hx-mol__groups"><button type="button" className="hx-btn hx-btn--quiet" onClick={() => play.untime()}>Forget my timing</button></div>}
      {depth < 2 || it.stages.length === 0 ? null : <p className="hx-mol__note">This is not the atoms, sped up. They can only be followed for trillionths of a second. It is {it.source.origin === 'computed' ? 'worked out from how things sink, spread and wear away' : 'what is usual, from doing it'}{it.usesConditions ? `, for ${inWords(how, solid, it.into)}` : ''}.</p>}
      <From source={it.source} />
      {it.stages.length === 0 || !it.atoms ? null : <div className="hx-mol__groups"><button type="button" className="hx-btn hx-btn--quiet" onClick={onAtoms}>See the atoms do it</button></div>}
    </>
  );
}
