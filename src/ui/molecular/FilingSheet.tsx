import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { Filing } from '../../molecular/saved/Filing.js';

/** Every experiment with a box for its name, before any of them goes into Files. */
export function FilingSheet({ filing, onFiles }: { filing: Filing; onFiles: () => void }) {
  const { rows, project, busy, done, trouble } = useSyncExternalStore(filing.subscribe, () => filing.state);
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => { first.current?.focus(); first.current?.select(); }, []);
  if (rows === null) return null;
  const many = rows.filter((one) => one.on).length;
  return (
    <form className="hx-mol__panel hx-mol__filing" aria-label="Name your experiments, and add them to Files" onSubmit={(event) => { event.preventDefault(); void filing.save(); }}>
      <h2>Name them for Files</h2>
      {rows.length === 0 ? <p className="hx-mol__note">There are no experiments yet. Every one you do is saved by itself, and can be added here.</p> : (
        <ul>
          {rows.map((one, i) => (
            <li key={one.id} data-on={one.on}>
              <input type="checkbox" checked={one.on} disabled={busy} aria-label={`Add ${one.name}`} onChange={(event) => filing.pick(one.id, event.target.checked)} />
              <div>
                <input ref={i === 0 ? first : undefined} className="hx-input" value={one.name} maxLength={150} disabled={busy} placeholder="Give it a name" aria-label={`Name of experiment ${i + 1}`} autoComplete="off" onFocus={(event) => event.target.select()} onChange={(event) => filing.name(one.id, event.target.value)} />
                {one.had === null ? null : <small>In Files already, as {one.had}</small>}
              </div>
            </li>
          ))}
        </ul>
      )}
      <label><span>Project</span><input className="hx-input" value={project} maxLength={120} disabled={busy} aria-label="Project to put them in" autoComplete="off" onChange={(event) => filing.into(event.target.value)} /></label>
      {trouble === null ? null : <p className="hx-mol__status hx-mol__status--bad" role="alert">{trouble}</p>}
      {done === null ? null : <p className="hx-mol__status" role="status">{done}</p>}
      <div className="hx-mol__groups">
        {done !== null && many === 0 ? <button type="button" className="hx-btn hx-mol__start" onClick={() => { filing.close(); onFiles(); }}>Open Files</button> : <button type="submit" className="hx-btn hx-mol__start" disabled={busy || many === 0}>{busy ? 'Adding\u2026' : `Add to Files${many > 1 ? ` (${many})` : ''}`}</button>}
        {rows.length < 2 || done !== null ? null : <button type="button" className="hx-btn hx-btn--quiet" disabled={busy} onClick={() => filing.pickAll(many < rows.length)}>{many < rows.length ? 'Pick all' : 'Pick none'}</button>}
        <button type="button" className="hx-btn hx-btn--quiet" disabled={busy} onClick={() => filing.close()}>{done === null ? 'Cancel' : 'Close'}</button>
      </div>
    </form>
  );
}
