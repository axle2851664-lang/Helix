import { useCallback, useEffect, useRef, useState } from 'react';
import type { ConversationMessage } from '../../conversations/ConversationStore.js';
import { MessageBubble } from '../chat/HomeWorkspace.js';
import type { Turn } from '../chat/useTurn.js';
import { useVictor } from '../VictorProvider.js';

/**
 * Asking about what is on this screen without leaving it. It is the same
 * conversation as the chat, so he knows what was said there, and it is there
 * afterwards.
 */
export function AskBox({ turn, conversationId, onOpen }: { turn: Turn; conversationId: string | null; onOpen: (open: boolean) => void }) {
  const { conversations } = useVictor();
  const [text, setText] = useState('');
  const [reply, setReply] = useState<ConversationMessage | null>(null);
  /** Only what is said from here on. What was said about the weather this morning is not about this. */
  const [since] = useState(() => Date.now());
  const [shut, setShut] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const read = useCallback(async () => {
    const all = conversationId === null ? [] : (await conversations.get(conversationId))?.messages ?? [];
    const last = all.filter((one) => one.role === 'victor' && one.createdAt >= since).at(-1) ?? null;
    setReply((had) => { if (had?.id !== last?.id) setShut(false); return last; });
  }, [conversations, conversationId, since]);
  useEffect(() => { void read(); return conversations.subscribe(() => void read()); }, [conversations, read]);
  useEffect(() => { box.current?.scrollTo({ top: 0 }); }, [reply?.id]);
  const open = turn.busy || (reply !== null && !shut);
  useEffect(() => { onOpen(open); }, [open, onOpen]);
  return (
    <div className="hx-mol__ask">
      <form onSubmit={(event) => { event.preventDefault(); const said = text.trim(); if (said === '' || turn.busy) return; setText(''); void turn.send(said); }}>
        <input className="hx-input" value={text} onChange={(event) => setText(event.target.value)} placeholder="Ask Victor about this" aria-label="Ask Victor about what is on the screen" autoComplete="off" />
        <button type="submit" className="hx-btn" disabled={turn.busy}>Ask</button>
      </form>
      {turn.busy ? <div className="hx-mol__reply" role="status">{turn.streaming === '' ? 'One moment\u2026' : turn.streaming}</div>
        : reply === null || shut ? null : (
          <div className="hx-mol__reply" ref={box}>
            <button type="button" className="hx-iconbtn" aria-label="Put the answer away" onClick={() => setShut(true)}>{'\u00d7'}</button>
            <MessageBubble message={reply} />
          </div>
        )}
    </div>
  );
}
