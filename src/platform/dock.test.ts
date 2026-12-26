import { describe, expect, it } from 'vitest';

import type { TauriInvoke } from './TauriPlatform.js';

import {
  autostartStatus,
  dockAvailable,
  dockMenu,
  rememberDock,
  reportCall,
  summonVoice,
  dockState,
  hideDock,
  isDockWindow,
  openMainWindow,
  setAutostart,
  showDock,
} from './dock.js';

describe('which window this is', () => {
  it('is the dock only at the dock hash', () => {
    expect(isDockWindow({ hash: '#dock' })).toBe(true);
    expect(isDockWindow({ hash: '' })).toBe(false);
    expect(isDockWindow({ hash: '#settings' })).toBe(false);
    // Not a prefix match: a route that merely starts the same way is not
    // the dock, and rendering the application as a 132px floating sphere
    // would be a hard failure to diagnose.
    expect(isDockWindow({ hash: '#docking' })).toBe(false);
  });
});

describe('in a browser, where none of this exists', () => {
  /**
   * A page cannot stay running once it is closed, cannot create a window
   * on top of other applications and cannot put an icon in the tray. The
   * interface has to be able to find that out, because a control that
   * silently does nothing is worse than one that is absent.
   */
  it('reports that the dock is unavailable rather than pretending', () => {
    expect(dockAvailable(null)).toBe(false);
  });

  it('answers with a state that is true rather than throwing', async () => {
    expect(await dockState(null)).toEqual({ showing: false, mainVisible: true });
  });

  it('does nothing, quietly, when asked to show or hide', async () => {
    await expect(showDock(null)).resolves.toBeUndefined();
    await expect(hideDock(null)).resolves.toBeUndefined();
    await expect(openMainWindow(null)).resolves.toBeUndefined();
  });
});

/**
 * A stand-in for the shell's `invoke`, written out rather than mocked.
 *
 * `TauriInvoke` is generic in its return type, and a `vi.fn` cannot be one:
 * every attempt to pass a mock here is an `as unknown as` that stops the
 * compiler checking the thing the test is about.
 */
function fakeShell(answer: unknown, fail = false) {
  const calls: string[] = [];
  const args: (Record<string, unknown> | undefined)[] = [];
  const invoke: TauriInvoke = async <T,>(
    command: string,
    commandArgs?: Record<string, unknown>,
  ): Promise<T> => {
    calls.push(command);
    args.push(commandArgs);
    if (fail) throw new Error('the shell said no');
    return answer as T;
  };
  return { invoke, calls, args };
}

describe('pressing the sphere', () => {
  /**
   * The press that used to open the window. It wakes the microphone in the
   * main window instead, and the window stays where it was.
   */
  it('asks the shell to summon, and says nothing went wrong', async () => {
    const shell = fakeShell(null);
    expect(await summonVoice(shell.invoke)).toBeNull();
    expect(shell.calls).toEqual(['dock_summon']);
  });

  /**
   * Alone in this file in not swallowing a failure. Every other call here
   * is about a window that may not exist, where "it did not happen" is a
   * fair answer; this one is the person talking to Victor, and a press that
   * quietly does nothing is a sphere that looks broken with no way to find
   * out why.
   */
  it('reports why, rather than looking like it worked', async () => {
    const shell = fakeShell(null, true);
    expect(await summonVoice(shell.invoke)).toBe('the shell said no');
  });

  it('says so in a browser instead of pretending to listen', async () => {
    expect(await summonVoice(null)).toBe('Victor is not running in the desktop app.');
  });

  it('passes the microphone state through to the dock', async () => {
    const shell = fakeShell(null);
    await reportCall({ listening: true, speaking: false, live: true, asking: false }, shell.invoke);

    expect(shell.calls).toEqual(['dock_voice']);
    expect(shell.args).toEqual([{ listening: true, speaking: false, live: true, asking: false }]);
  });
});

describe('making room for the dock menu', () => {
  /**
   * The command carries which way it is going. A resize that assumed the
   * menu was opening would leave the window wide after the menu closed,
   * which is an invisible strip down the side of the screen that eats
   * clicks meant for whatever is behind it.
   */
  it('tells the shell whether the menu is opening or closing', async () => {
    const shell = fakeShell(null);
    await dockMenu(true, shell.invoke);
    await dockMenu(false, shell.invoke);

    expect(shell.calls).toEqual(['dock_menu', 'dock_menu']);
    expect(shell.args).toEqual([{ open: true }, { open: false }]);
  });

  /**
   * It reports a side even with no shell, because the layout needs one to
   * render at all. Leftward is the right guess: it is where the menu goes
   * everywhere except hard against the left edge of a screen, which is not
   * a thing a browser has.
   */
  it('says leftward in a browser, rather than nothing', async () => {
    await expect(dockMenu(true, null)).resolves.toBe('left');
  });

  it('passes on the side the shell chose', async () => {
    const shell = fakeShell('right');
    await expect(dockMenu(true, shell.invoke)).resolves.toBe('right');
  });

  /**
   * Anything the shell says that is not a side is treated as the ordinary
   * one, so a layout is never asked to place itself on "undefined".
   */
  it('treats an unrecognised answer as leftward', async () => {
    const shell = fakeShell('sideways');
    await expect(dockMenu(true, shell.invoke)).resolves.toBe('left');
  });
});

describe('remembering where the sphere was put', () => {
  it('asks the shell to write it down', async () => {
    const shell = fakeShell(null);
    await rememberDock(shell.invoke);

    expect(shell.calls).toEqual(['dock_remember']);
  });

  it('does nothing, quietly, in a browser', async () => {
    await expect(rememberDock(null)).resolves.toBeUndefined();
  });
});

describe('with the shell there', () => {
  it('calls the shell command by name', async () => {
    const shell = fakeShell(null);
    await showDock(shell.invoke);
    await hideDock(shell.invoke);
    await openMainWindow(shell.invoke);

    expect(shell.calls).toEqual(['dock_show', 'dock_hide', 'dock_open_main']);
  });

  it('passes the shell its answer through', async () => {
    const shell = fakeShell({ showing: true, mainVisible: false });
    expect(await dockState(shell.invoke)).toEqual({ showing: true, mainVisible: false });
  });

  /**
   * A shell command that failed is a dock that is not there. Saying
   * "not showing" is true and is something the interface can act on;
   * throwing out of a status read would take the window down with it.
   */
  it('treats a failed command as the dock not being there', async () => {
    const shell = fakeShell(null, true);

    expect(await dockState(shell.invoke)).toEqual({ showing: false, mainVisible: true });
    await expect(showDock(shell.invoke)).resolves.toBeUndefined();
  });
});

describe('starting at login', () => {
  /**
   * A browser cannot register anything to start with the machine, and the
   * panel reads `supported` to decide whether to offer a switch at all. A
   * dead switch is worse than an absent one.
   */
  it('is unsupported where there is no shell', async () => {
    expect(await autostartStatus(null)).toEqual({
      enabled: false,
      supported: false,
      command: null,
    });
  });

  it('reports no shell as null rather than as a failed change', async () => {
    expect(await setAutostart(true, null)).toBeNull();
  });

  it('calls enable and disable by name', async () => {
    const on = fakeShell({ enabled: true, supported: true, command: '"V.exe" --dock' });
    await setAutostart(true, on.invoke);
    expect(on.calls).toEqual(['autostart_enable']);

    const off = fakeShell({ enabled: false, supported: true, command: '"V.exe" --dock' });
    await setAutostart(false, off.invoke);
    expect(off.calls).toEqual(['autostart_disable']);
  });

  /**
   * The status that comes back is the one the shell read *after* writing,
   * not the one that was asked for. A write the registry refused has to
   * leave the switch off, or the interface is promising something that
   * will not happen tomorrow morning.
   */
  it('returns what the registry ended up holding, not what was asked for', async () => {
    const shell = fakeShell({ enabled: false, supported: true, command: '"V.exe" --dock' });
    expect(await setAutostart(true, shell.invoke)).toEqual({
      enabled: false,
      supported: true,
      command: '"V.exe" --dock',
    });
  });

  it('treats a status read that failed as not registered', async () => {
    const shell = fakeShell(null, true);
    expect(await autostartStatus(shell.invoke)).toEqual({
      enabled: false,
      supported: false,
      command: null,
    });
  });
});
