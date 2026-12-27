import { useCallback, useEffect, useState } from 'react';
import { tauriInvoke } from '../../platform/TauriPlatform.js';
import { useVictor, useSettings } from '../VictorProvider.js';
import { isBritish } from '../../voice/selectVoice.js';
import { NONE_BRITISH, shortName } from '../../voice/standing.js';
import type { SpeechVoice } from '../../voice/types.js';

/**
 * Where keys are put.
 *
 * WHY THIS IS A SCREEN AND NOT A FILE. Keys were documented as lines in a
 * `.env`, which asks for a terminal, or an editor that silently appends `.txt`
 * and writes a byte-order mark - and every one of those failures looks
 * identical from inside Victor: a key that does nothing. That is a bad way to
 * ask anyone to hold a credential.
 *
 * WHAT HAS NOT CHANGED. The page still never holds a key. It sends one, at the
 * moment it is typed, to a shell command that writes it where the shell reads
 * it - and there is no command that gives one back. The field below is write
 * only, which is why it empties on save and why a stored key reads as the word
 * "saved" rather than as dots standing in for a value this page cannot see. A
 * page that can read a secret is a page a secret can be read from.
 *
 * So: no reveal button, no placeholder of the right length, and nothing left
 * in this component's state after a save.
 */

interface KeyStatus {
  name: string;
  label: string;
  set: boolean;
  /** 'saved' here, 'environment' set outside Victor, 'none' absent. */
  source: 'saved' | 'environment' | 'none';
}

/**
 * Keys that buy a cloud model, as opposed to a voice or a search.
 *
 * Only these are worth warning about below: an ElevenLabs key is not
 * affected by a rule about where conversations are answered.
 */
const INFERENCE_KEYS = [
  'MISTRAL_API_KEY',
  'CEREBRAS_API_KEY',
  'GEMINI_API_KEY',
  'ANTHROPIC_API_KEY',
] as const;

export function KeysPanel() {
  const { bus, settings, voice } = useVictor();
  const { elevenLabsVoice1: voiceId } = useSettings(['elevenLabsVoice1']);
  const inference = useSettings(['localInferenceOnly']);
  /** Voices the account offers, once asked for. Never asked unprompted:
      it is a network call to ElevenLabs and costs a request. */
  const [offered, setOffered] = useState<Array<{ id: string; name: string }> | null>(null);
  const [statuses, setStatuses] = useState<readonly KeyStatus[] | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const invoke = tauriInvoke();
    if (!invoke) return;
    try {
      setStatuses(await invoke<KeyStatus[]>('key_status'));
    } catch {
      // An older shell has no such command. The panel then says what it says
      // in a browser, which is true of it too.
      setStatuses(null);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const save = async (name: string) => {
    const invoke = tauriInvoke();
    const value = drafts[name]?.trim() ?? '';
    if (!invoke || value === '') return;

    setBusy(name);
    setNote(null);
    try {
      const where = await invoke<string>('save_key', { name, value });
      // Cleared immediately. The value has done its job and this component
      // has no business still holding it.
      setDrafts((current) => ({ ...current, [name]: '' }));
      setNote(`Saved to ${where}. It is in use now - no restart needed.`);
      /**
       * The name, never the value. The kernel re-asks the shell what it holds
       * and then asks the provider what it runs; nothing on the bus needs to
       * carry a credential and nothing does.
       *
       * Without this the claim above would be false: the transport caches
       * which providers have keys, so a key pasted here would have sat unused
       * until the next launch.
       */
      bus.emit('CREDENTIALS_CHANGED', { name });
      await refresh();
    } catch (error) {
      setNote(messageOf(error));
    } finally {
      setBusy(null);
    }
  };

  const forget = async (name: string) => {
    const invoke = tauriInvoke();
    if (!invoke) return;
    setBusy(name);
    setNote(null);
    try {
      await invoke<void>('forget_key', { name });
      bus.emit('CREDENTIALS_CHANGED', { name });
      setNote('Forgotten.');
    } catch (error) {
      // Not swallowed: `forget_key` reports when the key is also set in the
      // machine's own environment, where Victor cannot remove it - and a
      // "forgotten" that left the key in use would be a false report.
      setNote(messageOf(error));
    } finally {
      setBusy(null);
      await refresh();
    }
  };

  const listVoices = async () => {
    const invoke = tauriInvoke();
    if (!invoke) return;
    setBusy('voices');
    try {
      const listed = await invoke<{ voices?: unknown }>('elevenlabs_voices');
      const rows = Array.isArray(listed.voices) ? listed.voices : [];
      setOffered(
        rows.flatMap((entry) => {
          const row = entry as { voice_id?: unknown; name?: unknown };
          return typeof row.voice_id === 'string'
            ? [{ id: row.voice_id, name: typeof row.name === 'string' ? row.name : row.voice_id }]
            : [];
        }),
      );
      setNote(null);
    } catch (error) {
      setNote(messageOf(error));
    } finally {
      setBusy(null);
    }
  };

  /**
   * Say one sentence, through exactly the path a reply takes.
   *
   * A reply is only spoken on a call, so without this the way to find out
   * whether a voice works was to hold a conversation and notice silence.
   */
  const testVoice = async () => {
    if (voice.backed === null && voice.speakerName !== 'ElevenLabs') {
      setNote(
        'Victor is not speaking through ElevenLabs yet. Set "Text to speech" to ElevenLabs under Voice, then close Victor and start him again.',
      );
      return;
    }
    setBusy('voice');
    setNote('Asking ElevenLabs...');
    // Asked for now, so not put off because it did not work a while ago.
    voice.backed?.tryAgain();
    await voice.speak('This is the voice you chose for me.');
    setNote(voice.snapshot.error ?? (voice.backed?.onMain === false ? await voice.describeVoice() : 'That was Victor, speaking through ElevenLabs.'));
    setBusy(null);
  };

  /** The voice behind it, heard before the day it is needed. */
  const [spare, setSpare] = useState<SpeechVoice | null | undefined>(undefined);
  const [better, setBetter] = useState<string | null>(null);
  const lookForSpare = useCallback(async () => {
    setSpare(await voice.backed?.localVoice());
    setBetter((await voice.backed?.withoutNatural()) ?? null);
  }, [voice]);
  useEffect(() => void lookForSpare(), [lookForSpare]);
  const testSpare = async () => {
    setBusy('voice');
    setNote('Getting it ready...');
    try {
      await voice.backed?.speakLocally('This is the voice I use when ElevenLabs runs out. It is made on this computer, and costs nothing.');
      setNote(null);
    } catch (error) {
      setNote(messageOf(error));
    }
    // It may have turned out to be another one.
    await lookForSpare();
    setBusy(null);
  };

  if (statuses === null) {
    return (
      <section className="victor-panel victor-settings__section">
        <h2 className="victor-panel__title">Keys</h2>
        <p className="victor-settings__note">
          Only the desktop app can hold a key. In a browser there is nowhere to put one that
          the page itself could not read.
        </p>
      </section>
    );
  }

  return (
    <section className="victor-panel victor-settings__section">
      <h2 className="victor-panel__title">Keys</h2>
      <p className="victor-settings__note">
        Held by the desktop shell, not by this page, and never shown again once saved. Nothing
        here is required - ordinary conversation runs on a local model that needs no key.
      </p>

      {note !== null && <p className="victor-keys__note">{note}</p>}

      {/*
        A saved key that is doing nothing should say so, here, where it was
        saved.

        "Run entirely on this machine" is a hard filter, not a preference: it
        removes every cloud provider from consideration before any ranking
        happens. So a Mistral key could be entered correctly, show as saved
        on this page, and change nothing at all - Victor went on answering
        from Ollama and had no way to say why. Hours went into looking for a
        broken key that was never broken. The setting is right to exist and
        right to default to private; what was wrong was that it worked
        silently.
      */}
      {inference.localInferenceOnly === true &&
        statuses.some((status) => status.set && INFERENCE_KEYS.some((key) => key === status.name)) && (
          <p className="victor-notice">
            A cloud model key is saved here, and it is not being used. &ldquo;Run entirely on
            this machine&rdquo; is on, which refuses cloud models outright - even one you have
            paid for and chosen. Turn it off in Providers to let Victor answer on your cloud
            model; leave it on and he stays local, whatever is saved here.
          </p>
        )}

      {statuses.some((status) => status.name === 'ELEVENLABS_API_KEY' && status.set) && (
        <div className="victor-keys__slots">
          <div className="victor-keys__slots-head">
            <span>ElevenLabs voice</span>
          </div>
          <div className="victor-keys__controls">
            <input
              className="hx-input victor-keys__input"
              type="text"
              spellCheck={false}
              autoComplete="off"
              placeholder="Voice id"
              value={voiceId}
              onChange={(event) => void settings.set('elevenLabsVoice1', event.target.value)}
              aria-label="ElevenLabs voice id"
            />
            <button
              type="button"
              className="hx-btn"
              disabled={busy !== null || voiceId.trim() === ''}
              onClick={() => void testVoice()}
            >
              Test voice
            </button>
            <button
              type="button"
              className="hx-btn hx-btn--quiet"
              disabled={busy !== null}
              onClick={() => void listVoices()}
            >
              List voices
            </button>
          </div>

          {voice.backed !== null && spare !== undefined && (
            <div className="victor-keys__controls">
              <p className="victor-settings__note">
                {spare === null
                  ? `When ElevenLabs runs out there is nothing to use instead. ${NONE_BRITISH}`
                  : `When ElevenLabs runs out he uses ${shortName(spare)}, on this computer, and goes back by himself when it works again.${isBritish(spare) || better !== null ? '' : ` ${NONE_BRITISH}`}`}
                {better !== null && ` ${better}`}
              </p>
              {spare !== null && (
                <button type="button" className="hx-btn hx-btn--quiet" disabled={busy !== null} onClick={() => void testSpare()}>
                  Hear it
                </button>
              )}
            </div>
          )}

          {/* The account's own voices, so an id can be copied rather than
              hunted for on the website. */}
          {offered !== null && (
            <div className="victor-keys__offered">
              {offered.length === 0 ? (
                <p className="victor-settings__note">That account lists no voices.</p>
              ) : (
                <ul className="victor-settings__paths">
                  {offered.map((row) => (
                    <li key={row.id}>
                      {row.name} &mdash; <code>{row.id}</code>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}

      {statuses.map((status) => (
        <div className="victor-keys__row" key={status.name}>
          <div className="victor-keys__head">
            <span className="victor-keys__label">{status.label}</span>
            <span className={`victor-keys__state victor-keys__state--${status.source}`}>
              {status.source === 'saved'
                ? 'saved'
                : status.source === 'environment'
                  ? 'set outside Victor'
                  : 'not set'}
            </span>
          </div>

          <div className="victor-keys__controls">
            <input
              className="hx-input victor-keys__input"
              type="password"
              autoComplete="off"
              spellCheck={false}
              placeholder={status.set ? 'Replace it' : `Paste your ${status.label} key`}
              value={drafts[status.name] ?? ''}
              onChange={(event) =>
                setDrafts((current) => ({ ...current, [status.name]: event.target.value }))
              }
              onKeyDown={(event) => {
                if (event.key === 'Enter') void save(status.name);
              }}
              aria-label={`${status.label} key`}
            />
            <button
              type="button"
              className="hx-btn"
              disabled={busy !== null || (drafts[status.name]?.trim() ?? '') === ''}
              onClick={() => void save(status.name)}
            >
              Save
            </button>
            {status.source === 'saved' && (
              <button
                type="button"
                className="hx-btn hx-btn--quiet"
                disabled={busy !== null}
                onClick={() => void forget(status.name)}
              >
                Forget
              </button>
            )}
          </div>

          <div className="victor-keys__var">{status.name}</div>
        </div>
      ))}
    </section>
  );
}

/** Tauri rejects with a plain object, so the message needs unwrapping. */
function messageOf(error: unknown): string {
  if (error !== null && typeof error === 'object') {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string' && message.trim() !== '') return message;
  }
  return error instanceof Error ? error.message : 'That did not work.';
}
