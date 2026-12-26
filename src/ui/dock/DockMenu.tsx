import { useEffect, useState } from 'react';

import {
  autostartStatus,
  hideDock,
  openMainWindow,
  quitVictor,
  setAutostart,
  type AutostartStatus,
} from '../../platform/dock.js';
import { openSide } from '../../platform/side.js';

/**
 * The dock's own menu, on a right-click.
 *
 * Everything here is a command the shell actually has. There is no item for
 * anything Victor cannot do from this window, because a menu entry that
 * does nothing is worse than a shorter menu - and this one is read in a
 * hurry, over whatever else is on screen.
 *
 * Starting at login is read from the registry every time the menu opens
 * rather than remembered, for the same reason the settings panel reads it:
 * Windows decides whether Victor started, and if somebody cleared the key
 * by hand the tick should be gone.
 */

export interface DockMenuProps {
  /** Closes the menu and gives the window its small size back. */
  onClose: () => void;
  /** Something chosen here did not work, and this is what to say about it. */
  onTrouble: (message: string) => void;
}

export function DockMenu({ onClose, onTrouble }: DockMenuProps) {
  const [login, setLogin] = useState<AutostartStatus | null>(null);

  useEffect(() => {
    let live = true;
    void autostartStatus().then((status) => {
      if (live) setLogin(status);
    });
    return () => {
      live = false;
    };
  }, []);

  const toggleLogin = async () => {
    const next = await setAutostart(!(login?.enabled ?? false));
    // The status the shell read back after the change, not the one asked
    // for: a registry write that was refused has to leave the tick off.
    if (next) setLogin(next);
  };

  return (
    <div className="hx-dockmenu" role="menu" aria-label="Victor">
      <button
        type="button"
        role="menuitem"
        className="hx-dockmenu__item"
        onClick={() => {
          onClose();
          void openMainWindow();
        }}
      >
        <span className="hx-dockmenu__tick" aria-hidden="true" />
        <span className="hx-dockmenu__label">Open Victor</span>
      </button>

      <button
        type="button"
        role="menuitem"
        className="hx-dockmenu__item"
        onClick={() => {
          onClose();
          void openSide().then((problem) => {
            if (problem !== null) onTrouble(problem);
          });
        }}
      >
        <span className="hx-dockmenu__tick" aria-hidden="true" />
        <span className="hx-dockmenu__label">Side chat</span>
      </button>

      <button
        type="button"
        role="menuitemcheckbox"
        aria-checked={login?.enabled ?? false}
        className="hx-dockmenu__item"
        disabled={login !== null && !login.supported}
        onClick={() => void toggleLogin()}
      >
        <span className="hx-dockmenu__tick" aria-hidden="true">
          {login?.enabled === true ? '\u2713' : ''}
        </span>
        <span className="hx-dockmenu__label">Start with Windows</span>
      </button>

      <div className="hx-dockmenu__rule" role="separator" />

      {/*
        The item that was asked for. It hides the dock window; it does not
        stop Victor, and it says so, because a person who thinks they have
        just quit him and has not is worse off than one who knows.
      */}
      <button
        type="button"
        role="menuitem"
        className="hx-dockmenu__item"
        onClick={() => {
          onClose();
          void hideDock();
        }}
      >
        <span className="hx-dockmenu__tick" aria-hidden="true" />
        <span className="hx-dockmenu__label">Remove from the sidebar</span>
        <span className="hx-dockmenu__note">Still running. The tray icon brings him back.</span>
      </button>

      <button
        type="button"
        role="menuitem"
        className="hx-dockmenu__item hx-dockmenu__item--danger"
        onClick={() => {
          onClose();
          void quitVictor();
        }}
      >
        <span className="hx-dockmenu__tick" aria-hidden="true" />
        <span className="hx-dockmenu__label">Quit Victor</span>
      </button>
    </div>
  );
}
