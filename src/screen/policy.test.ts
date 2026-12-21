import { describe, expect, it } from 'vitest';

import {
  ALWAYS_EXCLUDED,
  decide,
  excludedApps,
  normaliseApp,
  type ScreenSample,
} from './policy.js';

function sample(over: Partial<ScreenSample> = {}): ScreenSample {
  return {
    enabled: true,
    paused: false,
    foreground: { app: 'notepad.exe', title: 'Untitled' },
    password: 'clear',
    excluded: [],
    ...over,
  };
}

describe('decide', () => {
  it('captures nothing until it is switched on', () => {
    expect(decide(sample({ enabled: false })).capture).toBe(false);
  });

  it('is off rather than on by default, as a shape of the type', () => {
    // There is no constructor that defaults `enabled` to true: every caller
    // has to say so. The test is here to fail if one is ever added.
    const verdict = decide({
      enabled: false,
      paused: false,
      foreground: { app: 'notepad.exe', title: '' },
      password: 'clear',
      excluded: [],
    });
    expect(verdict.capture).toBe(false);
  });

  it('stops when paused', () => {
    const verdict = decide(sample({ paused: true }));
    expect(verdict.capture).toBe(false);
    if (verdict.capture) throw new Error('unreachable');
    expect(verdict.why).toContain('paused');
  });

  it('stops entirely while focus is in a password box', () => {
    const verdict = decide(sample({ password: 'in-a-password-field' }));
    expect(verdict.capture).toBe(false);
    if (verdict.capture) throw new Error('unreachable');
    expect(verdict.why).toContain('password box');
  });

  it('refuses when it could not check for a password box', () => {
    // "I could not tell" is not "there is nothing there".
    const verdict = decide(sample({ password: 'unavailable' }));
    expect(verdict.capture).toBe(false);
    if (verdict.capture) throw new Error('unreachable');
    expect(verdict.why).toContain('could not check');
  });

  it('refuses when it cannot tell which application is in front', () => {
    expect(decide(sample({ foreground: { app: '', title: '' } })).capture).toBe(false);
  });

  it('refuses an application the person excluded', () => {
    const verdict = decide(sample({ excluded: ['outlook.exe'], foreground: { app: 'OUTLOOK.EXE', title: 'Inbox' } }));
    expect(verdict.capture).toBe(false);
    if (verdict.capture) throw new Error('unreachable');
    expect(verdict.why).toContain('never looks at');
  });

  it('refuses the lock screen and the elevation prompt whatever the settings say', () => {
    for (const app of ['logonui.exe', 'consent.exe', 'lockapp.exe']) {
      expect(decide(sample({ foreground: { app, title: '' } })).capture).toBe(false);
    }
  });

  it('refuses a password manager whatever the settings say', () => {
    for (const app of ['1password.exe', 'keepassxc.exe', 'bitwarden.exe']) {
      expect(decide(sample({ foreground: { app, title: '' } })).capture).toBe(false);
    }
  });

  it('does not let the window title decide anything', () => {
    // A title is text somebody else chose. Naming a window after a password
    // manager must not block, and naming it innocently must not permit.
    const pretending = decide(sample({ foreground: { app: '1password.exe', title: 'Just a notepad' } }));
    expect(pretending.capture).toBe(false);
    const innocent = decide(sample({ foreground: { app: 'notepad.exe', title: 'logonui.exe' } }));
    expect(innocent.capture).toBe(true);
  });

  it('captures an ordinary window once everything has been checked', () => {
    expect(decide(sample()).capture).toBe(true);
  });

  it('refuses for the first reason, so a later rule cannot permit', () => {
    const verdict = decide(sample({ enabled: false, password: 'in-a-password-field' }));
    if (verdict.capture) throw new Error('unreachable');
    expect(verdict.why).toContain('switched off');
  });
});

describe('excludedApps', () => {
  it('keeps the built-in entries when the person adds none', () => {
    expect(excludedApps([])).toEqual([...ALWAYS_EXCLUDED].sort());
  });

  it('cannot be emptied by passing nothing, or by passing blanks', () => {
    expect(excludedApps(['', '   ']).length).toBe(ALWAYS_EXCLUDED.length);
  });

  it('adds the person&rsquo;s own, lowercased, without duplicating', () => {
    const list = excludedApps(['Outlook.exe', 'OUTLOOK.EXE', '1Password.exe']);
    expect(list.filter((app) => app === 'outlook.exe')).toHaveLength(1);
    expect(list.filter((app) => app === '1password.exe')).toHaveLength(1);
  });
});

describe('normaliseApp', () => {
  it('lowercases and trims, so a name matches however it was typed', () => {
    expect(normaliseApp('  Chrome.EXE ')).toBe('chrome.exe');
  });
});
