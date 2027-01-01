import { useEffect, useRef, useState } from 'react';
import { messageFrom } from '../../ai/transport.js';
import { canBeRead, type Shelf, type Shelved } from '../../projects/Shelf.js';
import { Prose } from '../chat/HomeWorkspace.js';
import { useVictor } from '../VictorProvider.js';

/** Open it, call it something else, save it on the computer, or delete it. */
export function FileActs({ shelf, file }: { shelf: Shelf; file: Shelved }) {
  const { runner, actions } = useVictor();
  const { asset, project } = file;
  const [words, setWords] = useState<string | null>(null);
  const [naming, setNaming] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  const [said, setSaid] = useState<{ readonly bad: boolean; readonly text: string } | null>(null);
  const name = useRef<HTMLInputElement>(null);
  const keep = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (naming !== null) { name.current?.focus(); name.current?.select(); } }, [naming === null]);
  useEffect(() => { if (sure) keep.current?.focus(); }, [sure]);
  const does = (what: Promise<unknown>) => { setSaid(null); void what.catch((error: unknown) => setSaid({ bad: true, text: messageFrom(error) })); };
  if (naming !== null) return (
    <form className="hx-filelist__acts hx-filelist__naming" onSubmit={(event) => { event.preventDefault(); const to = naming; setNaming(null); does(shelf.rename(file, to)); }}>
      <input ref={name} className="hx-input" value={naming} maxLength={150} aria-label={`A new name for ${asset.fileName}`} autoComplete="off" onChange={(event) => setNaming(event.target.value)} onKeyDown={(event) => { if (event.key === 'Escape') setNaming(null); }} />
      <button type="submit" className="hx-btn" disabled={naming.trim() === ''}>Save name</button>
      <button type="button" className="hx-btn hx-btn--quiet" onClick={() => setNaming(null)}>Cancel</button>
    </form>
  );
  const readable = canBeRead(asset.fileName);
  return (
    <div className="hx-filelist__acts">
      {said === null ? null : <span className={said.bad ? 'hx-filelist__reason' : 'hx-muted'} role={said.bad ? 'alert' : 'status'}>{said.text}</span>}
      {sure ? (
        <>
          <button type="button" className="hx-btn" onClick={() => does(shelf.remove(file))}>Delete for good</button>
          <button ref={keep} type="button" className="hx-btn hx-btn--quiet" onClick={() => setSure(false)}>Keep</button>
        </>
      ) : (
        <>
          <button type="button" className="hx-btn hx-btn--quiet" aria-label={`Open ${asset.fileName}`} disabled={!readable} title={readable ? 'Read it here' : 'Only text can be read here so far'} onClick={() => does(shelf.read(file).then(setWords))}>Open</button>
          <button type="button" className="hx-btn hx-btn--quiet" aria-label={`Rename ${asset.fileName}`} onClick={() => setNaming(asset.fileName.replace(/\.[^.]+$/, ''))}>Rename</button>
          {actions.get('library.copy') === undefined ? null : <button type="button" className="hx-btn hx-btn--quiet" aria-label={`Save ${asset.fileName} on this computer`} disabled={!readable} title="Saved in your Documents folder" onClick={() => does(runner.run('library.copy', { name: asset.fileName, project: project.name }).then((result) => setSaid({ bad: result.status !== 'ok', text: result.message })))}>Save to computer</button>}
          <button type="button" className="hx-btn hx-btn--quiet" aria-label={`Delete ${asset.fileName}`} onClick={() => setSure(true)}>Delete</button>
        </>
      )}
      {words === null ? null : <Reader name={asset.fileName} words={words} onClose={() => setWords(null)} />}
    </div>
  );
}
/** Headings and rules, with what is between them drawn as Victor's own answers are. */
function Page({ words }: { words: string }) {
  const blocks: string[][] = [];
  for (const line of words.split('\n')) { if (/^#{1,4} |^---+$/.test(line)) blocks.push([line], []); else if (blocks.length === 0) blocks.push([line]); else blocks.at(-1)!.push(line); }
  return <>{blocks.map((lines, i) => { const [first = ''] = lines; const text = lines.join('\n').trim(); return /^# /.test(first) ? <h2 key={i}>{first.slice(2)}</h2> : /^#{2,4} /.test(first) ? <h3 key={i}>{first.replace(/^#+ /, '')}</h3> : /^---+$/.test(first) ? <hr key={i} /> : text === '' ? null : <Prose key={i} text={text} />; })}</>;
}
function Reader({ name, words, onClose }: { name: string; words: string; onClose: () => void }) {
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    close.current?.focus();
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  return (
    <div className="hx-reader" role="presentation" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="hx-panel hx-reader__page" role="dialog" aria-modal="true" aria-label={name}>
        <div className="hx-reader__head"><h2 className="hx-panel__title">{name}</h2><button ref={close} type="button" className="hx-btn" onClick={onClose}>Close</button></div>
        <div className="hx-reader__words">{/\.md$/i.test(name) ? <Page words={words} /> : <pre>{words}</pre>}</div>
      </div>
    </div>
  );
}
