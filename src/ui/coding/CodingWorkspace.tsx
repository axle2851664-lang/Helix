import { useCallback, useMemo, useState } from 'react';
import { Icon } from '../components/Icon.js';
import { useVictor } from '../VictorProvider.js';
import { toUserMessage } from '../../core/VictorError.js';
import { CodeWriter, type CodeReading, type CodeResult } from '../../coding/CodeWriter.js';

/**
 * Writing, fixing and reading code.
 *
 * Which model may answer is decided by `AIRouter` from the settings, not
 * here and not in `CodeWriter`. This screen's job is to say what happened:
 * which model answered, whether it was local, and - when none can - why,
 * before you have typed anything rather than after.
 *
 * Three things rather than one. Writing new code was all there was, which
 * left the two commoner jobs with nowhere to go: this is broken, and what
 * does this do. Pasting existing code reveals them, because a Fix button
 * with nothing to fix is a button that cannot work.
 *
 * Nothing is run. Generated code is shown and copied, never executed: an
 * assistant that runs what a model just wrote is one bad completion away from
 * doing something irreversible on your machine.
 */

const LANGUAGES = [
  '',
  'python',
  'typescript',
  'javascript',
  'rust',
  'go',
  'c',
  'c++',
  'c#',
  'java',
  'bash',
  'powershell',
  'sql',
  'html',
  'css',
];

export function CodingWorkspace() {
  const { ai, logger } = useVictor();
  const writer = useMemo(() => new CodeWriter({ router: ai, logger }), [ai, logger]);

  const [instruction, setInstruction] = useState('');
  const [language, setLanguage] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<CodeResult | null>(null);
  const [existing, setExisting] = useState('');
  const [reading, setReading] = useState<CodeReading | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const availability = writer.available();
  const hasCode = existing.trim() !== '';

  /**
   * One runner for all three, because the bookkeeping is identical and
   * three copies of it is three places for the busy flag to be left on.
   */
  const run = useCallback(
    async (task: 'write' | 'fix' | 'review') => {
      setBusy(true);
      setProblem(null);
      setCopied(false);
      try {
        const request = {
          instruction,
          ...(language !== '' ? { language } : {}),
          ...(existing.trim() !== '' ? { existing } : {}),
        };

        if (task === 'review') {
          setReading(await writer.review(request));
          setResult(null);
          return;
        }

        setResult(task === 'fix' ? await writer.fix(request) : await writer.write(request));
        setReading(null);
      } catch (error) {
        setResult(null);
        setReading(null);
        setProblem(toUserMessage(error));
      } finally {
        setBusy(false);
      }
    },
    [writer, instruction, language, existing],
  );

  const copy = useCallback(async () => {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.code);
      setCopied(true);
    } catch {
      // Clipboard access can be refused. The code is on screen and selectable
      // either way, so this is not worth an error message.
      setCopied(false);
    }
  }, [result]);

  return (
    <div className="hx-page">
      {!availability.available && (
        <div className="hx-notice hx-notice--warn" role="alert">
          {availability.reason}
        </div>
      )}

      <section className="hx-panel">
        <label className="hx-field" htmlFor="hx-code-instruction">
          <span className="hx-field__label">What should it do?</span>
          <textarea
            id="hx-code-instruction"
            className="hx-input hx-code__prompt"
            rows={4}
            value={instruction}
            placeholder="read a csv and print the rows where the amount is over 100"
            onChange={(event) => setInstruction(event.target.value)}
          />
        </label>

        <label className="hx-field" htmlFor="hx-code-existing">
          <span className="hx-field__label">Code to work on (optional)</span>
          <textarea
            id="hx-code-existing"
            className="hx-input hx-code__prompt"
            rows={6}
            value={existing}
            placeholder="Paste code here to have it fixed or reviewed."
            onChange={(event) => setExisting(event.target.value)}
          />
        </label>

        <div className="hx-field__actions">
          <select
            className="hx-select hx-select--inline"
            value={language}
            aria-label="Language"
            onChange={(event) => setLanguage(event.target.value)}
          >
            {LANGUAGES.map((entry) => (
              <option key={entry || 'auto'} value={entry}>
                {entry === '' ? 'Let it choose' : entry}
              </option>
            ))}
          </select>

          <button
            type="button"
            className="hx-btn"
            disabled={busy || instruction.trim() === '' || !availability.available}
            onClick={() => void run('write')}
          >
            <Icon name="activity" size={15} />
            {busy ? 'Working…' : 'Write it'}
          </button>

          {/* Only once there is code to act on. A Fix button with nothing
              to fix is a button that cannot do what it says. */}
          {hasCode && (
            <>
              <button
                type="button"
                className="hx-btn hx-btn--quiet"
                disabled={busy || !availability.available}
                onClick={() => void run('fix')}
              >
                Fix it
              </button>
              <button
                type="button"
                className="hx-btn hx-btn--quiet"
                disabled={busy || !availability.available}
                onClick={() => void run('review')}
              >
                Review it
              </button>
            </>
          )}
        </div>

        {problem && (
          <p className="hx-code__problem" role="alert">
            {problem}
          </p>
        )}
      </section>

      {reading && (
        <section className="hx-panel">
          <h2 className="hx-panel__title">What it found</h2>
          {/* Prose, kept as prose. A review rendered as a code block would
              look like a replacement for the file, which it is not. */}
          <p className="hx-code__reading">{reading.text}</p>
          <p className="hx-settings__note">Read by {reading.modelId}.</p>
        </section>
      )}

      {result && (
        <section className="hx-panel">
          <div className="hx-code__head">
            <span className="hx-code__lang">{result.language || 'code'}</span>
            <span className="hx-code__where">
              <span className="hx-dot hx-dot--ok" />
              {result.modelId} on this machine
            </span>
            <button type="button" className="hx-btn hx-btn--quiet" onClick={() => void copy()}>
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>

          <pre className="hx-code__block">
            <code>{result.code}</code>
          </pre>

          {result.notes !== '' && <p className="hx-code__notes">{result.notes}</p>}

          <p className="hx-settings__note">
            Nothing here has been run. Read it before you do &mdash; it was written by a model, and
            Victor does not execute what a model writes.
          </p>
        </section>
      )}
    </div>
  );
}
