import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '../components/Icon.js';
import { useVictor, useSettings } from '../VictorProvider.js';
import type {
  ConversationSearchHit,
  ConversationSummary,
} from '../../conversations/ConversationStore.js';

/**
 * Saved conversations: find one, name one, open one.
 *
 * A real list backed by ConversationStore. Whether entries survive a restart
 * depends on the privacy setting, and the panel says which mode is active
 * rather than leaving the user to guess why history vanished.
 *
 * SEARCH IS THE STORE'S, NOT A FILTER OVER THE LIST. `conversations.search`
 * looks inside the messages and returns summaries with a snippet; filtering
 * the already-loaded titles would only find conversations whose *name*
 * matched, which for a conversation Victor titled from its first message is
 * almost never what the user is looking for.
 */

/** Keystrokes settle before the store is asked: each search reads every
 *  conversation, and doing that per character is a full read per letter. */
const SEARCH_SETTLE_MS = 180;

export function ConversationsWorkspace({
  onOpen,
}: {
  onOpen: (conversationId: string) => void;
}) {
  const { conversations, settings } = useVictor();
  const privacy = useSettings(['saveConversationHistory']);

  const [items, setItems] = useState<ConversationSummary[]>([]);
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<ConversationSearchHit[] | null>(null);

  /** The conversation being renamed, and the text so far. */
  const [editing, setEditing] = useState<{ id: string; title: string } | null>(null);
  /**
   * A delete that has been asked for once.
   *
   * Two presses rather than a dialog: a conversation is not recoverable once
   * gone, and a single icon press next to an open button is easy to hit by
   * accident. The second press is the confirmation, and the label says so.
   */
  const [arming, setArming] = useState<string | null>(null);
  const field = useRef<HTMLInputElement | null>(null);

  const refresh = useCallback(() => {
    void conversations.list().then(setItems);
  }, [conversations]);

  useEffect(() => {
    refresh();
    return conversations.subscribe(refresh);
  }, [refresh, conversations]);

  // Search, once the typing stops.
  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed === '') {
      setHits(null);
      return;
    }
    const timer = window.setTimeout(() => {
      void conversations.search(trimmed, { limit: 40 }).then(setHits);
    }, SEARCH_SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [query, conversations]);

  const commitRename = async () => {
    if (!editing) return;
    const { id, title } = editing;
    setEditing(null);
    if (title.trim() === '') return;
    try {
      await conversations.rename(id, title);
    } catch {
      // `rename` refuses an empty name; anything else is a storage failure the
      // store has already logged. The list is reloaded either way, so the row
      // goes back to whatever is actually stored rather than to what was typed.
    }
    refresh();
  };

  /** What the list is showing: search results, or everything. */
  const showing: Array<ConversationSummary | ConversationSearchHit> = hits ?? items;

  return (
    <div className="hx-page">
      <div className={`hx-notice${privacy.saveConversationHistory ? '' : ' hx-notice--warn'}`}>
        {privacy.saveConversationHistory ? (
          <>
            <strong>History is being saved.</strong> Conversations remain on this device
            until you delete them.
          </>
        ) : (
          <>
            <strong>History is not being saved.</strong> Conversations last for this session only,
            and are discarded when Victor closes. Turn on &ldquo;Keep conversation history&rdquo; in
            Settings &rarr; Privacy to keep them.{' '}
            <button
              type="button"
              className="hx-btn hx-btn--quiet"
              onClick={() => void settings.set('saveConversationHistory', true)}
            >
              Turn on
            </button>
          </>
        )}
      </div>

      {items.length === 0 && hits === null ? (
        <div className="hx-panel hx-empty">
          <Icon name="conversation" size={26} />
          <p>No conversations yet.</p>
          <p className="hx-muted">You may begin one from the home screen.</p>
        </div>
      ) : (
        <div className="hx-panel">
          <div className="hx-convsearch">
            <Icon name="search" size={14} />
            <input
              ref={field}
              className="hx-convsearch__input"
              type="search"
              placeholder="Search what was said"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') setQuery('');
              }}
              aria-label="Search conversations"
            />
            {query !== '' && (
              <button
                type="button"
                className="hx-iconbtn"
                aria-label="Clear the search"
                onClick={() => setQuery('')}
              >
                <Icon name="close" size={13} />
              </button>
            )}
          </div>

          <h2 className="hx-panel__title">
            {hits === null
              ? `${items.length} ${items.length === 1 ? 'conversation' : 'conversations'}`
              : `${hits.length} ${hits.length === 1 ? 'match' : 'matches'}`}
          </h2>

          {hits !== null && hits.length === 0 && (
            <p className="hx-muted hx-convlist__none">
              Nothing said in a saved conversation matches that.
            </p>
          )}

          <ul className="hx-convlist">
            {showing.map((item) => {
              const hit = 'messageMatches' in item ? item : null;
              const isEditing = editing?.id === item.id;

              return (
                <li className="hx-convlist__row" key={item.id}>
                  {isEditing ? (
                    <input
                      className="hx-convlist__rename"
                      autoFocus
                      value={editing.title}
                      onChange={(event) =>
                        setEditing({ id: item.id, title: event.target.value })
                      }
                      onBlur={() => void commitRename()}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') void commitRename();
                        if (event.key === 'Escape') setEditing(null);
                      }}
                      aria-label={`Rename ${item.title}`}
                    />
                  ) : (
                    <button
                      type="button"
                      className="hx-convlist__open"
                      onClick={() => onOpen(item.id)}
                    >
                      <span className="hx-convlist__title">{item.title}</span>
                      <span className="hx-convlist__meta">
                        {item.messageCount} {item.messageCount === 1 ? 'message' : 'messages'}
                        {' \u00b7 '}
                        {new Date(item.updatedAt).toLocaleString()}
                        {/* Why this matched, so a result is never unexplained. */}
                        {hit !== null && hit.matchedTitle && ' \u00b7 name matches'}
                        {hit !== null && hit.messageMatches > 0 &&
                          ` \u00b7 ${hit.messageMatches} ${hit.messageMatches === 1 ? 'mention' : 'mentions'}`}
                      </span>
                      {hit?.snippet !== undefined && (
                        <span className="hx-convlist__snippet">{hit.snippet}</span>
                      )}
                    </button>
                  )}

                  {!isEditing && (
                    <button
                      type="button"
                      className="hx-iconbtn"
                      aria-label={`Rename ${item.title}`}
                      onClick={() => setEditing({ id: item.id, title: item.title })}
                    >
                      <Icon name="edit" size={14} />
                    </button>
                  )}

                  <button
                    type="button"
                    className={`hx-iconbtn${arming === item.id ? ' hx-iconbtn--arm' : ''}`}
                    aria-label={
                      arming === item.id
                        ? `Confirm deleting ${item.title}`
                        : `Delete ${item.title}`
                    }
                    onClick={() => {
                      if (arming === item.id) {
                        void conversations.delete(item.id);
                        setArming(null);
                        return;
                      }
                      setArming(item.id);
                      // Disarms itself, so a press left unconfirmed does not
                      // sit waiting to delete on the next stray click.
                      window.setTimeout(
                        () => setArming((current) => (current === item.id ? null : current)),
                        4000,
                      );
                    }}
                  >
                    <Icon name="close" size={15} />
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
