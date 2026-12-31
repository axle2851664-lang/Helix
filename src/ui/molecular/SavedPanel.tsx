import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { calledOf, KINDS, type Experiment, type Experiments } from '../../molecular/saved/Experiments.js';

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
export function SavedBar({ saved, listing, onNew, onList, onRename }: { saved: Experiments; listing: boolean; onNew: () => void; onList: () => void; onRename: (id: string) => void }) {
  const { list, savedAt, opening, trouble, current } = useSaved(saved);
  const mine = list.find((one) => one.id === current);
  return (
    <>
      <div className="hx-mol__savedbar">
        <button type="button" className="hx-btn" title="Clear the bench. What is on it stays saved." onClick={onNew}>New experiment</button>
        <button type="button" className="hx-btn hx-btn--quiet" aria-expanded={listing} disabled={list.length === 0} title={list.length === 0 ? 'Every experiment you do is saved here by itself' : 'All of your experiments'} onClick={onList}>{list.length === 0 ? 'Saved' : `Saved (${list.length})`}</button>
      </div>
      {trouble !== null ? <p className="hx-mol__savedwhen" data-bad="true" role="alert">{trouble}</p>
        : opening !== null ? <p className="hx-mol__savedwhen" role="status">Opening {opening}{'\u2026'}</p>
          : current === null ? null
            : !saved.lasting ? <p className="hx-mol__savedwhen" data-bad="true">Only until Victor is closed. He cannot reach his storage.</p>
              : savedAt === null ? null : <p className="hx-mol__savedwhen">{mine?.name === undefined ? null : <b>{mine.name}</b>}<span>Saved by itself, {whenOf(savedAt)}</span>{listing ? null : <button type="button" onClick={() => onRename(current)}>Rename</button>}</p>}
    </>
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
export function SavedList({ saved, naming, onNaming, onOpen }: { saved: Experiments; /** The one that is being given a name. */ naming: string | null; onNaming: (id: string | null) => void; onOpen: () => void }) {
  const { list, current } = useSaved(saved);
  const [words, setWords] = useState('');
  const [sure, setSure] = useState<string | null>(null);
  const keep = useRef<HTMLButtonElement>(null);
  // The safe one has the keyboard, so that Enter twice does not lose anything.
  useEffect(() => { if (sure !== null) keep.current?.focus(); }, [sure]);
  const shown = words.trim() === '' ? list : saved.find(words);
  return (
    <section className="hx-mol__panel hx-mol__savedlist" aria-label="Saved experiments">
      <h2>Saved experiments</h2>
      {list.length <= MANY ? null : <input className="hx-input" value={words} onChange={(event) => setWords(event.target.value)} placeholder="Find one" aria-label="Find a saved experiment" autoComplete="off" />}
      {shown.length > 0 ? null : <p className="hx-mol__note">{list.length === 0 ? 'There are none yet. Every one you do is saved by itself.' : 'None of them goes by that.'}</p>}
      <ul>
        {shown.map((one) => (
          <li key={one.id}>
            {naming === one.id ? <Naming one={one} onDone={(name) => { onNaming(null); if (name !== null) void saved.rename(one.id, name); }} /> : <>
            <button type="button" className="hx-mol__savedone" aria-current={one.id === current} title={one.result ?? undefined} onClick={() => { onOpen(); void saved.open(one.id); }}>
              <b>{calledOf(one)}</b>
              <small>{one.name === undefined ? '' : `${one.title}. `}{KINDS[one.recipe.kind]}, {whenOf(one.seen)}</small>
              {one.result === null ? null : <small>{one.result}</small>}
            </button>
            {sure === one.id ? (
              <>
                <button type="button" className="hx-btn" onClick={() => { setSure(null); void saved.remove(one.id); }}>Delete for good</button>
                <button ref={keep} type="button" className="hx-btn hx-btn--quiet" onClick={() => setSure(null)}>Keep</button>
              </>
            ) : (
              <span className="hx-mol__savedacts">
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
