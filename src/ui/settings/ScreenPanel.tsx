import { useCallback, useEffect, useState } from 'react';

import { ALWAYS_EXCLUDED } from '../../screen/policy.js';
import type { ScreenState } from '../../screen/ScreenWatch.js';
import { useVictor } from '../VictorProvider.js';

/**
 * Whether Victor may look at the screen.
 *
 * This panel is deliberately blunt. Everything it can do wrong is listed on
 * it, in the same size type as everything it can do: what it cannot see, what
 * it will not cover, what the list that cannot be emptied contains. A
 * capability this invasive earns its place by being legible, not by being
 * quiet, and somebody reading this screen should come away able to say what
 * they have agreed to.
 *
 * The switch is off and stays off until somebody moves it. Nothing here is
 * turned on by an update, by a default, or by Victor deciding it would be
 * useful.
 */
export function ScreenPanel() {
  const { screen } = useVictor();
  const [state, setState] = useState<ScreenState | null>(null);
  const [excluded, setExcluded] = useState<string[]>([]);
  const [adding, setAdding] = useState('');
  const [busy, setBusy] = useState(false);

  const memory = screen.memory;

  const reread = useCallback(async () => {
    setState(await screen.state());
    setExcluded(await memory.excluded());
  }, [screen, memory]);

  useEffect(() => {
    void reread();
    return screen.subscribe((next) => setState(next));
  }, [screen, reread]);

  const run = useCallback(
    (change: () => Promise<void> | void) => {
      setBusy(true);
      void (async () => {
        try {
          await change();
        } finally {
          await reread();
          setBusy(false);
        }
      })();
    },
    [reread],
  );

  if (state === null) return null;

  return (
    <section className="victor-panel">
      <h3 className="victor-panel__title">Seeing your screen</h3>

      {!state.available && (
        <p className="victor-settings__note">
          This build cannot read the screen. That needs the desktop shell.
        </p>
      )}

      <div className="victor-setting">
        <div className="victor-setting__text">
          <label className="victor-setting__label" htmlFor="victor-screen-enabled">
            Let Victor look at my screen
          </label>
          <p className="victor-setting__desc">
            A still picture every few seconds while you are using the machine, held in memory
            only and replaced by the next one. A marker appears in the header the whole time
            he is looking, and clicking it &mdash; or pressing Shift and Escape anywhere &mdash;
            stops him at once.
          </p>
        </div>
        <div className="victor-setting__control">
          <label className="victor-switch">
            <input
              id="victor-screen-enabled"
              type="checkbox"
              checked={state.enabled}
              disabled={busy || !state.available}
              onChange={(event) => {
                const next = event.target.checked;
                run(() => screen.setEnabled(next));
              }}
            />
            <span className="victor-switch__track" />
          </label>
        </div>
      </div>

      <div className="victor-setting">
        <div className="victor-setting__text">
          <label className="victor-setting__label" htmlFor="victor-screen-pause">
            Paused
          </label>
          <p className="victor-setting__desc">
            Stops him looking and throws away the picture he is holding, without turning the
            whole thing off.
          </p>
        </div>
        <div className="victor-setting__control">
          <label className="victor-switch">
            <input
              id="victor-screen-pause"
              type="checkbox"
              checked={state.paused}
              disabled={busy}
              onChange={(event) => {
                const next = event.target.checked;
                run(() => (next ? screen.pause() : screen.resume()));
              }}
            />
            <span className="victor-switch__track" />
          </label>
        </div>
      </div>

      <p className="victor-settings__note">
        Right now: {state.reason}.
      </p>

      <div className="victor-keys__slots-head">Never looked at</div>
      <p className="victor-settings__note">
        Victor stops entirely while the caret is in a password box, and paints over every
        password box he can find before a picture is made. These applications he does not look
        at at all, because the whole window is the secret:{' '}
        {ALWAYS_EXCLUDED.join(', ')}. That list cannot be removed.
      </p>

      <div className="victor-keys__controls">
        <input
          className="hx-input victor-keys__input"
          type="text"
          placeholder="another.exe"
          autoComplete="off"
          value={adding}
          disabled={busy}
          onChange={(event) => setAdding(event.target.value)}
        />
        <button
          type="button"
          className="victor-btn"
          disabled={busy || adding.trim() === ''}
          onClick={() =>
            run(async () => {
              await memory.setExcluded([...excluded, adding]);
              setAdding('');
            })
          }
        >
          Add
        </button>
      </div>

      {excluded.length > 0 && (
        <div className="victor-keys__slots">
          {excluded.map((app) => (
            <div className="victor-keys__slot-row" key={app}>
              <span className="victor-keys__var">{app}</span>
              <button
                type="button"
                className="victor-btn"
                disabled={busy}
                onClick={() =>
                  run(() => memory.setExcluded(excluded.filter((entry) => entry !== app)))
                }
              >
                Remove
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="victor-keys__slots-head">What this does not catch</div>
      <p className="victor-settings__note">
        A password typed into something that draws its own text without telling Windows &mdash; a
        game, a drawing canvas, a remote desktop window, a virtual machine &mdash; cannot be found
        and will not be covered. A bank is a web page and no list of applications will ever cover
        one. Add anything you care about to the list above; that is the part that always works.
      </p>

      <p className="victor-settings__note">
        Nothing is written to disk. The newest picture is held in memory, replaced each time, and
        thrown away the moment Victor is refused, paused, switched off or closed.
      </p>
    </section>
  );
}
