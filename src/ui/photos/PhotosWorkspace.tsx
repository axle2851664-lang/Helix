import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { messageFrom } from '../../ai/transport.js';
import { whenOf, type Photo } from '../../photos/Album.js';
import { MOST_AT_ONCE } from '../../photos/PhotoDesk.js';
import { sayPlace } from '../../photos/near.js';
import { sayTaken, sayWhen } from '../../photos/taken.js';
import { AskPicture } from '../camera/AskPicture.js';
import { useVictor } from '../VictorProvider.js';

const PAGE = 240;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthOf = (one: Photo): string => { const at = whenOf(one)?.at; if (at === undefined) return 'No date'; const [y, m] = at.split('-'); return m === undefined ? y! : `${MONTHS[Number(m) - 1]} ${y}`; };
const SURE = { sure: 'The camera wrote it down', likely: 'Likely, by its name or what is written in it', guess: 'Only a guess' } as const;

/** Every picture there is, by when it was taken, and what is in it once he has looked. */
export function PhotosWorkspace() {
  const { album, photoDesk, bus, runner } = useVictor();
  const state = useSyncExternalStore(album.subscribe, () => album.state);
  const { photos, scanning, looking, trouble, scannedAt } = state;
  const [words, setWords] = useState(photoDesk.wanted);
  const [many, setMany] = useState(PAGE);
  const [open, setOpen] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => { photoDesk.wanted = ''; }, [photoDesk]);
  useEffect(() => bus.on('PHOTOS_WANTED', ({ words: wanted }) => { setWords(wanted); setMany(PAGE); setOpen(null); }), [bus]);
  const found = useMemo(() => album.find(words), [album, words, photos]);
  const shown = found.photos.slice(0, many);
  const groups = useMemo(() => { const all: Array<{ name: string; photos: Photo[] }> = []; for (const one of shown) { const name = monthOf(one); if (all.at(-1)?.name === name) all.at(-1)!.photos.push(one); else all.push({ name, photos: [one] }); } return all; }, [shown]);
  const years = useMemo(() => [...new Set(photos.map((one) => whenOf(one)?.at.slice(0, 4)).filter((one): one is string => one !== undefined))].sort().reverse(), [photos]);
  const unseen = found.photos.filter((one) => one.seen === undefined);
  const busy = scanning !== null || looking !== null;
  const does = (what: Promise<string | null>) => { setSaid(null); void what.then(setSaid, (error: unknown) => setSaid(messageFrom(error))); };
  const understand = (some: readonly Photo[]) => does((async () => { const agreed = await photoDesk.may(some.length); if (agreed !== true) return agreed; await album.understand(some); return null; })());
  const give = (files: FileList | null) => { if (files === null || files.length === 0) return; setWords(''); does(album.add([...files].filter((one) => /^image\//.test(one.type) || /\.(?:hei[cf]|avif|dng|cr2|nef|arw|tiff?)$/i.test(one.name))).then((made) => (made.length === 1 ? `${made[0]!.name}: ${sayTaken(whenOf(made[0]!))}` : `${made.length} pictures added.`))); };
  const one = open === null ? null : photos.find((each) => each.path === open) ?? null;
  return (
    <div className="hx-page hx-photos" onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); event.stopPropagation(); give(event.dataTransfer.files); }}>
      <section className="hx-panel hx-photos__bar">
        <div className="hx-photos__acts">
          <button type="button" className="hx-btn hx-photos__main" disabled={busy || !album.canScan} title={album.canScan ? 'Look through your folders and find when each was taken. Nothing is sent anywhere.' : 'Only in the desktop app'} onClick={() => does(runner.run('photos.work', { do: 'scan' }).then((result) => (result.status === 'ok' ? null : result.message)))}>{scanning !== null ? 'Scanning\u2026' : 'Scan my pictures'}</button>
          <button type="button" className="hx-btn" onClick={() => file.current?.click()}>Add pictures</button>
          <button type="button" className="hx-btn" disabled={busy || unseen.length === 0} title={unseen.length === 0 ? 'All of these have been looked at' : 'Victor looks at each and writes down what is in it. He asks before any is sent.'} onClick={() => understand(unseen.slice(0, MOST_AT_ONCE))}>{unseen.length === 0 ? 'Understand' : `Understand ${Math.min(unseen.length, MOST_AT_ONCE)}${unseen.length > MOST_AT_ONCE ? ` of ${unseen.length.toLocaleString()}` : ''}`}</button>
          {busy ? <button type="button" className="hx-btn hx-btn--quiet" onClick={() => album.stop()}>Stop</button> : null}
          <input ref={file} type="file" multiple hidden accept="image/*,.heic,.heif,.avif,.dng,.cr2,.nef,.arw,.tif,.tiff" aria-label="Pictures to add" onChange={(event) => { give(event.target.files); event.target.value = ''; }} />
        </div>
        <input className="hx-input" value={words} placeholder="Find some: beach june 2023, dogs last summer, 2019" aria-label="Find pictures, by what is in them or when they were taken" autoComplete="off" onChange={(event) => { setWords(event.target.value); setMany(PAGE); }} />
        {years.length < 2 ? null : <div className="hx-photos__years" role="group" aria-label="By year">{years.map((year) => <button key={year} type="button" className="hx-btn hx-btn--quiet" aria-pressed={words.trim() === year} onClick={() => { setWords(words.trim() === year ? '' : year); setMany(PAGE); }}>{year}</button>)}</div>}
        {scanning !== null ? <p className="hx-muted" role="status">{scanning.of === 0 ? 'Looking for pictures\u2026' : `Reading when they were taken: ${scanning.done.toLocaleString()} of ${scanning.of.toLocaleString()}`}</p> : null}
        {looking !== null ? <p className="hx-muted" role="status">Looking at {looking.name}, {looking.done + 1} of {looking.of}</p> : null}
        {trouble !== null ? <p className="hx-notice hx-notice--warn" role="alert">{trouble}</p> : null}
        {said !== null ? <p className="hx-muted" role="status">{said}</p> : null}
        {photos.length === 0 || busy ? null : <p className="hx-muted">{words.trim() === '' ? `${photos.length.toLocaleString()} ${photos.length === 1 ? 'picture' : 'pictures'}` : `${found.photos.length.toLocaleString()} of ${photos.length.toLocaleString()}`}{found.when === null ? '' : `, from ${found.when.says}`}{found.words.length > 0 && found.unseen > 0 ? `. ${found.unseen.toLocaleString()} have not been looked at yet, so what is in them is not known.` : ''}</p>}
      </section>
      {photos.length > 0 || busy ? null : (
        <div className="hx-panel hx-empty">
          <p>{scannedAt === null ? 'No pictures yet.' : 'No pictures were found in your folders.'}</p>
          <p className="hx-muted">Press Scan my pictures, and I find when each one was taken. Or drop some here. Nothing leaves this computer until you ask me to look at what is in them.</p>
          {scannedAt === null ? null : <p className="hx-muted">Other folders can be added in Settings, under Folders.</p>}
        </div>
      )}
      {groups.map((group, i) => (
        <section key={`${group.name} ${i}`} className="hx-photos__month">
          <h2>{group.name}</h2>
          <div className="hx-photos__grid">{group.photos.map((each) => <Thumb key={each.path} photo={each} onOpen={() => setOpen(each.path)} />)}</div>
        </section>
      ))}
      {found.photos.length <= many ? null : <button type="button" className="hx-btn hx-photos__more" onClick={() => setMany(many + PAGE)}>Show more</button>}
      {one === null ? null : <Looked photo={one} busy={busy} onClose={() => setOpen(null)} onUnderstand={() => understand([one])} />}
    </div>
  );
}
/** Made only once it comes near the screen, since there may be thousands. */
function usePicture(photo: Photo, size: number, wanted: boolean): string | 'none' | null {
  const { album } = useVictor();
  const [address, setAddress] = useState<string | 'none' | null>(null);
  useEffect(() => {
    if (!wanted) return;
    let over = false;
    let made: string | null = null;
    album.small(photo, size).then((blob) => { if (over) return; made = URL.createObjectURL(blob); setAddress(made); }, () => { if (!over) setAddress('none'); });
    return () => { over = true; if (made !== null) URL.revokeObjectURL(made); };
  }, [album, photo.path, size, wanted]);
  return address;
}
function Thumb({ photo, onOpen }: { photo: Photo; onOpen: () => void }) {
  const at = useRef<HTMLButtonElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => { const it = at.current; if (it === null) return; const eye = new IntersectionObserver((seen) => { if (seen.some((one) => one.isIntersecting)) { setNear(true); eye.disconnect(); } }, { rootMargin: '300px' }); eye.observe(it); return () => eye.disconnect(); }, []);
  const address = usePicture(photo, 320, near);
  const [broken, setBroken] = useState(false);
  const when = whenOf(photo);
  return (
    <button ref={at} type="button" className="hx-photos__one" aria-label={`${photo.name}, ${when === null ? 'no date' : sayWhen(when)}`} title={photo.seen?.says ?? photo.name} onClick={onOpen}>
      {address === 'none' || broken ? <span className="hx-photos__none">{photo.name}</span> : address === null ? <span /> : <img src={address} alt={photo.seen?.says ?? ''} loading="lazy" onError={() => setBroken(true)} />}
      <small>{when === null ? 'No date' : sayWhen({ at: when.at.slice(0, 10) })}{when?.sure === 'guess' ? '?' : ''}</small>
      {photo.seen === undefined ? null : <i aria-label="Looked at" />}
    </button>
  );
}
function Looked({ photo, busy, onClose, onUnderstand }: { photo: Photo; busy: boolean; onClose: () => void; onUnderstand: () => void }) {
  const { album, actions, runner } = useVictor();
  const address = usePicture(photo, 1_536, true);
  const [still, setStill] = useState<Blob | null>(null);
  const [trouble, setTrouble] = useState<string | null>(null);
  const [broken, setBroken] = useState(false);
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => { close.current?.focus(); const key = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); }; window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key); }, []);
  useEffect(() => { setStill(null); album.small(photo, 1_536).then(setStill, () => undefined); }, [album, photo.path]);
  const when = whenOf(photo);
  const place = sayPlace(photo.place);
  return (
    <div className="hx-reader" role="presentation" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="hx-panel hx-reader__page hx-photos__open" role="dialog" aria-modal="true" aria-label={photo.name}>
        <div className="hx-reader__head"><h2 className="hx-panel__title">{photo.name}</h2><button ref={close} type="button" className="hx-btn" onClick={onClose}>Close</button></div>
        <div className="hx-photos__two">
          <div className="hx-photos__large">{address === null ? <p className="hx-muted">Opening{'\u2026'}</p> : address === 'none' || broken ? <p className="hx-muted">This kind of picture cannot be shown here. When it was taken can still be read.</p> : <img src={address} alt={photo.seen?.says ?? photo.name} onError={() => setBroken(true)} />}</div>
          <div className="hx-photos__facts">
            <h3>{when === null ? 'No date' : sayWhen(when)}</h3>
            <p className="hx-muted">{when === null ? sayTaken(null) : `${SURE[when.sure]}. ${when.says}`}</p>
            {photo.camera === null ? null : <p><b>Camera</b> {photo.camera}</p>}
            {place === null ? null : <p><b>Where</b> {place}</p>}
            {photo.seen === undefined ? <p className="hx-muted">I have not looked at what is in it yet.</p> : (
              <>
                <p>{photo.seen.says}</p>
                {photo.seen.words === '' ? null : <p><b>Written in it</b> {photo.seen.words}</p>}
                {photo.seen.era === null || when?.sure === 'sure' ? null : <p><b>Looks to be from</b> about the {photo.seen.era}</p>}
                <ul className="hx-photos__tags">{photo.seen.tags.map((one) => <li key={one}>{one}</li>)}</ul>
              </>
            )}
            <div className="hx-photos__acts">
              <button type="button" className="hx-btn" disabled={busy} onClick={onUnderstand}>{photo.seen === undefined ? 'Understand it' : 'Look again'}</button>
              {photo.given === true || actions.get('files.openPath') === undefined ? null : <button type="button" className="hx-btn hx-btn--quiet" onClick={() => void runner.run('files.openPath', { path: photo.path }).then((result) => setTrouble(result.status === 'ok' ? null : result.message))}>Open the file</button>}
            </div>
            {trouble === null ? null : <p className="hx-notice hx-notice--warn" role="alert">{trouble}</p>}
            {still === null ? null : <AskPicture key={photo.path} still={still} />}
          </div>
        </div>
      </div>
    </div>
  );
}
