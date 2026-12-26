import { useEffect, useRef, useState } from 'react';
import { askVictor, closeSide, hear } from '../../platform/side.js';
import { tauriInvoke } from '../../platform/TauriPlatform.js';
import type { SideAsk, SideState } from '../../side/protocol.js';
import { MessageBubble } from '../chat/HomeWorkspace.js';
import { ConsentDialog } from '../consent/ConsentGate.js';
import { Icon } from '../components/Icon.js';

/** How long to wait for an answer before saying there has not been one. */
const PATIENCE_MS = 4000;

/**
 * The side chat: typing to Victor beside whatever is on the screen.
 *
 * It holds the words being typed and nothing else. There is no microphone here
 * because the sphere next to it is the way to that.
 */
export function SideChat() {
  const [state, setState] = useState<SideState | null>(null);
  const [text, setText] = useState('');
  const [trouble, setTrouble] = useState<string | null>(null);
  const [waited, setWaited] = useState(false);
  const box = useRef<HTMLTextAreaElement | null>(null);
  const end = useRef<HTMLDivElement | null>(null);

  const ask = (what: SideAsk) => void askVictor(what).then(setTrouble);

  useEffect(() => {
    const stop = hear('side:state', (payload) => {
      setState(payload as SideState);
      setTrouble(null);
    });
    const hello = () => void askVictor({ do: 'hello' });
    // Shown again after being shut, it has to say so to be told anything.
    const back = () => {
      hello();
      box.current?.focus();
    };
    hello();
    window.addEventListener('focus', back);
    return () => {
      stop();
      window.removeEventListener('focus', back);
    };
  }, []);

  // He may still be starting. Ask until he answers, and say so meanwhile.
  useEffect(() => {
    if (state !== null) return;
    const again = window.setInterval(() => void askVictor({ do: 'hello' }), 1000);
    const patience = window.setTimeout(() => setWaited(true), PATIENCE_MS);
    return () => {
      window.clearInterval(again);
      window.clearTimeout(patience);
    };
  }, [state]);

  const shut = () => {
    void askVictor({ do: 'bye' });
    void closeSide();
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // A question takes Escape for "no", and is the thing on top.
      if (event.key === 'Escape' && !event.defaultPrevented && state?.question == null) shut();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [state?.question]);

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [state?.messages.length, state?.streaming, state?.note, state?.busy]);

  const ready = state !== null && !state.locked;
  const send = () => {
    const words = text.trim();
    if (words === '' || !ready || state.busy) return;
    void askVictor({ do: 'say', text: words }).then((problem) => {
      setTrouble(problem);
      // Kept when it did not go anywhere, so it need not be typed again.
      if (problem === null) setText('');
    });
  };

  return (
    <div className="hx-side" data-theme={state?.theme ?? 'dark'} data-reduce-motion={state?.calm ? 'true' : 'false'}>
      <header
        className="hx-side__head"
        onMouseDown={(event) => {
          if (event.button !== 0 || (event.target as Element).closest('button') !== null) return;
          void import('@tauri-apps/api/window').then(({ getCurrentWindow }) => getCurrentWindow().startDragging()).catch(() => undefined);
        }}
      >
        <span className="hx-side__name">VICTOR</span>
        <button type="button" className="hx-iconbtn" aria-label="New chat" title="New chat" disabled={!ready || state.busy} onClick={() => ask({ do: 'new' })}>
          <Icon name="plus" size={16} />
        </button>
        <button type="button" className="hx-iconbtn" aria-label="Open Victor" title="Open Victor" onClick={() => ask({ do: 'open' })}>
          <Icon name="panel" size={16} />
        </button>
        <button type="button" className="hx-iconbtn" aria-label="Close" title="Close (Escape)" onClick={shut}>
          <Icon name="close" size={16} />
        </button>
      </header>

      <div className="hx-side__chat">
        {state === null && (
          <p className="hx-side__empty" role="status">
            {tauriInvoke() === null ? 'The side chat is only in the desktop app.'
              : waited ? 'Victor is not answering yet. He may still be starting.' : 'One moment...'}
          </p>
        )}
        {state?.locked && (
          <p className="hx-side__empty" role="status">
            Victor is locked.
            <button type="button" className="hx-btn" onClick={() => ask({ do: 'open' })}>Unlock him</button>
          </p>
        )}
        {ready && state.messages.length === 0 && !state.busy && (
          <p className="hx-side__empty">Ask me anything, about what is on your screen or not.</p>
        )}
        {ready && state.messages.map((message) => <MessageBubble key={message.id} message={message} />)}
        {ready && state.note !== null && !state.busy && <p className="hx-side__note">{state.note}</p>}
        {ready && state.busy && (
          <div className="hx-msg hx-msg--victor">
            <div className="hx-msg__role">Victor</div>
            <div className={`hx-msg__body hx-msg__body--${state.streaming === '' ? 'pending' : 'streaming'}`}>
              {state.streaming === '' ? state.doing : state.streaming}
            </div>
          </div>
        )}
        <div ref={end} />
      </div>

      {trouble !== null && <p className="hx-side__trouble" role="alert">{trouble}</p>}
      {ready && state.hands !== null && (
        <div className="hx-side__hands" role="alert">
          <span>{state.hands}</span>
          <button type="button" className="hx-btn" onClick={() => ask({ do: 'stop' })}>Stop</button>
        </div>
      )}

      <form className="hx-side__box" onSubmit={(event) => { event.preventDefault(); send(); }}>
        <textarea
          ref={box}
          rows={2}
          autoFocus
          value={text}
          placeholder="Ask Victor..."
          aria-label="Ask Victor"
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.shiftKey) return;
            event.preventDefault();
            send();
          }}
        />
        <button type="submit" className="hx-sendbtn" aria-label="Send" disabled={text.trim() === '' || !ready || state.busy}>
          <Icon name="send" size={16} />
        </button>
      </form>

      {ready && state.question !== null && (
        <ConsentDialog
          key={state.question.id}
          request={state.question}
          waiting={0}
          onAnswer={(allowed, always) => ask({ do: 'answer', id: state.question?.id ?? -1, allowed, ...(always ? { always: true } : {}) })}
        />
      )}
    </div>
  );
}
