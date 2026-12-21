import { describe, expect, it } from 'vitest';

import type { TauriInvoke } from './TauriPlatform.js';
import { ShellDisplays } from './display.js';

/** A hand-written fake: a vi.fn cannot satisfy the generic signature. */
function fakeShell(answers: Record<string, unknown>, fail: string[] = []): TauriInvoke {
  const invoke = async <T>(command: string, args?: Record<string, unknown>): Promise<T> => {
    calls.push([command, args ?? {}]);
    if (fail.includes(command)) throw new Error(`${command} failed`);
    return answers[command] as T;
  };
  return invoke;
}

let calls: Array<[string, Record<string, unknown>]> = [];

describe('ShellDisplays', () => {
  it('reports no display control without a shell', async () => {
    const displays = new ShellDisplays(null);
    expect(displays.available).toBe(false);
    expect(await displays.levels()).toEqual([]);
    expect(await displays.sample()).toBe('none');
  });

  it('refuses to write without a shell rather than pretending', async () => {
    const displays = new ShellDisplays(null);
    await expect(displays.write([{ display: 'panel', level: 30 }])).rejects.toThrow(
      'no display control',
    );
  });

  it('reads the displays the shell reports', async () => {
    calls = [];
    const displays = new ShellDisplays(
      fakeShell({ display_levels: [{ display: 'panel', level: 80 }] }),
    );
    expect(await displays.levels()).toEqual([{ display: 'panel', level: 80 }]);
  });

  it('returns nothing, not zeroes, when the read fails', async () => {
    const displays = new ShellDisplays(fakeShell({}, ['display_levels']));
    expect(await displays.levels()).toEqual([]);
  });

  it('drops a malformed entry rather than treating it as a brightness', async () => {
    const displays = new ShellDisplays(
      fakeShell({
        display_levels: [
          { display: 'panel', level: 80 },
          { display: '', level: 50 },
          { display: 'bad', level: 101 },
          { display: 'frac', level: 12.5 },
          { display: 'missing' },
          'nonsense',
        ],
      }),
    );
    expect(await displays.levels()).toEqual([{ display: 'panel', level: 80 }]);
  });

  it('passes the levels through to the shell', async () => {
    calls = [];
    const displays = new ShellDisplays(fakeShell({ display_write: null }));
    await displays.write([{ display: 'panel', level: 30 }]);
    expect(calls).toEqual([['display_write', { levels: [{ display: 'panel', level: 30 }] }]]);
  });

  it('does not call the shell for an empty write', async () => {
    calls = [];
    const displays = new ShellDisplays(fakeShell({ display_write: null }));
    await displays.write([]);
    expect(calls).toEqual([]);
  });

  it('lets a failed write throw, so the record is kept', async () => {
    const displays = new ShellDisplays(fakeShell({}, ['display_write']));
    await expect(displays.write([{ display: 'panel', level: 30 }])).rejects.toThrow();
  });

  it('reads the activity the shell reports', async () => {
    const media = new ShellDisplays(fakeShell({ display_activity: 'media' }));
    expect(await media.sample()).toBe('media');
    const game = new ShellDisplays(fakeShell({ display_activity: 'game' }));
    expect(await game.sample()).toBe('game');
  });

  it('treats anything it does not recognise as nothing running', async () => {
    const odd = new ShellDisplays(fakeShell({ display_activity: 'cinema' }));
    expect(await odd.sample()).toBe('none');
    const broken = new ShellDisplays(fakeShell({}, ['display_activity']));
    expect(await broken.sample()).toBe('none');
  });
});
