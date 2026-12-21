import { useCallback, useEffect, useState } from 'react';

import type { DisplayLevel } from '../../display/brightness.js';
import type { KeeperState } from '../../display/BrightnessKeeper.js';
import { useVictor } from '../VictorProvider.js';

/**
 * The brightness Victor uses for films and for games.
 *
 * THERE ARE NO DEFAULT NUMBERS HERE, and that is the design rather than an
 * omission. Until somebody gives a brightness, both rows read "leave it
 * alone", the detection still runs, and no display is touched. A preset
 * invented on the person's behalf is a screen that changes for reasons they
 * did not ask for.
 *
 * IT SAYS WHAT IT CAN SEE. "Check my displays" asks the shell what it can
 * actually read, and prints the answer. This matters more than it looks: a
 * laptop's own panel usually ignores the protocol this uses, so on plenty of
 * machines the honest answer is "nothing here can be controlled" - and finding
 * that out from a button is better than finding it out from a brightness that
 * never changes.
 *
 * IT SAYS WHEN IT IS HOLDING SOMETHING. While a preset is applied, Victor owes
 * the person their original brightness back. The panel shows that plainly, so
 * a screen that looks wrong has a visible explanation and an off switch next
 * to it.
 */
export function BrightnessPanel() {
  const { brightness } = useVictor();
  const [state, setState] = useState<KeeperState | null>(null);
  const [found, setFound] = useState<DisplayLevel[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const reread = useCallback(async () => {
    setState(await brightness.state());
  }, [brightness]);

  useEffect(() => {
    let alive = true;
    void brightness.state().then((read) => {
      if (alive) setState(read);
    });
    return () => {
      alive = false;
    };
  }, [brightness]);

  const run = useCallback(
    async (change: () => Promise<void>) => {
      setBusy(true);
      setFailure(null);
      try {
        await change();
      } catch (error: unknown) {
        setFailure(error instanceof Error ? error.message : 'That did not work.');
      } finally {
        // Re-read rather than assume: the brightness is the display's to
        // report, not this panel's to remember.
        await reread();
        setBusy(false);
      }
    },
    [reread],
  );

  const check = useCallback(() => {
    void run(async () => {
      setFound(await brightness.displays());
    });
  }, [brightness, run]);

  if (state === null) return null;

  const level = (which: 'media' | 'game'): number | null => state.preset[which];

  const setLevel = (which: 'media' | 'game', next: number | null) => {
    void run(async () => {
      await brightness.setPreset({ ...state.preset, [which]: next });
    });
  };

  return (
    <section className="victor-panel">
      <h3 className="victor-panel__title">Screen brightness</h3>

      {!state.available && (
        <p className="victor-settings__note">
          This build cannot read or change a monitor&rsquo;s brightness. That needs the desktop
          shell; in a browser there is no way to reach a display.
        </p>
      )}

      <div className="victor-setting">
        <div className="victor-setting__text">
          <label className="victor-setting__label" htmlFor="victor-brightness-enabled">
            Match the brightness to what I&rsquo;m doing
          </label>
          <p className="victor-setting__desc">
            Dims for anything playing and for a game in front, then puts it back when you leave.
            Switching this off puts it back straight away.
          </p>
        </div>
        <div className="victor-setting__control">
          <label className="victor-switch">
            <input
              id="victor-brightness-enabled"
              type="checkbox"
              checked={state.enabled}
              disabled={busy || !state.available}
              onChange={(event) => {
                const next = event.target.checked;
                void run(() => brightness.setEnabled(next));
              }}
            />
            <span className="victor-switch__track" />
          </label>
        </div>
      </div>

      {(['media', 'game'] as const).map((which) => {
        const current = level(which);
        const label = which === 'media' ? 'When something is playing' : 'When a game is in front';
        return (
          <div className="victor-setting" key={which}>
            <div className="victor-setting__text">
              <label className="victor-setting__label" htmlFor={`victor-brightness-${which}`}>
                {label}
              </label>
              <p className="victor-setting__desc">
                {current === null
                  ? 'Leave it alone. Nothing is changed until you give a brightness.'
                  : `${current}% while this is going on.`}
              </p>
            </div>
            <div className="victor-setting__control">
              <div className="victor-number">
                <input
                  id={`victor-brightness-${which}`}
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={current ?? 50}
                  disabled={busy || current === null}
                  onChange={(event) => setLevel(which, Number(event.target.value))}
                />
                <span className="victor-number__value">{current === null ? '--' : `${current}%`}</span>
              </div>
              <label className="victor-switch">
                <input
                  type="checkbox"
                  checked={current !== null}
                  disabled={busy}
                  aria-label={`Use a brightness for ${which}`}
                  onChange={(event) => setLevel(which, event.target.checked ? 50 : null)}
                />
                <span className="victor-switch__track" />
              </label>
            </div>
          </div>
        );
      })}

      <p className="victor-settings__note">
        Easiest way to set these: put the screen where you want it with your own brightness keys,
        then press the matching button below. Nobody knows what brightness they want as a number
        &mdash; they know it when they see it.
      </p>

      <div className="victor-keys__controls">
        <button
          type="button"
          className="victor-btn"
          disabled={busy || !state.available}
          onClick={() => void run(async () => void (await brightness.captureCurrent('media')))}
        >
          Use this for playing
        </button>
        <button
          type="button"
          className="victor-btn"
          disabled={busy || !state.available}
          onClick={() => void run(async () => void (await brightness.captureCurrent('game')))}
        >
          Use this for games
        </button>
      </div>

      <div className="victor-keys__controls">
        <button type="button" className="victor-btn" disabled={busy} onClick={check}>
          Check my displays
        </button>
      </div>

      {found !== null && (
        <p className="victor-settings__note">
          {found.length === 0
            ? 'No display answered. Most laptop panels ignore the protocol this uses, so on this machine Victor would change nothing.'
            : `Can control: ${found.map((entry) => `${entry.display} (${entry.level}%)`).join(', ')}`}
        </p>
      )}

      <p className="victor-settings__note">
        Right now Victor sees{' '}
        {state.activity === 'none' ? 'nothing playing' : `a ${state.activity}`}.
        {state.holding
          ? ' He is holding your original brightness and will put it back.'
          : ' Nothing of yours is being held.'}
      </p>

      {failure !== null && <p className="victor-notice">{failure}</p>}
    </section>
  );
}
