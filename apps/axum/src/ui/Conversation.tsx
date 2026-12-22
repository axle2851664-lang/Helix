import { useCallback, useEffect, useRef, useState } from 'react';

import { AXUM_SYSTEM_PROMPT, axumAddressWindow, axumRegister } from '@hx/axum-persona';
import { DEFAULT_ORIGIN, chat, probe } from '@hx/ollama';
import type { ChatMessage, InstalledModel, Reachability } from '@hx/ollama';

import { describeChatFailure, describeRuntime } from './localModel.js';

interface Turn {
  readonly role: 'user' | 'assistant';
  readonly text: string;
  /** What the register changed, if anything. Shown on request, not hidden. */
  readonly repairs: readonly string[];
  readonly failed?: boolean;
}

/**
 * Talking to a local model, with AXUM's register over the top.
 *
 * This is where the persona layer finally does the job it was built for. Up to
 * now every sentence AXUM produced was one somebody wrote; these are written by
 * a model that was *asked* to stay in character and is free to decline. The
 * repair runs on every reply before it is shown, and what it changed is
 * recorded on the turn rather than quietly applied — a personality layer that
 * cannot be inspected is one nobody can tell is misfiring.
 */
export function Conversation(): React.ReactElement {
  const [reachability, setReachability] = useState<Reachability | null>(null);
  const [models, setModels] = useState<readonly InstalledModel[]>([]);
  const [model, setModel] = useState<string>('');
  const [turns, setTurns] = useState<readonly Turn[]>([]);
  const [draft, setDraft] = useState('');
  const [thinking, setThinking] = useState(false);
  const abort = useRef<AbortController | null>(null);

  const look = useCallback(async () => {
    setReachability(null);
    const found = await probe({ origin: DEFAULT_ORIGIN });
    setReachability(found.reachability);
    setModels(found.models);
    // Never pre-select a model that is not there. The picker starts empty if
    // the list is empty, which is also the only honest thing to show.
    setModel((current) =>
      found.models.some((m) => m.id === current) ? current : (found.models[0]?.id ?? ''),
    );
  }, []);

  useEffect(() => {
    void look();
  }, [look]);

  const send = useCallback(async () => {
    const question = draft.trim();
    if (question === '' || model === '') return;

    setDraft('');
    setTurns((previous) => [...previous, { role: 'user', text: question, repairs: [] }]);
    setThinking(true);
    abort.current = new AbortController();

    const history: ChatMessage[] = [
      { role: 'system', content: AXUM_SYSTEM_PROMPT },
      ...turns.map((turn) => ({ role: turn.role, content: turn.text }) as ChatMessage),
      { role: 'user', content: question },
    ];

    const outcome = await chat({
      model,
      messages: history,
      origin: DEFAULT_ORIGIN,
      signal: abort.current.signal,
    });

    if (!outcome.ok) {
      setTurns((previous) => [
        ...previous,
        { role: 'assistant', text: describeChatFailure(outcome.failure, model), repairs: [], failed: true },
      ]);
      setThinking(false);
      return;
    }

    // The register, over a sentence nobody here wrote. The rate window decides
    // whether this reply may carry an address at all, so the cadence is
    // governed across the conversation rather than per reply by the model's
    // goodwill.
    const mayAddress = axumAddressWindow.shouldAddress();
    const repaired = axumRegister.repair(outcome.content, { allowAddress: mayAddress });
    axumAddressWindow.record(axumRegister.carriesAddress(repaired.text));

    setTurns((previous) => [
      ...previous,
      {
        role: 'assistant',
        text: repaired.text,
        repairs: repaired.findings.map((finding) => `${finding.fault}: ${finding.found}`),
      },
    ]);
    setThinking(false);
  }, [draft, model, turns]);

  const ready = reachability === 'reachable' && models.length > 0;

  return (
    <section className="conversation" aria-label="Conversation">
      <div className="runtime">
        <p className="caveat">
          {reachability === null
            ? 'Looking for a local model runtime.'
            : describeRuntime(reachability, models.length, DEFAULT_ORIGIN)}
        </p>
        <div className="runtime-controls">
          <button type="button" onClick={() => void look()}>
            Look again
          </button>
          {models.length > 0 ? (
            <select
              aria-label="Model"
              value={model}
              onChange={(event) => setModel(event.target.value)}
            >
              {models.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.parameterSize === null ? entry.id : `${entry.id} · ${entry.parameterSize}`}
                </option>
              ))}
            </select>
          ) : null}
        </div>
      </div>

      <ol className="turns">
        {turns.map((turn, index) => (
          <li key={index} className={`turn ${turn.role}${turn.failed === true ? ' failed' : ''}`}>
            <p>{turn.text}</p>
            {turn.repairs.length > 0 ? (
              <details>
                <summary>{turn.repairs.length} register correction{turn.repairs.length === 1 ? '' : 's'}</summary>
                <ul>
                  {turn.repairs.map((repair, at) => (
                    <li key={at}>{repair}</li>
                  ))}
                </ul>
              </details>
            ) : null}
          </li>
        ))}
        {thinking ? <li className="turn assistant pending">Thinking.</li> : null}
      </ol>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        <input
          aria-label="Message"
          value={draft}
          placeholder={ready ? 'Ask AXUM something' : 'No local model available'}
          onChange={(event) => setDraft(event.target.value)}
          disabled={!ready || thinking}
        />
        <button type="submit" disabled={!ready || thinking || draft.trim() === ''}>
          Send
        </button>
      </form>
    </section>
  );
}
