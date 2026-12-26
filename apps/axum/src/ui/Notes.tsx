import { useCallback, useEffect, useState } from 'react';

import { Notes as NotesStore, composeNote } from '../browser/notes.js';
import type { Note, NoteSummary } from '../browser/notes.js';

/**
 * Writing things down, which is the part of AXUM that works with nothing else
 * connected.
 *
 * A note needs no model, no network and no Victor. It is the one feature that
 * is fully itself on a borrowed computer with the wifi off, which is why it is
 * worth having before the transport exists rather than after.
 */
export function NotesPanel({
  notes,
  onCollect,
}: {
  notes: NotesStore | null;
  /** Null until AXUM is paired and knows where Victor is. */
  onCollect: (() => Promise<string>) | null;
}): React.ReactElement | null {
  const [said, setSaid] = useState<string | null>(null);
  const [collecting, setCollecting] = useState(false);
  const [list, setList] = useState<readonly NoteSummary[]>([]);
  const [editing, setEditing] = useState<Note | null>(null);
  const [draft, setDraft] = useState('');

  const refresh = useCallback(async () => {
    if (notes === null) return;
    setList(await notes.list());
  }, [notes]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const save = useCallback(async () => {
    if (notes === null || draft.trim() === '') return;
    // Editing keeps the note's own id and creation time: the id is what tells
    // Victor an edit from a new note, so minting a fresh one would turn every
    // correction into a duplicate over there.
    await notes.save(
      composeNote(
        editing === null
          ? { content: draft }
          : { id: editing.id, createdAt: editing.createdAt, tags: editing.tags, content: draft },
      ),
    );
    setDraft('');
    setEditing(null);
    await refresh();
  }, [draft, editing, notes, refresh]);

  const open = useCallback(
    async (id: string) => {
      if (notes === null) return;
      const note = await notes.load(id);
      if (note === null) return;
      setEditing(note);
      setDraft(note.content);
    },
    [notes],
  );

  const forget = useCallback(
    async (id: string) => {
      if (notes === null) return;
      await notes.forget(id);
      if (editing?.id === id) {
        setEditing(null);
        setDraft('');
      }
      await refresh();
    },
    [editing, notes, refresh],
  );

  const collect = useCallback(async () => {
    if (onCollect === null) return;
    setCollecting(true);
    try {
      setSaid(await onCollect());
      await refresh();
    } finally {
      setCollecting(false);
    }
  }, [onCollect, refresh]);

  if (notes === null) return null;

  return (
    <section className="notes">
      <h2>Notes</h2>

      <textarea
        aria-label="Note"
        value={draft}
        rows={4}
        placeholder="Write something down"
        onChange={(event) => setDraft(event.target.value)}
      />
      <div className="runtime-controls">
        <button type="button" onClick={() => void save()} disabled={draft.trim() === ''}>
          {editing === null ? 'Save note' : 'Save changes'}
        </button>
        {editing !== null ? (
          <button
            type="button"
            onClick={() => {
              setEditing(null);
              setDraft('');
            }}
          >
            New note
          </button>
        ) : null}
        {onCollect === null ? null : (
          <button type="button" onClick={() => void collect()} disabled={collecting}>
            {collecting ? 'Collecting' : 'Collect from Victor'}
          </button>
        )}
      </div>
      {said === null ? null : <p className="caveat">{said}</p>}

      {list.length > 0 ? (
        <ul className="note-list">
          {list.map((entry) => (
            <li key={entry.id} className={entry.id === editing?.id ? 'note open' : 'note'}>
              <button type="button" className="note-open" onClick={() => void open(entry.id)}>
                <strong>{entry.title}</strong>
                {entry.preview === '' ? null : <span>{entry.preview}</span>}
                {entry.fromVictor ? <em>from Victor</em> : null}
              </button>
              <button type="button" onClick={() => void forget(entry.id)}>
                Delete
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="caveat">Nothing written down yet.</p>
      )}
    </section>
  );
}
