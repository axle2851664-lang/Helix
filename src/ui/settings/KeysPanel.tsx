import { useCallback, useEffect, useState } from 'react';
import { tauriInvoke } from '../../platform/TauriPlatform.js';
import { useVictor } from '../VictorProvider.js';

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

export function KeysPanel() {
  const { bus } = useVictor();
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
      <section className="helix-panel helix-settings__section">
        <h2 className="helix-panel__title">Keys</h2>
        <p className="helix-settings__note">
          Only the desktop app can hold a key. In a browser there is nowhere to put one that
          the page itself could not read.
        </p>
      </section>
    );
  }

  return (
    <section className="helix-panel helix-settings__section">
      <h2 className="helix-panel__title">Keys</h2>
      <p className="helix-settings__note">
        Held by the desktop shell, not by this page, and never shown again once saved. Nothing
        here is required - ordinary conversation runs on a local model that needs no key.
      </p>

      {note !== null && <p className="helix-keys__note">{note}</p>}

      {slots.some((slot) => slot.configured) && (
        <div className="helix-keys__slots">
          <div className="helix-keys__slots-head">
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
          <div className="helix-keys__slot-row">
            {slots.map((slot) => (
              <span
                key={slot.name}
                className={`helix-keys__slot helix-keys__slot--${
                  !slot.configured ? 'empty' : slot.exhausted ? 'spent' : slot.active ? 'live' : 'ready'
                }`}
                title={slot.name}
              >
                {slot.position}
                <span className="helix-keys__slot-state">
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
          <p className="helix-settings__note">
            Victor uses key 1 until ElevenLabs says it is out of credit, then moves to the
            next on its own. Reset when your allowance renews.
          </p>
        </div>
      )}

      {statuses.map((status) => (
        <div className="helix-keys__row" key={status.name}>
          <div className="helix-keys__head">
            <span className="helix-keys__label">{status.label}</span>
            <span className={`helix-keys__state helix-keys__state--${status.source}`}>
              {status.source === 'saved'
                ? 'saved'
                : status.source === 'environment'
                  ? 'set outside Victor'
                  : 'not set'}
            </span>
          </div>

          <div className="helix-keys__controls">
            <input
              className="hx-input helix-keys__input"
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

          <div className="helix-keys__var">{status.name}</div>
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
