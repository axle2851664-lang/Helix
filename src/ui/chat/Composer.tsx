import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Icon } from '../components/Icon.js';
import { useVictor } from '../VictorProvider.js';
import { toUserMessage } from '../../core/VictorError.js';
import type { Picture } from '../../vision/types.js';
import type { VoiceSnapshot } from '../../voice/VoiceManager.js';

/**
 * The main Victor input.
 *
 * The microphone is wired to the real voice pipeline: pressing it opens the
 * device, and the indicator follows actual device state rather than an
 * optimistic flag. A picture can be given with the button or pasted, and goes
 * nowhere until it is sent and agreed to. The attachment button remains unbuilt
 * and says so, rather than being a no-op that looks like it worked.
 */

interface ComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: (text: string, picture?: string) => void;
  busy: boolean;
  autoFocus?: boolean;
}

export function Composer({ value, onChange, onSubmit, busy, autoFocus }: ComposerProps) {
  const { voice, vision, ready } = useVictor();
  const [picture, setPicture] = useState<Picture | null>(null);
  const [opening, setOpening] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [voiceState, setVoiceState] = useState<VoiceSnapshot>(() => voice.snapshot);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => voice.subscribe(setVoiceState), [voice]);

  const listening = voiceState.state === 'listening';

  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    const text = value.trim();
    if ((text === '' && picture === null) || busy || opening) return;
    onSubmit(text, picture?.id);
    setPicture(null);
  };
  const give = async (one: File | undefined) => {
    if (one === undefined) return;
    setOpening(true);
    try {
      const made = await vision.add(one, /^image\.\w+$/i.test(one.name) ? 'Pasted picture' : one.name);
      setPicture((had) => { if (had !== null) vision.drop(had.id); return made; });
      textareaRef.current?.focus();
    } catch (error) { say(toUserMessage(error)); } finally { setOpening(false); }
  };
  const imageIn = (all: FileList | undefined | null) => [...(all ?? [])].find((one) => one.type.startsWith('image/') || /\.hei[cf]$/i.test(one.name));

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // Enter sends, Shift+Enter breaks the line.
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      submit();
    }
  };

  const say = (message: string) => {
    setNotice(message);
    window.setTimeout(() => setNotice(null), 5000);
  };

  return (
    <div className="hx-composer-wrap">
      {notice && (
        <div className="hx-composer__notice" role="status">
          {notice}
        </div>
      )}

      {listening && (
        <div className="hx-listening" role="status">
          {/* Bars are driven by the real measured level, so a dead
              microphone is visibly dead rather than silently so. */}
          <span className="hx-bars" aria-hidden="true">
            {[0, 1, 2, 3, 4].map((bar) => (
              <span
                key={bar}
                className="hx-bars__bar"
                style={{
                  transform: `scaleY(${Math.max(
                    0.12,
                    Math.min(1, voiceState.level * (6 + bar * 2)),
                  )})`,
                }}
              />
            ))}
          </span>
          <span>Listening&hellip;</span>
          {voiceState.transcript && (
            <span className="hx-listening__text">{voiceState.transcript}</span>
          )}
          <button type="button" className="hx-btn hx-btn--quiet" onClick={() => voice.endSession()}>
            Stop
          </button>
        </div>
      )}

      {picture === null && !opening ? null : (
        <div className="hx-composer__picture">
          {picture === null ? <span role="status">Opening the picture{'\u2026'}</span> : (
            <>
              <img src={picture.address} alt="" />
              <span><b>{picture.name}</b><small>{picture.width} {'\u00d7'} {picture.height}. It has gone nowhere yet.</small></span>
              <button type="button" className="hx-btn hx-btn--quiet" onClick={() => { vision.drop(picture.id); setPicture(null); }}>Remove</button>
            </>
          )}
        </div>
      )}

      <form className="hx-composer" onSubmit={submit} onDragOver={(event) => event.preventDefault()} onDrop={(event) => { const one = imageIn(event.dataTransfer.files); if (one === undefined) return; event.preventDefault(); void give(one); }}>
        <button
          type="button"
          className="hx-iconbtn"
          aria-label="Attach a file"
          onClick={() =>
            say("Attachments are not available here yet. Import files from Upload Project.")
          }
        >
          <Icon name="paperclip" size={19} />
        </button>

        <button
          type="button"
          className="hx-iconbtn"
          aria-label="Attach an image"
          title="Show him a picture. You can also paste one."
          onClick={() => file.current?.click()}
        >
          <Icon name="image" size={19} />
        </button>
        <input ref={file} type="file" accept="image/*,.heic,.heif" hidden aria-label="A picture to show him" onChange={(event) => { const one = event.target.files?.[0]; event.target.value = ''; void give(one); }} />

        <textarea
          ref={textareaRef}
          className="hx-composer__input"
          placeholder={picture === null ? 'Ask Victor anything...' : 'Ask about it, or just send it'}
          value={value}
          rows={1}
          autoFocus={autoFocus ?? false}
          onChange={(event) => { onChange(event.target.value); ready.for(event.target.value); }}
          onKeyDown={onKeyDown}
          onPaste={(event) => { const one = imageIn(event.clipboardData.files); if (one === undefined) return; event.preventDefault(); void give(one); }}
          aria-label="Ask Victor anything"
        />

        <button
          type="submit"
          className="hx-sendbtn"
          disabled={(value.trim() === '' && picture === null) || busy || opening}
          aria-label="Send"
        >
          <Icon name="send" size={18} />
        </button>
      </form>
    </div>
  );
}
