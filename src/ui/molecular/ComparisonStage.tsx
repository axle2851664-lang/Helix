import { useMemo, useState } from 'react';
import { atLevel, type Comparison } from '../../molecular/compare.js';
import { LEVEL_NAMES, type Level } from '../../molecular/levels.js';
import { labelsFor, type Label, type LabelMode } from '../../molecular/labels.js';
import { MoleculeView, type MoleculeViewHandle, type Together } from './MoleculeView.js';
import type { Style } from './painter.js';
import { extentOf } from './turning.js';
import { Formula, From, titleFormula } from './panels.js';

const NONE: readonly number[] = [];
const MANY = 250;
/** Each by the others, facing the same way and at the same scale, with what differs lit up and the figures under them. */
const NO_LABELS: readonly Label[] = [];
export function ComparisonStage({ it, level, onLevel, style, labels, spinning, still, handles, onOpen, onFail }: { it: Comparison; level: Level; onLevel: (level: Level) => void; style: Style | null; labels: LabelMode; spinning: boolean; still: boolean; handles: React.RefObject<Array<MoleculeViewHandle | null>>; onOpen: (name: string) => void; onFail: (why: string) => void }) {
  const [lit, setLit] = useState(true);
  const [all, setAll] = useState(true);
  const [picked, setPicked] = useState<{ of: number; atoms: readonly number[]; bond: number | null }>({ of: -1, atoms: NONE, bond: null });
  const { together, alike } = useMemo(() => {
    const reaches = it.molecules.flatMap((one) => (one === null ? [] : [extentOf(one).reach]));
    // One atom at the scale of a crystal is a speck, so then each has its own.
    const same = Math.max(...reaches) / Math.min(...reaches) < 2.4;
    return { together: { turn: null, reach: same ? Math.max(...reaches) : 0 } satisfies Together as Together, alike: same };
  }, [it.molecules]);
  const written = useMemo(() => it.molecules.map((one, i) => (one === null ? [] : labelsFor(one, labels, { title: it.subjects[i]?.title ?? one.name, formula: null }))), [it.molecules, it.subjects, labels]);
  const told = useMemo(() => atLevel(it, level), [it, level]);
  const rows = all ? told.rows : told.rows.filter((row) => row.differs);
  const columns = { gridTemplateColumns: `repeat(${it.subjects.length}, minmax(0, 1fr))` };
  const differs = it.only.some((one) => one.size > 0);
  return (
    <div className="hx-versus">
      <div className="hx-versus__models" style={columns}>
        {it.subjects.map((subject, i) => {
          const molecule = it.molecules[i] ?? null;
          const formula = titleFormula(subject);
          return (
            <div key={i} className="hx-versus__cell">
              {molecule === null ? <p className="hx-mol__note">{subject.trouble ?? 'There is no model of this.'}</p> : (
                <MoleculeView
                  ref={(one) => { handles.current[i] = one; }} molecule={molecule} together={together} style={style ?? (molecule.atoms.length > MANY ? 'stick' : 'ball')} atoms={picked.of === i ? picked.atoms : NONE} bond={picked.of === i ? picked.bond : null} part={null} labels={written[i] ?? NO_LABELS} measures={false} spinning={spinning} still={still} inset={0} onFail={onFail}
                  {...(lit && it.only[i] !== undefined ? { glow: it.only[i] } : {})}
                  onPick={(hit, also) => setPicked((had) => (hit === null ? { of: -1, atoms: NONE, bond: null } : 'bond' in hit ? { of: i, atoms: NONE, bond: hit.bond } : { of: i, bond: null, atoms: also && had.of === i ? [...had.atoms.filter((one) => one !== hit.atom), hit.atom].slice(-3) : [hit.atom] }))}
                />
              )}
              <h2><button type="button" onClick={() => onOpen(subject.title)} title={`Open ${subject.title} by itself`}>{subject.title}</button>{formula === null ? null : <small><Formula text={formula} /></small>}</h2>
            </div>
          );
        })}
      </div>
      <div className="hx-versus__tools">
        {differs ? <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={lit} onClick={() => setLit(!lit)}>Light up what differs</button> : null}
        <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={!all} onClick={() => setAll(!all)}>Only the differences</button>
        {told.more === null ? null : <button type="button" className="hx-btn hx-btn--quiet" onClick={() => onLevel((told.more as { at: Level }).at)}>{told.more.lines} more at {LEVEL_NAMES[told.more.at]}</button>}
        {alike ? null : <span className="hx-mol__note">Not drawn to the same scale.</span>}
      </div>
      <div className="hx-versus__table" tabIndex={0} aria-label="Side by side">
        <table>
          <thead><tr><th scope="col"><span className="hx-visually-hidden">What</span></th>{it.subjects.map((one, i) => <th key={i} scope="col">{one.title}</th>)}<th scope="col" className="hx-versus__from">From</th></tr></thead>
          <tbody>
            {rows.map((row) => {
              const sources = new Map(row.cells.flatMap((one) => (one === null ? [] : [[one.source.name, one.source] as const])));
              const [only] = sources.size === 1 ? [...sources.values()] : [];
              return <tr key={row.what} data-differs={row.differs ? '' : undefined}>
                <th scope="row">{row.what}</th>
                {row.cells.map((one, i) => <td key={i}>{one === null ? <span className="hx-mol__note">Not known</span> : <>{row.what === 'Formula' ? <Formula text={one.text} /> : one.text}{only === undefined ? <> <From source={one.source} /></> : null}</>}</td>)}
                <td>{only === undefined ? null : <From source={only} />}</td>
              </tr>;
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
