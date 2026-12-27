import { useState } from 'react';
import { report } from '../../diagnostics/health.js';
import { uiCommit } from '../../platform/buildStamp.js';
import { useVictor } from '../VictorProvider.js';

/** Facts about this computer, for sending to whoever is working on Victor. */
export function ReportPanel() {
  const { ai, logBuffer, settings, voice } = useVictor();
  const [text, setText] = useState<string | null>(null);
  const [note, setNote] = useState('');

  const make = async () => {
    setNote('Looking...');
    const said = await report(
      {
        build: uiCommit()?.slice(0, 7) ?? 'unknown',
        brain: ai.describeSelection().model?.name ?? 'none',
        'voice setting': settings.get('textToSpeechProvider'),
        voice: await voice.describeVoice().catch((error: unknown) => String(error)),
        'voice blocked': voice.outputBlocker() ?? 'no',
        'hearing setting': settings.get('speechToTextProvider'),
        'hearing blocked': voice.inputBlocker() ?? 'no',
      },
      logBuffer.records,
    );
    setText(said);
    try {
      await navigator.clipboard.writeText(said);
      setNote('Copied. Paste it wherever you are reporting the problem.');
    } catch {
      setNote('Select it and copy it.');
    }
  };

  return (
    <section className="victor-panel victor-settings__section">
      <h2 className="victor-panel__title">If something is wrong</h2>
      <p className="victor-settings__note">
        Use Victor until it happens, then press this. It copies what this computer is, which voice he has and why, how often the window
        stopped, and recent errors. No keys, and nothing you said. It goes nowhere unless you paste it.
      </p>
      <div className="victor-keys__controls">
        <button type="button" className="hx-btn" onClick={() => void make()}>Copy report</button>
        {note !== '' && <span className="victor-settings__note" role="status">{note}</span>}
      </div>
      {text !== null && <textarea className="hx-input" readOnly rows={10} value={text} aria-label="Report" onFocus={(event) => event.target.select()} />}
    </section>
  );
}
