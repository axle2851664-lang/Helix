import { useEffect, useMemo, useRef, useState } from 'react';
import type { Reaction } from '../../molecular/reactions.js';
import { between, type Scene } from '../../molecular/scene.js';
import { labelsFor, namesFrom, partsIn, type LabelMode } from '../../molecular/labels.js';
import { MoleculeView, type MoleculeViewHandle } from './MoleculeView.js';
import type { Style } from './painter.js';
import { Equation } from './panels.js';

const NONE: readonly number[] = [];
const TAKES_MS = 2_800;

/** The same atoms, before and after, and moved from one to the other by hand or by itself. */
export function ReactionStage({ reaction, scene, style, labels, still, onFail, view }: { reaction: Reaction; scene: Scene | null; style: Style; labels: LabelMode; still: boolean; onFail: (why: string) => void; view: React.RefObject<MoleculeViewHandle | null> }) {
  const [at, setAt] = useState(0);
  const [playing, setPlaying] = useState(false);
  const from = useRef(0);
  // Shown as it starts for a moment, and then it goes.
  useEffect(() => {
    setAt(0);
    setPlaying(false);
    if (scene === null || still) return;
    const soon = setTimeout(() => { from.current = 0; setPlaying(true); }, 1_100);
    return () => clearTimeout(soon);
  }, [scene, still]);
  useEffect(() => {
    if (!playing) return;
    const start = performance.now() - from.current * TAKES_MS;
    let request = requestAnimationFrame(function go(now) {
      const next = Math.min(1, Math.max(0, (now - start) / TAKES_MS));
      setAt(next);
      if (next < 1) request = requestAnimationFrame(go);
      else setPlaying(false);
    });
    return () => cancelAnimationFrame(request);
  }, [playing]);
  const frame = useMemo(() => (scene === null ? null : between(scene, at)), [scene, at]);
  const names = useMemo(() => [namesFrom(reaction.reactants), namesFrom(reaction.products)] as const, [reaction]);
  // By what is joined to what in this very frame. Between the two nothing is, and each is an atom.
  const written = useMemo(() => (frame === null ? [] : labelsFor(frame, labels, { parts: partsIn(frame, at < 0.5 ? names[0] : names[1]) })), [frame, labels, names, at]);
  return (
    <>
      {scene === null || frame === null ? null : <MoleculeView ref={view} molecule={scene.before} frame={frame} also={scene.after.atoms} level style={style} atoms={NONE} bond={null} part={null} labels={written} measures={false} spinning={false} still={still} inset={360} onPick={() => undefined} onFail={onFail} />}
      <div className="hx-mol__equation">
        {reaction.products.length > 0 ? <p><Equation of={reaction} /></p> : <p>{reaction.reactants.map(({ of }) => of.name).join(' + ')}</p>}
        {scene === null ? null : (
          <div className="hx-mol__play">
            <button type="button" className="hx-btn hx-btn--quiet" onClick={() => { from.current = at >= 1 ? 0 : at; setPlaying(!playing); }}>{playing ? 'Pause' : at >= 1 ? 'Again' : 'Play'}</button>
            <span>Before</span>
            <input type="range" min={0} max={1} step={0.005} value={at} aria-label="From before to after" onChange={(event) => { setPlaying(false); setAt(Number(event.target.value)); }} />
            <span>After</span>
          </div>
        )}
        <small>{scene !== null ? 'A picture of which atoms end up together. Not a simulation of the path they take.' : reaction.verdict === 'none' ? 'Nothing new forms, so there is nothing to draw.' : reaction.verdict === 'unknown' ? 'Nothing is drawn, because I do not know what would form.' : reaction.verdict === 'refused' ? '' : 'There is no picture, because I have no shape for one of these.'}</small>
      </div>
    </>
  );
}
