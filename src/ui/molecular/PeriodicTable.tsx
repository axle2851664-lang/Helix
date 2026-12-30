import { useMemo, useState, useSyncExternalStore } from 'react';
import { elementRegistry, FAMILIES } from '../../molecular/registry.js';
import { ELEMENTS, findElement, placeOf, type Element } from '../../molecular/elements.js';

const KINDS = Object.keys(FAMILIES);
/** Its colour, from the one place that anything gets one. */
const painted = (one: Element) => { const look = elementRegistry.look(one.symbol); return { '--tile': look?.colour, '--family': look?.family, color: look?.text } as React.CSSProperties; };
/** The two long rows go underneath, as they are usually drawn. */
const cell = (one: Element) => {
  const { period, group } = placeOf(one);
  return group !== null ? { gridRow: period, gridColumn: group } : { gridRow: period + 3, gridColumn: one.z - (period === 6 ? 57 : 89) + 3 };
};

export function PeriodicTable({ chosen, onChoose, onCombine, onClose }: { chosen: string | null; onChoose: (one: Element) => void; onCombine: (one: Element, two: Element) => void; onClose: () => void }) {
  useSyncExternalStore(elementRegistry.subscribe, () => elementRegistry.version);
  const [words, setWords] = useState('');
  const [pairing, setPairing] = useState(false);
  const [first, setFirst] = useState<Element | null>(null);
  const [kind, setKind] = useState<string | null>(null);
  const pick = (one: Element) => {
    if (!pairing) return onChoose(one);
    if (first === null) return setFirst(one);
    onCombine(first, one);
    setFirst(null);
  };
  const fits = useMemo(() => {
    const said = words.trim().toLowerCase();
    return new Set(ELEMENTS.filter((one) => (kind === null || one.kind === kind) && (said === '' || one.name.toLowerCase().includes(said) || one.symbol.toLowerCase() === said || String(one.z) === said || one.kind.toLowerCase().includes(said))).map((one) => one.z));
  }, [words, kind]);
  return (
    <section className="hx-table" aria-label="Periodic table">
      <form
        className="hx-table__top"
        onSubmit={(event) => {
          event.preventDefault();
          const one = findElement(words) ?? ELEMENTS.find((each) => fits.has(each.z));
          if (one !== undefined && words.trim() !== '') pick(one);
        }}
      >
        <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={pairing} onClick={() => { setPairing(!pairing); setFirst(null); }}>Combine two</button>
        <input className="hx-input" autoFocus value={words} onChange={(event) => setWords(event.target.value)} placeholder="Find an element by name, symbol, number or kind" aria-label="Find an element" />
        <button type="button" className="hx-btn hx-btn--quiet" onClick={onClose}>Close</button>
      </form>
      {!pairing ? null : <p className="hx-table__says" role="status">{first === null ? 'Pick the first element.' : `${first.name} and\u2026 pick the second.`}</p>}
      <div className="hx-table__grid" onKeyDown={(event) => { if (event.key === 'Escape') onClose(); }}>
        {ELEMENTS.map((one) => (
          <button key={one.z} type="button" className="hx-table__cell" data-symbol={one.symbol} style={{ ...cell(one), ...painted(one) }} data-out={fits.has(one.z) ? undefined : ''} aria-pressed={chosen === one.symbol || first?.symbol === one.symbol} aria-label={`${one.name}, ${one.symbol}, number ${one.z}`} title={`${one.name}: ${one.kind}`} onClick={() => pick(one)}>
            <small>{one.z}</small>
            <b>{one.symbol}</b>
            <span>{one.name}</span>
          </button>
        ))}
        <span className="hx-table__gap" style={{ gridRow: 6, gridColumn: 3 }}>57–71</span>
        <span className="hx-table__gap" style={{ gridRow: 7, gridColumn: 3 }}>89–103</span>
      </div>
      <div className="hx-table__kinds" role="group" aria-label="Kinds of element">
        {KINDS.map((one) => (
          <button key={one} type="button" className="hx-table__kind" style={{ '--family': FAMILIES[one] } as React.CSSProperties} aria-pressed={kind === one} onClick={() => setKind(kind === one ? null : one)}>{one}</button>
        ))}
      </div>
    </section>
  );
}
