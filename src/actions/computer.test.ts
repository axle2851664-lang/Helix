import { describe, expect, it, vi } from 'vitest';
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
      expect(action.permission, action.id).toBe('SYSTEM_ACTIONS');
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
    const ids = actions(vi.fn()).map((action) => action.id);
    expect(ids).toEqual(['computer.lock', 'computer.launch', 'computer.reveal']);

    for (const action of actions(vi.fn())) {
      const names = Object.keys(action.parameters);
      expect(names, action.id).not.toContain('command');
      expect(names, action.id).not.toContain('script');
      expect(names, action.id).not.toContain('args');
    }
  });
});
