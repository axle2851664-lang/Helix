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
  const { britishVoiceAlways } = useSettings(['britishVoiceAlways']);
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
      <h2 className="victor-panel__title">George, the British voice</h2>
      <p className="victor-settings__note">
        He is made on this computer, so he needs a 156 MB file that comes down once. When any part of him is missing Victor uses a Windows
        voice instead. This makes him say one sentence now, and says which step failed if he cannot.
      </p>
      <label className="victor-settings__row">
        <input type="checkbox" checked={britishVoiceAlways} onChange={(event) => void settings.set('britishVoiceAlways', event.target.checked)} />
        <span>Always use George, even when he is slow. With this off, a Windows voice takes over whenever he cannot keep up with himself.</span>
      </label>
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
