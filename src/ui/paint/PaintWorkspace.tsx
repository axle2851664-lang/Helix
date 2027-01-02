import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { messageFrom } from '../../ai/transport.js';
import { NOTHING, SHAPED, type Edit } from '../../images/edit.js';
import { PRICE } from '../../images/painting.js';
import type { Shelved } from '../../projects/Shelf.js';
import { useVictor } from '../VictorProvider.js';

const SLIDES: ReadonlyArray<readonly [key: 'light' | 'contrast' | 'colour' | 'warm' | 'sharp' | 'blur', name: string, least: number]> = [['light', 'Brightness', -100], ['contrast', 'Contrast', -100], ['colour', 'Colour', -100], ['warm', 'Warmth', -100], ['sharp', 'Sharpness', 0], ['blur', 'Softness', 0]];
/** One that was made before. */
function Small({ file, onOpen }: { file: Shelved; onOpen: () => void }) {
  const { shelf } = useVictor();
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let made: string | null = null;
    let gone = false;
    void shelf.data(file).then((bytes) => { if (gone) return; made = URL.createObjectURL(new Blob([bytes.slice()], { type: file.asset.mimeType })); setUrl(made); }).catch(() => undefined);
    return () => { gone = true; if (made !== null) URL.revokeObjectURL(made); };
  }, [shelf, file]);
  const name = file.asset.fileName.replace(/\.[^.]+$/, '');
  return <button type="button" className="hx-photos__one" aria-label={`Open ${name}`} title={name} onClick={onOpen}>{url === null ? null : <img src={url} alt="" />}<span>{name}</span></button>;
}

export function PaintWorkspace() {
  const { paintDesk: desk, settings, shelf, solidDesk, bus, spatialDesk } = useVictor();
  useSyncExternalStore(desk.subscribe, () => desk.version);
  const [words, setWords] = useState('');
  const [said, setSaid] = useState<string | null>(null);
  const [made, setMade] = useState<readonly Shelved[]>([]);
  const canvas = useRef<HTMLCanvasElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const { now, edit, busy } = desk;
  useEffect(() => { desk.showing = true; return () => { desk.showing = false; }; }, [desk]);
  useEffect(() => { let gone = false; const look = () => void desk.made().then((all) => { if (!gone) setMade(all.slice(0, 60)); }).catch(() => undefined); look(); const off = shelf.subscribe(look); return () => { gone = true; off(); }; }, [desk, shelf]);
  useEffect(() => {
    const at = canvas.current;
    const points = desk.points();
    if (at === null || points === null) return;
    at.width = points.wide; at.height = points.high;
    at.getContext('2d')?.putImageData(new ImageData(points.data, points.wide, points.high), 0, 0);
  }, [desk, now, edit]);
  const does = (work: Promise<string | null | void | unknown>) => { setSaid(null); void work.then((text) => { if (typeof text === 'string') setSaid(text.replace(/\*\*/g, '')); }, (error: unknown) => setSaid(messageFrom(error))); };
  const asked = words.trim();
  const set = (given: Partial<Edit>) => desk.set({ ...edit, ...given });
  const cannot = desk.cannotPaint;
  return (
    <div className="hx-page hx-photos hx-paint">
      <div className="hx-panel hx-photos__bar">
        <form className="hx-paint__ask" onSubmit={(event) => { event.preventDefault(); if (asked !== '' && busy === null) does(desk.draw(asked).then(() => undefined)); }}>
          <textarea className="hx-input" rows={2} value={words} maxLength={800} placeholder="A lighthouse at night, in a storm" aria-label="What to make a picture of" onChange={(event) => setWords(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} />
          <div className="hx-photos__acts">
            <button type="submit" className="hx-btn hx-photos__main" disabled={asked === '' || busy !== null} title="From shapes, by the model that answers you. It costs next to nothing">Draw it</button>
            <button type="button" className="hx-btn" disabled={asked === '' || busy !== null || cannot !== null} title={`Like a photograph or a painting, by Mistral. ${PRICE.replace(/^./, (one) => one.toUpperCase())} each, and he asks every time`} onClick={() => does(desk.paint(asked).then(() => undefined))}>Paint it, {PRICE}</button>
            <button type="button" className="hx-btn hx-btn--quiet" onClick={() => file.current?.click()}>Open one of mine</button>
          </div>
        </form>
        <input ref={file} type="file" hidden accept="image/*" aria-label="A picture to work on" onChange={(event) => { const one = event.target.files?.[0]; event.target.value = ''; if (one !== undefined) does(desk.open(one.name, one)); }} />
        <p className="hx-muted">{desk.paintingOff ? 'A drawing is made of shapes, like an illustration. Painting looks like a photograph and costs money on your Mistral account, so it is off.' : cannot !== null ? cannot : 'A drawing is made of shapes, like an illustration. A painting can look like a photograph, costs money, and is asked about every time.'}{desk.paintingOff ? <> <button type="button" className="hx-btn hx-btn--quiet" data-theirs onClick={() => { void settings.set('allowPaidPictures', true); desk.nudge(); }}>Turn painting on</button></> : null}</p>
        {busy === null ? null : <p role="status">{busy}{'\u2026'} It takes up to a minute.</p>}
        {said === null && desk.trouble === null ? null : <p role="status">{said ?? desk.trouble}</p>}
      </div>
      {now === null ? null : (
        <div className="hx-paint__open">
          <canvas ref={canvas} role="img" aria-label={now.what === '' ? now.name : now.what} />
          <section className="hx-panel" aria-label="Change it">
            <h2>{now.name}</h2>
            {SLIDES.map(([key, name, least]) => <label key={key} className="hx-solid__set"><span>{name}</span><input type="range" className="hx-solid__cut" min={least} max={100} value={edit[key]} onChange={(event) => set({ [key]: Number(event.target.value) })} /></label>)}
            <div className="hx-photos__acts" role="group" aria-label="Colours">
              <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={edit.grey} onClick={() => set({ grey: !edit.grey, sepia: false })}>Black and white</button>
              <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={edit.sepia} onClick={() => set({ sepia: !edit.sepia, grey: false })}>Sepia</button>
              <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={edit.upside} onClick={() => set({ upside: !edit.upside })}>Negative</button>
            </div>
            <div className="hx-photos__acts" role="group" aria-label="Which way up">
              <button type="button" className="hx-btn hx-btn--quiet" onClick={() => set({ turns: edit.turns + 1 })}>Turn</button>
              <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={edit.flip} onClick={() => set({ flip: !edit.flip })}>Flip</button>
              <button type="button" className="hx-btn hx-btn--quiet" disabled={desk.untouched} onClick={() => desk.set(NOTHING)}>Undo all</button>
            </div>
            <label className="hx-solid__set"><span>Shape</span><select className="hx-input" value={String(SHAPED.findIndex(([, one]) => one === edit.shape))} onChange={(event) => set({ shape: SHAPED[Number(event.target.value)]?.[1] ?? null })}>{SHAPED.map(([name], i) => <option key={name} value={i}>{name}</option>)}</select></label>
            <div className="hx-photos__acts" role="group" aria-label="Keep it">
              <button type="button" className="hx-btn" onClick={() => does(desk.save('computer'))}>Save on this computer</button>
              <button type="button" className="hx-btn hx-btn--quiet" title="To move it about with your hands, over the camera" onClick={() => does(spatialDesk.send('paint'))}>Put in Spatial</button>
              <button type="button" className="hx-btn hx-btn--quiet" disabled={desk.untouched && now.file !== null} title={desk.untouched && now.file !== null ? 'It is there already' : 'As it is now'} onClick={() => does(desk.save('files'))}>Add to Files</button>
              <button type="button" className="hx-btn hx-btn--quiet" title="Stood up by how light it is, in Victor 3D" onClick={() => { const points = desk.points(); if (points === null) return; const by = Math.min(1, 170 / Math.max(points.wide, points.high)); const [wide, high] = [Math.max(8, Math.round(points.wide * by)), Math.max(8, Math.round(points.high * by))]; solidDesk.relief(now.name, { wide, high, light: Float32Array.from({ length: wide * high }, (_, i) => { const at = (Math.min(points.high - 1, Math.round(Math.floor(i / wide) / by)) * points.wide + Math.min(points.wide - 1, Math.round((i % wide) / by))) * 4; return (points.data[at]! * 0.299 + points.data[at + 1]! * 0.587 + points.data[at + 2]! * 0.114) / 255; }) }); bus.emit('WORKSPACE_REQUESTED', { workspace: 'solid' }); }}>Make it a relief</button>
            </div>
          </section>
        </div>
      )}
      {made.length === 0 ? null : <><h2 className="hx-photos__month">Made before</h2><div className="hx-photos__grid">{made.map((one) => <Small key={one.asset.id} file={one} onOpen={() => does(desk.openShelved(one))} />)}</div></>}
    </div>
  );
}
