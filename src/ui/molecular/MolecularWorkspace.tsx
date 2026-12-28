import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { Group } from '../../molecular/groups.js';
import { SAMPLES } from '../../molecular/samples.js';
import { useSettings, useVictor } from '../VictorProvider.js';
import { MoleculeView, type MoleculeViewHandle } from './MoleculeView.js';
import type { Style } from './painter.js';
import { readsAsReaction } from '../../molecular/reactions.js';
import { asked } from '../../molecular/ask.js';
import { ReactionStage } from './ReactionStage.js';
import { ComparisonStage } from './ComparisonStage.js';
import { comparing } from '../../molecular/ask.js';
import { swapsFor } from '../../molecular/change.js';
import { AtomPanel, BondPanel, ChangePanel, ElementPanel, Formula, From, MeasurePanel, MoleculePanel, ReactionPanel, titleFormula } from './panels.js';
import { PeriodicTable } from './PeriodicTable.js';

const REACTIONS = ['sodium + water', 'methane + oxygen', 'vinegar + baking soda', 'silver nitrate + sodium chloride', 'iron + copper(II) sulfate', 'nitrogen + hydrogen', 'water vs methane', 'ethanol vs methanol', 'sodium vs neon'];
const STYLES: ReadonlyArray<readonly [Style, string]> = [['ball', 'Ball and stick'], ['space', 'Space-filling'], ['stick', 'Sticks'], ['wire', 'Wireframe']];
/** Past this many atoms balls are a crowd, and sticks can be read. */
const MANY = 250;

/**
 * Victor Molecular. A molecule fills the window, with what is known of it down
 * the side and where each thing is known from beside it.
 */
export function MolecularWorkspace() {
  const { lab } = useVictor();
  const { reduceMotion } = useSettings(['reduceMotion']);
  const { subject, reaction, comparison, change, looking, error } = useSyncExternalStore(lab.subscribe, () => lab.state);
  const [words, setWords] = useState('');
  const [table, setTable] = useState(false);
  const [chosenStyle, setStyle] = useState<Style | null>(null);
  const [names, setNames] = useState(false);
  const [measures, setMeasures] = useState(false);
  const [spinning, setSpinning] = useState(false);
  const [atoms, setAtoms] = useState<readonly number[]>([]);
  const [bond, setBond] = useState<number | null>(null);
  const [part, setPart] = useState<Group | null>(null);
  const [cannot, setCannot] = useState<string | null>(null);
  const view = useRef<MoleculeViewHandle>(null);
  // What is shown is what it was changed into, where it has been.
  const molecule = change?.to ?? subject?.molecule ?? null;

  // Something to look at when it is first opened, and not an empty room.
  useEffect(() => { if (lab.state.subject === null && lab.state.reaction === null && lab.state.comparison === null && lab.state.looking === null) void lab.open('caffeine').catch(() => undefined); }, [lab]);
  useEffect(() => { setAtoms([]); setBond(null); setPart(null); setStyle(null); }, [subject?.molecule]);
  const open = (name: string) => {
    setTable(false);
    setWords('');
    const it = asked(name);
    const several = comparing(name);
    void (several !== null ? lab.compare(several) : it !== null && 'react' in it ? lab.react(it.react) : readsAsReaction(name) ? lab.react(name) : lab.open(name)).catch(() => undefined);
  };
  const style = chosenStyle ?? ((molecule?.atoms.length ?? 0) > MANY ? 'stick' : 'ball');
  const lit = useMemo(() => (part === null ? null : new Set(part.atoms)), [part]);
  useEffect(() => { setCannot(null); }, [reaction, comparison]);
  const views = useRef<Array<MoleculeViewHandle | null>>([]);
  const formula = subject === null ? null : titleFormula(subject);

  return (
    <div className="hx-mol">
      {molecule === null || cannot !== null ? null : (
        <MoleculeView
          ref={view} molecule={molecule} style={style} atoms={atoms} bond={bond} part={lit} {...(change?.to == null ? {} : { glow: change.lit })} names={names} measures={measures} spinning={spinning} still={reduceMotion} inset={360} onFail={setCannot}
          onPick={(hit, also) => {
            if (hit === null) { setAtoms([]); setBond(null); return; }
            if ('bond' in hit) { setAtoms([]); setBond(hit.bond); return; }
            setBond(null);
            // One after another with shift: two for a distance, three for an angle.
            setAtoms((had) => (!also ? [hit.atom] : had.includes(hit.atom) ? had.filter((one) => one !== hit.atom) : [...had, hit.atom].slice(-3)));
          }}
        />
      )}
      {reaction === null || cannot !== null ? null : <ReactionStage reaction={reaction.of} scene={reaction.scene} style={style} names={names} still={reduceMotion} onFail={setCannot} view={view} />}
      {comparison === null || cannot !== null ? null : <ComparisonStage it={comparison} style={chosenStyle} names={names} spinning={spinning} still={reduceMotion} handles={views} onOpen={open} onFail={setCannot} />}
      {cannot === null ? null : <p className="hx-mol__empty" role="alert">{cannot} What is known about it is still here.</p>}
      {subject !== null && molecule === null ? <p className="hx-mol__empty">{subject.trouble}</p> : null}

      <div className="hx-mol__side">
        <form className="hx-galaxy__find" onSubmit={(event) => { event.preventDefault(); if (words.trim() !== '') open(words); }}>
          <input className="hx-input" value={words} onChange={(event) => setWords(event.target.value)} placeholder="A molecule, sodium + water, or water vs ammonia" aria-label="Find a molecule, formula or element, or a reaction" list="hx-mol-samples" />
          <datalist id="hx-mol-samples">{REACTIONS.map((one) => <option key={one} value={one} />)}{SAMPLES.map((one) => <option key={one.name} value={one.name} />)}</datalist>
          <button type="submit" className="hx-btn">Show</button>
        </form>
        {looking === null ? null : <p className="hx-mol__status" role="status">Looking up {looking}{'\u2026'}</p>}
        {error === null ? null : <p className="hx-mol__status hx-mol__status--bad" role="alert">{error}</p>}
        {comparison === null ? null : (
          <section className="hx-mol__panel" aria-label="In short">
            <h2>{comparison.subjects.map((one) => one.title).join(' and ')}</h2>
            {comparison.held === null ? null : <p className="hx-mol__warn">{comparison.held}</p>}
            {comparison.reasons.map((one) => <p key={one} className="hx-mol__text">{one}</p>)}
            {comparison.reasons.length === 0 ? <p className="hx-mol__note">I have nothing to add to the table.</p> : <From source={{ origin: 'theory', name: 'worked out from the structures and measurements' }} />}
            {comparison.subjects.some((one) => one.facts === null) ? <p className="hx-mol__note" role="status">Asking PubChem for more{'\u2026'}</p> : null}
            {comparison.subjects.map((one) => (one.trouble === undefined ? null : <p key={one.title} className="hx-mol__note">{one.title}: {one.trouble}</p>))}
          </section>
        )}
        {reaction === null ? null : <section className="hx-mol__panel" aria-label="About the reaction"><h2>{reaction.of.reactants.map(({ of }) => of.name).join(' + ') || 'Reaction'}</h2><ReactionPanel it={reaction.of} scene={reaction.scene} onOpen={open} /></section>}
        {subject === null ? null : (
          <section className="hx-mol__panel" aria-label="About it">
            <h2>{subject.title}{formula === null ? null : <small><Formula text={formula} /></small>}</h2>
            {change === null ? null : <ChangePanel it={change} onBack={() => { lab.putBack(); setAtoms([]); }} />}
            {molecule !== null && atoms.length === 1 ? <div className="hx-mol__pick"><AtomPanel molecule={molecule} at={atoms[0] ?? 0} swaps={swapsFor(molecule.atoms[atoms[0] ?? 0]?.symbol ?? '')} onSwap={(symbol) => { lab.change(atoms[0] ?? 0, symbol); setAtoms([]); }} /></div> : null}
            {molecule !== null && atoms.length > 1 ? <div className="hx-mol__pick"><MeasurePanel molecule={molecule} atoms={atoms} /></div> : null}
            {molecule !== null && bond !== null ? <div className="hx-mol__pick"><BondPanel molecule={molecule} at={bond} /></div> : null}
            {change?.to != null || subject.element !== null ? null : <MoleculePanel subject={subject} part={part} onPart={setPart} />}
            {subject.element === null ? null : (
              <>
                <ElementPanel element={subject.element} />
                {molecule === null ? <p className="hx-mol__note">{subject.trouble}</p> : <><h3 className="hx-mol__head">What is shown</h3><p className="hx-mol__note">{molecule.name}{molecule.lattice === undefined ? '' : `: ${molecule.lattice}`}. {molecule.shape.note}</p><From source={molecule.shape} /></>}
              </>
            )}
          </section>
        )}
      </div>

      {table ? <PeriodicTable chosen={subject?.element?.symbol ?? null} onChoose={(one) => open(one.name)} onClose={() => setTable(false)} /> : null}

      <div className="hx-spatial__bar hx-mol__bar">
        <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={table} onClick={() => setTable(!table)}>Elements</button>
        <span className="hx-mol__rule" />
        {STYLES.map(([id, label]) => <button key={id} type="button" className="hx-btn hx-btn--quiet" aria-pressed={(comparison !== null ? chosenStyle ?? 'ball' : style) === id} onClick={() => setStyle(id)}>{label}</button>)}
        <span className="hx-mol__rule" />
        <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={names} onClick={() => setNames(!names)}>Names</button>
        <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={measures} disabled={molecule === null || molecule.flat === true || molecule.atoms.length > 40} title={(molecule?.atoms.length ?? 0) > 40 ? 'There are too many to read. Click a bond instead.' : 'The length of every bond'} onClick={() => setMeasures(!measures)}>Lengths</button>
        <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={spinning} disabled={reduceMotion} onClick={() => setSpinning(!spinning)}>Spin</button>
        <button type="button" className="hx-btn hx-btn--quiet" onClick={() => { view.current?.fit(); if (comparison !== null) for (const one of views.current) one?.fit(); }}>Reset</button>
      </div>
      {molecule === null ? null : <p className="hx-mol__hint">Drag to turn, scroll to come closer, right-drag to slide, Shift-drag to roll. Click an atom or a bond; Shift-click two or three atoms to measure.</p>}
    </div>
  );
}
