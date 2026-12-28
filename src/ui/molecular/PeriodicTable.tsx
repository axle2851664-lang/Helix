import { useMemo, useState } from 'react';
import { ELEMENTS, findElement, placeOf, type Element } from '../../molecular/elements.js';

const KINDS = ['Nonmetal', 'Halogen', 'Noble gas', 'Metalloid', 'Post-transition metal', 'Alkali metal', 'Alkaline earth metal', 'Transition metal', 'Lanthanide', 'Actinide'] as const;
const slug = (kind: string) => kind.toLowerCase().replace(/[^a-z]+/g, '-');
/** The two long rows go underneath, as they are usually drawn. */
const cell = (one: Element) => {
  const { period, group } = placeOf(one);
  return group !== null ? { gridRow: period, gridColumn: group } : { gridRow: period + 3, gridColumn: one.z - (period === 6 ? 57 : 89) + 3 };
};

export function PeriodicTable({ chosen, onChoose, onClose }: { chosen: string | null; onChoose: (one: Element) => void; onClose: () => void }) {
  const [words, setWords] = useState('');
  const [kind, setKind] = useState<string | null>(null);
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
          if (one !== undefined && words.trim() !== '') onChoose(one);
        }}
      >
        <input className="hx-input" autoFocus value={words} onChange={(event) => setWords(event.target.value)} placeholder="Find an element by name, symbol, number or kind" aria-label="Find an element" />
        <button type="button" className="hx-btn hx-btn--quiet" onClick={onClose}>Close</button>
      </form>
      <div className="hx-table__grid" onKeyDown={(event) => { if (event.key === 'Escape') onClose(); }}>
        {ELEMENTS.map((one) => (
          <button key={one.z} type="button" className={`hx-table__cell hx-table__cell--${slug(one.kind)}`} style={cell(one)} data-out={fits.has(one.z) ? undefined : ''} aria-pressed={chosen === one.symbol} aria-label={`${one.name}, ${one.symbol}, number ${one.z}`} title={`${one.name}: ${one.kind}`} onClick={() => onChoose(one)}>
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
          <button key={one} type="button" className={`hx-table__kind hx-table__cell--${slug(one)}`} aria-pressed={kind === one} onClick={() => setKind(kind === one ? null : one)}>{one}</button>
        ))}
      </div>
    </section>
  );
}
