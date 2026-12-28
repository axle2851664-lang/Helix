import { useMemo, type ReactNode } from 'react';
import type { Change } from '../../molecular/change.js';
import type { Candidate, Combination } from '../../molecular/combine.js';
import { bySymbol, colourOfElement, configurationOf, electrons, neutrons, notesOn, placeOf, shells, valence, whyItBehaves, type Element } from '../../molecular/elements.js';
import { angle, bondLength, centreOf, kindOfBond, pointGroup, polarity, shapeAt } from '../../molecular/geometry.js';
import { groupsIn, type Group } from '../../molecular/groups.js';
import type { Subject } from '../../molecular/Lab.js';
import { atomsOfSide, massOfSide, signed as signedNumber, type Reaction, type Term } from '../../molecular/reactions.js';
import type { Scene } from '../../molecular/scene.js';
import { countAtoms, formulaOf, type Molecule, type Origin, type Source } from '../../molecular/molecule.js';

const ORIGINS: Readonly<Record<Origin, string>> = { experiment: 'Measured', database: 'Database', computed: 'Computed', theory: 'Theory' };
export function From({ source }: { source: Source }) {
  const inside = <>{ORIGINS[source.origin]} · {source.name}</>;
  return source.url === undefined ? <span className="hx-mol__from" data-origin={source.origin} title={source.note}>{inside}</span>
    : <a className="hx-mol__from" data-origin={source.origin} href={source.url} target="_blank" rel="noreferrer" title={source.note}>{inside}</a>;
}
export const Formula = ({ text }: { text: string }) => <>{text.split(/(\d+)/).map((part, i) => (i % 2 === 1 ? <sub key={i}>{part}</sub> : part))}</>;
export function Rows({ of }: { of: ReadonlyArray<readonly [string, ReactNode] | null> }) {
  return <dl className="hx-mol__rows">{of.filter((one) => one !== null).map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>;
}
const PLAIN: Source = { origin: 'theory', name: 'worked out from its electrons' };
const TABLE: Source = { origin: 'database', name: 'PubChem periodic table', url: 'https://pubchem.ncbi.nlm.nih.gov/periodic-table/' };
const not = (value: number | null, unit = '') => (value === null ? 'Not measured' : `${value}${unit}`);
const signed = (one: number) => (one === 0 ? '0' : `${one > 0 ? '+' : '\u2212'}${Math.abs(one)}`);
const degrees = (kelvin: number | null) => (kelvin === null ? 'Not measured' : `${(kelvin - 273.15).toFixed(kelvin < 1000 ? 1 : 0)} \u00b0C`);

function Shells({ element }: { element: Element }) {
  const all = shells(element);
  return (
    <figure className="hx-mol__shells">
      <svg viewBox="-100 -100 200 200" role="img" aria-label={`Shells of ${all.join(', ')} electrons`}>
        <circle r={13} fill={colourOfElement(element.symbol)} />
        <text textAnchor="middle" dy="4" fontSize="11" fontWeight="700" fill="#fff" stroke="#000" strokeWidth="2.5" paintOrder="stroke">{element.symbol}</text>
        {all.map((count, n) => {
          const r = 24 + ((n + 1) * 70) / Math.max(all.length, 3);
          return (
            <g key={n}>
              <circle r={r} fill="none" stroke="rgba(255,255,255,0.18)" />
              {Array.from({ length: count }, (_, i) => { const by = (i / count) * Math.PI * 2 - Math.PI / 2; return <circle key={i} cx={Math.cos(by) * r} cy={Math.sin(by) * r} r={2.5} fill={n === all.length - 1 ? '#ff5a70' : '#d8cfd3'} />; })}
            </g>
          );
        })}
      </svg>
      <figcaption>Shells of {all.join(', ')}. A diagram of how many are in each, not of where they are.</figcaption>
    </figure>
  );
}

export function ElementPanel({ element }: { element: Element }) {
  const notes = notesOn(element);
  const { period, group } = placeOf(element);
  const ion = element.oxidation[0];
  return (
    <>
      <Shells element={element} />
      <p className="hx-mol__text">{whyItBehaves(element)}</p>
      <From source={PLAIN} />
      <Rows of={[
        ['Atomic number', `${element.z} protons`], ['Atomic mass', element.mass], ['Kind', element.kind], ['Place', `Period ${period}${group === null ? '' : `, group ${group}`}`], ['At room temperature', element.state],
        ['Electrons', `${element.config}`], ['Valence electrons', valence(element) ?? 'Varies, as in all such metals'], ['Oxidation states', element.oxidation.map(signed).join(', ') || 'Not known'],
        ion === undefined || ion === 0 || ion > electrons(element) ? null : [`As ${element.symbol} ${signed(ion)}`, `${electrons(element, ion)} electrons: ${configurationOf(element, ion) || 'none'}`],
        ['Electronegativity', not(element.en, ' (Pauling)')], ['Radius', element.vdw === null ? 'Not measured' : `${element.vdw} pm van der Waals${element.covalent === null ? '' : `, ${element.covalent} pm covalent`}`],
        ['Ionisation energy', not(element.ionization, ' eV')], ['Electron affinity', not(element.affinity, ' eV')], ['Melts', degrees(element.melt)], ['Boils', degrees(element.boil)], ['Density', not(element.density, ' g/cm\u00b3')], ['Known since', element.year],
        ['Found in nature', element.isotopes.length === 0 ? 'No stable isotopes with a measured share' : element.isotopes.map(([mass, , share]) => `${element.symbol}-${mass}: ${(share * 100).toPrecision(3)}%, ${neutrons(element, mass)} neutrons`).join('; ')],
      ]} />
      <From source={TABLE} />
      <Rows of={[['How it behaves', notes.behaviour], ['Compounds', notes.compounds], ['Used for', notes.uses], ['Take care', notes.hazards]]} />
      <From source={{ origin: 'theory', name: 'general reference, written for Victor' }} />
    </>
  );
}

export function AtomPanel({ molecule, at, swaps, onSwap }: { molecule: Molecule; at: number; swaps?: readonly string[]; onSwap?: (symbol: string) => void }) {
  const atom = molecule.atoms[at];
  const element = bySymbol(atom?.symbol ?? '');
  const shape = useMemo(() => shapeAt(molecule, at), [molecule, at]);
  if (atom === undefined || element === undefined) return null;
  const bonds = molecule.bonds.filter((one) => one.a === at || one.b === at);
  return (
    <>
      <h3 className="hx-mol__chosen"><i style={{ background: colourOfElement(atom.symbol) }} />{element.name} <span>atom {at + 1}{atom.residue === undefined ? '' : ` \u00b7 ${atom.name} of ${atom.residue}`}</span></h3>
      <Rows of={[
        ['Atomic number', element.z], [atom.radius !== undefined && atom.charge !== 0 ? 'Charge of the ion' : 'Formal charge', signed(atom.charge)], atom.radius === undefined ? null : ['Size here', `${atom.radius.toFixed(2)} \u00c5 ${atom.charge === 0 ? 'metallic or covalent radius, half the way to the next' : 'ionic radius (Shannon)'}`], atom.partial === undefined ? null : ['Partial charge', `${signed(Number(atom.partial.toFixed(2)))} (MMFF94, computed)`],
        [molecule.lattice === undefined ? 'Bonded to' : 'Nearest', `${bonds.length}: ${[...countAtoms(bonds.map((one) => molecule.atoms[one.a === at ? one.b : one.a]?.symbol ?? ''))].map(([symbol, count]) => `${count} ${symbol}`).join(', ') || 'nothing'}`],
        shape === null ? null : ['Shape', `${shape.shape}, ideally ${shape.ideal}${/\d$/.test(shape.ideal) ? '\u00b0' : ''}`], shape === null ? null : ['Lone pairs', shape.pairs], shape === null ? null : ['Hybridisation', shape.hybrid],
        shape === null || shape.angles.length === 0 ? null : ['Angles here', [...new Set(shape.angles.map((one) => one.toFixed(1)))].map((one) => `${one}\u00b0`).join(', ')],
        atom.fold === undefined ? null : ['Part of a', atom.fold === 'coil' ? 'loop' : atom.fold], ['Electronegativity', not(element.en)],
      ]} />
      {shape === null ? null : <From source={{ origin: 'theory', name: 'VSEPR, with angles from the structure' }} />}
      {swaps === undefined || onSwap === undefined || swaps.length === 0 ? null : (
        <>
          <h3 className="hx-mol__head">What if this atom were</h3>
          <div className="hx-mol__groups">{swaps.map((one) => <button key={one} type="button" className="hx-btn hx-btn--quiet" onClick={() => onSwap(one)}><i style={{ background: colourOfElement(one) }} />{bySymbol(one)?.name}</button>)}</div>
        </>
      )}
    </>
  );
}

export function BondPanel({ molecule, at }: { molecule: Molecule; at: number }) {
  const bond = molecule.bonds[at];
  const [a, b] = [molecule.atoms[bond?.a ?? -1], molecule.atoms[bond?.b ?? -1]];
  if (bond === undefined || a === undefined || b === undefined) return null;
  const kind = kindOfBond(a.symbol, b.symbol);
  const known = (bySymbol(a.symbol)?.covalent ?? 0) + (bySymbol(b.symbol)?.covalent ?? 0);
  return (
    <>
      <h3 className="hx-mol__chosen"><i style={{ background: colourOfElement(a.symbol) }} /><i style={{ background: colourOfElement(b.symbol) }} />{a.symbol}{['\u2013', '=', '\u2261'][bond.order - 1]}{b.symbol} <span>{molecule.lattice === undefined ? 'bond' : 'nearest pair'}</span></h3>
      <p className="hx-mol__text">{kind.why}</p>
      <Rows of={[
        ['Kind', kind.kind], molecule.lattice !== undefined || molecule.protein === true ? null : ['Drawn as', `${['a single', 'a double', 'a triple'][bond.order - 1]} bond`],
        ['Length', molecule.flat === true ? 'Not known. This is a flat drawing.' : `${bondLength(molecule, bond).toFixed(3)} \u00c5`],
        molecule.lattice !== undefined || known === 0 ? null : ['Usual single bond', `${(known / 100).toFixed(2)} \u00c5, from their covalent radii`], ['Difference in pull', kind.difference === null ? 'Not measured' : kind.difference.toFixed(2)],
      ]} />
      <From source={{ origin: 'theory', name: 'electronegativity rule of thumb' }} />
    </>
  );
}
export function MeasurePanel({ molecule, atoms }: { molecule: Molecule; atoms: readonly number[] }) {
  const [a = 0, b = 0, c] = atoms;
  const name = (i: number) => `${molecule.atoms[i]?.symbol ?? ''}${i + 1}`;
  if (molecule.flat === true) return <p className="hx-mol__text">This is a flat drawing, so nothing can be measured on it.</p>;
  return <><h3 className="hx-mol__chosen">In this structure</h3><Rows of={[[`${name(a)} to ${name(b)}`, `${bondLength(molecule, { a, b, order: 1 }).toFixed(3)} \u00c5`], c === undefined ? null : [`${name(b)} to ${name(c)}`, `${bondLength(molecule, { a: b, b: c, order: 1 }).toFixed(3)} \u00c5`], c === undefined ? null : [`Angle at ${name(b)}`, `${angle(molecule, a, b, c).toFixed(1)}\u00b0`]]} /></>;
}

export function MoleculePanel({ subject, part, onPart }: { subject: Subject; part: Group | null; onPart: (one: Group | null) => void }) {
  const { molecule, compound, facts, chebi } = subject;
  const known = useMemo(() => {
    if (molecule === null) return null;
    const centre = centreOf(molecule);
    return { group: pointGroup(molecule), polar: polarity(molecule), groups: groupsIn(molecule), counts: countAtoms(molecule.atoms.map((atom) => atom.symbol)), shape: centre !== null && molecule.atoms.length <= 12 ? shapeAt(molecule, centre) : null, centre };
  }, [molecule]);
  const said = (what: string) => (facts ?? []).filter((one) => one.what === what);
  const measured = (facts ?? []).filter((one) => !['Description', 'Hazard', 'Signal word', 'Used for'].includes(one.what));
  const hazards = said('Hazard');
  return (
    <>
      {subject.concern === null ? null : <p className="hx-mol__warn">This is {subject.concern}. Victor will explain what it is and how people are kept safe from it, but not how it is made.</p>}
      {(subject.uses ?? []).slice(0, 2).map((one) => <div key={one.value} className="hx-mol__use"><h3 className="hx-mol__head">Used for</h3><p className="hx-mol__text">{one.value}</p><From source={one.source} /></div>)}
      {said('Description').slice(0, 1).map((one) => <div key={one.value}><p className="hx-mol__text">{one.value}</p><From source={one.source} /></div>)}
      {chebi === undefined ? null : (
        <>
          <Rows of={[['Known as', chebi.accession], chebi.formula === null ? null : ['Formula', <Formula key="f" text={chebi.formula} />], chebi.mass === null ? null : ['Molar mass', `${chebi.mass} g/mol`], chebi.also.length === 0 ? null : ['Also called', chebi.also.join(', ')]]} />
          <From source={{ origin: 'database', name: 'ChEBI', url: chebi.url }} />
        </>
      )}
      {compound === null ? null : (
        <>
          <Rows of={[['Molar mass', `${compound.mass} g/mol`], compound.iupac === null ? null : ['IUPAC name', compound.iupac], compound.charge === 0 ? null : ['Charge', signed(compound.charge)], compound.smiles === null ? null : ['SMILES', <code key="s">{compound.smiles}</code>], compound.inchi === null ? null : ['InChI', <code key="i">{compound.inchi}</code>]]} />
          <From source={{ origin: 'database', name: `PubChem ${compound.cid}`, url: compound.url }} />
        </>
      )}
      {molecule === null || known === null ? null : (
        <>
          <h3 className="hx-mol__head">Structure</h3>
          <ul className="hx-mol__atoms">{[...known.counts].map(([symbol, count]) => <li key={symbol}><i style={{ background: colourOfElement(symbol) }} />{bySymbol(symbol)?.name} <b>{count}</b></li>)}</ul>
          <Rows of={[
            molecule.lattice === undefined ? null : ['Crystal', molecule.lattice], known.shape === null || known.centre === null ? null : [`Around ${molecule.atoms[known.centre]?.symbol ?? ''}`, known.shape.shape],
            known.group === null ? null : ['Symmetry', known.group], known.polar === null ? null : ['Polar', `${known.polar.polar ? 'Yes' : 'No'}. ${known.polar.why}`],
          ]} />
          {molecule.shape.note === undefined ? null : <p className="hx-mol__note">{molecule.shape.note}</p>}
          <From source={molecule.shape} />
          {known.groups.length === 0 ? null : (
            <>
              <h3 className="hx-mol__head">Functional groups</h3>
              <div className="hx-mol__groups">{known.groups.map((one, i) => { const on = part !== null && part.atoms.join() === one.atoms.join() && part.name === one.name; return <button key={i} type="button" className="hx-btn hx-btn--quiet" aria-pressed={on} onClick={() => onPart(on ? null : one)}>{one.name}</button>; })}</div>
              {part === null ? null : <p className="hx-mol__text">{part.what}</p>}
            </>
          )}
        </>
      )}
      {facts === null ? <p className="hx-mol__note" role="status">Fetching what has been measured{'\u2026'}</p> : null}
      {hazards.length === 0 ? null : (
        <>
          <h3 className="hx-mol__head">Hazards{said('Signal word')[0] === undefined ? '' : `: ${said('Signal word')[0]?.value}`}</h3>
          <ul className="hx-mol__list">{hazards.map((one) => <li key={one.value}>{one.value}</li>)}</ul>
          {hazards[0] === undefined ? null : <From source={hazards[0].source} />}
        </>
      )}
      {measured.length === 0 ? null : (
        <>
          <h3 className="hx-mol__head">Properties, as reported</h3>
          {measured.map((one, i) => <div key={i} className="hx-mol__fact"><b>{one.what}</b> {one.value} <From source={one.source} /></div>)}
        </>
      )}
      {compound === null || compound.xlogp === null ? null : (
        <>
          <h3 className="hx-mol__head">Computed</h3>
          <Rows of={[['Oil over water', `${compound.xlogp} (XLogP)`], ['Polar surface', `${compound.tpsa ?? '?'} \u00c5\u00b2`], ['Hydrogen bonds', `gives ${compound.donors ?? '?'}, takes ${compound.acceptors ?? '?'}`]]} />
          <From source={{ origin: 'computed', name: 'PubChem', url: compound.url, note: 'Predicted by a program, and not measured.' }} />
        </>
      )}
      {subject.trouble === undefined ? null : <p className="hx-mol__note">{subject.trouble}</p>}
    </>
  );
}
/** With what is small set small: "2 SO₄²⁻(aq)". */
export function Side({ of }: { of: readonly Term[] }) {
  return <>{of.map(({ n, of: one }, i) => <span key={i} className="hx-mol__term">{i === 0 ? null : <em>+</em>}{n === 1 ? null : <b>{n}</b>}<Formula text={one.formula} />{one.charge === 0 ? null : <sup>{Math.abs(one.charge) === 1 ? '' : Math.abs(one.charge)}{one.charge > 0 ? '+' : '\u2212'}</sup>}{one.state === null ? null : <small>({one.state})</small>}</span>)}</>;
}
export const Equation = ({ of }: { of: Pick<Reaction, 'reactants' | 'products'> & { readonly reversible?: boolean } }) => <><Side of={of.reactants} /><em className="hx-mol__arrow">{of.reversible === true ? '\u21cc' : '\u2192'}</em><Side of={of.products} /></>;

const VERDICTS: Readonly<Record<Reaction['verdict'], string>> = { established: 'Well established', given: 'Balanced, not vouched for', none: 'Nothing happens', unknown: 'Not known', refused: 'Not worked out' };
/** Where it starts and where it ends up. What is between is not known, and not drawn. */
function Energy({ heat }: { heat: number }) {
  const [from, to] = heat < 0 ? [22, 74] : [74, 22];
  return (
    <svg className="hx-mol__energy" viewBox="0 0 300 96" role="img" aria-label={`${Math.abs(heat)} kilojoules ${heat < 0 ? 'given out' : 'taken in'}`}>
      <path d={`M10 ${from}H110M190 ${to}H290`} stroke="#e9e2e5" strokeWidth="3" strokeLinecap="round" />
      <path d={`M110 ${from}H190M190 ${from}V${to}`} stroke="rgba(255,255,255,0.25)" strokeDasharray="4 4" fill="none" />
      <path d={`M150 ${from}V${to + (heat < 0 ? -7 : 7)}m-5 ${heat < 0 ? -7 : 7}l5 ${heat < 0 ? 7 : -7}l5 ${heat < 0 ? -7 : 7}`} stroke={heat < 0 ? '#ff5a70' : '#6db4ff'} strokeWidth="2.5" fill="none" />
      <text x="60" y={from + (from < 48 ? 18 : -9)} textAnchor="middle">Before</text>
      <text x="240" y={to + (to < 48 ? 18 : -9)} textAnchor="middle">After</text>
    </svg>
  );
}
export function ReactionPanel({ it, scene, onOpen }: { it: Reaction; scene: Scene | null; onOpen: (name: string) => void }) {
  const [left, right] = [atomsOfSide(it.reactants), atomsOfSide(it.products)];
  const done = it.products.length > 0 && (it.verdict === 'established' || it.verdict === 'given');
  const bonds = (all: Scene['made']) => all.map(([bond, n]) => `${n} ${bond}`).join(', ');
  const things = (terms: readonly Term[]) => <div className="hx-mol__groups">{terms.map(({ of }, i) => <button key={i} type="button" className="hx-btn hx-btn--quiet" onClick={() => onOpen(of.ions === null ? of.name : of.formula)}>{of.name}</button>)}</div>;
  return (
    <>
      <p className="hx-mol__verdict" data-verdict={it.verdict}>{VERDICTS[it.verdict]}<span>{it.verdict === 'none' && it.kind === 'dissolving' ? 'dissolves, but does not react' : it.kind}</span></p>
      <p className="hx-mol__text">{it.why}</p>
      {it.notes.map((note) => <p key={note} className="hx-mol__note">{note}</p>)}
      {it.sources[0] === undefined ? null : <From source={it.sources[0]} />}
      {it.reactants.length === 0 ? null : <><h3 className="hx-mol__head">Starting with</h3>{things(it.reactants)}</>}
      {!done ? null : (
        <>
          <h3 className="hx-mol__head">Making</h3>{things(it.products)}
          <h3 className="hx-mol__head">Energy</h3>
          {it.heat === null ? <p className="hx-mol__note">I have no measured value for one of these, so I will not give a figure.</p> : <><Energy heat={it.heat} /><p className="hx-mol__text"><b>{Math.abs(it.heat)} kJ</b> {it.heat < 0 ? 'given out' : 'taken in'} for the amounts as balanced, in moles, at 25 °C. How much of a push it needs first is not shown.</p>{it.sources[1] === undefined ? null : <From source={it.sources[1]} />}</>}
          <h3 className="hx-mol__head">Bonds</h3>
          {scene === null ? <p className="hx-mol__note">I have no shape for one of these, so there is no picture, and the bonds are not counted.</p> : <Rows of={[['Broken', bonds(scene.broken) || 'No shared pairs'], ['Made', bonds(scene.made) || 'No shared pairs. Ions come together.']]} />}
          <h3 className="hx-mol__head">Electrons</h3>
          {it.electrons.length === 0 ? <p className="hx-mol__text">{it.electronsWhole ? 'None change hands, so it is not an oxidation or reduction.' : 'I could not work this out for everything in it.'}</p> : <Rows of={it.electrons.map(({ symbol, from, to }) => { const [up, down] = [Math.max(...to) > Math.max(...from), Math.min(...to) < Math.min(...from)]; return [bySymbol(symbol)?.name ?? symbol, `${from.map(signedNumber).join(' and ')} to ${to.map(signedNumber).join(' and ')}: ${up && down ? 'some oxidised and some reduced' : up ? 'loses electrons, oxidised' : 'gains electrons, reduced'}`] as const; })} />}
          {it.electronsWhole || it.electrons.length === 0 ? null : <p className="hx-mol__note">Not all of them could be worked out, so this may leave something out.</p>}
          {it.net === null ? null : <><h3 className="hx-mol__head">What really changes</h3><p className="hx-mol__net"><Equation of={it.net} /></p><p className="hx-mol__note">In water the ions are apart. {it.net.watching.map((one) => one.replace('^', ' ')).join(' and ')} only watch{it.net.watching.length === 1 ? 'es' : ''}.</p></>}
          <h3 className="hx-mol__head">Nothing is lost</h3>
          <Rows of={[...[...left].map(([symbol, n]) => [bySymbol(symbol)?.name ?? symbol, `${n} before, ${right.get(symbol) ?? 0} after`] as const), ['Mass', `${massOfSide(it.reactants).toFixed(2)} before, ${massOfSide(it.products).toFixed(2)} after, in grams per mole of it as balanced`]]} />
        </>
      )}
      {it.conditions === '' ? null : <><h3 className="hx-mol__head">What affects it</h3><p className="hx-mol__text">{it.conditions}</p></>}
      {it.reversible ? <p className="hx-mol__text">It goes both ways at once, until each is as fast as the other. That balance is called equilibrium.</p> : null}
    </>
  );
}

/** What a swap would mean. Never worded as though the thing had been made. */
export function ChangePanel({ it, onBack }: { it: Change; onBack: () => void }) {
  return (
    <div className="hx-mol__pick">
      <h3 className="hx-mol__chosen"><i style={{ background: colourOfElement(it.was) }} />{'→'}<i style={{ background: colourOfElement(it.now) }} />{bySymbol(it.was)?.name} changed to {bySymbol(it.now)?.name}</h3>
      {it.to === null ? <p className="hx-mol__text">{it.refused}</p> : (
        <>
          <p className="hx-mol__warn">This molecule has been drawn by exchanging an atom. Nobody has made or measured it, and nothing here says it would exist or hold together.</p>
          {it.follows.map((one) => <p key={one} className="hx-mol__text">{one}</p>)}
          <From source={it.source} />
        </>
      )}
      <div className="hx-mol__groups" style={{ marginTop: 10 }}><button type="button" className="hx-btn hx-btn--quiet" onClick={onBack}>Put it back</button></div>
    </div>
  );
}

/** What two elements could make, and what a database says about each. */
export function CombinationPanel({ it, onOpen }: { it: Combination; onOpen: (formula: string) => void }) {
  const [one, two] = it.elements;
  const SAYS: Readonly<Record<Candidate['standing'], string>> = { found: 'PubChem has it', 'not in PubChem': 'PubChem has no compound of this formula', looking: 'looking in PubChem\u2026', 'could not ask': 'PubChem would not answer, so this is unchecked', 'not looked for': 'not checked against any database' };
  return (
    <>
      <p className="hx-mol__verdict" data-verdict={it.candidates.length === 0 ? 'none' : 'given'}>{it.kind}<span>{one.name} with {two.name}</span></p>
      <p className="hx-mol__text">{it.why}</p>
      {it.candidates.length === 0 ? null : <p className="hx-mol__warn">These follow from balancing charges. That says what would be even, not what exists or holds together.{it.candidates.some((one) => one.standing === 'looking' || one.standing === 'found' || one.standing === 'not in PubChem') ? ' Each is being looked for in PubChem.' : ''}</p>}
      {it.candidates.map((candidate) => (
        <div key={candidate.formula} className="hx-mol__maybe" data-standing={candidate.standing}>
          <button type="button" onClick={() => onOpen(candidate.title ?? candidate.formula)}><b><Formula text={candidate.formula} /></b> {candidate.name}</button>
          <p className="hx-mol__note">{candidate.why}</p>
          <p className="hx-mol__stand">{SAYS[candidate.standing]}{candidate.title === undefined ? '' : `: ${candidate.title}`}{candidate.url === undefined ? null : <> <From source={{ origin: 'database', name: `PubChem ${candidate.cid ?? ''}`.trim(), url: candidate.url }} /></>}</p>
        </div>
      ))}
      {it.notes.map((note) => <p key={note} className="hx-mol__note">{note}</p>)}
      <From source={it.source} />
    </>
  );
}

export const titleFormula = (subject: Subject): string | null => subject.molecule?.formula !== undefined && subject.element === null ? subject.molecule.formula : subject.compound?.formula ?? (subject.molecule === null || subject.molecule.protein === true || subject.element !== null ? null : formulaOf(subject.molecule));
