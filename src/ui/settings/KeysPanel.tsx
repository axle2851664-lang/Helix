import { useCallback, useEffect, useState } from 'react';
import { tauriInvoke } from '../../platform/TauriPlatform.js';
import { useVictor, useSettings } from '../VictorProvider.js';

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

/**
 * What each ElevenLabs slot is doing.
 *
 * Shown because a rotation nobody can see is a rotation nobody can trust: the
 * point of three keys is that Victor keeps talking when one runs out, and the
 * only way to know that happened is to be told which one is answering.
 */
interface CreditSlot {
  name: string;
  position: number;
  configured: boolean;
  exhausted: boolean;
  active: boolean;
}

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

/** The settings holding one ElevenLabs voice per key slot, in slot order. */
const VOICE_KEYS = ['elevenLabsVoice1', 'elevenLabsVoice2', 'elevenLabsVoice3'] as const;

export function KeysPanel() {
  const { bus, settings } = useVictor();
  const voices = useSettings([...VOICE_KEYS]);
  const inference = useSettings(['localInferenceOnly']);
  /** Voices the live account offers, once asked for. Never asked unprompted:
      it is a network call to ElevenLabs and costs a request. */
  const [offered, setOffered] = useState<Array<{ id: string; name: string }> | null>(null);
  const [statuses, setStatuses] = useState<readonly KeyStatus[] | null>(null);
  const [slots, setSlots] = useState<readonly CreditSlot[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const invoke = tauriInvoke();
    if (!invoke) return;
    try {
      setStatuses(await invoke<KeyStatus[]>('key_status'));
      try {
        setSlots(await invoke<CreditSlot[]>('credit_slots'));
      } catch {
        // An older shell has no slots. The keys still save; only the rotation
        // readout is missing, so this is not worth failing the panel over.
        setSlots([]);
      }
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

      {slots.some((slot) => slot.configured) && (
        <div className="victor-keys__slots">
          <div className="victor-keys__slots-head">
            <span>ElevenLabs credit</span>
            {slots.some((slot) => slot.exhausted) && (
              <button
                type="button"
                className="hx-btn hx-btn--quiet"
                disabled={busy !== null}
                onClick={() =>
                  void (async () => {
                    const invoke = tauriInvoke();
                    if (!invoke) return;
                    await invoke<void>('reset_credit_slots');
                    setNote('Credit reset. All keys will be tried again.');
                    await refresh();
                  })()
                }
              >
                Reset
              </button>
            )}
          </div>
          <div className="victor-keys__slot-row">
            {slots.map((slot) => (
              <span
                key={slot.name}
                className={`victor-keys__slot victor-keys__slot--${
                  !slot.configured ? 'empty' : slot.exhausted ? 'spent' : slot.active ? 'live' : 'ready'
                }`}
                title={slot.name}
              >
                {slot.position}
                <span className="victor-keys__slot-state">
                  {!slot.configured
                    ? 'empty'
                    : slot.exhausted
                      ? 'spent'
                      : slot.active
                        ? 'in use'
                        : 'ready'}
                </span>
              </span>
            ))}
          </div>
          <p className="victor-settings__note">
            Victor uses key 1 until ElevenLabs says it is out of credit, then moves to the
            next on its own. Reset when your allowance renews.
          </p>

          {/*
            One voice per key, because the three keys are three accounts and a
            voice id issued by one does not exist on another. Without this,
            moving to key 2 means asking account 2 for account 1's voice,
            finding nothing, and falling back to whichever voice that account
            happens to offer - so Victor keeps talking in a voice nobody chose.
          */}
          <div className="victor-keys__voices">
            <div className="victor-keys__slots-head">
              <span>Voice for each key</span>
              <button
                type="button"
                className="hx-btn hx-btn--quiet"
                disabled={busy !== null}
                onClick={() =>
                  void (async () => {
                    const invoke = tauriInvoke();
                    if (!invoke) return;
                    try {
                      const listed = await invoke<{ voices?: unknown }>('elevenlabs_voices');
                      const rows = Array.isArray(listed.voices) ? listed.voices : [];
                      setOffered(
                        rows.flatMap((entry) => {
                          const voice = entry as { voice_id?: unknown; name?: unknown };
                          return typeof voice.voice_id === 'string'
                            ? [{
                                id: voice.voice_id,
                                name: typeof voice.name === 'string' ? voice.name : voice.voice_id,
                              }]
                            : [];
                        }),
                      );
                      setNote(null);
                    } catch (error) {
                      setNote(messageOf(error));
                    }
                  })()
                }
              >
                List voices
              </button>
            </div>

            {VOICE_KEYS.map((key, index) => (
              <div className="victor-keys__controls" key={key}>
                <span className="victor-keys__voice-slot">{index + 1}</span>
                <input
                  className="hx-input victor-keys__input"
                  type="text"
                  spellCheck={false}
                  autoComplete="off"
                  placeholder={`Voice id for key ${index + 1}`}
                  value={voices[key]}
                  onChange={(event) => void settings.set(key, event.target.value)}
                  aria-label={`ElevenLabs voice id for key ${index + 1}`}
                />
              </div>
            ))}

            {/*
              The account's own voices, so an id can be copied rather than
              hunted for on the website. Only the live key's account - listing
              the others would need their keys, which is a request each.
            */}
            {offered !== null && (
              <div className="victor-keys__offered">
                {offered.length === 0 ? (
                  <p className="victor-settings__note">
                    That account lists no voices.
                  </p>
                ) : (
                  <>
                    <p className="victor-settings__note">
                      From the account whose key is in use now:
                    </p>
                    <ul className="victor-settings__paths">
                      {offered.map((voice) => (
                        <li key={voice.id}>
                          {voice.name} &mdash; <code>{voice.id}</code>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </div>
            )}
          </div>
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
