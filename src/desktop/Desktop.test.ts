import { beforeEach, describe, expect, it } from 'vitest';
import { Desktop } from './Desktop.js';
import { FakeDesktop } from './FakeDesktop.js';
import type { Element, OpenWindow } from './port.js';

let fake: FakeDesktop;
let desktop: Desktop;
beforeEach(() => {
  fake = new FakeDesktop();
  desktop = new Desktop({ port: fake.port(), now: () => fake.time, wait: async (ms) => void (fake.time += ms) });
});

describe('clicking', () => {
  it('presses by name, and says what opened', async () => {
    const w = fake.win('notepad.exe', 'list - Notepad');
    fake.put(w, 'button', 'Save');
    fake.onPress = () => { fake.dialogs = ['Save As']; return true; };
    expect(await desktop.click('the Save button')).toBe('Clicked "Save" in Notepad. "Save As" opened.');
    expect(fake.did).toEqual(['press Save']);
  });

  it('uses the mouse only when it cannot be pressed any other way', async () => {
    const w = fake.win('game.exe', 'Game');
    fake.put(w, 'image', 'Play', { pressable: false });
    await desktop.click('play');
    expect(fake.did).toEqual(['left 1']);
  });

  it('says when nothing changed, instead of saying it worked', async () => {
    const w = fake.win('notepad.exe', 'x');
    fake.put(w, 'button', 'Save');
    expect(await desktop.click('save')).toContain('Nothing in the window changed');
  });

  it('touches nothing when two things fit', async () => {
    const w = fake.win('mail.exe', 'Mail');
    fake.put(w, 'button', 'Delete');
    fake.put(w, 'button', 'Delete');
    await expect(desktop.click('delete')).rejects.toThrow(/2 that fit/);
    expect(fake.did).toEqual([]);
  });

  it('knows before pressing what a button does', async () => {
    const w = fake.win('chrome.exe', 'Compose - Gmail - Google Chrome');
    fake.put(w, 'button', 'Send');
    expect((await desktop.plan('send')).consequence).toBe('sends');
    expect(fake.did).toEqual([]);
  });
});

describe('a window that does not say what is in it', () => {
  const line = (text: string, y: number) => ({ text, x: 100, y, width: 80, height: 20 });
  beforeEach(() => {
    fake.win('game.exe', 'Game');
    fake.words = [line('New Game', 100), line('Quit', 200)];
  });

  it('is clicked where the words are, and checked', async () => {
    let clicked = false;
    const port = fake.port();
    fake.windowMark = () => (clicked ? 'after' : 'before');
    const click = port.click;
    port.click = async (...args) => { expect(args[2]).toEqual({ x: 140, y: 110 }); clicked = true; return click(...args); };
    const other = new Desktop({ port, now: () => fake.time, wait: async (ms) => void (fake.time += ms) });
    expect(await other.click('the new game button')).toBe('Clicked where it says "New Game" in Game. The window changed.');
  });

  it('is not clicked when the screen changed in between', async () => {
    let looks = 0;
    fake.regionMark = () => String((looks += 1));
    await expect(desktop.click('new game')).rejects.toThrow(/changed before I could click/);
    expect(fake.did).toEqual([]);
  });

  it('still knows what the words would do', async () => {
    fake.words = [line('Buy now', 50)];
    expect((await desktop.plan('buy now')).consequence).toBe('buys');
    await expect(desktop.click('options')).rejects.toThrow(/does not say what is in its window/);
  });
});

describe('stopping', () => {
  it('ends in the middle, and says why', async () => {
    const w = fake.win('chrome.exe', 'Shop - Google Chrome');
    fake.onKeys = (keys) => { if (keys === 'ctrl+t') void desktop.stop(); };
    await expect(desktop.searchChrome('shoes')).rejects.toThrow(/you stopped me/);
    expect(fake.did).toEqual(['ctrl+t']);
    expect(desktop.hands.active).toBe(false);
    expect(w.app).toBe('chrome.exe');
  });

  it('does not report a click as done when he was stopped during it', async () => {
    const w = fake.win('mail.exe', 'Mail');
    fake.put(w, 'button', 'Archive');
    fake.onPress = () => { desktop.stopped('you stopped me'); return true; };
    await expect(desktop.click('archive')).rejects.toThrow(/you stopped me.*may already/);
  });

  it('says he is moving things for exactly as long as he is', async () => {
    const w = fake.win('notepad.exe', 'x');
    const seen: boolean[] = [];
    desktop.subscribe((state) => seen.push(state.active));
    fake.onPress = () => { expect(desktop.hands.doing).toContain('Save'); return true; };
    fake.put(w, 'button', 'Save');
    await desktop.click('save');
    expect(seen).toEqual([true, false]);
  });
});

describe('typing', () => {
  it('puts the cursor in the field, types, and reads it back', async () => {
    const w = fake.win('chrome.exe', 'Shop - Google Chrome');
    fake.put(w, 'edit', 'Search products', { inPage: true });
    fake.onType = (text) => { (fake.looks.get(w.id) as Element[])[0] = { ...(fake.looks.get(w.id) as Element[])[0] as Element, value: text }; };
    expect(await desktop.type('red shoes', 'search')).toBe('Typed that into "Search products" in Google Chrome');
    expect(fake.did).toEqual(['focus Search products', 'type red shoes']);
  });

  it('does not claim what it could not check', async () => {
    fake.win('notepad.exe', 'x');
    expect(await desktop.type('hello')).toContain('could not read it back');
  });

  it('will not type in a password box', async () => {
    const w = fake.win('chrome.exe', 'Sign in');
    fake.put(w, 'edit', 'Password', { password: true });
    await expect(desktop.type('hunter2', 'password')).rejects.toThrow(/password box/);
    expect(fake.did).toEqual([]);
  });
});

describe('applications', () => {
  it('brings forward what is open, and opens what is not', async () => {
    fake.win('notepad.exe', 'list - Notepad');
    expect(await desktop.open('notepad')).toContain('already open');
    expect(await desktop.open('spotify')).toBe('Spotify is open');
    expect(fake.did).toEqual(['open spot']);
    await expect(desktop.open('photoshop')).rejects.toThrow(/cannot find/);
  });

  it('checks that a window did what it was told', async () => {
    fake.win('spotify.exe', 'Spotify');
    expect(await desktop.setState('spotify', 'minimised')).toBe('Spotify is minimised');
    expect(await desktop.active()).toBeNull();
    await expect(desktop.close('chrome')).rejects.toThrow(/not open/);
  });
});

describe('Chrome', () => {
  const tabs = (w: OpenWindow, names: string[], on: number) => {
    fake.looks.set(w.id, []);
    names.forEach((name, index) => fake.put(w, 'tab', name, { selected: index === on }));
  };

  it('searches from the address bar, in a new tab, and takes off the suggestion', async () => {
    const w = fake.win('chrome.exe', 'YouTube - Google Chrome');
    fake.onKeys = (keys) => { if (keys === 'enter') fake.rename(w, 'rtx 5070 - Google Search - Google Chrome'); };
    expect(await desktop.searchChrome('rtx 5070')).toBe('Chrome is showing "rtx 5070 - Google Search"');
    expect(fake.did).toEqual(['ctrl+t', 'type rtx 5070', 'delete', 'enter']);
  });

  it('starts Chrome when it is not running', async () => {
    expect(await desktop.openChrome()).toBe('Chrome is open');
    expect(await desktop.openChrome()).toBe('Chrome is in front');
    expect(fake.did).toEqual(['chrome ']);
  });

  it('switches by words from the title, and checks', async () => {
    const w = fake.win('chrome.exe', 'Gmail - Google Chrome');
    tabs(w, ['Gmail', 'YouTube - Audio playing'], 0);
    fake.onPress = () => { tabs(w, ['Gmail', 'YouTube - Audio playing'], 1); return true; };
    expect(await desktop.switchTab('youtube')).toBe('On the "YouTube" tab');
    expect(fake.did).toEqual(['press YouTube - Audio playing']);
    await expect(desktop.switchTab('reddit')).rejects.toThrow(/Open now: "Gmail", "YouTube"/);
  });

  it('does not take a tab inside a page for one of the browser’s', async () => {
    const w = fake.win('chrome.exe', 'Docs - Google Chrome');
    tabs(w, ['Docs'], 0);
    fake.put(w, 'tab', 'Settings', { inPage: true });
    await expect(desktop.switchTab('settings')).rejects.toThrow(/cannot see a tab/);
  });

  it('says when a tab did not close', async () => {
    const w = fake.win('chrome.exe', 'Gmail - Google Chrome');
    tabs(w, ['Gmail', 'YouTube'], 0);
    expect(await desktop.closeTab()).toContain('still there');
    fake.onKeys = () => tabs(w, ['YouTube'], 0);
    tabs(w, ['Gmail', 'YouTube'], 0);
    expect(await desktop.closeTab()).toBe('Closed "Gmail"');
  });

  it('opens an address and reports the page that came up', async () => {
    fake.win('chrome.exe', 'Gmail - Google Chrome');
    expect(await desktop.goChrome('https://www.example.com/')).toBe('example.com is open in Chrome: "Example Site"');
  });

  it('reads the address bar, and never a page’s own field', async () => {
    const w = fake.win('chrome.exe', 'Shop - Google Chrome');
    fake.put(w, 'edit', 'Address and search bar', { value: 'shop.example.com/cart' });
    fake.put(w, 'edit', 'Website', { value: 'evil.example', inPage: true });
    expect(await desktop.chromeUrl()).toBe('https://shop.example.com/cart');
  });
});

describe('applications that are never looked at', () => {
  it('are not read, clicked or typed into, including ones the person added', async () => {
    const shy = new Desktop({ port: fake.port(), now: () => fake.time, wait: async (ms) => void (fake.time += ms), never: async () => ['mybank.exe'] });
    for (const app of ['bitwarden.exe', 'mybank.exe']) {
      fake.wins = [];
      const w = fake.win(app, 'Vault');
      fake.put(w, 'button', 'Copy');
      await expect(shy.look(w)).rejects.toThrow(/never look/);
      await expect(shy.words(w)).rejects.toThrow(/never look/);
      await expect(shy.click('copy')).rejects.toThrow(/never look/);
      await expect(shy.press('ctrl+c')).rejects.toThrow(/never look/);
    }
    expect(fake.did).toEqual([]);
  });
});
