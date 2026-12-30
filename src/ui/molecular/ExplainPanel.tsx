import { unbroken, type Section } from '../../molecular/explain.js';
import { LEVELS, LEVEL_NAMES, type Level } from '../../molecular/levels.js';
import { Formula, From } from './panels.js';

const WHAT: Readonly<Record<Level, string>> = { simple: 'Everyday words', educational: 'As a good textbook', advanced: 'From atoms and electrons', technical: 'With the maths, what is assumed, and references' };
/** How deep. Kept, so whatever is opened next is explained the same way. */
export function LevelPicker({ level, onLevel }: { level: Level; onLevel: (level: Level) => void }) {
  return (
    <div className="hx-mol__levels" role="group" aria-label="How deep to explain">
      {LEVELS.map((one) => <button key={one} type="button" className="hx-btn hx-btn--quiet" aria-pressed={level === one} title={WHAT[one]} onClick={() => onLevel(one)}>{LEVEL_NAMES[one]}</button>)}
    </div>
  );
}
const LINK = /(https?:\/\/\S+)$/;
/** A line as it is, but with a link that can be pressed at its end. */
function Line({ text }: { text: string }) {
  const url = LINK.exec(text)?.[1];
  return url === undefined ? <>{unbroken(text)}</> : <><a href={url} target="_blank" rel="noreferrer">{text.slice(0, -url.length).replace(/:\s*$/, '')}</a></>;
}
export function Explained({ sections }: { sections: readonly Section[] }) {
  return (
    <>
      {sections.map((one, i) => {
        // The same source over and over is noise. It is said under the last of a run.
        const next = sections[i + 1]?.source;
        const said = one.source !== null && (next?.name !== one.source.name || next.url !== one.source.url);
        return (
          <div key={`${one.head}${i}`} className={one.head === 'Safety' ? 'hx-mol__said hx-mol__said--care' : 'hx-mol__said'}>
            <h3 className="hx-mol__head">{one.head}</h3>
            {one.list === true ? <ul className="hx-mol__list">{one.lines.map((line) => <li key={line}><Line text={line} /></li>)}</ul> : <p className={one.head === 'Equation' ? 'hx-mol__net' : 'hx-mol__text'}>{one.head === 'Equation' ? <Formula text={one.lines.join(' ')} /> : unbroken(one.lines.join(' '))}</p>}
            {said && one.source !== null ? <From source={one.source} /> : null}
          </div>
        );
      })}
    </>
  );
}
