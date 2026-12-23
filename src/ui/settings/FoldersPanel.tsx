import { useEffect, useState } from 'react';

import { useSettings, useVictor } from '../VictorProvider.js';
import { addFolder, addMainFolders, parseFolders, removeFolder } from '../../vault/folders.js';

/**
 * Giving Victor folders, without editing source.
 *
 * Until now this list lived in `REAL_VAULT.roots`, a constant in
 * `src/vault/config.ts`, so adding a folder meant changing code and
 * rebuilding - which is not something anyone should have to do to point
 * their own assistant at their own Documents folder.
 *
 * The panel states what the list actually governs. It is not only what
 * Victor searches: it is also the only set of folders he may open files
 * from. One list, so the folders he can read and the folders he can
 * reach cannot drift apart - and somebody adding a folder here should
 * learn that here, not discover it later.
 */
export function FoldersPanel() {
  const { settings: manager, platform } = useVictor();
  const settings = useSettings(['vaultFolders']);
  const [typed, setTyped] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  /*
    The home directory comes from the shell. Guessing it would mean
    hardcoding a username, and a wrong guess points Victor at folders
    that are not there. Null means the offer cannot be made at all,
    which is why the button is hidden rather than shown and broken.
  */
  const [home, setHome] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    void platform.homeDirectory().then((found) => {
      if (!cancelled) setHome(found);
    });
    return () => {
      cancelled = true;
    };
  }, [platform]);

  const addMain = (): void => {
    if (home === null) return;
    const { text, added } = addMainFolders(settings.vaultFolders, home);
    setProblem(null);
    setNote(
      added.length === 0
        ? 'Victor already has all of those.'
        : `Added ${added.length} folder${added.length === 1 ? '' : 's'}.`,
    );
    if (added.length > 0) void manager.set('vaultFolders', text);
  };

  const folders = parseFolders(settings.vaultFolders);

  const add = (): void => {
    const result = addFolder(settings.vaultFolders, typed);
    if ('error' in result) {
      setProblem(result.error);
      return;
    }
    setProblem(null);
    setTyped('');
    void manager.set('vaultFolders', result.text);
  };

  const drop = (path: string): void => {
    void manager.set('vaultFolders', removeFolder(settings.vaultFolders, path));
  };

  return (
    <section className="victor-panel">
      <h2 className="victor-panel__title">Folders Victor may read</h2>
      <p className="victor-panel__note">
        Victor indexes these folders and can open files inside them. He cannot read or open
        anything outside this list.
      </p>

      {folders.length === 0 ? (
        <p className="victor-panel__note">
          No folders yet. Victor cannot see any of your files.
        </p>
      ) : (
        <ul className="victor-folders">
          {folders.map((path) => (
            <li className="victor-folders__row" key={path}>
              <span className="victor-folders__path">{path}</span>
              <button
                className="victor-btn victor-btn--quiet"
                onClick={() => drop(path)}
                type="button"
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}

      {home !== null && (
        <div className="victor-folders__main">
          <button className="victor-btn" onClick={addMain} type="button">
            Add my main folders
          </button>
          <span className="victor-panel__note">
            Documents, Desktop, Downloads and Pictures. Not AppData, which holds
            application state rather than your files.
          </span>
        </div>
      )}

      <div className="victor-folders__add">
        <input
          aria-label="Folder to add"
          className="victor-input"
          onChange={(event) => {
            setTyped(event.target.value);
            setProblem(null);
            setNote(null);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') add();
          }}
          // An expression, not an attribute string: JSX does not process
          // escapes in attributes, so "C:\\\\Users" renders both backslashes.
          placeholder={'C:\\Users\\you\\Documents'}
          type="text"
          value={typed}
        />
        <button className="victor-btn" disabled={typed.trim() === ''} onClick={add} type="button">
          Add folder
        </button>
      </div>

      {note !== null && problem === null && (
        <p className="victor-panel__note" role="status">
          {note}
        </p>
      )}

      {problem !== null && (
        <p className="victor-panel__warning" role="alert">
          {problem}
        </p>
      )}

      <p className="victor-panel__note">
        Type a full path. A whole drive is refused on purpose: indexing C:\ would take hours,
        bury your own files under system folders, and widen what Victor may open to everything.
      </p>
    </section>
  );
}
