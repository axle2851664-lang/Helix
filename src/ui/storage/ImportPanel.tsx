import { useCallback, useState } from 'react';

import { importFrom, inspectDatabase, type DatabaseContents } from '@hx/storage';
import { toUserMessage } from '@hx/core';

import { VICTOR_DATABASE } from '../../core/VictorKernel.js';
import { useVictor } from '../VictorProvider.js';

/**
 * Bringing data across from an installation under a previous name.
 *
 * Victor was renamed, and a renamed application opens a different database,
 * so everything saved before it is still on the disk and nothing reads it.
 * This reads it.
 *
 * The old name is typed rather than written down anywhere. That was asked
 * for, and it is also the better shape: only the person knows what their
 * previous installation was called, and a name in the source would be one
 * more thing to go stale.
 *
 * Nothing happens on typing. It looks first and says what it found, because
 * the commonest mistake here is the wrong name, and the difference between
 * "nothing there" and "47 records" is what tells you so.
 */
export function ImportPanel() {
  const { memory, conversations, settings } = useVictor();
  const [name, setName] = useState('');
  const [found, setFound] = useState<DatabaseContents | null>(null);
  const [busy, setBusy] = useState<'look' | 'bring' | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const look = useCallback(async () => {
    setBusy('look');
    setDone(null);
    setProblem(null);
    try {
      setFound(await inspectDatabase(name));
    } catch (error) {
      setProblem(toUserMessage(error));
    } finally {
      setBusy(null);
    }
  }, [name]);

  const bring = useCallback(async () => {
    setBusy('bring');
    setProblem(null);
    try {
      const { copied, skipped } = await importFrom({
        from: name,
        to: VICTOR_DATABASE,
        transform: bringUpToDate,
      });
      /**
       * Conversations are only listed while history is being kept, which is
       * off unless asked for. Without this the import reports success and the
       * Conversations screen stays empty, which reads as a failed import.
       *
       * It is said rather than fixed by turning the setting on: that setting
       * is a decision about what touches the disk, and it is not this
       * screen's to make on someone's behalf.
       */
      const chats = found?.namespaces.find((entry) => entry.namespace === 'conversations');
      const hidden = chats !== undefined && !settings.get('saveConversationHistory');

      setDone(
        `${copied} record${copied === 1 ? '' : 's'} brought across.` +
          (skipped > 0
            ? ` ${skipped} ${skipped === 1 ? 'was' : 'were'} already here and ${skipped === 1 ? 'was' : 'were'} left alone.`
            : '') +
          (hidden
            ? chats.records === 1
              ? ' One of them is a conversation, which stays out of sight until "Keep conversation history" is turned on under Privacy. It is here either way.'
              : ` ${chats.records} of them are conversations, which stay out of sight until "Keep conversation history" is turned on under Privacy. They are here either way.`
            : ''),
      );
      setFound(null);
      // The screens read from these, and neither polls.
      await memory.list();
      await conversations.list();
    } catch (error) {
      setProblem(toUserMessage(error));
    } finally {
      setBusy(null);
    }
  }, [conversations, found, memory, name, settings]);

  return (
    <section className="hx-panel">
      <h2 className="hx-panel__title">Bring data from a previous installation</h2>
      <p className="hx-settings__note">
        If this assistant used to run under another name, what it saved then is still on this
        computer and nothing opens it. Type that name to look. Nothing here is changed until you
        say so, and nothing you have saved since is replaced.
      </p>

      {problem && (
        <div className="hx-notice hx-notice--warn" role="alert">
          {problem}
        </div>
      )}

      <div className="hx-field">
        <label className="hx-field__label" htmlFor="import-from">
          Previous name
        </label>
        <input
          id="import-from"
          className="hx-input"
          value={name}
          placeholder="what it used to be called"
          maxLength={120}
          onChange={(event) => {
            setName(event.target.value);
            setFound(null);
            setDone(null);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && name.trim()) void look();
          }}
        />
      </div>

      <div className="hx-field__actions">
        <button
          type="button"
          className="hx-btn"
          disabled={name.trim() === '' || busy !== null}
          onClick={() => void look()}
        >
          {busy === 'look' ? 'Looking' : 'Look'}
        </button>
      </div>

      {found && !found.found && (
        <p className="hx-muted">
          Nothing on this computer is saved under &ldquo;{name.trim()}&rdquo;. Check the spelling.
          If the old one ran in a different browser, or as a desktop application rather than in a
          browser, its data is somewhere this page cannot reach.
        </p>
      )}

      {found?.found && (
        <>
          <p>
            Found <strong>{found.records}</strong> record{found.records === 1 ? '' : 's'} under
            &ldquo;{name.trim()}&rdquo;:
          </p>
          <ul className="hx-list hx-import__found">
            {found.namespaces.map((entry) => (
              <li key={entry.namespace}>
                {entry.namespace}: {entry.records}
              </li>
            ))}
          </ul>
          <div className="hx-field__actions">
            <button
              type="button"
              className="hx-btn"
              disabled={busy !== null || found.records === 0}
              onClick={() => void bring()}
            >
              {busy === 'bring' ? 'Bringing it across' : 'Bring it across'}
            </button>
          </div>
          <p className="hx-muted">
            The old data is copied, not moved. It stays where it is, so this can be run again.
          </p>
        </>
      )}

      {done && <div className="hx-notice">{done}</div>}
    </section>
  );
}

/**
 * Bring one record up to the shape this version expects.
 *
 * Only one thing actually changed with the rename: a message carries the name
 * of whoever said it, and replies saved by the previous installation carry
 * the name it had. Rather than name it, anything that is not a speaker this
 * version knows is read as the assistant — which is what it was.
 */
const KNOWN_SPEAKERS = new Set(['user', 'victor', 'system', 'axum']);

export function bringUpToDate(value: unknown, namespace: string): unknown {
  if (namespace !== 'conversations') return value;
  if (typeof value !== 'object' || value === null) return value;

  const conversation = value as { messages?: unknown };
  if (!Array.isArray(conversation.messages)) return value;

  return {
    ...conversation,
    messages: conversation.messages.map((message: unknown) => {
      if (typeof message !== 'object' || message === null) return message;
      const { role } = message as { role?: unknown };
      return typeof role === 'string' && !KNOWN_SPEAKERS.has(role)
        ? { ...message, role: 'victor' }
        : message;
    }),
  };
}
