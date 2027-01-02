import { midway } from '../../molecular/md/plan.js';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { Group } from '../../molecular/groups.js';
import { useSettings, useVictor } from '../VictorProvider.js';
import { MoleculeView, type MoleculeViewHandle } from './MoleculeView.js';
import type { Style } from './painter.js';
import { readsAsReaction } from '../../molecular/reactions.js';
import { asked } from '../../molecular/ask.js';
import { cannotSolve } from '../../molecular/quantum/describe.js';
import { ElectronPanel, useElectrons } from './ElectronPanel.js';
import { Explained, LevelPicker } from './ExplainPanel.js';
import type { Turn } from '../chat/useTurn.js';
import { AskBox } from './AskBox.js';
import { LabelMenu } from './LabelMenu.js';
import { labelsFor } from '../../molecular/labels.js';
import { elementRegistry } from '../../molecular/registry.js';
import { depthOf } from '../../molecular/levels.js';
import { explain, explainReaction, newestFirst } from '../../molecular/explain.js';
import { momentOfReaction } from '../../molecular/aware/moment.js';
import type { ReactionPlay } from '../../molecular/aware/ReactionPlay.js';
import { MomentPanel } from './MomentPanel.js';
import { RealPanel, RealStage, ScaleSwitch } from './RealStage.js';
import { askedOutside } from '../../molecular/outdoors/asking.js';
import { askedReal } from '../../molecular/real/asking.js';
import { askedSaved } from '../../molecular/saved/asking.js';
import { Notes, SavedBar, SavedList } from './SavedPanel.js';
import { OutsidePanel, OutsideTitle, OutsideStage, TestBox } from './OutsideStage.js';
import { PairPanel, PairStage } from './PairStage.js';
import { FilingSheet } from './FilingSheet.js';
import { MixForm, MixPanel, MixStage } from './MixStage.js';
import { askedMix } from '../../molecular/mix/asking.js';
import { askedFor } from '../../molecular/mix/Mix.js';
import { YardPanel, YardStage } from './YardStage.js';
import { ReactionStage } from './ReactionStage.js';
import { SimulationPanel, SimulationStage } from './SimulationStage.js';
import { atLevel } from '../../molecular/compare.js';
import { ComparisonStage } from './ComparisonStage.js';
import { askedOfMoment } from '../../molecular/aware/moment.js';
import { comparing, electronsOf, playbackAsked, explaining, toSimulate } from '../../molecular/ask.js';
import { swapsFor } from '../../molecular/change.js';
import { AtomPanel, BondPanel, ChangePanel, CombinationPanel, ElementPanel, Formula, From, MeasurePanel, MoleculePanel, ReactionPanel, titleFormula } from './panels.js';
import { PeriodicTable } from './PeriodicTable.js';

/** By itself, so that the picture moving on does not draw the whole screen again. */
function ReactionMoment({ play, depth }: { play: ReactionPlay; depth: number }) {
  useSyncExternalStore(play.subscribe, () => `${play.stage}${play.playing}${play.playing ? '' : play.at}`);
  return <MomentPanel moment={momentOfReaction(play)} depth={depth} onSeek={(at) => play.seek(at)} />;
}
const ROOM = 350;
const STYLES: ReadonlyArray<readonly [Style, string]> = [['ball', 'Ball and stick'], ['space', 'Space-filling'], ['stick', 'Sticks'], ['wire', 'Wireframe']];
/** Past this many atoms balls are a crowd, and sticks can be read. */
const MANY = 250;

/**
 * Victor Molecular. A molecule fills the window, with what is known of it down
 * the side and where each thing is known from beside it.
 */
export function MolecularWorkspace({ turn, conversationId }: { turn: Turn; conversationId: string | null }) {
  const { lab, settings, experiments, filing, bus, spatialDesk } = useVictor();
  /** What is on the bench and could stand in Spatial, to be moved about by hand. */
  const [sent, setSent] = useState<string | null>(null);
  const { rows } = useSyncExternalStore(filing.subscribe, () => filing.state);
  const { reduceMotion, moleculeLabels } = useSettings(['reduceMotion', 'chemistryLevel', 'moleculeLabels']);
  useSyncExternalStore(elementRegistry.subscribe, () => elementRegistry.version);
  const { subject, reaction, comparison, change, combination, simulation, electrons, real, trial, yard, mix, form, pair, scale, looking, error } = useSyncExternalStore(lab.subscribe, () => lab.state);
  const kept = useSyncExternalStore(experiments.subscribe, () => experiments.state);
  const [listing, setListing] = useState(false);
  /** The one whose notes are open, so that they close with it. */
  const [notesOf, setNotesOf] = useState<string | null>(null);
  const noting = notesOf !== null && notesOf === kept.current;
  /** Two are being picked out of the list, to be put side by side. */
  const [picking, setPicking] = useState(false);
  const [naming, setNaming] = useState<string | null>(null);
  const find = useRef<HTMLInputElement>(null);
  const [words, setWords] = useState('');
  const [table, setTable] = useState(false);
  const [chosenStyle, setStyle] = useState<Style | null>(null);
  /** An answer is up at the right, and the molecule moves over for it. */
  const [answered, setAnswered] = useState(false);
  const [unread, setUnread] = useState({ left: 0, behind: 0 });
  const counted = useCallback((left: number, behind: number) => setUnread({ left, behind }), []);
  const [measures, setMeasures] = useState(false);
  const [spinning, setSpinning] = useState(false);
  const [atoms, setAtoms] = useState<readonly number[]>([]);
  const [bond, setBond] = useState<number | null>(null);
  const [part, setPart] = useState<Group | null>(null);
  const [cannot, setCannot] = useState<string | null>(null);
  const view = useRef<MoleculeViewHandle>(null);
  // What is shown is what it was changed into, where it has been.
  const molecule = change?.to ?? subject?.molecule ?? null;
  const world = (trial !== null || yard !== null) && scale === 'world';
  /** They want something tested, and nothing that is open can be. */
  const [testing, setTesting] = useState(false);
  useEffect(() => { if (world) setTesting(false); }, [world]);
  const mixing = mix !== null && scale === 'mix';
  /** Something else than its atoms is looked at. */
  const life = (real !== null && scale === 'life') || world || mixing;
  const has = [
    ...(mix !== null ? ['mix' as const] : []),
    ...(simulation !== null || reaction !== null || subject !== null || pair !== null || comparison !== null || combination !== null || mix !== null || (real !== null && real.it.stages.length > 0 && real.it.atoms) || (real === null && trial?.chain != null) ? ['atoms' as const] : []),
    ...(real !== null ? ['life' as const] : []), 
    // Always there. What cannot be tested is told why, and they are asked for something that can.
    'world' as const,
  ];
  const seen = useElectrons(electrons);
  const { level } = lab;
  const depth = depthOf(level);
  const said = useMemo(() => (reaction !== null ? newestFirst(explainReaction(reaction.of, level), level) : subject === null || change?.to != null ? [] : newestFirst(explain(subject, level, electrons?.answer ?? null), level)), [reaction, subject, change, level, electrons, seen]);
  const noElectrons = useMemo(() => (molecule === null ? 'Open a molecule first.' : cannotSolve(molecule)), [molecule]);

  // Where it was left, and the very first time something to look at.
  useEffect(() => { void experiments.reopen(); }, [experiments]);
  useEffect(() => { setAtoms([]); setBond(null); setPart(null); setStyle(null); }, [subject?.molecule]);
  const open = (name: string) => {
    setTesting(false);
    setListing(false);
    setTable(false);
    setWords('');
    // A question typed in the box for names is still a question.
    if (askedOfMoment(name) !== null || playbackAsked(name) !== null || askedReal(name) !== null || askedSaved(name, true)?.do === 'compare' || askedOutside(name, trial !== null || yard !== null, world) !== null) { void turn.send(name); return; }
    const cloud = electronsOf(name);
    if (cloud !== null) { void lab.electrons(cloud.name, cloud.which).catch(() => undefined); return; }
    const told = explaining(name);
    if (told !== null) { void lab.explain(told.name, told.level).catch(() => undefined); return; }
    const it = asked(name);
    const several = comparing(name);
    const box = several === null ? toSimulate(name) : null;
    // One the box cannot hold may still be something the rules can answer.
    const instead = (error: unknown) => (it !== null && 'react' in it ? lab.react(it.react) : Promise.reject(error instanceof Error ? error : new Error(String(error))));
    const wanted = askedMix(name);
    if (wanted !== null) { lab.ask(wanted); return; }
    if (box !== null && settings.get('formFirst')) { lab.ask(askedFor([box.put, box.into])); return; }
    void (box !== null ? lab.simulate(box.put, box.into, box.rule?.why ?? null).catch(instead) : several !== null ? lab.compare(several) : it !== null && 'react' in it ? lab.react(it.react) : readsAsReaction(name) ? lab.react(name) : lab.open(name)).catch(() => undefined);
  };
  const style = chosenStyle ?? ((molecule?.atoms.length ?? 0) > MANY ? 'stick' : 'ball');
  const lit = useMemo(() => (part === null ? null : new Set(part.atoms)), [part]);
  // Something else has been opened, which may well be drawn where the last was not.
  useEffect(() => { setCannot(null); }, [reaction, comparison, simulation, molecule]);
  const views = useRef<Array<MoleculeViewHandle | null>>([]);
  const formula = subject === null ? null : titleFormula(subject);
  const title = change?.to?.name ?? subject?.title;
  const written = useMemo(() => (molecule === null ? [] : labelsFor(molecule, moleculeLabels, { ...(title === undefined ? {} : { title }), formula })), [molecule, moleculeLabels, title, formula]);

  return (
    <div className="hx-mol">
      {molecule === null || world || cannot !== null ? null : (
        <MoleculeView
          ref={view} molecule={molecule} style={style} atoms={atoms} bond={bond} part={lit} {...(change?.to == null ? {} : { glow: change.lit })} skin={electrons?.skin ?? null} labels={written} onLabels={counted} measures={measures} spinning={spinning} still={reduceMotion} inset={360} insetRight={answered ? ROOM : 0} onFail={setCannot}
          onPick={(hit, also) => {
            if (hit === null) { setAtoms([]); setBond(null); return; }
            if ('bond' in hit) { setAtoms([]); setBond(hit.bond); return; }
            setBond(null);
            // One after another with shift: two for a distance, three for an angle.
            setAtoms((had) => (!also ? [hit.atom] : had.includes(hit.atom) ? had.filter((one) => one !== hit.atom) : [...had, hit.atom].slice(-3)));
          }}
        />
      )}
      {pair === null || world ? null : <PairStage pair={pair} inset={360} insetRight={answered ? ROOM : 0} still={reduceMotion} style={chosenStyle} />}
      {!mixing ? null : <MixStage mix={mix} inset={360} insetRight={answered ? ROOM : 0} still={reduceMotion} />}
      {trial === null || !world ? null : <OutsideStage trial={trial} inset={360} insetRight={answered ? ROOM : 0} still={reduceMotion} style={style} onPull={() => lab.pull(true)} />}
      {yard === null || !world ? null : <YardStage onHang={mix?.blend.dry == null ? null : () => void lab.testMix('hang')} yard={yard} inset={360} insetRight={answered ? ROOM : 0} still={reduceMotion} />}
      {real === null || !life || world || mixing ? null : <RealStage play={real} inset={360} insetRight={answered ? ROOM : 0} still={reduceMotion} />}
      {reaction === null || life || cannot !== null ? null : <ReactionStage insetRight={answered ? ROOM : 0} play={reaction.play} style={style} labels={moleculeLabels} still={reduceMotion} onFail={setCannot} view={view} />}
      {simulation === null || life || cannot !== null ? null : <SimulationStage key={simulation.run.plan.world.at.length + simulation.run.plan.guest.name + simulation.run.plan.medium.name} insetRight={answered ? ROOM : 0} onAgain={() => lab.again()} run={simulation.run} style={style} labels={moleculeLabels} onLabels={counted} spinning={spinning} still={reduceMotion} view={view} onFail={setCannot} />}
      {comparison === null || world || cannot !== null ? null : <ComparisonStage it={comparison} level={level} onLevel={(one) => lab.setLevel(one)} style={chosenStyle} labels={moleculeLabels} spinning={spinning} still={reduceMotion} handles={views} onOpen={open} onFail={setCannot} />}
      {cannot === null ? null : <p className="hx-mol__empty" role="alert">{cannot} What is known about it is still here. <button type="button" className="hx-btn" onClick={() => setCannot(null)}>Try again</button></p>}
      {subject !== null && molecule === null && !world ? <p className="hx-mol__empty">{subject.trouble}</p> : null}

      {lab.empty && kept.opening === null && kept.cleared && !table ? <p className="hx-mol__empty">A clear bench. Type what you want to try at the top left, or ask me.</p> : null}

      <div className="hx-mol__side" data-listing={listing} data-asking={form !== null || rows !== null}>
        <SavedBar saved={experiments} listing={listing} picking={picking && listing} onList={() => { setNaming(null); setPicking(false); setListing(!listing); }} onCompare={() => { const on = !(picking && listing); setNaming(null); setPicking(on); setListing(on); }} noting={noting} onNotes={() => setNotesOf(kept.current)} onRename={(id) => { setPicking(false); setNaming(id); setListing(true); }} onNew={() => { setListing(false); setTable(false); setCannot(null); void experiments.startNew(); find.current?.focus(); }} />
        {noting && !listing ? <Notes saved={experiments} onClose={() => setNotesOf(null)} /> : null}
        {listing ? <SavedList saved={experiments} naming={naming} picking={picking} onPicking={setPicking} onNaming={setNaming} onOpen={() => { setListing(false); setPicking(false); setTable(false); setCannot(null); }} onTest={(id) => { setListing(false); setTable(false); setCannot(null); void experiments.test(id).then(() => { if (lab.state.scale !== 'world') setTesting(true); }); }} /> : null}
        <form className="hx-galaxy__find" onSubmit={(event) => { event.preventDefault(); if (words.trim() !== '') open(words); }}>
          <input ref={find} className="hx-input" value={words} onChange={(event) => setWords(event.target.value)} placeholder="Any chemical, or two: salt in water" aria-label="Find a molecule, formula or element, a reaction, or two things to compare" autoComplete="off" />
          <button type="submit" className="hx-btn">Show</button>
        </form>
        {form !== null || rows === null ? null : <FilingSheet filing={filing} onFiles={() => bus.emit('WORKSPACE_REQUESTED', { workspace: 'files' })} />}
        {form !== null || rows !== null ? null : <div className="hx-mol__two"><button type="button" className="hx-btn hx-mol__mixbutton" title="Put in as many ingredients as you like, and say what it should be" onClick={() => { setListing(false); setTable(false); setTesting(false); lab.askFromBench(); }}>Mix ingredients</button><button type="button" className="hx-btn hx-mol__mixbutton" title="Put your experiments into Files, each under a name that you give it" onClick={() => { setListing(false); setTable(false); setTesting(false); void filing.open(); }}>Add to Files</button></div>}
        {form !== null || rows !== null ? null : <button type="button" className="hx-btn hx-mol__mixbutton" disabled={spatialDesk.fromLab().length === 0} title={spatialDesk.fromLab().length === 0 ? 'Put something on the bench first' : 'To move it about with your hands, over the camera. A simulation goes on running there'} onClick={() => void spatialDesk.send('lab').then(setSent)}>Put in Spatial</button>}
        {sent === null ? null : <p className="hx-mol__note" role="status">{sent}</p>}
        {form === null ? null : <MixForm key={JSON.stringify(form)} lab={lab} asked={form} settings={settings} />}
        {looking === null ? null : <p className="hx-mol__status" role="status">Looking up {looking}{'\u2026'}</p>}
        {error === null ? null : <p className="hx-mol__status hx-mol__status--bad" role="alert">{error}</p>}
        <ScaleSwitch scale={testing ? 'world' : has.length === 1 && !world ? null : scale} has={has} onScale={(one) => {
          if (one !== 'world') { setTesting(false); void lab.lookAt(one); return; }
          if (trial !== null || yard !== null) { void lab.lookAt('world'); return; }
          setTesting(!testing);
        }} />
        {!testing && !world ? null : (
          <section className="hx-mol__panel hx-mol__test" aria-label="Real world test">
            {world ? null : <><h2>Real world test</h2><p className="hx-mol__text">{lab.testables.length === 0 ? 'Type anything: a material, a liquid, a powder, a gas, or a thing.' : 'Pick what to put outside, or type anything else.'}</p></>}
            <TestBox lab={lab} focus={!world} auto={!world} />
          </section>
        )}
        {subject === null && reaction === null && simulation === null && real === null && trial === null && yard === null && mix === null && comparison === null ? null : <LevelPicker level={level} onLevel={(one) => lab.setLevel(one)} />}
        {combination === null || world ? null : (
          <section className="hx-mol__panel" aria-label="What they can make">
            <h2>{combination.elements[0].name} and {combination.elements[1].name}</h2>
            <CombinationPanel it={combination} onOpen={open} />
          </section>
        )}
        {comparison === null || world ? null : (
          <section className="hx-mol__panel" aria-label="In short">
            <h2>{comparison.subjects.map((one) => one.title).join(' and ')}</h2>
            {comparison.held === null ? null : <p className="hx-mol__warn">{comparison.held}</p>}
            {atLevel(comparison, level).reasons.map((one) => <p key={one} className="hx-mol__text">{one}</p>)}
            {comparison.reasons.length === 0 ? <p className="hx-mol__note">I have nothing to add to the table.</p> : <From source={{ origin: 'theory', name: 'worked out from the structures and measurements' }} />}
            {comparison.subjects.some((one) => one.facts === null) ? <p className="hx-mol__note" role="status">Asking PubChem for more{'\u2026'}</p> : null}
            {comparison.subjects.map((one) => (one.trouble === undefined ? null : <p key={one.title} className="hx-mol__note">{one.title}: {one.trouble}</p>))}
          </section>
        )}
        {pair === null || world ? null : <section className="hx-mol__panel" aria-label="The two of them"><h2>Side by side</h2><PairPanel pair={pair} saved={experiments} /></section>}
        {!mixing ? null : <section key={JSON.stringify(mix.asked)} className="hx-mol__panel" aria-label="Your mix"><h2>{mix.name}</h2><MixPanel mix={mix} lab={lab} depth={depth} /></section>}
        {trial === null || !world ? null : <section className="hx-mol__panel" aria-label="How strong it is, and the weather"><OutsideTitle trial={trial} /><OutsidePanel trial={trial} depth={depth} onPull={() => lab.pull(true)} /></section>}
        {yard === null || !world ? null : <section className="hx-mol__panel" aria-label="Outside in the real world"><h2>{yard.profile.name}, outside</h2><YardPanel yard={yard} depth={depth} /></section>}
        {real === null || !life || world || mixing ? null : <section className="hx-mol__panel" aria-label="In real life"><h2>{real.it.put} in {real.it.into}</h2><RealPanel play={real} depth={depth} onAtoms={() => void lab.lookAt('atoms')} /></section>}
        {simulation === null || life ? null : <section className="hx-mol__panel" aria-label="About the simulation"><h2>{simulation.run.plan.guest.name} in {midway(simulation.run.plan.medium.name)}</h2><SimulationPanel depth={depth} run={simulation.run} spelt={simulation.spelt} rule={simulation.rule} onOpen={open} onAgain={(ways) => void lab.again(ways)} key={simulation.run.plan.how.celsius + simulation.run.plan.guest.name + simulation.run.plan.medium.name} /></section>}
        {reaction === null || life ? null : <section className="hx-mol__panel" aria-label="About the reaction"><h2>{reaction.of.reactants.map(({ of }) => of.name).join(' + ') || 'Reaction'}</h2><Explained sections={said} />{reaction.scene === null ? null : <ReactionMoment play={reaction.play} depth={depth} />}<ReactionPanel it={reaction.of} depth={depth} scene={reaction.scene} onOpen={open} /></section>}
        {subject === null || world ? null : (
          <section className="hx-mol__panel" aria-label="About it">
            <h2>{subject.title}{formula === null ? null : <small><Formula text={formula} /></small>}</h2>
            {electrons === null ? null : <ElectronPanel depth={depth} run={electrons} onClose={() => lab.hideElectrons()} />}
            {change === null ? null : <ChangePanel it={change} onBack={() => { lab.putBack(); setAtoms([]); }} />}
            {molecule !== null && atoms.length === 1 ? <div className="hx-mol__pick"><AtomPanel molecule={molecule} at={atoms[0] ?? 0} swaps={swapsFor(molecule.atoms[atoms[0] ?? 0]?.symbol ?? '')} onSwap={(symbol) => { lab.change(atoms[0] ?? 0, symbol); setAtoms([]); }} /></div> : null}
            {molecule !== null && atoms.length > 1 ? <div className="hx-mol__pick"><MeasurePanel molecule={molecule} atoms={atoms} /></div> : null}
            {molecule !== null && bond !== null ? <div className="hx-mol__pick"><BondPanel molecule={molecule} at={bond} /></div> : null}
            {subject.element !== null || change?.to != null ? null : <Explained sections={said} />}
            {change?.to != null || subject.element !== null ? null : <MoleculePanel subject={subject} depth={depth} part={part} onPart={setPart} />}
            {subject.element === null ? null : (
              <>
                <Explained sections={said} />
                <ElementPanel element={subject.element} depth={depth} />
                {molecule === null ? <p className="hx-mol__note">{subject.trouble}</p> : <><h3 className="hx-mol__head">What is shown</h3><p className="hx-mol__note">{molecule.name}{molecule.lattice === undefined ? '' : `: ${molecule.lattice}`}. {molecule.shape.note}</p><From source={molecule.shape} /></>}
              </>
            )}
          </section>
        )}
      </div>

      <AskBox turn={turn} conversationId={conversationId} onOpen={setAnswered} />

      {table ? <PeriodicTable chosen={subject?.element?.symbol ?? null} onChoose={(one) => open(one.name)} onCombine={(one, two) => { setTable(false); lab.combineElements(one, two); }} onClose={() => setTable(false)} /> : null}

      <div className="hx-spatial__bar hx-mol__bar">
        <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={table} onClick={() => setTable(!table)}>Elements</button>
        {pair !== null && !world && [pair.left, pair.right].some((side) => side.run !== null || side.molecule !== null) && pair.modes[0] !== 'life' ? <><span className="hx-mol__rule" />{STYLES.map(([id, label]) => <button key={id} type="button" className="hx-btn hx-btn--quiet" aria-pressed={(chosenStyle ?? 'ball') === id} onClick={() => setStyle(id)}>{label}</button>)}</> : null}
        {life || pair !== null ? null : <>
        <span className="hx-mol__rule" />
        {STYLES.map(([id, label]) => <button key={id} type="button" className="hx-btn hx-btn--quiet" aria-pressed={(comparison !== null ? chosenStyle ?? 'ball' : style) === id} onClick={() => setStyle(id)}>{label}</button>)}
        <span className="hx-mol__rule" />
        <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={electrons !== null} disabled={noElectrons !== null} title={noElectrons ?? 'Work out where its electrons are'} onClick={() => { if (electrons === null) void lab.electrons().catch(() => undefined); else lab.hideElectrons(); }}>Electrons</button>
        <LabelMenu mode={moleculeLabels} onMode={(mode) => void settings.set('moleculeLabels', mode)} />
        <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={measures} disabled={molecule === null || molecule.flat === true || molecule.atoms.length > 40} title={(molecule?.atoms.length ?? 0) > 40 ? 'There are too many to read. Click a bond instead.' : 'The length of every bond'} onClick={() => setMeasures(!measures)}>Lengths</button>
        <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={spinning} disabled={reduceMotion} onClick={() => setSpinning(!spinning)}>Spin</button>
        <button type="button" className="hx-btn hx-btn--quiet" onClick={() => { view.current?.fit(); if (comparison !== null) for (const one of views.current) one?.fit(); }}>Reset</button>
        </>}
      </div>
      {unread.left > 4 ? <p className="hx-mol__hint" role="status">{unread.left} more labels have no room. Come closer to read them.</p> : molecule === null || world ? null : <p className="hx-mol__hint">Drag to turn, scroll to come closer, right-drag to slide, Shift-drag to roll. Click an atom or a bond; Shift-click two or three atoms to measure.</p>}
    </div>
  );
}
