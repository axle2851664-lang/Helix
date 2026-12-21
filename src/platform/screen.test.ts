import { describe, expect, it } from 'vitest';

import { ShellScreen } from './screen.js';
import type { TauriInvoke } from './TauriPlatform.js';

function fakeShell(answers: Record<string, unknown>, fail: string[] = []): TauriInvoke {
  const invoke = async <T>(command: string): Promise<T> => {
    if (fail.includes(command)) throw new Error(`${command} failed`);
    return answers[command] as T;
  };
  return invoke;
}

const GOOD_FRAME = {
  png: 'aGk=',
  width: 1920,
  height: 1080,
  found: 1,
  painted: 1,
  at: 1234,
};

describe('ShellScreen', () => {
  it('cannot see the screen without a shell', async () => {
    const screen = new ShellScreen(null);
    expect(screen.available).toBe(false);
    expect(await screen.grab()).toBeNull();
    expect((await screen.look()).password).toBe('unavailable');
  });

  it('reports unavailable, never clear, when the probe throws', async () => {
    const screen = new ShellScreen(fakeShell({}, ['screen_look']));
    expect((await screen.look()).password).toBe('unavailable');
  });

  it('reports unavailable for an answer it does not recognise', async () => {
    for (const password of ['CLEAR', 'yes', '', null, undefined, 3]) {
      const screen = new ShellScreen(
        fakeShell({ screen_look: { foreground: { app: 'a.exe', title: '' }, password } }),
      );
      expect((await screen.look()).password).toBe('unavailable');
    }
  });

  it('passes the two answers it does recognise straight through', async () => {
    const clear = new ShellScreen(
      fakeShell({ screen_look: { foreground: { app: 'a.exe', title: 't' }, password: 'clear' } }),
    );
    expect(await clear.look()).toEqual({
      foreground: { app: 'a.exe', title: 't' },
      password: 'clear',
    });
    const typing = new ShellScreen(
      fakeShell({
        screen_look: { foreground: { app: 'a.exe', title: '' }, password: 'in-a-password-field' },
      }),
    );
    expect((await typing.look()).password).toBe('in-a-password-field');
  });

  it('takes a frame the shell vouched for', async () => {
    const screen = new ShellScreen(fakeShell({ screen_grab: GOOD_FRAME }));
    expect(await screen.grab()).toEqual(GOOD_FRAME);
  });

  it('returns nothing when the capture throws', async () => {
    const screen = new ShellScreen(fakeShell({}, ['screen_grab']));
    expect(await screen.grab()).toBeNull();
  });

  it('returns nothing when the shell declined to look', async () => {
    const screen = new ShellScreen(fakeShell({ screen_grab: null }));
    expect(await screen.grab()).toBeNull();
  });

  it('passes a refused frame through so the reason can be shown', async () => {
    const refused = { ...GOOD_FRAME, png: '', found: 3, painted: 2 };
    const screen = new ShellScreen(fakeShell({ screen_grab: refused }));
    expect(await screen.grab()).toEqual(refused);
  });

  it('drops a frame with no picture and nothing to explain it', async () => {
    const screen = new ShellScreen(
      fakeShell({ screen_grab: { ...GOOD_FRAME, png: '', found: 0, painted: 0 } }),
    );
    expect(await screen.grab()).toBeNull();
  });

  it('drops a frame whose counts are missing or the wrong type', async () => {
    for (const broken of [
      { ...GOOD_FRAME, found: undefined },
      { ...GOOD_FRAME, painted: 'two' },
      { ...GOOD_FRAME, png: 42 },
      { ...GOOD_FRAME, at: null },
      'nonsense',
      42,
    ]) {
      const screen = new ShellScreen(fakeShell({ screen_grab: broken }));
      expect(await screen.grab()).toBeNull();
    }
  });
});
