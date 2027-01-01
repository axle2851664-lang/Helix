import { useCallback, useEffect, useRef, useState } from 'react';
import { Composer } from './Composer.js';
import { ToolCardView } from './ToolCardView.js';
import { useVictor } from '../VictorProvider.js';
import { messageParts, prosePieces } from './messageParts.js';
import type { Conversation, ConversationMessage } from '../../conversations/ConversationStore.js';
import type { Turn } from './useTurn.js';

/**
 * The main Victor interaction surface.
 *
 * Real behaviour: the composer submits to VictorOrchestrator, which routes to a
 * registered tool. Navigation genuinely works. Anything needing a language
 * model returns an honest failure naming the missing provider, and that failure
 * is what appears in the transcript - Victor never shows an answer it did not
 * produce.
 */


interface HomeWorkspaceProps {
  conversationId: string | null;
  /**
   * The turn, owned by the shell.
   *
   * Not created here any more: the sphere can start one from any screen, and
   * two copies of the submit path would be two paths that agree until they
   * do not.
   */
  turn: Turn;
}

export function HomeWorkspace({ conversationId, turn }: HomeWorkspaceProps) {
  const { conversations, activity } = useVictor();
  const { send, busy, streaming } = turn;

  const [draft, setDraft] = useState('');
  const [conversation, setConversation] = useState<Conversation | null>(null);
  const transcriptRef = useRef<HTMLDivElement>(null);

  const reload = useCallback(async () => {
    if (!conversationId) {
      setConversation(null);
      return;
    }
    const loaded = await conversations.get(conversationId);
    // Copy the message list so React sees a new reference; the store mutates
    // its own array in place.
    setConversation(loaded ? { ...loaded, messages: [...loaded.messages] } : null);
  }, [conversationId, conversations]);

  useEffect(() => {
    void reload();
    return conversations.subscribe(() => void reload());
  }, [reload, conversations]);

  /**
   * How far the core is swollen, 0..1, and the only number on this screen that
   * moves with a measurement.
   *
   * Three sources, all of them measurements, and no fourth.
   *
   * While listening: the microphone level, from the providers that measure it.
   *
   * While speaking: the loudness of the audio actually playing, where the
   * synthesiser can report it - ElevenLabs can, now that the element is routed
   * through an analyser - so the core follows the waveform of the voice.
   *
   * Failing that, word onsets: each sets the level to 1 and it decays, so a
   * word reads as a beat rather than a wave. That is what the browser
   * synthesiser gives, which reports boundaries and not amplitude.
   *
   * If neither is available - some Linux voices report nothing at all - the
   * core does not swell while Victor talks. That is the honest failure; an
   * oscillator would look identical and mean nothing.
   */
  /**
   * Recomputed on resize, which rebuilds the field.
   *
   * Debounced, because the canvas is torn down and every orbit regenerated
   * when this changes, and doing that on every pixel of a window drag is the
   * one thing on this screen that would actually stutter.
   */
  useEffect(() => {
    transcriptRef.current?.scrollTo({ top: transcriptRef.current.scrollHeight });
  }, [conversation?.messages.length, streaming]);

  const messages = conversation?.messages ?? [];
  const isEmpty = messages.length === 0;

  // Read from the voice manager rather than from settings: it knows what this
  // build can actually load, which is not the same as what is selected.

  // What would actually answer, refreshed when the local probe reports in.
  // The registry holds only a placeholder until then, so a value read at first
  // paint would say nothing is available and never correct itself.


  return (
    <div className="hx-home">
      <div className="hx-home__flow">
      {isEmpty ? (
        /*
          Nothing said yet.

          Empty does not mean a different layout any more - the sphere is
          docked whatever is happening, so this branch exists only to leave
          the conversation column blank rather than to rearrange the screen.
        */
        <div className="hx-home__hero" aria-hidden="true" />
      ) : (
        <div className="hx-transcript" ref={transcriptRef}>
          {messages.map((message) => (
            <MessageBubble key={message.id} message={message} />
          ))}
          {busy && (
            <div className="hx-msg hx-msg--victor">
              <div className="hx-msg__role">Victor</div>
              {/*
                The reply as it is written, or the activity label until the
                first word arrives. Once text is coming there is no reason to
                keep saying "Thinking" - the words are the proof.
              */}
              {streaming === '' ? (
                <div className="hx-msg__body hx-msg__body--pending">{activity.current.label}</div>
              ) : (
                <div className="hx-msg__body hx-msg__body--streaming">
                  {streaming}
                  <span className="hx-cursor" aria-hidden="true" />
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <Composer
        value={draft}
        onChange={setDraft}
        onSubmit={(text, picture) => {
          // Here, because the box belongs to this screen and `send` does not.
          setDraft('');
          void send(text, picture === undefined ? {} : { picture });
        }}
        busy={busy}
        autoFocus
      />
      </div>
    </div>
  );
}

/**
 * A block of code inside a reply, with a way to take it.
 *
 * The copy button reports what happened rather than assuming: `writeText` can
 * be refused, and a button that always says "Copied" is a button that lies
 * when the clipboard is unavailable.
 */
function CodeBlock({ text, language }: { text: string; language: string | null }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setState('copied');
    } catch {
      setState('failed');
    }
    window.setTimeout(() => setState('idle'), 2000);
  };

  return (
    <div className="hx-code">
      <div className="hx-code__bar">
        <span className="hx-code__lang">{language ?? 'code'}</span>
        <button type="button" className="hx-code__copy" onClick={() => void copy()}>
          {state === 'copied' ? 'Copied' : state === 'failed' ? 'Could not copy' : 'Copy'}
        </button>
      </div>
      <pre className="hx-code__body"><code>{text}</code></pre>
    </div>
  );
}

export function Prose({ text }: { text: string }) {
  return (
    <span className="hx-msg__prose">
      {prosePieces(text).map((one, i) => (one.kind === 'bold' ? <strong key={i}>{one.text}</strong> : one.kind === 'italic' ? <em key={i}>{one.text}</em> : one.kind === 'link' ? <a key={i} href={one.text} target="_blank" rel="noreferrer">{one.text}</a> : one.text))}
    </span>
  );
}

/** The picture that went with it, for as long as he has it. */
function Shown({ picture }: { picture: NonNullable<ConversationMessage['picture']> }) {
  const { vision } = useVictor();
  const held = vision.picture(picture.id);
  return held !== null ? <img className="hx-msg__picture" src={held.address} alt={picture.name} /> : <span className="hx-msg__nopicture">Picture: {picture.name}. It was not kept.</span>;
}

export function MessageBubble({ message }: { message: ConversationMessage }) {
  const failed = message.failure !== undefined;
  // Split once per render rather than per part, and only for Victor's own
  // replies - what the user typed is shown exactly as they typed it.
  const parts = message.role === 'user' ? null : messageParts(message.text);

  return (
    <div className={`hx-msg hx-msg--${message.role === 'user' ? 'user' : 'victor'}`}>
      <div className="hx-msg__role">{message.role === 'user' ? 'You' : 'Victor'}</div>
      <div className={`hx-msg__body${failed ? ' hx-msg__body--failed' : ''}`}>
        {message.picture !== undefined && <Shown picture={message.picture} />}
        {parts === null
          ? message.text
          : parts.map((part, index) =>
              part.kind === 'code' ? (
                <CodeBlock key={index} text={part.text} language={part.language} />
              ) : (
                <Prose key={index} text={part.text} />
              ),
            )}
        {failed && (
          <div className="hx-msg__failure">
            Not completed &middot; {message.failure}
          </div>
        )}
        {message.card && <ToolCardView card={message.card} />}
      </div>
      {message.aside !== undefined && <div className="hx-msg__aside">{message.aside}</div>}
    </div>
  );
}
