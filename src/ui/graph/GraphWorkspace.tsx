import { useEffect, useMemo, useState } from 'react';
import { GraphCanvas } from './GraphCanvas.js';
import { Icon } from '../components/Icon.js';
import { VaultGraph, type VaultDocumentType, type VaultNode } from '../../vault/VaultGraph.js';
import { generateDemoVault } from '../../vault/demoVault.js';
import { REAL_VAULT, isDemo, realVaultBlocker } from '../../vault/config.js';
import { markedNodeIds, type FoundSet } from '../../vault/FoundFiles.js';
import { buildFileGraph } from '../../vault/fileGraph.js';
import { parseFolders } from '../../vault/folders.js';
import { useSettings, useVictor } from '../VictorProvider.js';
import type { VaultDocument } from '../../vault/VaultGraph.js';

/**
 * The vault graph workspace: canvas in the centre, inspector left, filters
 * right, matching the layout in the brief.
 *
 * The graph is built once from the configured vault. In demo mode that is the
 * seeded fixtures, so the arrangement is identical every run.
 */

const TYPE_LABELS: Record<VaultDocumentType, string> = {
  client: 'Clients',
  project: 'Projects',
  meeting: 'Meetings',
  invoice: 'Invoices',
  // Not 'Notes'. A note in Victor is a Notepad note; these are files the
  // user wrote elsewhere and Victor is only reading.
  document: 'Documents',
  missing: 'Not written',
};

const TYPE_COLOURS: Record<VaultDocumentType, string> = {
  client: '#e0243c',
  project: '#e08a24',
  meeting: '#4ba3e3',
  invoice: '#35c759',
  document: '#8c8794',
  missing: '#55505a',
};

const ALL_TYPES: VaultDocumentType[] = [
  'client',
  'project',
  'meeting',
  'invoice',
  'document',
  'missing',
];

export function GraphWorkspace() {
  const { platform, found, fileCatalogue, runner } = useVictor();
  /*
    The folders come from the setting now, not from a constant in
    source. Read here rather than captured once, so a folder added in
    Settings is indexed on the next visit instead of the next build.
  */
  const settings = useSettings(['vaultFolders', 'vaultMode']);
  const roots = parseFolders(settings.vaultFolders);
  /* A setting now, not a build-time variable. Changing it takes effect here. */
  const demo = isDemo(settings.vaultMode);

  /*
    What Victor's last search found. Read on mount as well as
    subscribed, because the usual order is "find X" and THEN open the
    galaxy - a screen that only listened would show nothing.
  */
  const [foundSet, setFoundSet] = useState<FoundSet | null>(found?.current ?? null);
  useEffect(() => {
    if (!found) return;
    setFoundSet(found.current);
    return found.subscribe(setFoundSet);
  }, [found]);

  // Null means "not read yet", which is what separates loading from a
  // genuinely empty vault.
  const [documents, setDocuments] = useState<readonly VaultDocument[] | null>(null);

  /*
    Loading, for either mode.

    The demo vault used to be a useState initialiser, which runs once -
    so switching the mode did nothing until the screen was remounted.
    Now that the mode is a setting somebody can change while looking at
    this screen, it has to be an effect.

    Depends on the stored folder TEXT, not on the parsed array: parsing
    produces a new array every render, and an array in the dependencies
    would restart the read forever. Adding a folder in Settings now
    re-indexes here, which it also did not do before.
  */
  const folderText = settings.vaultFolders;

  useEffect(() => {
    if (demo) {
      setDocuments(generateDemoVault());
      return;
    }

    // Back to "not read yet", so the screen says it is loading rather
    // than showing the other mode's documents while the disk is read.
    setDocuments(null);

    let cancelled = false;
    void platform
      .readVaultDocuments({
        roots: parseFolders(folderText),
        maxFileBytes: REAL_VAULT.maxFileBytes,
        ignoredDirectories: REAL_VAULT.ignoredDirectories,
      })
      .then((files) => {
        if (cancelled) return;
        setDocuments(
          files.map((file) => ({
            path: file.path,
            fileName: file.fileName,
            content: file.content,
            sizeBytes: file.sizeBytes,
          }))
        );
      });

    // A vault read that outlives the screen must not set state on the way out.
    return () => {
      cancelled = true;
    };
  }, [platform, demo, folderText]);

  // Rebuilt only when the documents change: rebuilding on every render would
  // restart the layout.
  /*
    Every file, not only the linked notes.

    Off by default: the note graph is about how your writing connects,
    and dropping a few thousand unlinked files into it would bury that
    under the folder tree. On, it is the whole machine.
  */
  const [showAllFiles, setShowAllFiles] = useState(false);
  const [catalogue, setCatalogue] = useState(() => fileCatalogue?.state ?? null);

  useEffect(() => {
    if (!fileCatalogue || !showAllFiles) return;
    setCatalogue(fileCatalogue.state);
    const stop = fileCatalogue.subscribe(setCatalogue);
    void fileCatalogue.ensure();
    return stop;
  }, [fileCatalogue, showAllFiles]);

  const fileGraph = useMemo(
    () => (showAllFiles && catalogue ? buildFileGraph(catalogue.files) : null),
    [showAllFiles, catalogue],
  );

  const graph = useMemo(() => VaultGraph.build(documents ?? []), [documents]);

  const [hidden, setHidden] = useState<Set<VaultDocumentType>>(new Set());
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [pathIds, setPathIds] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  // Sliders in the reference are Repel and Link length. Link length is the
  // inverse of spring stiffness: a longer link is a weaker pull.
  const [repel, setRepel] = useState(2400);
  const [linkLength, setLinkLength] = useState(50);

  const forces = useMemo(
    () => ({ repulsion: repel, attraction: 0.012 - (linkLength / 100) * 0.011 }),
    [repel, linkLength]
  );

  const stats = useMemo(() => graph.stats(), [graph]);

  /**
   * Why the graph looks the way it does. An empty graph has several very
   * different causes - still reading, no folders configured, a host that
   * cannot reach a filesystem, or genuinely no documents - and showing nothing
   * without saying which is the state this screen was worst at.
   */
  const vaultNote = useMemo(() => {
    if (demo) {
      return 'Demo fixtures. Invented, seeded, identical every run - safe to record.';
    }
    const blocker = realVaultBlocker(roots);
    if (blocker) return blocker;
    if (!platform.capabilities.filesystem.available) {
      return platform.capabilities.filesystem.reason ?? 'This host cannot read your folders.';
    }
    if (documents === null) return 'Reading your folders...';
    if (documents.length === 0) {
      return `No documents found in ${roots.join(', ')}. Markdown and text files only.`;
    }
    return `${documents.length} file${documents.length === 1 ? '' : 's'} from ${roots.join(', ')}.`;
  }, [documents, platform]);

  const visible = useMemo(() => {
    /*
      When showing every file the type filters do not apply: they name
      note kinds (client, invoice, meeting) that a catalogue knows
      nothing about, and filtering by them would hide almost
      everything for no reason the person could see.
    */
    if (fileGraph !== null) {
      return { nodes: fileGraph.nodes, edges: fileGraph.edges };
    }
    const nodes = graph.nodes.filter((node) => !hidden.has(node.type));
    const ids = new Set(nodes.map((node) => node.id));
    const edges = graph.edges.filter((edge) => ids.has(edge.source) && ids.has(edge.target));
    return { nodes, edges };
  }, [graph, hidden, fileGraph]);

  /* Paths from the search resolved to nodes actually on screen. */
  const marked = useMemo(
    () => (foundSet === null ? [] : markedNodeIds(visible.nodes, foundSet.paths)),
    [foundSet, visible.nodes],
  );

  /*
    The focused node has to come from whichever graph is drawn.
    Reading it off the note graph while showing files meant clicking a
    file did nothing at all: the inspector sat on "click a document"
    while a document was plainly selected.
  */
  const focused = useMemo(() => {
    if (focusedId === null) return undefined;
    if (fileGraph !== null) return fileGraph.nodes.find((node) => node.id === focusedId);
    return graph.get(focusedId);
  }, [focusedId, fileGraph, graph]);

  /* A catalogued file: no content to show, but something to open. */
  /*
    While files are drawn, nothing in the inspector may read the note
    graph: a folder node is not in it either, so the link lists said
    "Nothing" about a graph the person is not looking at.
  */
  const inFileGraph = fileGraph !== null;
  /*
    The button appears only where opening can actually happen. The
    file actions are registered in the shell and nowhere else, so in a
    browser this offered a button whose only possible outcome was
    "Victor has no action called files.openPath" - a dead control that
    looks like a broken one.
  */
  const canOpen = platform.capabilities.filesystem.available;
  const openable = inFileGraph && focused?.path !== undefined;
  const [opening, setOpening] = useState<string | null>(null);

  const openFocused = (): void => {
    if (focused?.path === undefined) return;
    setOpening(null);
    void runner
      .run('files.openPath', { path: focused.path })
      .then((result) => {
        // Said either way. A button that does nothing visible when it
        // fails is one you press again, and again.
        setOpening(result.status === 'ok' ? 'Opened.' : (result.message ?? 'That did not open.'));
      })
      .catch((error: unknown) => {
        setOpening(error instanceof Error ? error.message : 'That did not open.');
      });
  };

  /** Title search. Empty query means no list, not every document. */
  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (needle === '') return [];
    // Searches whichever graph is drawn. Searching the note graph
    // while showing files found nothing, for every term, with no
    // explanation - the box simply appeared not to work.
    const pool = fileGraph === null ? graph.nodes : fileGraph.nodes;
    return pool
      .filter((node) => node.title.toLowerCase().includes(needle))
      .sort((a, b) => b.degree - a.degree || a.title.localeCompare(b.title))
      .slice(0, 12);
  }, [graph, query, fileGraph]);

  /** Most-connected documents, the fastest way into an unfamiliar vault. */
  /*
    The hubs have to describe what is on screen. Reading them off the
    note graph while the file graph was drawn produced "Nothing linked
    yet" over a screenful of obvious hubs - the panel contradicting the
    picture beside it.
  */
  const hubs = useMemo(() => {
    if (fileGraph === null) return graph.hubs(8);
    return [...fileGraph.nodes]
      .sort((a, b) => b.degree - a.degree || a.title.localeCompare(b.title))
      .slice(0, 8);
  }, [graph, fileGraph]);

  const toggleType = (type: VaultDocumentType) => {
    setHidden((current) => {
      const next = new Set(current);
      if (next.has(type)) next.delete(type);
      else next.add(type);
      return next;
    });
  };

  /** Shift-click traces from the focused document to the clicked one. */
  const trace = (id: string) => {
    if (!focusedId || focusedId === id) {
      setFocusedId(id);
      setPathIds([]);
      return;
    }
    const path = graph.shortestPath(focusedId, id);
    setPathIds(path.map((node) => node.id));
  };

  const focus = (id: string | null) => {
    setFocusedId(id);
    setPathIds([]);
  };

  return (
    <div className="hx-graph">
      {/* ---------------- left: inspector and hubs ---------------- */}
      <aside className="hx-graph__side">
        <section className="hx-panel">
          <h2 className="hx-panel__title">Search</h2>
          <input
            className="hx-input"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search the vault..."
            aria-label="Search documents by title"
          />
          {query.trim() !== '' && (
            <NodeList nodes={matches} empty="No document by that name." onSelect={focus} />
          )}

          {fileCatalogue && (
            <label className="hx-graph__allfiles">
              <input
                checked={showAllFiles}
                onChange={(event) => setShowAllFiles(event.target.checked)}
                type="checkbox"
              />
              <span>Show every file</span>
            </label>
          )}

          {/*
            What is actually on screen, said plainly. A graph showing
            1500 of 40000 files and not saying so would have somebody
            concluding a file is missing when it is merely not drawn.
          */}
          {fileGraph !== null && (
            <p className="hx-graph__count" role="status">
              {catalogue?.scanning === true
                ? 'Looking through your folders...'
                : fileGraph.shown < fileGraph.total
                  ? `Showing the ${fileGraph.shown} most recent of ${fileGraph.total} files.`
                  : `${fileGraph.total} file${fileGraph.total === 1 ? '' : 's'}.`}
              {catalogue?.truncated === true && ' The scan hit its limit, so there may be more.'}
            </p>
          )}
        </section>

        <section className="hx-panel">
          <h2 className="hx-panel__title">Top hubs</h2>
          <NodeList
            nodes={hubs}
            empty="Nothing linked yet."
            onSelect={focus}
          />
        </section>

        <section className="hx-panel">
          <h2 className="hx-panel__title">Forces</h2>
          <label className="hx-field">
            <span className="hx-field__label">Repel</span>
            <input
              type="range"
              min={400}
              max={6000}
              step={100}
              value={repel}
              onChange={(event) => setRepel(Number(event.target.value))}
            />
          </label>
          <label className="hx-field">
            <span className="hx-field__label">Link length</span>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={linkLength}
              onChange={(event) => setLinkLength(Number(event.target.value))}
            />
          </label>
        </section>

        <section className="hx-panel">
          <h2 className="hx-panel__title">Inspector</h2>
          {focused ? (
            <>
              <div className="hx-graph__title">{focused.title}</div>
              <div className="hx-graph__meta">
                <span className="hx-tag" style={{ color: TYPE_COLOURS[focused.type] }}>
                  {TYPE_LABELS[focused.type]}
                </span>
                <span>{focused.degree} links</span>
              </div>

              {focused.missing ? (
                <p className="hx-muted">
                  This document is linked to but has never been written.
                </p>
              ) : openable ? (
                <>
                  <p className="hx-graph__path">{focused.path}</p>
                  {canOpen && (
                    <button className="hx-btn" onClick={openFocused} type="button">
                      Open this file
                    </button>
                  )}
                  {opening !== null && (
                    <p className="hx-muted" role="status">
                      {opening}
                    </p>
                  )}
                </>
              ) : inFileGraph ? (
                <p className="hx-muted">
                  A folder. Click one of the files around it to open that file.
                </p>
              ) : (
                <>
                  <p className="hx-graph__path">{focused.path}</p>
                  <pre className="hx-graph__content">{focused.content}</pre>
                </>
              )}

              {/*
                Both link lists are hidden for a catalogued file. They
                read the note graph, which does not contain it, so
                they would always say "Nothing" - a true statement
                about the wrong graph, which reads as "this file is
                connected to nothing" rather than "links are not a
                thing files have".
              */}
              {!inFileGraph && (
                <>
                  <h3 className="hx-panel__title">Links out</h3>
                  <NodeList
                    nodes={graph.outgoing(focused.id)}
                    empty="Nothing."
                    onSelect={focus}
                  />

                  <h3 className="hx-panel__title">Links in</h3>
                  <NodeList
                    nodes={graph.incoming(focused.id)}
                    empty="Nothing."
                    onSelect={focus}
                  />
                </>
              )}
            </>
          ) : (
            <p className="hx-muted">
              Click a document to inspect it. Shift-click a second to trace the shortest path
              between them.
            </p>
          )}
        </section>

        <section className="hx-panel">
          <h2 className="hx-panel__title">Top hubs</h2>
          <ol className="hx-hublist">
            {hubs.map((node) => (
              <li key={node.id}>
                <button type="button" className="hx-hublist__row" onClick={() => focus(node.id)}>
                  <span
                    className="hx-hublist__dot"
                    style={{ background: TYPE_COLOURS[node.type] }}
                  />
                  <span className="hx-hublist__name">{node.title}</span>
                  <span className="hx-hublist__count">{node.degree}</span>
                </button>
              </li>
            ))}
          </ol>
        </section>
      </aside>

      {/* ---------------- centre: the graph ---------------- */}
      <div className="hx-graph__stage">
        {/*
          What the rings mean. A ring with nothing explaining it is a
          decoration; this says which search put them there, and how
          many of the found files are actually on this screen - a file
          Victor found that is not in your indexed folders cannot be
          marked, and silently marking fewer would look like a bug.
        */}
        {foundSet !== null && (
          <div className="hx-graph__found" role="status">
            <span>
              {marked.length === 0
                ? `Nothing Victor found for "${foundSet.query}" is in this view.`
                : `${marked.length} file${marked.length === 1 ? '' : 's'} Victor found for "${foundSet.query}".`}
            </span>
            <button onClick={() => found?.clear()} type="button">
              Clear
            </button>
          </div>
        )}
        <GraphCanvas
          nodes={visible.nodes}
          edges={visible.edges}
          focusedId={focusedId}
          pathIds={pathIds}
          markedIds={marked}
          onFocus={focus}
          onTrace={trace}
          forces={forces}
        />

        {pathIds.length > 0 && (
          <div className="hx-graph__path-banner">
            <Icon name="activity" size={14} />
            {pathIds.length === 1
              ? 'Same document.'
              : `${pathIds.length - 1} ${pathIds.length === 2 ? 'hop' : 'hops'}: ` +
                pathIds.map((id) => graph.get(id)?.title ?? id).join(' → ')}
            <button type="button" className="hx-btn hx-btn--quiet" onClick={() => setPathIds([])}>
              Clear
            </button>
          </div>
        )}

        {pathIds.length === 0 && focusedId && (
          <div className="hx-graph__hint">Shift-click another node to trace a path.</div>
        )}
      </div>

      {/* ---------------- right: filters ---------------- */}
      <aside className="hx-graph__side hx-graph__side--right">
        <section className="hx-panel">
          <h2 className="hx-panel__title">Filter</h2>
          {ALL_TYPES.map((type) => {
            const count = stats.byType[type];
            if (count === 0) return null;
            const on = !hidden.has(type);
            return (
              <button
                key={type}
                type="button"
                className={`hx-filter${on ? ' hx-filter--on' : ''}`}
                onClick={() => toggleType(type)}
                aria-pressed={on}
              >
                <span className="hx-filter__dot" style={{ background: TYPE_COLOURS[type] }} />
                <span className="hx-filter__name">{TYPE_LABELS[type]}</span>
                <span className="hx-filter__count">{count}</span>
              </button>
            );
          })}
        </section>

        <section className="hx-panel">
          <h2 className="hx-panel__title">Vault</h2>
          <div className="hx-row">
            <span className="hx-row__label">Showing</span>
            <span className="hx-row__value">
              {/*
                Counted against whichever graph is drawn. Reading the
                total off the note graph while showing files produced
                "45 of 0", which is not a number anyone can act on.
              */}
              {visible.nodes.length} of {fileGraph === null ? stats.nodes : fileGraph.nodes.length}
            </span>
          </div>
          <div className="hx-row">
            <span className="hx-row__label">Links</span>
            <span className="hx-row__value">{visible.edges.length}</span>
          </div>
          <div className="hx-row">
            <span className="hx-row__label">Orphans</span>
            <span className="hx-row__value">
              {/* Every catalogued file hangs off its folder, so there are none. */}
              {fileGraph === null ? stats.orphans : 0}
            </span>
          </div>
          <p className="hx-settings__note">{vaultNote}</p>
        </section>

        <section className="hx-panel">
          <h2 className="hx-panel__title">Controls</h2>
          <ul className="hx-list">
            <li>Drag the background to pan, scroll to zoom.</li>
            <li>Drag a node to move it; it settles back in.</li>
            <li>Click to inspect, shift-click to trace a path.</li>
          </ul>
        </section>
      </aside>
    </div>
  );
}

function NodeList({
  nodes,
  empty,
  onSelect,
}: {
  nodes: readonly VaultNode[];
  empty: string;
  onSelect: (id: string) => void;
}) {
  if (nodes.length === 0) return <p className="hx-muted">{empty}</p>;
  return (
    <ul className="hx-linklist">
      {nodes.map((node) => (
        <li key={node.id}>
          <button type="button" className="hx-linklist__row" onClick={() => onSelect(node.id)}>
            <span className="hx-linklist__dot" style={{ background: TYPE_COLOURS[node.type] }} />
            {node.title}
            {node.missing && <span className="hx-tag">not written</span>}
          </button>
        </li>
      ))}
    </ul>
  );
}
