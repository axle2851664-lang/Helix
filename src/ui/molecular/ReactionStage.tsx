import { useEffect, useMemo, useSyncExternalStore } from 'react';
import type { ReactionPlay } from '../../molecular/aware/ReactionPlay.js';
import { between } from '../../molecular/scene.js';
import { labelsFor, namesFrom, partsIn, type LabelMode } from '../../molecular/labels.js';
import { MoleculeView, type MoleculeViewHandle } from './MoleculeView.js';
import type { Style } from './painter.js';
import { Equation } from './panels.js';

const NONE: readonly number[] = [];

/** The same atoms, before and after, and moved from one to the other by hand or by itself. */
export function ReactionStage({ play, insetRight, style, labels, still, onFail, view }: { play: ReactionPlay; insetRight: number; style: Style; labels: LabelMode; still: boolean; onFail: (why: string) => void; view: React.RefObject<MoleculeViewHandle | null> }) {
  useSyncExternalStore(play.subscribe, () => play.version);
  const { reaction, scene, at, playing } = play;
  // Shown as it starts for a moment, and then it goes.
  useEffect(() => {
    if (scene === null || still) return;
    const soon = setTimeout(() => { if (play.at === 0) play.play(); }, 1_100);
    return () => clearTimeout(soon);
  }, [play, scene, still]);
  const frame = useMemo(() => (scene === null ? null : between(scene, at)), [scene, at]);
  const names = useMemo(() => [namesFrom(reaction.reactants), namesFrom(reaction.products)] as const, [reaction]);
  // By what is joined to what in this very frame. Between the two nothing is, and each is an atom.
  const written = useMemo(() => (frame === null ? [] : labelsFor(frame, labels, { parts: partsIn(frame, at < 0.5 ? names[0] : names[1]) })), [frame, labels, names, at]);
  return (
    <>
      {scene === null || frame === null ? null : <MoleculeView ref={view} molecule={scene.before} frame={frame} also={scene.after.atoms} level style={style} atoms={NONE} bond={null} part={null} labels={written} measures={false} spinning={false} still={still} inset={360} insetRight={insetRight} onPick={() => undefined} onFail={onFail} />}
      <div className="hx-mol__equation">
        {reaction.products.length > 0 ? <p><Equation of={reaction} /></p> : <p>{reaction.reactants.map(({ of }) => of.name).join(' + ')}</p>}
        {scene === null ? null : (
          <div className="hx-mol__play">
            <button type="button" className="hx-btn hx-btn--quiet" onClick={() => (playing ? play.pause() : play.play())}>{playing ? 'Pause' : at >= 1 ? 'Again' : 'Play'}</button>
            <span>Before</span>
            <input type="range" min={0} max={1} step={0.005} value={at} aria-label="From before to after" onChange={(event) => play.seek(Number(event.target.value))} />
            <span>After</span>
          </div>
        )}
        <small>{scene !== null ? 'A picture of which atoms end up together. Not a simulation of the path they take.' : reaction.verdict === 'none' ? 'Nothing new forms, so there is nothing to draw.' : reaction.verdict === 'unknown' ? 'Nothing is drawn, because I do not know what would form.' : reaction.verdict === 'refused' ? '' : 'There is no picture, because I have no shape for one of these.'}</small>
      </div>
    </>
  );
}
