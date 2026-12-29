import { useState } from 'react';
import { checkGeorge, type Checked } from '../../voice/kokoro/check.js';
import { useSettings, useVictor } from '../VictorProvider.js';

/**
 * George, put through his paces.
 *
 * He falls back to a Windows voice without a word when any part of him is
 * missing, and the only thing the user hears is a robot. One button, and every
 * step says whether it passed.
 */
export function GeorgePanel() {
  const { george, settings } = useVictor();
  const { voiceHere } = useSettings(['voiceHere']);
  const [checked, setChecked] = useState<Checked | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');

  const run = async () => {
    setBusy(true);
    setNote('');
    setChecked(null);
    try {
      setChecked(await checkGeorge({ voice: george, sound: () => george.sound }));
    } catch (error) {
      setChecked({ steps: [], ok: false, verdict: `The test itself broke: ${error instanceof Error ? error.message : String(error)}` });
    } finally {
      setBusy(false);
    }
  };
  const copy = async () => {
    const said = [checked?.verdict ?? '', ...(checked?.steps ?? []).map((one) => `${one.ok === true ? 'ok' : one.ok === 'warn' ? '!!' : 'NO'} ${one.what}: ${one.says}`)].join('\n');
    try {
      await navigator.clipboard.writeText(said);
      setNote('Copied. Paste it wherever you are reporting the problem.');
    } catch {
      setNote('Select it and copy it.');
    }
  };

  return (
    <section className="victor-panel victor-settings__section">
      <h2 className="victor-panel__title">Voice on this computer</h2>
      <p className="victor-settings__note">
        Used when ElevenLabs is not. The fast one comes with Windows and starts at once. For a British one that is just as fast, add English
        (United Kingdom) in Windows Settings, Time &amp; language, Speech. George sounds natural but takes several seconds a sentence.
      </p>
      <div className="victor-settings__row" role="group" aria-label="Voice on this computer">
        <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={voiceHere === 'fast'} onClick={() => void settings.set('voiceHere', 'fast')}>Fast (Windows)</button>
        <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={voiceHere === 'george'} onClick={() => void settings.set('voiceHere', 'george')}>George (natural, slow)</button>
      </div>
      <div className="victor-settings__row">
        <button type="button" className="hx-btn" onClick={() => void run()} disabled={busy}>
          {busy ? 'Trying\u2026' : 'Test George'}
        </button>
        {checked === null ? null : <button type="button" className="hx-btn hx-btn--quiet" onClick={() => void copy()}>Copy this</button>}
        {note === '' ? null : <span className="victor-settings__note">{note}</span>}
      </div>
      {busy ? <p className="victor-settings__note" role="status">Loading him takes a few seconds the first time.</p> : null}
      {george.pace === null ? null : <p className="victor-settings__note">Lately he takes {george.pace.toFixed(1)} seconds of work for each second of speech.{george.tooSlow ? ' He is being passed over for that at the moment.' : ''}</p>}
      {checked === null ? null : (
        <>
          <p className={`hx-george__verdict${checked.ok ? ' hx-george__verdict--ok' : ''}`} role="status">{checked.verdict}</p>
          <ul className="hx-george__steps">
            {checked.steps.map((step) => (
              <li key={step.what} data-ok={step.ok === true ? 'yes' : step.ok === 'warn' ? 'warn' : 'no'}>
                <b>{step.what}</b> {step.says}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
