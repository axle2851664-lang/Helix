import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { num } from '../../molecular/outdoors/say.js';
import { struck } from '../../solid/measure.js';
import type { Lights } from '../../solid/relief.js';
import { posed } from '../../solid/solid.js';
import { STUFFS, UNITS, type Style } from '../../solid/SolidDesk.js';
import { messageFrom } from '../../ai/transport.js';
import { useVictor } from '../VictorProvider.js';
import { keepDrawing } from '../graphics/keepDrawing.js';
import { eyeOf, fitOf, LENS, onPicture, SolidView, type Look } from './SolidView.js';

const SIDE = 372;
const FIRST: Look = { turn: 0.55, tilt: 0.24, away: 3.9, pan: [0, 0] };
const long = (mm: number) => (mm >= 1_000 ? `${num(mm / 1_000)} m` : mm >= 100 ? `${num(mm / 10)} cm` : `${Number(mm.toPrecision(3))} mm`);
/** One, two or five, and noughts. */
const neat = (n: number) => { const ten = 10 ** Math.floor(Math.log10(n)); const lead = n / ten; return (lead >= 5 ? 5 : lead >= 2 ? 2 : 1) * ten; };

function Stage({ still }: { still: boolean }) {
  const { solidDesk: desk } = useVictor();
  const holder = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const calm = useRef(still);
  calm.current = still;
  useEffect(() => {
    const at = holder.current!;
    const over = at.querySelector<HTMLCanvasElement>('canvas[data-over]')!;
    const on = over.getContext('2d')!;
    let view: SolidView | null = null;
    let canvas: HTMLCanvasElement | null = null;
    let [request, dirty, before, size, loaded, turned, seconds] = [0, true, performance.now(), '', -1, desk.turn, 0];
    let look: Look = FIRST;
    let [rested, moved] = [false, 0];
    /** How fine it is drawn while it moves. A computer that cannot keep up draws fewer points, and all of them once it stands still. */
    let [fine, slow, quick] = [1, 0, 0];
    let fit: ReturnType<typeof fitOf> | null = null;
    const held = { on: false, pan: false, x: 0, y: 0, moved: 0 };
    const wake = () => { dirty = true; };
    const frameOf = (sharp: number) => { const [w, h] = [at.clientWidth, at.clientHeight]; const left = w > 900 ? SIDE : 0; return { wide: Math.round(w * sharp), high: Math.round(h * sharp), middle: (left + (w - left) / 2) * sharp, up: (h / 2 + 16) * sharp, half: (h / 2) * sharp }; };
    const stop = keepDrawing<SolidView>({
      canvas: () => { const it = document.createElement('canvas'); it.className = 'hx-galaxy__canvas'; it.dataset['solid'] = 'yes'; it.setAttribute('aria-hidden', 'true'); at.prepend(it); return it; },
      make: (it) => new SolidView(it, wake),
      gone: () => { view = null; },
      failed: (why) => setFailed(why),
      ready: (made, it) => { view = made; canvas = it; loaded = -1; size = ''; wake(); },
    });
    const cutOf = () => { const { cut, size: m } = desk; if (cut === null || fit === null || m === null) return null; const way = [0, 0, 0]; way[cut.axis] = 1; const from = m.low[cut.axis]! + (m.high[cut.axis]! - m.low[cut.axis]!) * cut.at; return [way[0]!, way[1]!, way[2]!, (from - fit.middle[cut.axis]!) * fit.by] as const; };
    const paint = (now: number) => {
      request = requestAnimationFrame(paint);
      const took = now - before;
      const passed = Math.min(0.06, took / 1_000);
      before = now;
      if (document.hidden || at.clientWidth === 0 || view === null || canvas === null) return;
      const { solid, size: m } = desk;
      if (desk.turn !== turned) { turned = desk.turn; look = FIRST; seconds = 0; }
      if (solid !== null && desk.playing && solid.motions.length > 0 && !calm.current) { seconds += passed; dirty = true; }
      if (desk.spinning && !calm.current && !held.on) { look = { ...look, turn: look.turn + passed * 0.5 }; dirty = true; }
      // Drawn once more, and better, when it has come to rest.
      if (!dirty && (rested || now - moved < 160)) return;
      const best = !dirty;
      if (dirty) moved = now;
      rested = best;
      dirty = false;
      if (!best && took < 400) { if (took > 46) { slow += 1; quick = 0; } else if (took < 24) { quick += 1; slow = 0; } if (slow > 8 && fine > 0.45) { fine *= 0.75; slow = 0; } if (quick > 240 && fine < 1) { fine = Math.min(1, fine / 0.75); quick = 0; } }
      const sharp = Math.min(2, window.devicePixelRatio || 1) * (best ? 1 : fine);
      const key = `${at.clientWidth}x${at.clientHeight}@${sharp}`;
      const frame = frameOf(sharp);
      if (size !== key) { size = key; for (const one of [canvas, over]) { one.width = frame.wide; one.height = frame.high; } }
      on.setTransform(1, 0, 0, 1, 0, 0);
      on.clearRect(0, 0, frame.wide, frame.high);
      if (solid === null || m === null) return;
      if (loaded !== desk.turn + desk.finer * 1e-4) { loaded = desk.turn + desk.finer * 1e-4; view.load(solid); fit = fitOf(m.low, m.high); }
      const whole = 1 / fit!.by;
      const grid = neat((whole * desk.unit) / 2.2) / desk.unit;
      view.paint(solid, fit!, look, frame, { style: desk.style, stuff: desk.stuff, cut: cutOf(), motion: solid.motions.length > 0 ? desk.motion : null, seconds, grid: grid * fit!.by, best, unit: desk.sized ? desk.unit : (150 * fit!.by) / 2 });
      /* ---- how large it is, along its own edges ---- */
      on.scale(sharp, sharp);
      const soft = frameOf(1);
      const put = (p: readonly number[]) => onPicture(look, soft, p.map((v, k) => (v - fit!.middle[k]!) * fit!.by));
      on.font = '600 12.5px Inter, system-ui, sans-serif'; on.textAlign = 'center'; on.textBaseline = 'middle';
      const label = (words: string, x: number, y: number, colour = '#f4eef0') => { on.lineWidth = 3.4; on.strokeStyle = 'rgba(5, 3, 5, 0.9)'; on.lineJoin = 'round'; on.strokeText(words, x, y); on.fillStyle = colour; on.fillText(words, x, y); };
      const [lo, hi] = [m.low, m.high];
      const { eye } = eyeOf(look);
      const [nx, nz] = [eye[0] >= 0 ? hi[0] : lo[0], eye[2] >= 0 ? hi[2] : lo[2]];
      const gap = whole * 0.07;
      const [ex, ez] = [nx + (nx === hi[0] ? gap : -gap), nz + (nz === hi[2] ? gap : -gap)];
      for (const [a, b] of [[[lo[0], lo[1], ez], [hi[0], lo[1], ez]], [[ex, lo[1], lo[2]], [ex, lo[1], hi[2]]], [[ex, lo[1], nz === hi[2] ? lo[2] : hi[2]], [ex, hi[1], nz === hi[2] ? lo[2] : hi[2]]]] as const) {
        const [p, q] = [put(a), put(b)];
        on.strokeStyle = 'rgba(255, 110, 125, 0.75)'; on.lineWidth = 1.2;
        on.beginPath(); on.moveTo(...p); on.lineTo(...q); on.stroke();
        for (const e of [p, q]) { on.beginPath(); on.arc(e[0], e[1], 2, 0, 7); on.fillStyle = '#ff8b9a'; on.fill(); }
        const size_ = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) * desk.unit;
        if (Math.hypot(q[0] - p[0], q[1] - p[1]) > 34) label(long(size_), (p[0] + q[0]) / 2, (p[1] + q[1]) / 2);
      }
      if (desk.marks.length > 0) {
        const spots = desk.marks.map(put);
        if (spots.length === 2) { on.strokeStyle = '#ffd166'; on.lineWidth = 2; on.beginPath(); on.moveTo(...spots[0]!); on.lineTo(...spots[1]!); on.stroke(); const [a, b] = desk.marks; label(long(Math.hypot(a![0] - b![0], a![1] - b![1], a![2] - b![2]) * desk.unit), (spots[0]![0] + spots[1]![0]) / 2, (spots[0]![1] + spots[1]![1]) / 2 - 12, '#ffd166'); }
        for (const s of spots) { on.beginPath(); on.arc(s[0], s[1], 4, 0, 7); on.fillStyle = '#ffd166'; on.fill(); on.strokeStyle = '#1a1206'; on.lineWidth = 1.4; on.stroke(); }
      }
      over.dataset['finer'] = String(desk.finer);
      over.dataset['shown'] = `${solid.name} ${look.turn.toFixed(2)} ${look.away.toFixed(2)}`;
    };
    request = requestAnimationFrame(paint);
    const off = desk.subscribe(wake);
    const resized = new ResizeObserver(wake);
    resized.observe(at);
    const down = (event: PointerEvent) => { held.on = true; held.pan = event.button === 2 || event.shiftKey; held.moved = 0; held.x = event.clientX; held.y = event.clientY; over.setPointerCapture(event.pointerId); };
    const move = (event: PointerEvent) => {
      if (!held.on) return;
      const [dx, dy] = [event.clientX - held.x, event.clientY - held.y];
      held.moved += Math.hypot(dx, dy);
      held.x = event.clientX; held.y = event.clientY;
      if (held.pan) { const each = look.away / LENS / (at.clientHeight / 2); look = { ...look, pan: [look.pan[0] - dx * each, look.pan[1] + dy * each] }; } else look = { ...look, turn: look.turn - dx * 0.0085, tilt: Math.max(-1.45, Math.min(1.5, look.tilt + dy * 0.0075)) };
      wake();
    };
    const up = (event: PointerEvent) => {
      if (!held.on) return;
      held.on = false;
      const { solid } = desk;
      if (held.moved > 4 || event.type !== 'pointerup' || !desk.measuring || solid === null || fit === null) return;
      const box = over.getBoundingClientRect();
      const frame = frameOf(1);
      const [x, y] = [(event.clientX - box.left - frame.middle) / frame.half, (frame.up - (event.clientY - box.top)) / frame.half];
      const { eye, right, up: high, back } = eyeOf(look);
      const way = [0, 1, 2].map((k) => right[k]! * x + high[k]! * y - back[k]! * LENS);
      const from = [0, 1, 2].map((k) => eye[k]! / fit!.by + fit!.middle[k]!);
      const cut = desk.cut;
      const past = cut === null ? Infinity : desk.size!.low[cut.axis]! + (desk.size!.high[cut.axis]! - desk.size!.low[cut.axis]!) * cut.at;
      const hit = struck(solid, posed(solid, null, 0), from, way, (...p) => cut === null || p[cut.axis]! <= past);
      if (hit !== null) { desk.marks = desk.marks.length >= 2 ? [hit.at] : [...desk.marks, hit.at]; desk.nudge(); }
    };
    const wheel = (event: WheelEvent) => { event.preventDefault(); look = { ...look, away: Math.max(1.15, Math.min(16, look.away * Math.exp(Math.max(-120, Math.min(120, event.deltaY)) * 0.0016))) }; wake(); };
    const again = () => { look = FIRST; wake(); };
    const menu = (event: Event) => event.preventDefault();
    const keys = (event: KeyboardEvent) => { const by: Readonly<Record<string, Partial<Look>>> = { ArrowLeft: { turn: look.turn + 0.15 }, ArrowRight: { turn: look.turn - 0.15 }, ArrowUp: { tilt: Math.min(1.5, look.tilt + 0.12) }, ArrowDown: { tilt: Math.max(-1.45, look.tilt - 0.12) }, '+': { away: look.away * 0.85 }, '=': { away: look.away * 0.85 }, '-': { away: look.away * 1.18 }, '0': FIRST }; const it = by[event.key]; if (it !== undefined) { event.preventDefault(); look = { ...look, ...it }; wake(); } };
    over.addEventListener('pointerdown', down); over.addEventListener('pointermove', move); over.addEventListener('pointerup', up); over.addEventListener('pointercancel', up); over.addEventListener('wheel', wheel, { passive: false }); over.addEventListener('dblclick', again); over.addEventListener('contextmenu', menu); over.addEventListener('keydown', keys);
    return () => { cancelAnimationFrame(request); off(); resized.disconnect(); stop(); over.removeEventListener('pointerdown', down); over.removeEventListener('pointermove', move); over.removeEventListener('pointerup', up); over.removeEventListener('pointercancel', up); over.removeEventListener('wheel', wheel); over.removeEventListener('dblclick', again); over.removeEventListener('contextmenu', menu); over.removeEventListener('keydown', keys); };
  }, [desk]);
  return (
    <div ref={holder} className="hx-earth__world">
      <canvas data-over className="hx-galaxy__canvas" tabIndex={0} role="img" aria-label={desk.solid === null ? 'Nothing is open in 3D yet' : `${desk.solid.name} in 3D. Drag to turn it, scroll to come closer, right-drag to slide it, double-click to put it back. The arrow keys, plus and minus do the same.`} />
      {failed === null ? null : <p className="hx-mol__status hx-mol__status--bad" role="alert">{failed}</p>}
    </div>
  );
}
/** How light a picture is, a hundred and seventy points across at most. */
async function lightsOf(file: Blob): Promise<Lights> {
  const image = await createImageBitmap(file);
  const by = Math.min(1, 170 / Math.max(image.width, image.height));
  const [wide, high] = [Math.max(8, Math.round(image.width * by)), Math.max(8, Math.round(image.height * by))];
  const on = new OffscreenCanvas(wide, high).getContext('2d')!;
  on.fillStyle = '#fff'; on.fillRect(0, 0, wide, high);
  on.imageSmoothingQuality = 'high';
  on.drawImage(image, 0, 0, wide, high);
  image.close();
  const { data } = on.getImageData(0, 0, wide, high);
  return { wide, high, light: Float32Array.from({ length: wide * high }, (_, i) => (data[i * 4]! * 0.299 + data[i * 4 + 1]! * 0.587 + data[i * 4 + 2]! * 0.114) / 255) };
}

const STYLES: ReadonlyArray<readonly [Style, string]> = [['real', 'Its own'], ['clay', 'Clay'], ['wire', 'Wires'], ['glass', 'See through']];
export function SolidWorkspace() {
  const { solidDesk: desk, settings, spatialDesk } = useVictor();
  useSyncExternalStore(desk.subscribe, () => desk.version);
  const [words, setWords] = useState('');
  const [said, setSaid] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const picture = useRef<HTMLInputElement>(null);
  const still = settings.get('reduceMotion') === true;
  const { solid, size, sides } = desk;
  useEffect(() => { desk.showing = true; return () => { desk.showing = false; }; }, [desk]);
  const does = (work: Promise<string | null | void>) => { setSaid(null); void work.then((text) => { if (typeof text === 'string') setSaid(text.replace(/\*\*/g, '')); }, (error: unknown) => setSaid(messageFrom(error))); };
  const open = (list: FileList | readonly File[]) => does((async () => { const files = await Promise.all([...list].slice(0, 24).map(async (one) => ({ name: one.name, bytes: new Uint8Array(await one.arrayBuffer()) }))); await desk.openFiles(files); })());
  const make = () => { const asked = words.trim(); if (asked === '') return; setWords(''); does(desk.recipe !== null && /^(?:make (?:it|the)|add|remove|put|change|move|take|give it|round|thicken|hollow)\b/i.test(asked) ? desk.does({ do: 'change', what: asked }) : desk.does({ do: 'make', what: asked })); };
  const weight = useMemo(() => desk.sayWeight(desk.stuff ?? STUFFS[0]!).replace(/\*\*/g, ''), [desk, desk.version]);
  return (
    <div className="hx-mol hx-earth hx-solid" data-over={over || undefined} onDragOver={(event) => { event.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(event) => { event.preventDefault(); setOver(false); if (event.dataTransfer.files.length > 0) open(event.dataTransfer.files); }}>
      <Stage still={still} />
      {solid !== null ? null : <div className="hx-solid__none"><strong>{desk.busy !== null ? `${desk.busy}\u2026` : 'Nothing here yet'}</strong><span>{desk.busy !== null ? 'It takes up to half a minute.' : 'Drop a GLB, glTF, OBJ, STL or PLY file here, or say what to make.'}</span></div>}
      <div className="hx-mol__side">
        <form className="hx-galaxy__find" onSubmit={(event) => { event.preventDefault(); make(); }}>
          <input className="hx-input" value={words} maxLength={400} placeholder={desk.recipe === null ? 'A hook for a 20 mm shelf' : 'Make the walls thicker'} aria-label={desk.recipe === null ? 'What to make in 3D' : 'What to make, or what to change'} autoComplete="off" onChange={(event) => setWords(event.target.value)} />
          <button type="submit" className="hx-btn" disabled={desk.busy !== null || words.trim() === ''}>Make</button>
        </form>
        <div className="hx-mol__two">
          <button type="button" className="hx-btn hx-mol__mixbutton" title="GLB, glTF, OBJ with its MTL, STL or PLY" onClick={() => file.current?.click()}>Open a file</button>
          <button type="button" className="hx-btn hx-mol__mixbutton" title="Stood up by how light it is, to print or to hold a lamp behind" onClick={() => picture.current?.click()}>Picture to relief</button>
        </div>
        <input ref={file} type="file" hidden multiple accept=".glb,.gltf,.obj,.mtl,.stl,.ply,.bin" aria-label="A 3D file" onChange={(event) => { if (event.target.files !== null && event.target.files.length > 0) open(event.target.files); event.target.value = ''; }} />
        <input ref={picture} type="file" hidden accept="image/*" aria-label="A picture to stand up" onChange={(event) => { const one = event.target.files?.[0]; event.target.value = ''; if (one !== undefined) does(lightsOf(one).then((lights) => { desk.relief(one.name.replace(/\.[^.]+$/, ''), lights); })); }} />
        {desk.busy === null ? null : <p className="hx-mol__status" role="status">{desk.busy}{'\u2026'}</p>}
        {said === null ? null : <p className="hx-mol__status" role="status">{said}</p>}
        {desk.trouble === null || desk.trouble === said ? null : <p className="hx-mol__status hx-mol__status--bad" role="alert">{desk.trouble}</p>}
        {solid === null || size === null || sides === null ? null : (
          <section className="hx-mol__panel" aria-label={`About ${solid.name}`}>
            <h2>{solid.name}</h2>
            <dl className="hx-mol__rows"><div><dt>Wide</dt><dd>{long(sides[0])}</dd></div><div><dt>Tall</dt><dd>{long(sides[1])}</dd></div><div><dt>Deep</dt><dd>{long(sides[2])}</dd></div><div><dt>Faces</dt><dd>{size.faces.toLocaleString('en-GB')}</dd></div><div><dt>Its skin</dt><dd>{size.open === 0 ? 'Closed' : `Open at ${size.open.toLocaleString('en-GB')} edges`}</dd></div>{desk.cc === null ? null : <div><dt>How much of it</dt><dd>{num(desk.cc)} cm{'\u00b3'}</dd></div>}</dl>
            <p className="hx-mol__text">{weight}</p>
            <h3 className="hx-mol__head">How it looks</h3>
            <div className="hx-mol__groups" role="group" aria-label="How it looks">{STYLES.map(([id, name]) => <button key={id} type="button" className="hx-btn hx-btn--quiet" aria-pressed={desk.style === id && desk.stuff === null} onClick={() => { desk.style = id; desk.stuff = null; desk.nudge(); }}>{name}</button>)}</div>
            <label className="hx-solid__set"><span>Made of</span><select className="hx-input" value={desk.stuff?.id ?? ''} onChange={(event) => { desk.stuff = STUFFS.find((one) => one.id === event.target.value) ?? null; desk.style = 'real'; desk.nudge(); }}><option value="">Its own colours</option>{STUFFS.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}</select></label>
            <h3 className="hx-mol__head">How large</h3>
            <label className="hx-solid__set"><span>Longest side, mm</span><input className="hx-input" type="number" min={0.1} step="any" key={`${desk.turn} ${desk.unit}`} defaultValue={Number(Math.max(...sides).toPrecision(4))} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }} onBlur={(event) => { const to = Number(event.target.value); if (to > 0) desk.resize(to, null); }} /></label>
            {solid.mm === 1 && desk.recipe !== null ? null : <div className="hx-mol__groups" role="group" aria-label="Its units">{UNITS.map(([name, mm]) => <button key={name} type="button" className="hx-btn hx-btn--quiet" aria-pressed={Math.abs(desk.unit - mm) < 1e-9} onClick={() => { desk.mm = mm; desk.nudge(); }}>{name}</button>)}</div>}
            <h3 className="hx-mol__head">Look into it</h3>
            <div className="hx-mol__groups" role="group" aria-label="Cut it">
              {(['Side', 'Top', 'Front'] as const).map((name, axis) => <button key={name} type="button" className="hx-btn hx-btn--quiet" aria-pressed={desk.cut?.axis === axis} onClick={() => { desk.cut = desk.cut?.axis === axis ? null : { axis: axis as 0 | 1 | 2, at: 0.5 }; desk.nudge(); }}>Cut: {name.toLowerCase()}</button>)}
              <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={desk.measuring} onClick={() => { desk.measuring = !desk.measuring; desk.marks = []; setSaid(desk.measuring ? 'Press two places on it.' : null); desk.nudge(); }}>Measure</button>
              <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={desk.spinning} onClick={() => { desk.spinning = !desk.spinning; desk.nudge(); }}>Spin</button>
            </div>
            {desk.cut === null ? null : <input type="range" className="hx-solid__cut" min={0.01} max={1} step={0.005} value={desk.cut.at} aria-label="How far along it is cut" onChange={(event) => { desk.cut = { axis: desk.cut!.axis, at: Number(event.target.value) }; desk.nudge(); }} />}
            {solid.motions.length === 0 ? null : <><h3 className="hx-mol__head">Movement</h3><div className="hx-mol__groups" role="group" aria-label="Movement"><button type="button" className="hx-btn hx-btn--quiet" onClick={() => { desk.playing = !desk.playing; desk.nudge(); }}>{desk.playing ? 'Hold' : 'Play'}</button>{solid.motions.length < 2 ? null : solid.motions.slice(0, 12).map((one, i) => <button key={one.name + String(i)} type="button" className="hx-btn hx-btn--quiet" aria-pressed={desk.motion === i} onClick={() => { desk.motion = i; desk.nudge(); }}>{one.name}</button>)}</div></>}
            <h3 className="hx-mol__head">Keep it</h3>
            <div className="hx-mol__groups" role="group" aria-label="Keep it">
              <button type="button" className="hx-btn" title="To move it about with your hands, over the camera" onClick={() => does(spatialDesk.send('solid'))}>Put in Spatial</button>
              <button type="button" className="hx-btn hx-btn--quiet" onClick={() => does(desk.save('glb'))}>Add to Files</button>
              <button type="button" className="hx-btn hx-btn--quiet" title="For a printer. In millimetres, without colours" onClick={() => does(desk.save('stl', 'computer'))}>Save as STL</button>
              <button type="button" className="hx-btn hx-btn--quiet" title="With its colours" onClick={() => does(desk.save('glb', 'computer'))}>Save as GLB</button>
              <button type="button" className="hx-btn hx-btn--quiet" onClick={() => setSaid(desk.sayPrint())}>Can it be printed?</button>
            </div>
            {solid.notes.map((one) => <p key={one} className="hx-mol__note">{one}</p>)}
          </section>
        )}
      </div>
    </div>
  );
}
