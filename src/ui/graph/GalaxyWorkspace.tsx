import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { arrange } from '../../galaxy/arrange.js';
import { inSpace } from '../../galaxy/space.js';
import { colourOf, KIND_NAMES, type Realm, type Star } from '../../galaxy/star.js';
import { buildUniverse, clean, countIn, pathTo, rootOf, search, SUN } from '../../galaxy/universe.js';
import { setWindowFullScreen } from '../../platform/screenMode.js';
import { tauriInvoke } from '../../platform/TauriPlatform.js';
import { markedNodeIds, type FoundSet } from '../../vault/FoundFiles.js';
import { parseFolders } from '../../vault/folders.js';
import { Icon } from '../components/Icon.js';
import { useSettings, useVictor } from '../VictorProvider.js';
import { GalaxyCanvas, type GalaxyView } from './GalaxyCanvas.js';
import { SpaceCanvas } from './SpaceCanvas.js';

/** A list longer than this is for searching, not for reading. */
const LISTED = 300;
const REALMS: ReadonlyArray<readonly [Realm, string]> = [['files', 'Files'], ['chrome', 'Chrome'], ['google', 'Google']];

const sizeText = (bytes: number): string =>
  bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(1)} GB` : bytes >= 1024 ** 2 ? `${(bytes / 1024 ** 2).toFixed(1)} MB` : bytes >= 1024 ? `${Math.round(bytes / 1024)} KB` : `${bytes} bytes`;
const dayText = (at: number): string => new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });

/**
 * The galaxy: every file, everything kept in Chrome, and every Google service,
 * over the whole window. What is in it is listed down the side as well, because
 * a picture is a poor way to find one thing whose name you know.
 */
export function GalaxyWorkspace({ choose }: { choose: ReactNode }) {
  const { fileCatalogue, found, galaxy, gaming, platform, runner } = useVictor();
  const config = useSettings(['vaultFolders', 'chromeInGalaxy', 'reduceMotion']);
  const roots = useMemo(() => parseFolders(config.vaultFolders).map(clean), [config.vaultFolders]);

  const [files, setFiles] = useState(() => fileCatalogue.state);
  useEffect(() => {
    setFiles(fileCatalogue.state);
    const stop = fileCatalogue.subscribe(setFiles);
    void fileCatalogue.ensure();
    return stop;
  }, [fileCatalogue, config.vaultFolders]);

  const [other, setOther] = useState(() => galaxy.state);
  useEffect(() => {
    setOther(galaxy.state);
    const stop = galaxy.subscribe(() => setOther(galaxy.state));
    void galaxy.look();
    return stop;
  }, [galaxy, config.chromeInGalaxy]);

  const [easy, setEasy] = useState(false);
  useEffect(() => gaming.subscribe(setEasy), [gaming]);

  const [realms, setRealms] = useState<ReadonlySet<Realm>>(() => new Set(REALMS.map(([realm]) => realm)));
  const universe = useMemo(
    () => buildUniverse({ files: files.files, roots, chrome: other.chrome, tabs: other.tabs, hidden: other.hidden, realms }),
    [files.files, roots, other.chrome, other.tabs, other.hidden, realms],
  );
  /* In depth, unless they would rather not or the graphics card cannot. */
  const [flat, setFlat] = useState(false);
  const [cannot, setCannot] = useState<string | null>(null);
  const isFlat = flat || cannot !== null;
  const arrangement = useMemo(() => (isFlat ? arrange(universe) : null), [universe, isFlat]);
  const space = useMemo(() => (isFlat ? null : inSpace(universe)), [universe, isFlat]);
  const totals = useMemo(() => {
    const count = { files: 0, chrome: 0, google: 0 };
    for (const star of universe.stars) if (star.kind !== 'folder' && star.kind !== 'sun') count[star.realm] += 1;
    return count;
  }, [universe]);

  /* Real icons, out of Chrome's own store. Nothing is fetched for them. */
  const [icons, setIcons] = useState<ReadonlyMap<string, HTMLImageElement>>(new Map());
  useEffect(() => {
    let wanted = true;
    void Promise.all(
      Object.entries(other.chrome?.icons ?? {}).map(async ([host, png]) => {
        const image = new Image();
        image.src = `data:image/png;base64,${png}`;
        return image.decode().then(() => [host, image] as const, () => null);
      }),
    ).then((loaded) => {
      if (wanted) setIcons(new Map(loaded.filter((one) => one !== null)));
    });
    return () => {
      wanted = false;
    };
  }, [other.chrome]);

  const view = useRef<GalaxyView>(null);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [at, setAt] = useState<string>(SUN);
  const [words, setWords] = useState('');
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [said, setSaid] = useState<{ text: string; bin?: boolean } | null>(null);
  const [listOpen, setListOpen] = useState(true);

  // Something chosen may be gone by now, or put out of sight.
  const selected = useMemo(() => new Set([...picked].filter((id) => universe.byId.has(id))), [picked, universe]);
  const here = universe.byId.has(at) ? at : SUN;

  const settled = useDeferredValue(words);
  const results = useMemo(() => search(universe, settled, LISTED), [universe, settled]);

  /* What he last found for them, which may have been before this was opened. */
  const [foundSet, setFoundSet] = useState<FoundSet | null>(found.current);
  useEffect(() => {
    setFoundSet(found.current);
    return found.subscribe(setFoundSet);
  }, [found]);
  const marked = useMemo(() => (foundSet === null ? [] : markedNodeIds(universe.stars, foundSet.paths)), [foundSet, universe]);
  const lit = useMemo(() => {
    if (settled.trim() !== '') return new Set(results.map((star) => star.id));
    return marked.length > 0 ? new Set(marked) : null;
  }, [settled, results, marked]);

  const go = useCallback((id: string) => {
    const star = universe.byId.get(id);
    if (star === undefined) return;
    setSaid(null);
    if (star.id === SUN) {
      setAt(SUN);
      setPicked(new Set());
      view.current?.fit();
      return;
    }
    setAt(star.kind === 'folder' ? id : (star.parent ?? SUN));
    setPicked(new Set([id]));
    view.current?.fly(id);
  }, [universe]);

  const pick = useCallback((id: string | null, also: boolean) => {
    setMenu(null);
    setSaid(null);
    if (id === null) return also ? undefined : setPicked(new Set());
    const star = universe.byId.get(id);
    if (star === undefined) return;
    setPicked((now) => {
      if (!also) return new Set([id]);
      const next = new Set(now);
      if (!next.delete(id)) next.add(id);
      return next;
    });
    setAt(star.kind === 'folder' ? id : (star.parent ?? SUN));
  }, [universe]);

  const act = useCallback(async (action: string, params: Record<string, string | readonly string[]>) => {
    setSaid(null);
    try {
      const result = await runner.run(action, params);
      return { ok: result.status === 'ok', text: result.message ?? (result.status === 'ok' ? 'Done.' : 'That did not work.') };
    } catch (error) {
      return { ok: false, text: error instanceof Error ? error.message : 'That did not work.' };
    }
  }, [runner]);

  const open = useCallback((id: string) => {
    const star = universe.byId.get(id);
    if (star === undefined) return;
    if (star.kind === 'folder') return go(id);
    const run = star.tab !== undefined ? act('chrome.do', { what: 'switch-tab', tab: star.tab })
      : star.url !== undefined ? act('chrome.do', { what: 'go', url: star.url })
        : star.path !== undefined ? act('files.openPath', { path: star.path }) : null;
    void run?.then(({ text }) => setSaid({ text }));
  }, [universe, act, go]);

  const chosen = useMemo(() => [...selected].flatMap((id) => universe.byId.get(id) ?? []), [selected, universe]);
  const canTouch = platform.capabilities.filesystem.available;
  /** Files of theirs, in a folder he was given. The shell checks this again. */
  const deletable = useMemo(
    () => (canTouch ? chosen.filter((star) => star.kind !== 'folder' && star.path !== undefined && rootOf(star.path, roots) !== null) : []),
    [canTouch, chosen, roots],
  );

  const remove = useCallback(() => {
    setMenu(null);
    if (deletable.length === 0) return;
    void act('files.recycle', { paths: deletable.map((star) => star.path ?? '') }).then(({ ok, text }) => {
      setSaid({ text, bin: ok });
      if (ok) setPicked(new Set());
    });
  }, [act, deletable]);
  const hide = useCallback(() => {
    setMenu(null);
    const ids = [...selected];
    if (ids.length === 0) return;
    void galaxy.hide(ids);
    setPicked(new Set());
    setSaid({ text: `${ids.length === 1 ? 'Hidden' : `${ids.length} hidden`} from the galaxy. Nothing was deleted.` });
  }, [galaxy, selected]);

  const [fullScreen, setFullScreen] = useState(false);
  const fill = useCallback((on: boolean) => void setWindowFullScreen(on).then(setFullScreen), []);
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const typing = event.target instanceof HTMLElement && /^(?:INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName);
      // A question about deleting has the keys while it is up.
      if (document.querySelector('[role="dialog"], [role="alertdialog"]') !== null) return;
      if (event.key === 'Escape') {
        if (menu !== null) setMenu(null);
        else if (words !== '') setWords('');
        else if (selected.size > 0) setPicked(new Set());
        else if (fullScreen) fill(false);
        else view.current?.fit();
      } else if (event.key === 'Delete' && !typing) remove();
      else if (event.key === 'f' && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        setListOpen(true);
        box.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menu, words, selected, fullScreen, fill, remove]);
  const leave = useRef(fullScreen);
  leave.current = fullScreen;
  useEffect(() => () => {
    if (leave.current) void setWindowFullScreen(false);
  }, []);

  const listed = settled.trim() !== '' ? results : [...(universe.children.get(here) ?? [])].sort((a, b) => Number(b.kind === 'folder') - Number(a.kind === 'folder') || (b.visits ?? 0) - (a.visits ?? 0) || (a.kind === 'folder' ? a.title.localeCompare(b.title) : (b.whenMs ?? 0) - (a.whenMs ?? 0) || a.title.localeCompare(b.title)));
  const one = chosen.length === 1 ? chosen[0] : undefined;

  /** Anything missing, and why. Each of these is a thing somebody can act on. */
  const notes = [
    ...(!canTouch ? ['Your files and Chrome can only be read by the Victor desktop app.']
      : roots.length === 0 ? ['No folders yet. Give him some in Settings, under Storage, and your files appear here.']
        : files.scanning ? ['Looking through your folders...']
          : universe.files.shown < universe.files.total ? [`Showing the ${universe.files.shown.toLocaleString()} newest of ${universe.files.total.toLocaleString()} files.`] : []),
    ...(files.truncated ? ['You have more files than he lists in one go.'] : []),
    ...(other.reading ? ['Reading Chrome...'] : other.chrome !== null && other.chrome.why !== '' ? [other.chrome.why] : []),
    ...(cannot !== null ? [`Shown flat, because this computer cannot draw it in 3D. ${cannot}`] : []),
    ...(canTouch && config.chromeInGalaxy !== true ? ['Chrome is turned off in Settings, under Storage.'] : []),
  ];

  const shown = {
    icons, selected, lit, still: config.reduceMotion === true || easy, inset: listOpen && window.innerWidth > 900 ? 330 : 0,
    onSelect: pick, onOpen: open,
    onMenu: (id: string, where: { x: number; y: number }) => {
      if (!selected.has(id)) pick(id, false);
      setMenu(where);
    },
  };

  return (
    <div className="hx-galaxy">
      {space !== null && <SpaceCanvas ref={view} space={space} {...shown} onFail={setCannot} />}
      {arrangement !== null && <GalaxyCanvas ref={view} arrangement={arrangement} {...shown} />}

      <aside className={`hx-galaxy__side${listOpen ? '' : ' hx-galaxy__side--shut'}`} aria-label="Everything in the galaxy">
        <div className="hx-galaxy__find">
          <input ref={box} className="hx-input" type="search" value={words} placeholder="Search everything..." aria-label="Search everything in the galaxy"
            onChange={(event) => setWords(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && results[0] !== undefined) go(results[0].id);
            }}
          />
          <button type="button" className="hx-btn hx-btn--quiet" aria-expanded={listOpen} onClick={() => setListOpen((is) => !is)}>
            {listOpen ? 'Hide list' : 'List'}
          </button>
        </div>

        {listOpen && (
          <>
            {settled.trim() === '' ? (
              <nav className="hx-galaxy__path" aria-label="Where this is">
                <button type="button" onClick={() => go(SUN)}>Everything</button>
                {pathTo(universe, here).map((star) => (
                  <button type="button" key={star.id} onClick={() => go(star.id)}>{star.title}</button>
                ))}
              </nav>
            ) : (
              <p className="hx-galaxy__path" role="status">{results.length === 0 ? 'Nothing by that name.' : `${results.length}${results.length === LISTED ? ' or more' : ''} found`}</p>
            )}
            <ul className="hx-galaxy__list">
              {listed.slice(0, LISTED).map((star) => (
                <li key={star.id}>
                  <button type="button" className="hx-galaxy__row" aria-pressed={selected.has(star.id)} title={star.path ?? star.url ?? star.title}
                    onClick={(event) => (event.ctrlKey || event.metaKey || event.shiftKey ? pick(star.id, true) : go(star.id))} onDoubleClick={() => open(star.id)}
                  >
                    <Mark star={star} icon={star.host === undefined ? undefined : other.chrome?.icons[star.host]} />
                    <span className="hx-galaxy__name">{star.title}</span>
                    <span className="hx-galaxy__more">{star.kind === 'folder' ? countIn(universe, star.id).toLocaleString() : (star.visits ?? 0) > 0 ? `${(star.visits ?? 0).toLocaleString()}×` : ''}</span>
                  </button>
                </li>
              ))}
              {listed.length > LISTED && <li className="hx-muted">And {(listed.length - LISTED).toLocaleString()} more. Search to find one.</li>}
            </ul>
            {notes.length > 0 && <p className="hx-galaxy__note" role="status">{notes.join(' ')}</p>}
          </>
        )}

        {(chosen.length > 0 || said !== null) && (
          <section className="hx-galaxy__card" aria-label="What is chosen">
            {one !== undefined && (
              <>
                <h2 className="hx-galaxy__title">{one.title}</h2>
                <p className="hx-galaxy__facts">
                  <span style={{ color: colourOf(one) }}>{KIND_NAMES[one.kind]}</span>
                  {one.kind === 'folder' && <span>{countIn(universe, one.id).toLocaleString()} inside</span>}
                  {one.sizeBytes !== undefined && <span>{sizeText(one.sizeBytes)}</span>}
                  {(one.visits ?? 0) > 0 && <span>visited {(one.visits ?? 0).toLocaleString()} times</span>}
                  {(one.whenMs ?? 0) > 0 && <span>{one.kind === 'site' ? 'last ' : ''}{dayText(one.whenMs ?? 0)}</span>}
                </p>
                {one.note !== undefined && <p className="hx-galaxy__note">{one.note}</p>}
                {(one.path ?? one.url) !== undefined && <p className="hx-galaxy__where">{one.path ?? one.url}</p>}
                {canTouch && one.kind !== 'folder' && one.path !== undefined && deletable.length === 0 && (
                  <p className="hx-galaxy__note">This is not in a folder you have given him, so he cannot open or delete it. Add the folder in Settings, under Storage.</p>
                )}
              </>
            )}
            {chosen.length > 1 && (
              <>
                <h2 className="hx-galaxy__title">{chosen.length} chosen</h2>
                <p className="hx-galaxy__note">{chosen.slice(0, 5).map((star) => star.title).join(', ')}{chosen.length > 5 ? ` and ${chosen.length - 5} more` : ''}</p>
              </>
            )}
            {chosen.length > 0 && (
              <div className="hx-galaxy__do">
                {one !== undefined && one.kind !== 'folder' && canTouch && (one.path === undefined || deletable.length > 0) && (
                  <button type="button" className="hx-btn" onClick={() => open(one.id)}>{one.path !== undefined ? 'Open' : one.tab !== undefined ? 'Go to this tab' : 'Open in Chrome'}</button>
                )}
                {deletable.length > 0 && (
                  <button type="button" className="hx-btn hx-galaxy__delete" onClick={remove}>{deletable.length === 1 ? 'Delete file' : `Delete ${deletable.length} files`}</button>
                )}
                <button type="button" className="hx-btn hx-btn--quiet" title="Out of sight here. Nothing is deleted." onClick={hide}>Hide from galaxy</button>
              </div>
            )}
            {said !== null && (
              <p className="hx-galaxy__said" role="status">
                {said.text}
                {said.bin === true && (
                  <button type="button" className="hx-btn hx-btn--quiet" onClick={() => void tauriInvoke()?.('recycle_bin_open').catch(() => undefined)}>Open Recycle Bin</button>
                )}
              </p>
            )}
          </section>
        )}
      </aside>

      {menu !== null && chosen.length > 0 && (
        <div className="hx-galaxy__menu" role="menu" style={{ left: Math.min(menu.x, window.innerWidth - 220), top: Math.min(menu.y, window.innerHeight - 170) }}>
          {one !== undefined && <button type="button" role="menuitem" onClick={() => { setMenu(null); open(one.id); }}>{one.kind === 'folder' ? 'Go closer' : 'Open'}</button>}
          {deletable.length > 0 && <button type="button" role="menuitem" className="hx-galaxy__delete" onClick={remove}>{deletable.length === 1 ? 'Delete file' : `Delete ${deletable.length} files`}</button>}
          <button type="button" role="menuitem" onClick={hide}>Hide from galaxy</button>
        </div>
      )}

      {foundSet !== null && settled.trim() === '' && (
        <div className="hx-graph__found hx-galaxy__found" role="status">
          <span>{marked.length === 0 ? `Nothing Victor found for "${foundSet.query}" is in here.` : `${marked.length} file${marked.length === 1 ? '' : 's'} Victor found for "${foundSet.query}".`}</span>
          <button onClick={() => found.clear()} type="button">Clear</button>
        </div>
      )}

      <div className="hx-spatial__bar">
        {choose}
        <span className="hx-spatial__gap" aria-hidden="true" />
        {REALMS.map(([realm, name]) => (
          <button key={realm} type="button" className="hx-btn hx-btn--quiet" aria-pressed={realms.has(realm)}
            onClick={() => setRealms((now) => {
              const next = new Set(now);
              if (!next.delete(realm)) next.add(realm);
              return next;
            })}
          >
            {name}{realms.has(realm) && ` ${totals[realm].toLocaleString()}`}
          </button>
        ))}
        <span className="hx-spatial__gap" aria-hidden="true" />
        <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={!isFlat} title={cannot === null ? 'Drag to turn it, wheel to come closer, right button to slide it' : 'Try to draw it in 3D again'} onClick={() => { if (cannot !== null) { setCannot(null); setFlat(false); } else setFlat((is) => !is); }}>3D</button>
        <button type="button" className="hx-btn hx-btn--quiet" aria-label="Closer" onClick={() => view.current?.zoom(1.6)}><Icon name="plus" size={15} /></button>
        <button type="button" className="hx-btn hx-btn--quiet" aria-label="Further away" onClick={() => view.current?.zoom(1 / 1.6)}>&minus;</button>
        <button type="button" className="hx-btn hx-btn--quiet" onClick={() => go(SUN)}>See it all</button>
        <button type="button" className="hx-btn hx-btn--quiet" disabled={files.scanning || other.reading} onClick={() => { void fileCatalogue.refresh(); void galaxy.look(true); }}>Look again</button>
        {other.hidden.size > 0 && <button type="button" className="hx-btn hx-btn--quiet" onClick={() => void galaxy.showAll()}>Show {other.hidden.size} hidden</button>}
        <button type="button" className="hx-btn" aria-pressed={fullScreen} onClick={() => fill(!fullScreen)}>
          <Icon name="panel" size={15} /> {fullScreen ? 'Leave full screen' : 'Full screen'}
        </button>
      </div>
    </div>
  );
}

function Mark({ star, icon }: { star: Star; icon: string | undefined }) {
  if (icon !== undefined) return <img className="hx-galaxy__mark" src={`data:image/png;base64,${icon}`} alt="" />;
  return <span className={`hx-galaxy__mark hx-galaxy__mark--${star.kind === 'folder' ? 'folder' : 'dot'}`} style={{ background: colourOf(star) }} aria-hidden="true" />;
}
