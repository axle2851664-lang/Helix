import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { KINDS, type Experiments } from '../../molecular/saved/Experiments.js';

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
export function SavedBar({ saved, listing, onNew, onList }: { saved: Experiments; listing: boolean; onNew: () => void; onList: () => void }) {
  const { list, savedAt, opening, trouble, current } = useSaved(saved);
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
              : savedAt === null ? null : <p className="hx-mol__savedwhen">Saved by itself, {whenOf(savedAt)}</p>}
    </>
  );
}

export function SavedList({ saved, onOpen }: { saved: Experiments; onOpen: () => void }) {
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
            <button type="button" className="hx-mol__savedone" aria-current={one.id === current} title={one.result ?? undefined} onClick={() => { onOpen(); void saved.open(one.id); }}>
              <b>{one.title}</b>
              <small>{KINDS[one.recipe.kind]}, {whenOf(one.seen)}</small>
              {one.result === null ? null : <small>{one.result}</small>}
            </button>
            {sure === one.id ? (
              <>
                <button type="button" className="hx-btn" onClick={() => { setSure(null); void saved.remove(one.id); }}>Delete for good</button>
                <button ref={keep} type="button" className="hx-btn hx-btn--quiet" onClick={() => setSure(null)}>Keep</button>
              </>
            ) : <button type="button" className="hx-btn hx-btn--quiet" aria-label={`Delete ${one.title}`} onClick={() => setSure(one.id)}>Delete</button>}
          </li>
        ))}
      </ul>
    </section>
  );
}
