import { useCallback, useEffect, useRef, useState } from 'react';

import { AXUM_SYSTEM_PROMPT, axumAddressWindow, axumRegister } from '@hx/axum-persona';
import { DEFAULT_ORIGIN, chat, probe } from '@hx/ollama';
import type { ChatMessage, InstalledModel, Reachability } from '@hx/ollama';

import { Journal, titleFrom } from '../browser/journal.js';
import type { ConversationSummary, JournalTurn } from '../browser/journal.js';
import { BrowserPlatform } from '@hx/platform';
import { fetchCommand, recommendFor } from '@hx/modelfit';

import { describeChatFailure, describeRuntime } from './localModel.js';
import { speakerForThisBrowser } from '../voice/voice.js';

interface Turn {
  readonly role: 'user' | 'assistant';
  readonly text: string;
  /** What the register changed, if anything. Shown on request, not hidden. */
  readonly repairs: readonly string[];
  readonly failed?: boolean;
}

/**
 * Talking to a local model, with Axum's register over the top.
 *
 * This is where the persona layer finally does the job it was built for. Up to
 * now every sentence Axum produced was one somebody wrote; these are written by
 * a model that was *asked* to stay in character and is free to decline. The
 * repair runs on every reply before it is shown, and what it changed is
 * recorded on the turn rather than quietly applied — a personality layer that
 * cannot be inspected is one nobody can tell is misfiring.
 */
export function Conversation({
  journal,
  speaking,
  onSpeakingChange,
}: {
  journal: Journal | null;
  /** Whether replies are read aloud. Held by the caller so it can be saved. */
  speaking: boolean;
  onSpeakingChange: (speaking: boolean) => void;
}): React.ReactElement {
  const [reachability, setReachability] = useState<Reachability | null>(null);
  const [models, setModels] = useState<readonly InstalledModel[]>([]);
  const [model, setModel] = useState<string>('');
  const [turns, setTurns] = useState<readonly Turn[]>([]);
  const [draft, setDraft] = useState('');
  const [thinking, setThinking] = useState(false);
  const [suggestion, setSuggestion] = useState<{ label: string; command: string } | null>(null);
  const [saved, setSaved] = useState<readonly ConversationSummary[]>([]);
  const [id, setId] = useState(() => crypto.randomUUID());
  const abort = useRef<AbortController | null>(null);

  /**
   * Built once. Choosing a voice means waiting for the browser's voice list,
   * which is slow enough on a first call to clip the start of a sentence, so
   * the speaker keeps its choice rather than deciding per reply.
   */
  const speaker = useRef(speakerForThisBrowser());
  const [voiceNote, setVoiceNote] = useState<string>('');

  useEffect(() => {
    if (!speaking) return;
    let current = true;
    void speaker.current.describe().then((note) => { if (current) setVoiceNote(note); });
    return () => { current = false; };
  }, [speaking]);

  /** Nothing should still be talking after the screen is gone. */
  useEffect(() => () => speaker.current.stop(), []);

  const refreshSaved = useCallback(async () => {
    if (journal === null) return;
    setSaved(await journal.list());
  }, [journal]);

  useEffect(() => {
    void refreshSaved();
  }, [refreshSaved]);

  /**
   * Work out what to suggest, from this machine rather than from a constant.
   *
   * Read once: memory headroom moves, but not enough to be worth re-reading
   * behind someone's back, and a suggestion that changes while being read is
   * worse than a slightly stale one.
   */
  useEffect(() => {
    let current = true;
    void (async () => {
      const hardware = await new BrowserPlatform({ appName: 'axum' }).getHardwareProfile();
      const recommended = recommendFor(hardware);
      if (!current) return;
      setSuggestion(
        recommended.model === null
          ? null
          : { label: recommended.model.label, command: fetchCommand(recommended.model) },
      );
    })();
    return () => {
      current = false;
    };
  }, []);

  /**
   * Write the conversation after every turn, not on some later signal.
   *
   * A page can be closed, crash or be navigated away from at any moment, and
   * `beforeunload` is not a promise anyone should rely on — it does not fire
   * reliably on mobile at all. Saving per turn costs one small sealed write
   * and removes the whole class of "it was there a second ago".
   */
  const persist = useCallback(
    async (next: readonly Turn[]) => {
      if (journal === null || next.length === 0) return;
      const firstFromUser = next.find((turn) => turn.role === 'user');
      await journal.save({
        id,
        title: titleFrom(firstFromUser?.text ?? ''),
        updatedAt: Date.now(),
        turns: next.map(
          (turn): JournalTurn => ({ role: turn.role, text: turn.text, at: Date.now() }),
        ),
      });
      await refreshSaved();
    },
    [id, journal, refreshSaved],
  );

  const openSaved = useCallback(
    async (wanted: string) => {
      if (journal === null) return;
      const found = await journal.load(wanted);
      if (found === null) return;
      setId(found.id);
      setTurns(found.turns.map((turn) => ({ role: turn.role, text: turn.text, repairs: [] })));
    },
    [journal],
  );

  const startNew = useCallback(() => {
    setId(crypto.randomUUID());
    setTurns([]);
  }, []);

  /**
   * Delete every conversation. Nothing in the profile is touched.
   *
   * No confirmation dialogue, because there is something better: the
   * conversations are the only thing this removes, and the button says so.
   * A confirm step on a destructive action people take deliberately mostly
   * trains them to click through confirmations.
   */
  const forgetAll = useCallback(async () => {
    if (journal === null) return;
    await journal.wipe();
    startNew();
    await refreshSaved();
  }, [journal, refreshSaved, startNew]);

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
    const withQuestion: Turn[] = [...turns, { role: 'user', text: question, repairs: [] }];
    setTurns(withQuestion);
    setThinking(true);
    // Saved before the model is asked, so a question survives a reply that
    // never comes.
    void persist(withQuestion);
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
      // Not persisted: a failure notice is this session's news, not part of
      // the conversation, and reloading into "Ollama stopped answering" from
      // last Tuesday would be worse than silence.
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

    const complete: Turn[] = [
      ...withQuestion,
      {
        role: 'assistant',
        text: repaired.text,
        repairs: repaired.findings.map((finding) => `${finding.fault}: ${finding.found}`),
      },
    ];
    setTurns(complete);
    setThinking(false);
    // Spoken after the text is on screen, never instead of it: a reply that
    // was only ever audible is one a muted machine loses entirely.
    if (speaking) void speaker.current.say(repaired.text);
    // The repaired text is what gets stored, because it is what Axum said.
    // Keeping the raw reply would mean a reload could show a sentence the
    // character layer had already rejected.
    void persist(complete);
  }, [draft, model, persist, speaking, turns]);

  const ready = reachability === 'reachable' && models.length > 0;

  return (
    <section className="conversation" aria-label="Conversation">
      <div className="runtime">
        <p className="caveat">
          {reachability === null
            ? 'Looking for a local model runtime.'
            : describeRuntime(reachability, models.length, DEFAULT_ORIGIN, suggestion)}
        </p>
        {/*
          Which voice is actually in use, not which one was asked for. The
          browser exposes no way to request a female voice, only names to
          match against what happens to be installed, so this can be wrong and
          has to be able to say so.
        */}
        {speaking && voiceNote !== '' ? <p className="caveat">{voiceNote}</p> : null}
        <div className="runtime-controls">
          <button type="button" onClick={() => void look()}>
            Look again
          </button>
          <label className="speak">
            <input
              type="checkbox"
              checked={speaking}
              onChange={(event) => {
                const next = event.target.checked;
                onSpeakingChange(next);
                // Silence takes effect at once. Waiting for the current
                // sentence to finish is not what turning it off means.
                if (!next) speaker.current.stop();
              }}
            />
            Read replies aloud
          </label>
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

      {saved.length > 0 ? (
        <div className="saved">
          <label htmlFor="saved-list">Saved conversations</label>
          <div className="runtime-controls">
            <select
              id="saved-list"
              value={saved.some((entry) => entry.id === id) ? id : ''}
              onChange={(event) => void openSaved(event.target.value)}
            >
              <option value="">New conversation</option>
              {saved.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.title}
                </option>
              ))}
            </select>
            <button type="button" onClick={startNew}>
              New
            </button>
            <button type="button" onClick={() => void forgetAll()}>
              Forget all {saved.length}
            </button>
          </div>
        </div>
      ) : null}

      <form
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        <input
          aria-label="Message"
          value={draft}
          placeholder={ready ? 'Ask Axum something' : 'No local model available'}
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
