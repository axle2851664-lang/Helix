import { useEffect, useRef, useState } from 'react';
import { toUserMessage } from '../../core/VictorError.js';
import { WHAT } from '../../vision/VisionDesk.js';
import { prosePieces } from '../chat/messageParts.js';
import { useVictor } from '../VictorProvider.js';

/** Asking about a still, where it was taken. Each question after the first is about the same one. */
export function AskPicture({ still, first = null }: { still: Blob; /** Asked already, when the still was taken for it. */ first?: string | null }) {
  const { vision } = useVictor();
  const id = useRef<string | null>(null);
  const [words, setWords] = useState('');
  const [said, setSaid] = useState<ReadonlyArray<{ readonly q: string; readonly a: string; readonly by: string | null }>>([]);
  const [busy, setBusy] = useState(false);
  const ask = async (asked: string) => {
    const q = asked.trim() === '' ? WHAT : asked.trim();
    setBusy(true);
    try {
      id.current ??= (await vision.add(still, 'From the camera')).id;
      const { text, by } = await vision.ask(id.current, q);
      setSaid((had) => [...had, { q, a: text, by: by.name }]);
      setWords('');
    } catch (error) { setSaid((had) => [...had, { q, a: toUserMessage(error), by: null }]); } finally { setBusy(false); }
  };
  const begun = useRef(false);
  useEffect(() => { if (first === null || begun.current) return; begun.current = true; void ask(first); });
  return (
    <div className="hx-askpicture">
      {said.map((one, i) => (
        <div key={i} className="hx-askpicture__one"><b>{one.q}</b><p>{prosePieces(one.a).map((piece, k) => (piece.kind === 'bold' ? <strong key={k}>{piece.text}</strong> : piece.kind === 'italic' ? <em key={k}>{piece.text}</em> : piece.text))}</p>{one.by === null ? null : <small>{one.by}</small>}</div>
      ))}
      <form className="hx-imgsearch__bar" onSubmit={(event) => { event.preventDefault(); if (!busy) void ask(words); }}>
        <input className="hx-input" value={words} placeholder={said.length === 0 ? WHAT : 'Ask something else about it'} aria-label="Ask about this picture" autoComplete="off" onChange={(event) => setWords(event.target.value)} />
        <button type="submit" className="hx-btn" disabled={busy}>{busy ? 'Looking\u2026' : 'Ask'}</button>
      </form>
    </div>
  );
}
