import { useCallback, useEffect, useRef, useState } from 'react';

import { Enrolment, PHRASES, TAKES_NEEDED, type TakeResult } from '../../voice/enrolment.js';
import { RecordingUnavailable, record, type Recorder } from '../../voice/record.js';
import type { Voiceprint } from '../../voice/voiceprint.js';

/**
 * Teaching Victor a voice, one phrase at a time.
 *
 * Hold to speak rather than record-for-three-seconds. Somebody reading a
 * sentence aloud takes as long as they take, and a timer that cuts them
 * off mid-word produces exactly the clipped take that then gets refused -
 * which reads as the feature being broken rather than as the recording
 * being short.
 *
 * A refused take is not an error. It says what to do differently and asks
 * for the same phrase again, because during setup the commonest refusals
 * are a muted microphone and somebody else in the room, and both are
 * fixed by trying again rather than by starting over.
 *
 * The microphone is released between takes, not held open for the whole
 * sitting. An indicator light that stays on through five phrases and a
 * think is the kind of thing people remember about an assistant.
 */

export interface VoiceEnrolmentProps {
  onEnrolled: (profile: Voiceprint) => void | Promise<void>;
  onCancel: () => void;
}

export function VoiceEnrolment({ onEnrolled, onCancel }: VoiceEnrolmentProps) {
  /*
    Created on the first recording, at whatever rate the device actually
    used.

    Not guessed up front. Pitch is derived by dividing the sample rate by
    a lag, so a profile built on the wrong rate reads every pitch wrong
    and then rejects the person who recorded it. The browser decides the
    rate, so the browser is asked.
  */
  const [enrolment, setEnrolment] = useState<Enrolment | null>(null);
  const [rate, setRate] = useState<number | null>(null);
  const [listening, setListening] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [trouble, setTrouble] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const recorder = useRef<Recorder | null>(null);
  const [, bump] = useState(0);

  const state = enrolment?.state ?? {
    phrase: PHRASES[0] ?? null,
    index: 0,
    total: TAKES_NEEDED,
    done: false,
  };

  // Never leave the microphone open because the screen went away.
  useEffect(() => () => recorder.current?.stop(), []);

  const start = useCallback(async () => {
    setMessage(null);
    setTrouble(null);
    try {
      recorder.current = await record();
      setListening(true);
    } catch (error) {
      setTrouble(
        error instanceof RecordingUnavailable
          ? error.message
          : 'Victor could not open the microphone. Check its permission and try again.',
      );
    }
  }, []);

  const stop = useCallback(async () => {
    const active = recorder.current;
    if (!active) return;
    recorder.current = null;
    setListening(false);
    active.stop();

    try {
      const recording = await active.done;

      /*
        A device swapped mid-enrolment changes the rate, and takes
        measured at two different rates cannot be compared. Starting over
        is the honest response; silently mixing them would build a
        profile that matches nobody.
      */
      if (rate !== null && rate !== recording.sampleRate) {
        setEnrolment(null);
        setRate(null);
        setMessage('The microphone changed. Starting the phrases again.');
        bump((n) => n + 1);
        return;
      }

      const target = enrolment ?? new Enrolment(recording.sampleRate);
      if (enrolment === null) {
        setEnrolment(target);
        setRate(recording.sampleRate);
      }

      const result: TakeResult = target.take(recording.samples, recording.durationMs);
      setMessage(result.accepted ? null : result.why);
      bump((n) => n + 1);

      if (target.state.done) {
        const profile = target.finish();
        if (profile) {
          setSaving(true);
          await onEnrolled(profile);
        }
      }
    } catch {
      setTrouble('That recording could not be read. Try that phrase again.');
    }
  }, [enrolment, rate, onEnrolled]);

  if (trouble !== null) {
    return (
      <div className="hx-panel">
        <div className="hx-notice hx-notice--warn" role="alert">
          {trouble}
        </div>
        <div className="hx-field__actions">
          <button type="button" className="hx-btn" onClick={() => setTrouble(null)}>
            Try again
          </button>
          <button type="button" className="hx-btn hx-btn--quiet" onClick={onCancel}>
            Not now
          </button>
        </div>
      </div>
    );
  }

  return (
    <section className="hx-panel hx-enrol">
      <h2 className="hx-panel__title">Teach Victor your voice</h2>

      <p className="hx-settings__note">
        Five short phrases. Victor keeps a description of how your voice sounds, never a
        recording, and it stays on this machine.
      </p>

      {/* Said plainly rather than buried. A person deciding whether to do
          this is entitled to know what it is worth. */}
      <p className="hx-settings__note">
        This asks for your passcode when a voice does not sound like yours. It is not a
        lock on its own: a recording of you would pass it. Your passcode is what keeps
        anyone out.
      </p>

      {state.done && saving ? (
        <p className="hx-enrol__phrase">Saving…</p>
      ) : (
        <>
          <p className="hx-enrol__count">
            Phrase {Math.min(state.index + 1, state.total)} of {state.total}
          </p>
          <p className="hx-enrol__phrase">“{state.phrase}”</p>
        </>
      )}

      {message !== null && (
        <p className="hx-code__problem" role="status">
          {message}
        </p>
      )}

      <div className="hx-field__actions">
        <button
          type="button"
          className="hx-btn"
          disabled={saving || state.done}
          onPointerDown={() => void start()}
          onPointerUp={() => void stop()}
          onPointerLeave={() => listening && void stop()}
        >
          {listening ? 'Listening — let go when done' : 'Hold and say it'}
        </button>

        <button
          type="button"
          className="hx-btn hx-btn--quiet"
          disabled={saving}
          onClick={() => {
            recorder.current?.stop();
            recorder.current = null;
            setListening(false);
            setMessage(null);
            setEnrolment(null);
            setRate(null);
          }}
        >
          Start over
        </button>

        <button type="button" className="hx-btn hx-btn--quiet" onClick={onCancel}>
          Not now
        </button>
      </div>
    </section>
  );
}
