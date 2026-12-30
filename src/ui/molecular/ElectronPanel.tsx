import { useMemo, useSyncExternalStore } from 'react';
import { bySymbol } from '../../molecular/elements.js';
import type { Electrons } from '../../molecular/quantum/Electrons.js';
import { sayElectrons } from '../../molecular/quantum/describe.js';
import { From, Rows } from './panels.js';

export const useElectrons = (run: Electrons | null) => useSyncExternalStore(run?.subscribe ?? (() => () => undefined), () => run?.version ?? 0);

/** What the electrons came to, which of them is being shown, and the ladder of their energies to pick from. */
export function ElectronPanel({ run, depth, onClose }: { run: Electrons; depth: number; onClose: () => void }) {
  useElectrons(run);
  const { answer, phase, showing } = run;
  const said = useMemo(() => (answer === null ? [] : sayElectrons(run.molecule, answer)), [answer, run]);
  const level = typeof showing === 'number' ? answer?.levels[showing] : undefined;
  const { filled = 0 } = answer ?? {};
  const heavier = run.molecule.atoms.find((one) => (bySymbol(one.symbol)?.z ?? 0) > 10);
  // The ones held tight against the nuclei are the same in every molecule.
  const near = (answer?.levels ?? []).map((one, i) => ({ ...one, i })).filter((one) => one.energy > -45 && one.i < filled + 6);
  return (
    <div className="hx-mol__pick">
      <h3 className="hx-mol__chosen">Electrons <span>{phase === 'working' ? 'being worked out' : showing === 'charge' ? 'all of them' : `orbital ${showing + 1}`}</span></h3>
      {phase === 'failed' ? <p className="hx-mol__warn" role="alert">That broke off: {run.why}</p> : null}
      {phase === 'working' ? <p className="hx-mol__text" role="status">Solving for where they are{'\u2026'} <progress max={1} value={run.part} /></p> : null}
      {answer === null ? null : (
        <>
          <div className="hx-mol__groups">
            <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={showing === 'charge'} onClick={() => run.show('charge')}>All, by charge</button>
            <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={showing === filled - 1} onClick={() => run.show('highest')}>Highest filled</button>
            {answer.levels.length > filled ? <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={showing === filled} onClick={() => run.show('lowest')}>Lowest empty</button> : null}
          </div>
          {showing === 'charge' ? (
            <>
              <div className="hx-mol__scale" aria-hidden="true"><i /><span>Rich in electrons</span><span>Poor in them</span></div>
              {said.map((one) => <p key={one} className="hx-mol__text">{one}</p>)}
              <p className="hx-mol__note">The surface is where the electrons thin out to almost nothing. The colour is the pull a positive charge would feel there: red draws it in, blue pushes it off.</p>
            </>
          ) : (
            <p className="hx-mol__text">{level?.filled === true ? 'Two electrons share this one' : 'This one is empty. It is where a new electron could go'}, {level?.where}, at {level?.energy.toFixed(1)} eV. The two colours are the two signs of its wave, not charges.</p>
          )}
          {depth < 2 ? null : <><h3 className="hx-mol__head">Energy of each orbital</h3>
          <div className="hx-mol__ladder">
            {[...near].reverse().map((one) => (
              <button key={one.i} type="button" aria-pressed={showing === one.i} data-filled={one.filled} onClick={() => run.show(one.i)} aria-label={`Orbital ${one.i + 1}, ${one.filled ? 'filled' : 'empty'}, ${one.energy.toFixed(1)} electronvolts, ${one.where}`}>
                <b>{one.energy.toFixed(1)}</b><i /><span>{one.where}</span>
              </button>
            ))}
          </div>
          <Rows of={[['Electrons', answer.electrons], ['Dipole', `${answer.dipole.toFixed(2)} debye`], ['Total energy', `${answer.energy.toFixed(4)} hartree`], ['Took', `${answer.seconds.toFixed(1)} seconds here`]]} /></>}
          <p className="hx-mol__note">A real quantum calculation (Hartree{'\u2013'}Fock, STO-3G), on this computer. It is the simplest kind that means anything: shapes and which end is which can be trusted, and energies are rough, those of empty orbitals most of all.</p>
          {heavier === undefined ? null : <p className="hx-mol__note">Take this one with more salt. It has {bySymbol(heavier.symbol)?.name.toLowerCase()} in it, whose electrons this simple kind describes less well.</p>}
          <From source={{ origin: 'computed', name: 'quantum calculation', note: 'Restricted Hartree\u2013Fock in the STO-3G basis, for the molecule by itself in the shape shown.' }} />
        </>
      )}
      <div className="hx-mol__groups"><button type="button" className="hx-btn hx-btn--quiet" onClick={onClose}>Hide the electrons</button></div>
    </div>
  );
}
