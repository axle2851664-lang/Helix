import type { Ways } from '../../molecular/md/ways.js';
import { WaysFields } from './WaysFields.js';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { Lab } from '../../molecular/Lab.js';
import { capital, MEETS, takesSay, type Form, type Meets, type Wants } from '../../molecular/mix/blend.js';
import { HOW_SURE, MOST_INGREDIENTS, usual, verdictOf, type Asked, type Mix } from '../../molecular/mix/Mix.js';
import { lasting } from '../../molecular/real/conditions.js';
import { num, press } from '../../molecular/outdoors/say.js';
import type { SettingsManager } from '../../settings/SettingsManager.js';
import { noise } from './outside.js';
import { StudioCanvas, useStudio, type Under } from './studio/StudioCanvas.js';
import { From } from './panels.js';

const useMix = (mix: Mix) => useSyncExternalStore(mix.subscribe, () => mix.version);
const ALL = Object.keys(MEETS) as Meets[];
const FORMS: ReadonlyArray<readonly [Form, string]> = [['liquid', 'Liquid'], ['solid', 'Solid'], ['gas', 'Gas']];
const MUCH = 1e9;
const STRONG: ReadonlyArray<readonly [string, number | null]> = [['Does not matter', null], ['As jelly, 0.05 MPa', 0.05], ['As raw rubber, 1 MPa', 1], ['As a rubber band, 15 MPa', 15], ['As hard plastic, 40 MPa', 40], ['As nylon thread, 500 MPa', 500], ['As spider silk, 900 MPa', 900]];
const STRETCHY: ReadonlyArray<readonly [string, readonly [number, number] | null]> = [['Does not matter', null], ['Hardly, under 5%', [0, 5]], ['A little, over 10%', [10, MUCH]], ['As spider silk, over 25%', [25, MUCH]], ['Stretchy, over 100%', [100, MUCH]], ['As a rubber band, 400%', [400, MUCH]]];
interface Row { readonly id: number; readonly name: string; readonly amount: string }

/** Asked before anything is mixed or simulated: what goes in, what it is to be, and what is to change it. */
export function MixForm({ lab, asked, settings }: { lab: Lab; asked: Asked; settings: SettingsManager }) {
  const next = useRef(0);
  const row = (name = '', amount = ''): Row => ({ id: (next.current += 1), name, amount });
  const [rows, setRows] = useState<readonly Row[]>(() => { const all = asked.ingredients.map((one) => row(one.name, one.amount === usual(one.name) ? '' : String(Math.round(one.amount * 10) / 10))); while (all.length < 2) all.push(row()); return all; });
  const [wants, setWants] = useState<Wants>(asked.wants);
  const [ways, setWays] = useState<Ways>(asked.how ?? {});
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState<string | null>(null);
  const box = useRef<HTMLFormElement>(null);
  useEffect(() => { const empty = [...(box.current?.querySelectorAll<HTMLInputElement>('input[data-name]') ?? [])].find((one) => one.value === ''); empty?.focus(); }, []);
  const edit = (id: number, given: Partial<Row>) => setRows(rows.map((one) => (one.id === id ? { ...one, ...given } : one)));
  const want = (given: Partial<Wants>) => setWants({ ...wants, ...given });
  const filled = rows.filter((one) => one.name.trim() !== '');
  const begin = () => {
    if (busy) return;
    setBusy(true);
    setTrouble(null);
    void lab.start({ ingredients: filled.map((one) => ({ name: one.name.trim(), amount: one.amount.trim() === '' ? usual(one.name) : Number(one.amount) })), wants, how: ways }).then(setTrouble, () => setTrouble('That did not work. Try it again.')).finally(() => setBusy(false));
  };
  const picked = <T,>(all: ReadonlyArray<readonly [string, T]>, now: T) => { const i = all.findIndex(([, one]) => JSON.stringify(one) === JSON.stringify(now)); return i === -1 ? 'own' : String(i); };
  return (
    <form ref={box} className="hx-mol__panel hx-mol__mixform" aria-label="What to mix, and what it should be" onSubmit={(event) => { event.preventDefault(); begin(); }}>
      <h2>Before it starts</h2>
      <fieldset>
        <legend>What goes in, in grams</legend>
        {rows.map((one, i) => (
          <div key={one.id} className="hx-mol__mixrow">
            <input data-name className="hx-input" value={one.name} maxLength={60} placeholder={['Rubber cement', 'Acetone', 'Heptane'][i] ?? 'Another ingredient'} aria-label={`Ingredient ${i + 1}`} autoComplete="off" onChange={(event) => edit(one.id, { name: event.target.value })} />
            <input className="hx-input" value={one.amount} inputMode="decimal" placeholder={one.name.trim() === '' ? 'g' : String(usual(one.name))} title="Left empty, the faint number is used" aria-label={`Grams of ingredient ${i + 1}`} autoComplete="off" onChange={(event) => edit(one.id, { amount: event.target.value.replace(',', '.').replace(/[^\d.]/g, '') })} />
            <button type="button" className="hx-btn hx-btn--quiet" aria-label={`Take out ingredient ${i + 1}`} disabled={rows.length < 2} onClick={() => setRows(rows.filter((each) => each.id !== one.id))}>{'\u00d7'}</button>
          </div>
        ))}
        {rows.length >= MOST_INGREDIENTS ? <p className="hx-mol__note">That is as many as I can follow.</p> : <button type="button" className="hx-btn hx-btn--quiet" onClick={() => setRows([...rows, row()])}>+ Add an ingredient</button>}
      </fieldset>
      <fieldset>
        <legend>It should start as</legend>
        <div className="hx-mol__groups">{FORMS.map(([id, label]) => <button key={id} type="button" className="hx-btn hx-btn--quiet" aria-pressed={wants.start === id} onClick={() => want({ start: wants.start === id ? null : id })}>{label}</button>)}<button type="button" className="hx-btn hx-btn--quiet" aria-pressed={wants.start === null} onClick={() => want({ start: null })}>Any</button></div>
      </fieldset>
      <fieldset>
        <legend>And change when it meets</legend>
        <div className="hx-mol__groups">{ALL.map((id) => <button key={id} type="button" className="hx-btn hx-btn--quiet" aria-pressed={wants.when === id} onClick={() => want({ when: id, becomes: wants.becomes ?? (wants.start === 'solid' ? 'liquid' : 'solid') })}>{MEETS[id][0]}</button>)}<button type="button" className="hx-btn hx-btn--quiet" aria-pressed={wants.when === null} onClick={() => want({ when: null, becomes: null })}>Nothing</button></div>
        {wants.when === null ? null : <div className="hx-mol__groups" role="group" aria-label="What it turns into"><span>into a</span>{FORMS.map(([id, label]) => <button key={id} type="button" className="hx-btn hx-btn--quiet" aria-pressed={wants.becomes === id} onClick={() => want({ becomes: id })}>{label}</button>)}</div>}
      </fieldset>
      <label><span>How strong</span><select className="hx-input" value={picked(STRONG, wants.strength)} onChange={(event) => want({ strength: STRONG[Number(event.target.value)]?.[1] ?? null })}>{picked(STRONG, wants.strength) === 'own' ? <option value="own">{num(wants.strength ?? 0)} MPa or more</option> : null}{STRONG.map(([label], i) => <option key={label} value={i}>{label}</option>)}</select></label>
      <label><span>How stretchy</span><select className="hx-input" value={picked(STRETCHY, wants.stretch)} onChange={(event) => want({ stretch: STRETCHY[Number(event.target.value)]?.[1] ?? null })}>{picked(STRETCHY, wants.stretch) === 'own' ? <option value="own">{num(wants.stretch?.[0] ?? 0)}% or more</option> : null}{STRETCHY.map(([label], i) => <option key={label} value={i}>{label}</option>)}</select></label>
      <label><span>Thick, in mm</span><input className="hx-input" type="number" min={0.01} max={20} step="any" value={wants.thick} onChange={(event) => want({ thick: Number(event.target.value) })} /></label>
      <label className="hx-mol__mixcheck"><input type="checkbox" checked={wants.drawn} onChange={(event) => want({ drawn: event.target.checked })} /><span>Stretched out while it sets, as spun threads are</span></label>
      <fieldset><legend>How it is run</legend><WaysFields ways={ways} onChange={setWays} /></fieldset>
      {trouble === null ? null : <p className="hx-mol__status hx-mol__status--bad" role="alert">{trouble}</p>}
      <div className="hx-mol__mixgo">
        <button type="submit" className="hx-btn hx-mol__start" disabled={busy || filled.length === 0}>{busy ? 'Finding out\u2026' : 'Start'}</button>
        <button type="button" className="hx-btn hx-btn--quiet" onClick={() => lab.ask(null)}>Cancel</button>
      </div>
      <label className="hx-mol__mixcheck"><input type="checkbox" defaultChecked={settings.get('formFirst')} onChange={(event) => void settings.set('formFirst', event.target.checked)} /><span>Ask me this before every simulation</span></label>
    </form>
  );
}

const SPHERE = 150;
const TOP = 246;
const middleOf = ([a, b]: readonly [number, number]) => Math.sqrt(a * b);
export function MixStage({ mix, inset, insetRight: asked, still }: { mix: Mix; inset: number; insetRight: number; still: boolean }) {
  useMix(mix);
  const insetRight = Math.max(asked, SPHERE);
  const studio = useStudio();
  const under = useRef<Under | null>(null);
  const [deep, setDeep] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const latest = useRef({ mix, inset, insetRight, still });
  latest.current = { mix, inset, insetRight, still };
  useEffect(() => {
    const it = canvas.current;
    const on = it?.getContext('2d');
    if (!it || !on) return;
    let [request, wall, before, seen, size] = [0, 0, performance.now(), '', ''];
    const paint = (now: number) => {
      request = requestAnimationFrame(paint);
      const { mix: mine, inset: from, insetRight: to, still: calm } = latest.current;
      const key = `${it.clientWidth}x${it.clientHeight} ${from} ${to}`;
      wall += Math.min(60, now - before) / 1_000;
      before = now;
      const at = `${mine.name} ${mine.version}`;
      if (calm && seen === `${at} ${under.current !== null}` && size === key) return;
      seen = `${at} ${under.current !== null}`;
      const sharp = Math.min(2, window.devicePixelRatio || 1);
      if (size !== key) { size = key; it.width = Math.round(it.clientWidth * sharp); it.height = Math.round(it.clientHeight * sharp); }
      on.setTransform(sharp, 0, 0, sharp, 0, 0);
      on.clearRect(0, 0, it.clientWidth, it.clientHeight);
      drawMix(on, roomOf(it.clientWidth, it.clientHeight, from, to), mine, wall, calm, under.current !== null);
    };
    request = requestAnimationFrame(paint);
    return () => cancelAnimationFrame(request);
  }, []);
  const { blend, meets, part, playing } = mix;
  const change = blend.changes[meets];
  return (
    <>
      {studio ? <StudioCanvas of={(motion) => (latest.current.mix.blend.start.form === 'gas' ? null : motion.mix(latest.current.mix))} moving={() => true} version={() => `${latest.current.mix.name} ${latest.current.mix.version}`} room={(w, h) => roomOf(w, h, latest.current.inset, latest.current.insetRight)} still={still} under={under} onOff={setDeep} /> : null}
      <canvas ref={canvas} className={`hx-galaxy__canvas${deep ? ' hx-galaxy__canvas--over' : ''}`} role="img" aria-label={`${verdictOf(mix)} ${MEETS[meets][0]}: ${change.why}`} />
      <div className="hx-mol__pairhead" style={{ left: inset, right: insetRight }}>
        <p title={mix.name} style={{ paddingRight: Math.max(0, 370 - insetRight) }}>{mix.name}</p>
        <div className="hx-mol__play hx-mol__mixmeets" role="group" aria-label="What it meets">{ALL.map((one) => <button key={one} type="button" className="hx-btn hx-btn--quiet" aria-pressed={meets === one} onClick={() => mix.expose(one)}>{MEETS[one][0]}</button>)}</div>
        {change.takes === null ? null : (
          <div className="hx-mol__play">
            <button type="button" className="hx-btn hx-btn--quiet" onClick={() => (playing ? mix.pause() : mix.play())}>{playing ? 'Pause' : part >= 1 ? 'Again' : 'Play'}</button>
            <span className="hx-mol__track"><input type="range" min={0} max={1} step={0.002} value={part} aria-label="Through the change" aria-valuetext={lasting(middleOf(change.takes) * part)} onChange={(event) => mix.seek(Number(event.target.value))} /></span>
            <span>{part <= 0 ? 'just mixed' : `about ${lasting(middleOf(change.takes) * part)}`}</span>
          </div>
        )}
        <p className="hx-mol__now" style={{ whiteSpace: 'normal', fontSize: 14 }}>{change.danger ?? change.why}</p>
      </div>
    </>
  );
}
/** A thread of it let out of a nozzle, or a block of it where it is no liquid, and what becomes of that. */
const roomOf = (width: number, height: number, from: number, to: number) => [from + 16, TOP, Math.max(200, width - from - to - 32), Math.max(150, height - TOP - 90)] as const;
function drawMix(on: CanvasRenderingContext2D, [left, top, wide, high]: readonly [number, number, number, number], mix: Mix, time: number, still: boolean, /** The thing itself is drawn in 3D, under this. */ bare = false): void {
  const { blend, meets, part } = mix;
  const change = blend.changes[meets];
  const clock = still ? 0 : time;
  const middle = left + wide / 2;
  const floor = top + high;
  const done = change.takes === null ? 0 : part;
  const firm = (form: Form) => (form === 'solid' ? 1 : 0);
  const solid = firm(blend.start.form) + (firm(change.form) - firm(blend.start.form)) * done;
  // It comes out dry, but as crumbs: there is nothing that holds them to each other.
  const crumbs = blend.dry === null && change.form === 'solid';
  const fades = change.form === 'gas' && blend.start.form !== 'gas' ? 1 - done : 1;
  const wash = { air: '170,190,220', water: '70,130,220', heat: '255,110,50', cold: '170,215,255', light: '255,214,130' }[meets];
  const glow = on.createRadialGradient(middle, top + high * 0.5, 10, middle, top + high * 0.5, Math.min(wide, high) * 0.62);
  glow.addColorStop(0, `rgba(${wash},${meets === 'air' ? 0.05 : 0.2})`); glow.addColorStop(1, 'rgba(0,0,0,0)');
  if (!bare) { on.fillStyle = glow; on.fillRect(left, top - 20, wide, high + 40); }
  for (let i = 0; i < 34; i += 1) {
    const go = (noise(i, 1) + clock * (0.08 + 0.1 * noise(i, 2))) % 1;
    const x = left + noise(i, 3) * wide;
    const y = meets === 'heat' ? floor - go * high : top + go * high;
    on.fillStyle = `rgba(${wash},${0.32 * Math.sin(go * Math.PI)})`;
    on.beginPath(); on.arc(meets === 'air' ? left + go * wide : x, meets === 'air' ? top + noise(i, 4) * high : y, meets === 'cold' ? 2.4 : 1.6, 0, Math.PI * 2); on.fill();
  }
  if (bare) return;
  const mixed = (a: readonly number[], b: readonly number[], t: number) => a.map((one, i) => Math.round(one + ((b[i] as number) - one) * t)).join(',');
  const colour = mixed([150, 196, 246], [240, 228, 206], solid);
  if (blend.start.form === 'gas') { for (let i = 0; i < 60; i += 1) { const [x, y] = [middle + (noise(i, 5) - 0.5) * wide * 0.5 + Math.sin(clock + i) * 12, top + high * (0.2 + 0.6 * noise(i, 6)) + Math.cos(clock * 0.8 + i) * 12]; on.fillStyle = `rgba(210,222,246,${0.07 + 0.08 * noise(i, 7)})`; on.beginPath(); on.arc(x, y, 16 + noise(i, 8) * 22, 0, Math.PI * 2); on.fill(); } return; }
  if (blend.start.form === 'solid') {
    const slump = change.form === 'liquid' ? done : 0;
    const [w, h] = [high * (0.34 + slump * 0.5), high * 0.34 * (1 - slump * 0.82)];
    const face = on.createLinearGradient(middle - w, 0, middle + w, 0); face.addColorStop(0, `rgb(${mixed([240, 228, 206], [120, 104, 90], 0.5)})`); face.addColorStop(0.4, `rgba(${colour},${fades})`); face.addColorStop(1, `rgb(${mixed([240, 228, 206], [90, 78, 70], 0.7)})`);
    on.fillStyle = face; on.beginPath(); on.roundRect(middle - w / 2, floor - h - 6, w, h, 8 + slump * 30); on.fill();
    return;
  }
  const nozzle = top + high * 0.06;
  const metal = on.createLinearGradient(middle - 16, 0, middle + 16, 0); metal.addColorStop(0, '#3b4048'); metal.addColorStop(0.4, '#b3bac5'); metal.addColorStop(1, '#2e3238');
  on.fillStyle = metal; on.beginPath(); on.moveTo(middle - 30, nozzle - 20); on.lineTo(middle + 30, nozzle - 20); on.lineTo(middle + 9, nozzle + 14); on.lineTo(middle - 9, nozzle + 14); on.fill();
  const down = floor - nozzle - 30;
  const width = Math.max(4, 9 + blend.start.thick * 7);
  on.lineCap = 'round'; on.lineJoin = 'round';
  // Thin, it breaks into drops. Thick, or once it has set, it is a thread.
  const drops = solid < 0.25 && blend.start.thick < 0.2;
  if (crumbs && done > 0.5) for (let i = 0; i < 26; i += 1) { on.fillStyle = `rgba(${colour},${fades})`; on.beginPath(); on.arc(middle + (noise(i, 12) - 0.5) * 16, nozzle + 20 + ((i / 26 + clock * 0.3) % 1) * down, 2 + noise(i, 13) * 4, 0, Math.PI * 2); on.fill(); }
  else if (drops) for (let i = 0; i < 9; i += 1) { const go = (i / 9 + clock * 0.55) % 1; on.fillStyle = `rgba(${colour},${0.9 * fades})`; on.beginPath(); on.ellipse(middle, nozzle + 20 + go ** 1.6 * down, width * 0.42, width * (0.5 + go * 0.4), 0, 0, Math.PI * 2); on.fill(); }
  else {
    const line = (shift: number, thick: number, ink: string) => { on.strokeStyle = ink; on.lineWidth = thick; on.beginPath(); for (let i = 0; i <= 60; i += 1) { const t = i / 60; const x = middle + shift + Math.sin(t * 7 + clock * (1 - solid) * 2.4) * (10 * t) * (0.5 + 0.5 * solid) + Math.sin(t * 19 - clock * 3) * 2.2 * (1 - solid); const y = nozzle + 14 + t * down; if (i === 0) on.moveTo(x, y); else on.lineTo(x, y); } on.stroke(); };
    line(0, width, `rgba(${colour},${fades})`);
    line(-width * 0.22, width * 0.22, `rgba(255,255,255,${(0.65 - solid * 0.45) * fades})`);
  }
  // Under it lies what has come down: a puddle, or the thread in coils.
  on.fillStyle = `rgba(${colour},${0.75 * (1 - solid) * fades})`; on.beginPath(); on.ellipse(middle, floor - 8, high * 0.24, high * 0.032, 0, 0, Math.PI * 2); on.fill();
  if (solid > 0.1 && crumbs) for (let i = 0; i < 150; i += 1) { const r = Math.sqrt(noise(i, 14)) * high * 0.2; const a = noise(i, 15) * Math.PI * 2; on.fillStyle = `rgba(${colour},${solid * fades})`; on.beginPath(); on.arc(middle + Math.cos(a) * r, floor - 9 + Math.sin(a) * r * 0.14 - (1 - r / (high * 0.2)) * 12, 1.5 + noise(i, 16) * 3, 0, Math.PI * 2); on.fill(); }
  else if (solid > 0.1) { on.strokeStyle = `rgba(${colour},${solid * fades})`; on.lineWidth = width * 0.8; on.beginPath(); for (let i = 0; i <= 120; i += 1) { const t = i / 120; const r = high * (0.05 + 0.16 * t); const [x, y] = [middle + Math.cos(t * 26) * r, floor - 9 - (1 - t) * 10 + Math.sin(t * 26) * r * 0.16]; if (i === 0) on.moveTo(x, y); else on.lineTo(x, y); } on.stroke(); }
  // What leaves it as it dries.
  if (done > 0 && done < 1 && (meets === 'air' || meets === 'heat' || meets === 'light') && blend.spill !== null) for (let i = 0; i < 26; i += 1) { const go = (noise(i, 9) + clock * 0.35) % 1; on.fillStyle = `rgba(216,226,244,${0.2 * (1 - go) * (1 - done * 0.7)})`; on.beginPath(); on.arc(middle + (noise(i, 10) < 0.5 ? -1 : 1) * (10 + go * wide * 0.13), nozzle + 20 + noise(i, 11) * down - go * 30, 3 + go * 8, 0, Math.PI * 2); on.fill(); }
}

const TICK = { yes: '\u2713', close: '~', no: '\u2717' } as const;
const SAID = { yes: 'Met', close: 'Close', no: 'Not met' } as const;
export function MixPanel({ mix, lab, depth }: { mix: Mix; lab: Lab; depth: number }) {
  useMix(mix);
  const [busy, setBusy] = useState(false);
  const { blend, checks } = mix;
  const all = checks.length > 0 && checks.every((one) => one.is === 'yes');
  const test = (view: 'hang' | 'stretch') => { setBusy(true); void lab.testMix(view).finally(() => setBusy(false)); };
  return (
    <>
      <p className="hx-mol__verdict" data-verdict={checks.length === 0 || all ? 'established' : checks.some((one) => one.is === 'no') ? 'refused' : 'none'}>{verdictOf(mix)}</p>
      <div className="hx-mol__groups">
        <button type="button" className="hx-btn" disabled={busy || blend.dry === null} title={blend.dry === null ? 'Nothing in it holds together, so nothing can be hung from it' : 'See how much weight it holds once it is solid'} onClick={() => test('hang')}>Hang weights on it</button>
        <button type="button" className="hx-btn" disabled={busy || blend.dry === null} title={blend.dry === null ? 'Nothing in it holds together, so there is nothing to pull on' : 'Pulled between two grips once it is solid'} onClick={() => test('stretch')}>Stretch it until it snaps</button>
        <button type="button" className="hx-btn hx-btn--quiet" onClick={() => lab.ask(mix.asked)}>Change the recipe</button>
      </div>
      {blend.warns.length === 0 ? null : <p className="hx-mol__warn">{blend.warns.join(' ')}</p>}
      {checks.length === 0 ? null : <ul className="hx-mol__checks">{checks.map((one) => <li key={one.what} data-is={one.is}><i aria-label={SAID[one.is]}>{TICK[one.is]}</i><div><b>{one.what}</b><span>You wanted: {one.wanted}</span><span>It is: {one.got}</span></div></li>)}</ul>}
      <h3 className="hx-mol__head">In the pot</h3>
      <p className="hx-mol__text">{blend.start.says}</p>
      <ul className="hx-mol__atoms">{blend.parts.map((one) => <li key={one.name}>{one.name} <b>{num(one.share * 100)}%</b></li>)}</ul>
      <h3 className="hx-mol__head">Once it is solid</h3>
      {blend.dry === null ? <p className="hx-mol__text">There is nothing in it that holds together, so there is nothing to pull on.</p> : (
        <table className="hx-mol__pairtable"><tbody>
          <tr><th scope="row">Tensile strength</th><td>{press(blend.dry.strength)}</td></tr>
          <tr><th scope="row">Stretches by</th><td>{num(blend.dry.stretch[0])} to {num(blend.dry.stretch[1])}%</td></tr>
          <tr><th scope="row">Goes soft at</th><td>{Math.round(blend.dry.melts)} {'\u00b0C'}</td></tr>
        </tbody></table>
      )}
      <h3 className="hx-mol__head">What changes it</h3>
      <ol className="hx-mol__events">{ALL.map((one) => { const change = blend.changes[one]; return <li key={one}><button type="button" onClick={() => mix.expose(one)}><b>{MEETS[one][0]}</b> {change.takes === null ? '' : `${capital(change.form)}. `}{change.why} {change.takes === null ? '' : takesSay(change)}{change.danger === undefined ? '' : ` ${change.danger}`}</button></li>; })}</ol>
      {mix.tips.length === 0 ? null : (
        <>
          <h3 className="hx-mol__head">What would get it nearer</h3>
          <ul className="hx-mol__tips">{mix.tips.map((one) => <li key={one.what}><b>{one.what}</b><span>{one.why}</span><button type="button" className="hx-btn hx-btn--quiet" onClick={() => void lab.start(one.asked)}>Try it</button></li>)}</ul>
        </>
      )}
      {mix.beyond === null ? null : <p className="hx-mol__text">{mix.beyond}</p>}
      {mix.atoms === null ? null : <p className="hx-mol__note" role="status">{mix.atoms === 'coming' ? 'Its atoms are being put together. They will be under Atoms.' : mix.atoms}</p>}
      <p className="hx-mol__evidence"><b>How sure: fair on what it does, rough on how strong.</b> {[...mix.took, HOW_SURE, ...blend.notes].join(' ')}</p>
      {depth < 2 ? null : <p className="hx-mol__note">What dissolves in what goes by Hildebrand's solubility numbers, powders in a plastic by Nielsen and by Nicolais and Narkis, and blends by the limits of two things side by side and end to end.</p>}
      <From source={{ origin: 'theory', name: 'handbook figures, and known rules for mixtures' }} />
    </>
  );
}
