import { useEffect, useState } from 'react';

import { useVictor } from '../VictorProvider.js';
import type { VoiceSnapshot } from '../../voice/VoiceManager.js';

/**
 * Cutting Victor off.
 *
 * Until now the only interrupt was pressing the sphere DURING A CALL,
 * and that ends the call outright - the barge-in and the hang-up were
 * the same gesture. So there was no way to say "stop talking, but
 * stay with me", and no way at all to stop him when he was speaking
 * outside a call, which is exactly when a status announcement or a
 * long reply runs on.
 *
 * Two ways in, because the two failures are different. Escape is
 * instant and works without finding anything on screen, which is what
 * you want when he is mid-sentence. The button is for when you have a
 * mouse in your hand and do not know there is a key.
 *
 * IT STOPS THE SPEECH AND NOTHING ELSE. The call stays up, listening
 * is untouched, the conversation is not ended, and nothing is marked
 * as handled. Cutting someone off is not the same as leaving the
 * room, and a stop button that also hung up would be the gesture
 * people avoid using.
 *
 * It exists only while he is actually speaking. A permanently visible
 * stop control is one more thing to read on a screen where nothing is
 * happening, and a disabled one is worse than absent.
 */
/**
 * Whether a key press should cut Victor off.
 *
 * Pulled out as a function so the rule can be tested: this codebase
 * has no DOM test setup, and the thing worth proving is not that a
 * button renders but that Escape acts ONLY while he is speaking.
 * Escape closes panels and dismisses overlays elsewhere, so a
 * listener that took it at any other moment would break all of them.
 */
export function shouldInterrupt(state: string, key: string): boolean {
  return state === 'speaking' && key === 'Escape';
}

/**
 * Whether a key press should close the microphone.
 *
 * Separate from the rule above because it does more: a microphone told to
 * stop must stop, so this ends the session rather than one sentence of it.
 */
export function shouldStopListening(state: string, key: string): boolean {
  return state === 'listening' && key === 'Escape';
}

export function StopSpeaking() {
  const { voice } = useVictor();
  const [state, setState] = useState<string>('idle');

  useEffect(() => {
    if (!voice) return;
    const apply = (snapshot: VoiceSnapshot) => setState(snapshot.state);
    apply(voice.snapshot);
    return voice.subscribe(apply);
  }, [voice]);

  const active = state === 'speaking' || state === 'listening';

  /*
    Escape, while he is speaking or listening and only then. Bound narrowly
    on purpose: Escape closes panels and dismisses overlays elsewhere, and a
    listener that swallowed it whenever Victor existed would break all of
    those.
  */
  useEffect(() => {
    if (!voice || !active) return;
    const onKey = (event: KeyboardEvent) => {
      if (shouldInterrupt(state, event.key)) voice.stopSpeaking();
      else if (shouldStopListening(state, event.key)) voice.endSession();
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [voice, state, active]);

  if (!active) return null;
  const listening = state === 'listening';

  return (
    <button
      className="hx-hush"
      onClick={() => (listening ? voice?.endSession() : voice?.stopSpeaking())}
      title={listening ? 'Close the microphone (Escape)' : 'Stop Victor talking (Escape)'}
      type="button"
    >
      <span aria-hidden="true" className="hx-hush__bar" />
      <span>{listening ? 'Stop listening' : 'Stop talking'}</span>
    </button>
  );
}
