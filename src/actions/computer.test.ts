import { afterEach, describe, expect, it, vi } from 'vitest';
import { computerActions } from './computer.js';
import type { ActionDefinition } from './action.js';

/**
 * Acting on this computer.
 *
 * What is asserted here is almost entirely refusal. The permission already
 * confirms every one of these with the user, and that is necessary without
 * being sufficient: a confirmation reading "run: notepad.exe & del /s C:\\" is
 * one nobody can evaluate. So the dangerous values must never become free
 * text in the first place.
 */

function actions(invoke: unknown, roots: readonly string[] = ['C:/Users/selam/Notes']) {
  return computerActions({
    invoke: invoke as never,
    roots: () => roots,
  });
}

const byId = (list: ActionDefinition[], id: string) => {
  const found = list.find((action) => action.id === id);
  if (!found) throw new Error(`no action ${id}`);
  return found;
};

describe('how these are gated', () => {
  it('puts every one behind the high-risk computer permission', () => {
    for (const action of actions(vi.fn())) {
      // The clipboard may hold a password that was just copied.
      const asks = /[cC]lipboard/.test(action.id);
      expect(action.permission, action.id).toBe(asks ? 'SYSTEM_ACTIONS' : 'DESKTOP_CONTROL');
    }
  });

  /** In a browser they are absent rather than present and failing. */
  it('says so plainly when there is no computer to act on', async () => {
    const list = actions(null);
    await expect(byId(list, 'computer.lock').run({})).rejects.toThrow(/desktop app/i);
  });
});

describe('opening an application', () => {
  /**
   * The guard that keeps this from being a shell. A program name is exactly
   * the kind of value that arrives from a document a model just read.
   */
  it.each([
    'cmd.exe',
    'powershell -enc ...',
    'notepad & calc',
    '../../../windows/system32/cmd.exe',
    'C:/Windows/System32/cmd.exe',
    'notepad.exe',
    '',
    '   ',
  ])('refuses %j rather than passing it to the shell', async (program) => {
    const invoke = vi.fn();
    await expect(byId(actions(invoke), 'computer.launch').run({ program })).rejects.toThrow();
    expect(invoke).not.toHaveBeenCalled();
  });

  it('passes a plain key through for the shell to check against its own table', async () => {
    const invoke = vi.fn(async () => 'notepad.exe');
    const result = await byId(actions(invoke), 'computer.launch').run({ program: 'Notepad' });

    expect(invoke).toHaveBeenCalledWith('computer_launch', { program: 'notepad' });
    expect(result.message).toMatch(/opened notepad/i);
  });
});

describe('showing a folder', () => {
  it('refuses when Victor has no folders it may open', async () => {
    const invoke = vi.fn();
    await expect(
      byId(actions(invoke, []), 'computer.reveal').run({ path: 'C:/anything' }),
    ).rejects.toThrow(/no folders/i);
    expect(invoke).not.toHaveBeenCalled();
  });

  /**
   * The path check itself is in Rust, on the canonical path, because `..`
   * climbs out only once resolved. What this asserts is that the roots travel
   * with the request - a check the shell cannot make without them.
   */
  it('sends the allowed roots with the path, so the shell can check it', async () => {
    const invoke = vi.fn(async () => undefined);
    await byId(actions(invoke), 'computer.reveal').run({ path: 'C:/Users/selam/Notes/a.txt' });

    expect(invoke).toHaveBeenCalledWith('computer_reveal', {
      path: 'C:/Users/selam/Notes/a.txt',
      roots: ['C:/Users/selam/Notes'],
    });
  });
});

describe('what is deliberately absent', () => {
  /**
   * The thing this module exists not to have. If an action ever appears that
   * runs a string, this test is the one that should stop it.
   */
  it('offers no way to run an arbitrary command', () => {
    /**
     * The list is pinned deliberately. Adding an action here should mean
     * editing this line and thinking about whether the new one runs a string,
     * which is what this test is for.
     */
    const ids = actions(vi.fn()).map((action) => action.id);
    expect(ids).toEqual([
      'computer.lock',
      'computer.launch',
      'computer.reveal',
      'computer.focusWindow',
      // The three window-control doors. None of them takes a program, a path
      // or a string that reaches an operating-system call: a window handle is
      // a number the shell validates with IsWindow before it is used, the
      // geometry is numbers the shell clamps, and the state is one of three
      // named values parsed in Rust rather than an index into anything.
      'computer.listWindows',
      'computer.placeWindow',
      'computer.setWindowState',
      'computer.copyToClipboard',
      'computer.readClipboard',
    ]);

    for (const action of actions(vi.fn())) {
      const names = Object.keys(action.parameters);
      expect(names, action.id).not.toContain('command');
      expect(names, action.id).not.toContain('script');
      expect(names, action.id).not.toContain('args');
    }
  });
});

/**
 * Bringing a window forward.
 *
 * The match is loose - a title substring is all Windows offers - so what is
 * asserted is that the loose match cannot be made arbitrarily loose, and that
 * the title reported back is the one Windows actually raised.
 */
describe('bringing a window to the front', () => {
  it.each([['a'], [''], ['  ']])('refuses %j rather than taking the first window', async (title) => {
    const invoke = vi.fn();
    await expect(
      byId(actions(invoke), 'computer.focusWindow').run({ title }),
    ).rejects.toThrow(/at least two characters/i);
    expect(invoke).not.toHaveBeenCalled();
  });

  it('reports the window it actually raised, not the one asked for', async () => {
    // Matching is by substring, so these differ in practice.
    const invoke = vi.fn(async () => 'Notes - Notepad');
    const result = await byId(actions(invoke), 'computer.focusWindow').run({ title: 'notepad' });

    expect(invoke).toHaveBeenCalledWith('computer_focus_window', { title: 'notepad' });
    expect(result.message).toContain('Notes - Notepad');
  });
});

/**
 * The clipboard.
 *
 * It holds whatever was last copied, which is routinely a password or a key -
 * so the thing to assert is that the text does not travel in a message, which
 * is the field the action runner logs.
 */
describe('the clipboard', () => {
  /**
   * `navigator` is a getter-only global in node, so plain assignment throws.
   * `stubGlobal` is the supported way and undoes itself.
   */
  const withClipboard = (board: Partial<Clipboard>) => {
    vi.stubGlobal('navigator', { clipboard: board });
  };

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('copies, and reports the length rather than the text', async () => {
    const writeText = vi.fn(async () => undefined);
    withClipboard({ writeText } as Partial<Clipboard>);

    const result = await byId(actions(vi.fn()), 'computer.copyToClipboard').run({
      text: 'hunter2-is-a-password',
    });

    expect(writeText).toHaveBeenCalledWith('hunter2-is-a-password');
    // The message is the logged field. The secret must not be in it.
    expect(result.message).not.toContain('hunter2');
    expect(result.message).toMatch(/21 characters/);
  });

  it('reads, and keeps the text out of the message', async () => {
    withClipboard({ readText: async () => 'sk-a-secret-key' } as Partial<Clipboard>);

    const result = await byId(actions(vi.fn()), 'computer.readClipboard').run({});

    expect(result.message).not.toContain('sk-a-secret');
    expect((result.data as { text: string }).text).toBe('sk-a-secret-key');
  });

  it('says the clipboard is empty rather than reporting nothing', async () => {
    withClipboard({ readText: async () => '' } as Partial<Clipboard>);
    const result = await byId(actions(vi.fn()), 'computer.readClipboard').run({});
    expect(result.message).toMatch(/empty/i);
  });

  it('reports a refusal as a refusal, not as a failure', async () => {
    withClipboard({
      readText: async () => {
        throw new Error('NotAllowedError');
      },
    } as Partial<Clipboard>);

    await expect(byId(actions(vi.fn()), 'computer.readClipboard').run({})).rejects.toThrow(
      /refused to be read/i,
    );
  });

  /** Warning the user is the point of the confirmation text. */
  it('says what a clipboard may hold, in the confirmation', () => {
    const describe_ = byId(actions(vi.fn()), 'computer.readClipboard').describe({});
    expect(describe_).toMatch(/password or a key/i);
  });

  /** The previous contents are gone and nothing here can put them back. */
  it('does not claim copying is reversible', () => {
    expect(byId(actions(vi.fn()), 'computer.copyToClipboard').reversible).toBe(false);
  });
});

/**
 * Window control, at the boundary this file guards.
 *
 * The Win32 side cannot be run here - there is no Windows - so what is
 * tested is the half that decides what crosses the bridge: that a handle
 * goes over as a number rather than a title, that the geometry is passed
 * through untouched for the shell to clamp, and that the state is one of
 * three named values.
 */
describe('window control', () => {
  it('moves a window by handle, not by title', async () => {
    const invoke = vi.fn().mockResolvedValue(undefined);
    const action = byId(actions(invoke), 'computer.placeWindow');

    await action.run({ id: 12345, x: 40, y: 60, width: 800, height: 600 });

    expect(invoke).toHaveBeenCalledWith('computer_place_window', {
      id: 12345,
      x: 40,
      y: 60,
      width: 800,
      height: 600,
    });
  });

  /**
   * The message does not claim a position.
   *
   * The shell clamps, so "moved to 40, 60" could be false by the time it is
   * read. Saying only that it moved is the honest version; the caller reads
   * the real position from the next listing.
   */
  it('does not report a position it cannot know', async () => {
    const invoke = vi.fn().mockResolvedValue(undefined);
    const action = byId(actions(invoke), 'computer.placeWindow');
    const outcome = await action.run({ id: 1, x: 99_999, y: 99_999, width: 10, height: 10 });
    expect(outcome.message).not.toMatch(/99,?999/);
  });

  it('accepts only the three named window states', () => {
    const action = byId(actions(vi.fn()), 'computer.setWindowState');
    expect(action.parameters.state?.options).toEqual(['restored', 'minimised', 'maximised']);
  });

  it('reports the windows the shell found', async () => {
    const windows = [
      { id: 7, title: 'Notepad', x: 0, y: 0, width: 400, height: 300, state: 'restored' },
    ];
    const invoke = vi.fn().mockResolvedValue(windows);
    const action = byId(actions(invoke), 'computer.listWindows');
    const outcome = await action.run({});
    expect(outcome.data).toEqual({ windows });
    expect(outcome.message).toBe('1 window open.');
  });
});
