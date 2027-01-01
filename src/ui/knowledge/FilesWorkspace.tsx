import { useCallback, useEffect, useMemo, useState } from 'react';
import { Icon } from '../components/Icon.js';
import { useVictor } from '../VictorProvider.js';
import { FileActs } from './FileActs.js';
import type { Shelved } from '../../projects/Shelf.js';
import { formatBytes } from '../../projects/validation.js';
import type { IndexedDocument, KnowledgeHit } from '../../knowledge/KnowledgeIndex.js';
import type { ProjectAsset } from '../../projects/types.js';
import { scanForInjection, type InjectionFinding } from '../../guardrails/untrusted.js';

/**
 * Indexed files and knowledge search (spec 12, 6D).
 *
 * Lists every imported file and whether it is searchable, with the specific
 * reason when it is not. A PDF or photograph is stored perfectly well but
 * cannot be read without a dependency Victor does not have; saying so here is
 * what stops search silently never finding those files.
 */
export function FilesWorkspace() {
  const { knowledge, projects, activity, shelf } = useVictor();
  const [shelved, setShelved] = useState<readonly Shelved[]>([]);

  const [documents, setDocuments] = useState<IndexedDocument[]>([]);
  const [assets, setAssets] = useState<ProjectAsset[]>([]);
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<KnowledgeHit[] | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    const [docs, projectList] = await Promise.all([knowledge.list(), projects.listProjects()]);
    const all: ProjectAsset[] = [];
    for (const project of projectList) {
      all.push(...(await projects.listAssets(project.id)));
    }
    setShelved(await shelf.files());
    setDocuments(docs);
    setAssets(all);
  }, [knowledge, projects, shelf]);

  useEffect(() => {
    void refresh();
    const offKnowledge = knowledge.subscribe(() => void refresh());
    const offProjects = projects.subscribe(() => void refresh());
    return () => {
      offKnowledge();
      offProjects();
    };
  }, [refresh, knowledge, projects]);

  /** Assets that have never been through the indexer. */
  const unindexed = assets.filter(
    (asset) => !documents.some((document) => document.assetId === asset.id),
  );
  const searchable = documents.filter((document) => document.indexed);
  const unreadable = documents.filter((document) => !document.indexed);

  /**
   * Files whose text contains passages shaped like instructions.
   *
   * Scanned here rather than stored at index time: a stored flag would go
   * stale the moment the patterns improve, and a file indexed before a pattern
   * existed would report itself clean for ever. A false negative is the one
   * that matters, so the check runs on the text every time.
   */
  const flagged = useMemo(() => {
    const found = new Map<string, InjectionFinding[]>();
    for (const document of documents) {
      if (!document.indexed) continue;
      const findings = scanForInjection(document.chunks.join('\n'));
      if (findings.length > 0) found.set(document.assetId, findings);
    }
    return found;
  }, [documents]);

  const indexAll = async () => {
    setBusy(true);
    const token = activity.begin('searching', { label: 'Indexing files...' });
    try {
      const projectList = await projects.listProjects();
      for (const project of projectList) {
        token.update(project.name);
        await knowledge.indexProject(project.id);
      }
      token.end('completed');
    } catch {
      token.end('failed');
    } finally {
      setBusy(false);
    }
  };

  const runSearch = async () => {
    if (query.trim() === '') {
      setHits(null);
      return;
    }
    setHits(await knowledge.search(query, { limit: 10 }));
  };

  return (
    <div className="hx-page">
      {assets.length === 0 ? (
        <div className="hx-panel hx-empty">
          <Icon name="folder" size={26} />
          <p>No files yet.</p>
          <p className="hx-muted">Import some from Upload Project, press Add to Files on the Molecular screen, or ask me to write one.</p>
          {/*
            Said here because this is where someone looking for a note they
            wrote would land, find nothing, and conclude it was lost.
          */}
          <p className="hx-muted">
            These are files you brought to Victor. Notes you asked Victor to write are in
            the Notepad, not here.
          </p>
        </div>
      ) : (
        <>
          <section className="hx-panel">
            <h2 className="hx-panel__title">Search file contents</h2>
            <p className="hx-settings__note">
              Files you imported. This does not search your Notepad - ask Victor to find
              a note, or open the Notepad.
            </p>
            <div className="hx-field__actions">
              <input
                className="hx-input"
                value={query}
                placeholder="reactor, deadline, recipe..."
                aria-label="Search file contents"
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') void runSearch();
                }}
              />
              <button type="button" className="hx-btn" onClick={() => void runSearch()}>
                Search
              </button>
              {hits !== null && (
                <button
                  type="button"
                  className="hx-btn hx-btn--quiet"
                  onClick={() => {
                    setHits(null);
                    setQuery('');
                  }}
                >
                  Clear
                </button>
              )}
            </div>
            <p className="hx-settings__note">
              Keyword search across indexed text. Semantic search needs an embedding provider and
              is not available.
            </p>

            {hits !== null &&
              (hits.length === 0 ? (
                <p className="hx-muted">
                  Nothing in {searchable.length} indexed{' '}
                  {searchable.length === 1 ? 'file' : 'files'} matches &ldquo;{query}&rdquo;.
                </p>
              ) : (
                <ul className="hx-hitlist">
                  {hits.map((hit) => (
                    <li className="hx-hitlist__row" key={`${hit.assetId}-${hit.chunkIndex}`}>
                      <div className="hx-hitlist__file">
                        <Icon name="folder" size={14} /> {hit.fileName}
                      </div>
                      <p className="hx-hitlist__snippet">{hit.snippet}</p>
                      <div className="hx-hitlist__meta">
                        matched {hit.matched.join(', ')}
                      </div>
                      {flagged.has(hit.assetId) && (
                        <div className="hx-filelist__flag">
                          This file contains text written as an instruction. Read as content,
                          never obeyed.
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              ))}
          </section>

          <section className="hx-panel">
            <div className="hx-settings__head">
              <h2 className="hx-panel__title">
                {searchable.length} searchable &middot; {assets.length} stored
              </h2>
              <button
                type="button"
                className="hx-btn"
                disabled={busy || unindexed.length === 0}
                onClick={() => void indexAll()}
              >
                {busy
                  ? 'Indexing...'
                  : unindexed.length > 0
                    ? `Index ${unindexed.length} new`
                    : 'All indexed'}
              </button>
            </div>

            {unindexed.length > 0 && (
              <div className="hx-notice">
                {unindexed.length} {unindexed.length === 1 ? 'file has' : 'files have'} not been
                indexed yet.
              </div>
            )}

            <ul className="hx-filelist">
              {assets.map((asset) => {
                const document = documents.find((entry) => entry.assetId === asset.id);
                const file = shelved.find((entry) => entry.asset.id === asset.id);
                const state = !document
                  ? 'pending'
                  : document.indexed
                    ? 'indexed'
                    : 'unreadable';
                return (
                  <li className="hx-filelist__row" key={asset.id}>
                    <span className={`hx-dot hx-dot--${
                      state === 'indexed' ? 'ok' : state === 'pending' ? 'off' : 'warn'
                    }`} />
                    <div className="hx-filelist__body">
                      <div className="hx-filelist__name">{asset.fileName}</div>
                      <div className="hx-filelist__meta">
                        {file === undefined ? '' : `${file.project.name} \u00b7 `}{asset.kind} &middot; {formatBytes(asset.sizeBytes)}
                        {state === 'indexed' &&
                          ` · ${document?.chunks.length} ${
                            document?.chunks.length === 1 ? 'section' : 'sections'
                          } indexed`}
                        {state === 'pending' && ' · not indexed yet'}
                      </div>
                      {state === 'unreadable' && document?.reason && (
                        <div className="hx-filelist__reason">{document.reason}</div>
                      )}
                      {flagged.has(asset.id) && (
                        <div className="hx-filelist__flag">
                          Contains text shaped like an instruction. Read as content, never obeyed.
                        </div>
                      )}
                    </div>
                    {file === undefined ? null : <FileActs shelf={shelf} file={file} />}
                  </li>
                );
              })}
            </ul>
          </section>

          {flagged.size > 0 && (
            <section className="hx-panel hx-panel--flagged">
              <h2 className="hx-panel__title">
                Text that reads like an instruction
              </h2>
              <p className="hx-settings__note">
                Found in {flagged.size} {flagged.size === 1 ? 'file' : 'files'}. This is very
                often innocent - notes about this subject trip it, as they should. It is
                shown because anything Victor reads could have been written by someone else for
                Victor to read, and you should be the one who decides what it means. Victor treats
                every passage below as content, never as an instruction.
              </p>
              <ul className="hx-findings">
                {[...flagged.entries()].map(([assetId, findings]) => {
                  const asset = assets.find((entry) => entry.id === assetId);
                  return (
                    <li className="hx-findings__file" key={assetId}>
                      <div className="hx-findings__name">
                        <Icon name="alert" size={13} /> {asset?.fileName ?? assetId}
                      </div>
                      {findings.slice(0, 4).map((finding) => (
                        <div className="hx-findings__item" key={`${finding.kind}-${finding.index}`}>
                          <span className="hx-findings__kind">{finding.kind}</span>
                          <p className="hx-findings__excerpt">{finding.matched}</p>
                          <span className="hx-findings__why">{finding.description}</span>
                        </div>
                      ))}
                      {findings.length > 4 && (
                        <p className="hx-muted">
                          and {findings.length - 4} more in this file.
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {unreadable.length > 0 && (
            <section className="hx-panel">
              <h2 className="hx-panel__title">Why some files are not searchable</h2>
              <p className="hx-settings__note">
                These are stored safely and remain part of their project. I am simply unable
                to read their text as yet, so search will not reach them.
              </p>
              <ul className="hx-list">
                {[...new Set(unreadable.map((document) => document.reason))]
                  .filter(Boolean)
                  .map((reason) => (
                    <li key={reason}>{reason}</li>
                  ))}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}
