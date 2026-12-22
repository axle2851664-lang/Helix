import { useCallback, useEffect, useState } from 'react';

import { useVictor } from '../VictorProvider.js';
import { VoiceEnrolment } from '../voice/VoiceEnrolment.js';
import type { Voiceprint } from '../../voice/voiceprint.js';

/**
 * Enrolling a voice, and taking it back.
 *
 * Sits beside the passcode panel on purpose. This feature does nothing on
 * its own - it decides when to ask for the passcode - and reading the two
 * together is the only way the arrangement makes sense.
 *
 * The limitation is on the panel rather than only in the docs, for the
 * same reason the passcode panel states its own: somebody switching on
 * something that calls itself voice recognition should learn here, not
 * six months later, that a recording of them would pass it.
 */
export function VoicePanel() {
  const { voiceIdentity } = useVictor();
  const [enrolling, setEnrolling] = useState(false);
  const [enrolled, setEnrolled] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const refresh = useCallback(() => {
    setEnrolled(voiceIdentity?.enrolled ?? false);
  }, [voiceIdentity]);

  useEffect(refresh, [refresh]);

  const save = useCallback(
    async (profile: Voiceprint) => {
      await voiceIdentity?.enrol(profile);
      setEnrolling(false);
      setNote('Victor has learnt your voice.');
      refresh();
    },
    [voiceIdentity, refresh],
  );

  const forget = useCallback(async () => {
    await voiceIdentity?.forget();
    setNote('Forgotten. Victor will not ask about voices again until you enrol.');
    refresh();
  }, [voiceIdentity, refresh]);

  if (voiceIdentity === undefined || voiceIdentity === null) {
    return (
      <section className="victor-panel">
        <h2 className="victor-panel__title">Recognising your voice</h2>
        <p className="victor-settings__note">
          Voice recognition is not available in this build.
        </p>
      </section>
    );
  }

  if (enrolling) {
    return <VoiceEnrolment onEnrolled={save} onCancel={() => setEnrolling(false)} />;
  }

  return (
    <section className="victor-panel">
      <h2 className="victor-panel__title">Recognising your voice</h2>

      <p className="victor-settings__note">
        {enrolled
          ? 'Victor knows your voice. When he hears a run of speech that does not sound like you, he asks for your passcode.'
          : 'Victor does not know your voice yet. Teach him and he will ask for your passcode when he hears someone who does not sound like you.'}
      </p>

      <p className="victor-settings__note">
        He keeps a description of how your voice sounds — a pitch and the shape of its
        spectrum — never a recording, and it never leaves this machine. It is not
        encrypted, like the rest of what Victor stores here.
      </p>

      {/* The honest caveat, on the panel, in plain words. */}
      <p className="victor-settings__note">
        This is not a lock on its own. A similar voice can pass it, a cold can fail it,
        and a recording of you would pass it. It decides when to ask for your passcode;
        your passcode is what keeps anyone out.
      </p>

      {note !== null && <p className="victor-notice">{note}</p>}

      <div className="victor-keys__controls">
        <button type="button" className="victor-btn" onClick={() => setEnrolling(true)}>
          {enrolled ? 'Teach him again' : 'Teach Victor my voice'}
        </button>

        {enrolled && (
          <button type="button" className="victor-btn" onClick={() => void forget()}>
            Forget my voice
          </button>
        )}
      </div>
    </section>
  );
}
