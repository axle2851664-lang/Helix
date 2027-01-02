import { useState, useSyncExternalStore } from 'react';
import { Icon } from '../components/Icon.js';
import { useVictor } from '../VictorProvider.js';
import type { StageAsked } from '../../spatial/ask.js';
import { canPlay, canTurn } from '../../spatial/live.js';
import type { SpatialObject } from '../../spatial/SpatialScene.js';
import type { ProjectSummary } from '../../projects/types.js';

/** What each of them is, in a word, for a list. */
const sort = (one: SpatialObject): string => (one.test === true ? 'Practice' : one.live === undefined ? 'Picture' : { molecule: 'Molecule', simulation: 'Simulation', reaction: 'Reaction', solid: '3D', world: 'Real world' }[one.live.kind]);

/** Everything that can be put there, and a line to say what. All of it is always to be seen, with why it cannot be pressed. */
export function PutPanel({ projects, onProject, onClose }: { projects: readonly ProjectSummary[]; onProject: (id: string) => void; onClose: () => void }) {
  const { spatialDesk: desk, solidDesk, lab, paintDesk, imageResults } = useVictor();
  useSyncExternalStore(desk.subscribe, () => desk.version);
  useSyncExternalStore(lab.subscribe, () => lab.state);
  useSyncExternalStore(solidDesk.subscribe, () => solidDesk.version);
  const [words, setWords] = useState('');
  const [said, setSaid] = useState<string | null>(null);
  const tell = (work: Promise<string | null>) => { setSaid(null); void work.then(setSaid, (error: unknown) => setSaid(error instanceof Error ? error.message : String(error))); };
  const ask = () => {
    const what = words.trim();
    if (what === '') return;
    const makes = /^(?:make|create|design|build|draw|paint|simulate|react|mix)\b/i.test(what);
    tell(desk.does({ kind: 'put', what, make: makes, plainly: true }).then((one) => { setWords(''); return one; }));
  };
  const bench = desk.fromLab();
  const solid = desk.fromSolid();
  const found = imageResults.outcome?.results.length ?? 0;
  const row = (title: string, what: string | null, none: string, go: () => void) => (
    <button type="button" className="hx-put__row" disabled={what === null || desk.busy !== null} title={what === null ? none : `Put it in Spatial`} onClick={go}>
      <span>{title}</span><small>{what ?? none}</small>
    </button>
  );
  return (
    <section className="hx-put" aria-label="Put something in Spatial">
      <header><h2 className="hx-panel__title">Put something in</h2><button type="button" className="hx-iconbtn" aria-label="Close" onClick={onClose}><Icon name="close" size={14} /></button></header>
      <form onSubmit={(event) => { event.preventDefault(); ask(); }}>
        <input className="hx-input" value={words} placeholder="Benzene, or: make a 3D skull" aria-label="What to put in Spatial" onChange={(event) => setWords(event.target.value)} />
        <button type="submit" className="hx-btn" disabled={words.trim() === '' || desk.busy !== null}>Put it in</button>
      </form>
      {desk.busy !== null ? <p className="hx-muted" role="status">{desk.busy}...</p> : said !== null ? <p className="hx-muted" role="status">{said}</p> : null}
      {row('From the Molecular screen', bench.length === 0 ? null : bench.map((one) => one.label).join(', '), 'Nothing is on the bench there yet', () => tell(desk.send('lab')))}
      {row('From the 3D screen', solid[0]?.label ?? null, 'Nothing is open there yet', () => tell(desk.send('solid')))}
      {row('The picture you made', paintDesk.now?.name ?? null, 'Nothing is open on the Pictures screen', () => tell(desk.send('paint')))}
      {row('Pictures you searched for', found === 0 ? null : `${Math.min(12, found)} of them`, 'Search for some first', () => tell(desk.does({ kind: 'put', what: 'image results', make: false, plainly: true })))}
      <label className="hx-put__row hx-put__row--pick"><span>A project&rsquo;s images</span>
        <select className="hx-select" defaultValue="" disabled={projects.length === 0} aria-label="Load a project onto the stage" onChange={(event) => { if (event.target.value) onProject(event.target.value); event.target.value = ''; }}>
          <option value="">{projects.length === 0 ? 'There are no projects yet' : 'Choose one\u2026'}</option>
          {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
        </select>
      </label>
    </section>
  );
}

/** What there is, from the front to the back, and the way to change that by pressing. */
export function LayersPanel() {
  const { spatialDesk: desk } = useVictor();
  useSyncExternalStore(desk.subscribe, () => desk.version);
  const { scene } = desk;
  const all = [...scene.objects].reverse();
  if (all.length === 0) return null;
  return (
    <section className="hx-layers" aria-label="Layers, from the front to the back">
      <header><span>Front</span><span>{all.length} {all.length === 1 ? 'layer' : 'layers'}</span></header>
      <ol>
        {all.map((one, i) => (
          <li key={one.id} data-chosen={one.id === scene.selectedId ? '' : undefined}>
            <button type="button" className="hx-layers__name" onClick={() => scene.select(one.id)} title={one.label}><span>{one.label}</span><small>{sort(one)}</small></button>
            <button type="button" className="hx-iconbtn" aria-label={`${one.label}: one layer forward`} disabled={i === 0} onClick={() => scene.shift(one.id, 1)}>{'\u2191'}</button>
            <button type="button" className="hx-iconbtn" aria-label={`${one.label}: one layer back`} disabled={i === all.length - 1} onClick={() => scene.shift(one.id, -1)}>{'\u2193'}</button>
          </li>
        ))}
      </ol>
      <footer>Back</footer>
    </section>
  );
}

/** What can be done to the one that is chosen, by pressing what could also be said. */
export function ChosenBar() {
  const { spatialDesk: desk } = useVictor();
  useSyncExternalStore(desk.subscribe, () => desk.version);
  const one = desk.scene.selected;
  const deep = one?.live !== undefined && canTurn(one.live);
  const does = (it: StageAsked) => () => { if (one !== null) void desk.act(it, one.id); };
  const button = (label: string, it: StageAsked, title: string, on = true, pressed?: boolean) => (
    <button type="button" className="hx-btn hx-btn--quiet" disabled={one === null || !on} title={one === null ? 'Choose something on the stage first' : title} {...(pressed === undefined ? {} : { 'aria-pressed': pressed })} onClick={does(it)}>{label}</button>
  );
  const goes = one !== null && desk.goes(one);
  return (
    <div className="hx-spatial__bar hx-spatial__chosen" role="toolbar" aria-label="The one that is chosen">
      <span className="hx-spatial__which" role="status">{one === null ? 'Nothing chosen' : <><strong>{one.label}</strong> <small>{desk.size(one)}, layer {desk.scene.layer(one.id)} of {desk.scene.objects.length}</small></>}</span>
      <span className="hx-spatial__gap" aria-hidden="true" />
      {button('Smaller', { do: 'size', way: -1 }, '15, 30, 45 and then 60% smaller')}
      {button('Bigger', { do: 'size', way: 1 }, '15, 30, 45 and then 60% bigger. Both hands or the wheel make it any size')}
      {button('Original', { do: 'reset' }, 'As it was when it was put here')}
      <span className="hx-spatial__gap" aria-hidden="true" />
      {button('To the back', { do: 'layer', to: 'back' }, 'Behind all of the others')}
      {button('To the front', { do: 'layer', to: 'front' }, 'Before all of the others')}
      <span className="hx-spatial__gap" aria-hidden="true" />
      {button(one?.spinning === true ? 'Stop turning' : 'Turn slowly', { do: 'spin', on: one?.spinning !== true }, deep ? 'Hold Shift and drag to turn it yourself' : 'Only what is in 3D has another side', deep)}
      {button(goes ? 'Pause' : 'Play', { do: goes ? 'pause' : 'play' }, canPlay(one?.live) ? goes ? 'Hold it still' : 'Set it going' : 'There is nothing in this to play', canPlay(one?.live))}
      {button('Take off', { do: 'remove' }, 'Off the stage. No file is deleted')}
    </div>
  );
}
