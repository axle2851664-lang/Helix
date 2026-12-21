import { describe, expect, it } from 'vitest';

import type { TauriInvoke } from './TauriPlatform.js';

import {
  dockAvailable,
  dockState,
  hideDock,
  isDockWindow,
  openMainWindow,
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
  const invoke: TauriInvoke = async <T,>(command: string): Promise<T> => {
    calls.push(command);
    if (fail) throw new Error('the shell said no');
    return answer as T;
  };
  return { invoke, calls };
}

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
