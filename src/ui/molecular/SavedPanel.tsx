import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { calledOf, canBeCompared, comparable, KINDS, MOST_NOTES, type Experiment, type Experiments } from '../../molecular/saved/Experiments.js';

const useSaved = (saved: Experiments) => useSyncExternalStore(saved.subscribe, () => saved.state);
/** Past this many, looking is slower than typing. */
const MANY = 7;
function whenOf(at: number): string {
  const then = new Date(at);
  const today = new Date();
  const time = then.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return then.toDateString() === today.toDateString() ? `today, ${time}` : `${then.toLocaleDateString([], { day: 'numeric', month: 'short', ...(then.getFullYear() === today.getFullYear() ? {} : { year: 'numeric' }) })}, ${time}`;
}

/** Above the box where a chemical is typed, since that is where every experiment begins. */
export function SavedBar({ saved, picking, onCompare, listing, onNew, onList, onRename, noting, onNotes }: { picking: boolean; onCompare: () => void; noting: boolean; onNotes: () => void; saved: Experiments; listing: boolean; onNew: () => void; onList: () => void; onRename: (id: string) => void }) {
  const { list, savedAt, opening, trouble, current } = useSaved(saved);
  const mine = list.find((one) => one.id === current);
  const has = (mine?.notes ?? '').trim() !== '';
  return (
    <>
      <div className="hx-mol__savedbar">
        <button type="button" className="hx-btn" title="Clear the bench. What is on it stays saved." onClick={onNew}>New experiment</button>
        <button type="button" className="hx-btn hx-btn--quiet" aria-expanded={listing && !picking} disabled={list.length === 0} title={list.length === 0 ? 'Every experiment you do is saved here by itself' : 'All of your experiments'} onClick={onList}>{list.length === 0 ? 'Saved' : `Saved (${list.length})`}</button>
        <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={picking} title="Put two of your experiments side by side" onClick={onCompare}>Side by side</button>
      </div>
      {trouble !== null ? <p className="hx-mol__savedwhen" data-bad="true" role="alert">{trouble}</p>
        : opening !== null ? <p className="hx-mol__savedwhen" role="status">Opening {opening}{'\u2026'}</p>
          : current === null ? null
            : !saved.lasting ? <p className="hx-mol__savedwhen" data-bad="true">Only until Victor is closed. He cannot reach his storage.</p>
              : savedAt === null ? null : <p className="hx-mol__savedwhen">{mine?.name === undefined ? null : <b>{mine.name}</b>}<span>Saved by itself, {whenOf(savedAt)}</span>{listing ? null : <button type="button" onClick={() => onRename(current)}>Rename</button>}{listing || noting ? null : <button type="button" onClick={onNotes}>{has ? 'Notes' : 'Add notes'}</button>}</p>}
      {!has || listing || noting ? null : <button type="button" className="hx-mol__notesline" title="Your notes" onClick={onNotes}>{mine?.notes}</button>}
    </>
  );
}

/** What they saw, or want to try next. Put away as it is typed, with the rest of the experiment. */
export function Notes({ saved, onClose }: { saved: Experiments; onClose: () => void }) {
  const { list, current } = useSaved(saved);
  const one = list.find(({ id }) => id === current);
  const box = useRef<HTMLTextAreaElement>(null);
  const id = one?.id;
  useEffect(() => { const it = box.current; if (it === null) return; it.focus(); it.setSelectionRange(it.value.length, it.value.length); }, [id]);
  if (one === undefined) return null;
  const long = one.notes?.length ?? 0;
  return (
    <section className="hx-mol__notes" aria-label="Your notes">
      <textarea ref={box} className="hx-input" value={one.notes ?? ''} maxLength={MOST_NOTES} rows={5} aria-label={`Your notes on ${calledOf(one)}`} placeholder="What you saw, or what to try next. Saved as you type." onChange={(event) => saved.write(one.id, event.target.value)} onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); onClose(); } }} />
      <div><button type="button" className="hx-btn hx-btn--quiet" onClick={onClose}>Done</button>{long < MOST_NOTES * 0.9 ? null : <span>{(MOST_NOTES - long).toLocaleString()} letters left</span>}</div>
    </section>
  );
}
/** In the place of its name. Enter keeps it, Escape does not. */
function Naming({ one, onDone }: { one: Experiment; onDone: (name: string | null) => void }) {
  const [name, setName] = useState(calledOf(one));
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => { box.current?.focus(); box.current?.select(); }, []);
  return (
    <form className="hx-mol__naming" onSubmit={(event) => { event.preventDefault(); onDone(name); }}>
      <input ref={box} className="hx-input" value={name} maxLength={80} aria-label={`A new name for ${calledOf(one)}`} placeholder={one.title} autoComplete="off" onChange={(event) => setName(event.target.value)} onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); onDone(null); } }} />
      <div><button type="submit" className="hx-btn">Save name</button><button type="button" className="hx-btn hx-btn--quiet" onClick={() => onDone(null)}>Cancel</button></div>
      {one.name === undefined ? null : <p className="hx-mol__note">Leave it empty to call it {one.title} again.</p>}
    </form>
  );
}
export function SavedList({ saved, picking, onPicking, naming, onNaming, onOpen, onTest }: { /** Put outside, in the real world. */ onTest: (id: string) => void; saved: Experiments; /** Two are being picked, to be put side by side. */ picking: boolean; onPicking: (on: boolean) => void; /** The one that is being given a name. */ naming: string | null; onNaming: (id: string | null) => void; onOpen: () => void }) {
  const { list, current } = useSaved(saved);
  const [words, setWords] = useState('');
  const [sure, setSure] = useState<string | null>(null);
  const [marked, setMarked] = useState<readonly string[]>([]);
  // The one that is open is most likely one of the two.
  useEffect(() => { setSure(null); if (!picking) return; const open = saved.state.list.find(({ id }) => id === saved.state.current); setMarked(open !== undefined && canBeCompared(open) ? [open.id] : []); }, [picking, saved]);
  const many = list.filter(canBeCompared).length;
  /** Null when none are being picked. */
  const picked = picking && many > 1 ? marked : null;
  const first = picked === null ? undefined : list.find(({ id }) => id === picked[0]);
  const pick = (id: string) => {
    if (picked === null) return;
    if (picked.includes(id)) { setMarked(picked.filter((one) => one !== id)); return; }
    if (picked[0] === undefined) { setMarked([id]); return; }
    onOpen();
    void saved.compare(picked[0], id);
  };
  const keep = useRef<HTMLButtonElement>(null);
  // The safe one has the keyboard, so that Enter twice does not lose anything.
  useEffect(() => { if (sure !== null) keep.current?.focus(); }, [sure]);
  const shown = words.trim() === '' ? list : saved.find(words);
  return (
    <section className="hx-mol__panel hx-mol__savedlist" aria-label="Saved experiments">
      <h2>{picking ? 'Put two side by side' : 'Saved experiments'}</h2>
      {!picking ? null : picked === null ? <p className="hx-mol__compare" role="status">{many === 0 ? 'Do two experiments first, and they can be put side by side here.' : 'You have one. Do another, and the two can be put side by side here.'}</p> : (
        <div className="hx-mol__compare" role="status"><span>{first === undefined ? 'Pick the first one.' : `Now pick what to put beside ${calledOf(first)}.`}</span><button type="button" className="hx-btn hx-btn--quiet" onClick={() => onPicking(false)}>Cancel</button></div>
      )}
      {list.length <= MANY ? null : <input className="hx-input" value={words} onChange={(event) => setWords(event.target.value)} placeholder="Find one, by name or by your notes" aria-label="Find a saved experiment" autoComplete="off" />}
      {shown.length > 0 ? null : <p className="hx-mol__note">{list.length === 0 ? 'There are none yet. Every one you do is saved by itself.' : 'None of them goes by that.'}</p>}
      <ul>
        {shown.map((one) => (
          <li key={one.id}>
            {naming === one.id ? <Naming one={one} onDone={(name) => { onNaming(null); if (name !== null) void saved.rename(one.id, name); }} /> : <>
            <button type="button" className="hx-mol__savedone" aria-current={picked === null && one.id === current} {...(picked === null ? {} : { 'aria-pressed': picked.includes(one.id), disabled: !picked.includes(one.id) && (first === undefined ? !canBeCompared(one) : !comparable(first, one)) })} title={picked !== null && first !== undefined && !picked.includes(one.id) && !comparable(first, one) ? 'It is two already' : one.result ?? undefined} onClick={() => { if (picked !== null) { pick(one.id); return; } onOpen(); void saved.open(one.id); }}>
              <b>{calledOf(one)}</b>
              <small>{one.name === undefined ? '' : `${one.title}. `}{KINDS[one.recipe.kind]}, {whenOf(one.seen)}</small>
              {one.result === null ? null : <small>{one.result}</small>}
              {one.notes === undefined ? null : <small className="hx-mol__savednote">{'\u201c'}{one.notes.trim().split('\n')[0]}{'\u201d'}</small>}
            </button>
            {picked !== null ? null : sure === one.id ? (
              <>
                <button type="button" className="hx-btn" onClick={() => { setSure(null); void saved.remove(one.id); }}>Delete for good</button>
                <button ref={keep} type="button" className="hx-btn hx-btn--quiet" onClick={() => setSure(null)}>Keep</button>
              </>
            ) : (
              <span className="hx-mol__savedacts">
                <button type="button" className="hx-btn hx-btn--quiet" aria-label={`Test ${calledOf(one)} in the real world`} title="Put it to the test in the real world" onClick={() => onTest(one.id)}>Test</button>
                <button type="button" className="hx-btn hx-btn--quiet" aria-label={`Rename ${calledOf(one)}`} onClick={() => { setSure(null); onNaming(one.id); }}>Rename</button>
                <button type="button" className="hx-btn hx-btn--quiet" aria-label={`Delete ${calledOf(one)}`} onClick={() => setSure(one.id)}>Delete</button>
              </span>
            )}
            </>}
          </li>
        ))}
      </ul>
    </section>
  );
}
