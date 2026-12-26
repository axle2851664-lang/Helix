import { beforeEach, describe, expect, it } from 'vitest';
import { Desktop } from './Desktop.js';
import type { DesktopPort, Element, Look, OpenWindow } from './port.js';

/** A desktop that behaves, until a test tells it not to. */
class FakeDesktop {
  time = 0;
  wins: OpenWindow[] = [];
  looks = new Map<number, Element[]>();
  dialogs: string[] = [];
  did: string[] = [];
  session = 0;
  stoppedWhy = '';
  onKeys: (keys: string, window: number) => void = () => {};
  onPress: (name: string) => boolean = () => true;
  onType: (text: string) => void = () => {};
  texts = new Map<number, string>();
  #next = 100;

  win(app: string, title: string): OpenWindow {
    const made: OpenWindow = { id: this.#next++, app, title, pid: 1, x: 0, y: 0, width: 1000, height: 800, state: 'restored', monitor: 1, responding: true };
    this.wins.push(made);
    this.looks.set(made.id, []);
    return made;
  }
  put(window: OpenWindow, role: string, name: string, over: Partial<Element> = {}): void {
    const list = this.looks.get(window.id) as Element[];
    list.push({ id: this.#next++, role, name, value: '', enabled: true, focused: false, selected: false, password: false, inPage: false, pressable: role !== 'text' && role !== 'edit', x: list.length * 50, y: 10, width: 40, height: 20, ...over });
  }
  rename(window: OpenWindow, title: string): void {
    this.wins = this.wins.map((w) => (w.id === window.id ? { ...w, title } : w));
  }
  #live(session: number): void {
    if (session !== this.session || session === 0) throw { message: `Stopped, because ${this.stoppedWhy || 'it ended'}.` };
  }

  port(): DesktopPort {
    const note = (what: string) => void this.did.push(what);
    return {
      windows: async () => this.wins,
      monitors: async () => [],
      activate: async (id) => { const w = this.wins.find((x) => x.id === id); if (!w) return false; this.wins = [w, ...this.wins.filter((x) => x !== w)]; return true; },
      close: async (id) => { this.wins = this.wins.filter((w) => w.id !== id); return true; },
      setState: async (id, state) => { this.wins = this.wins.map((w) => (w.id === id ? { ...w, state } : w)); },
      applications: async () => [{ name: 'Spotify', id: 'spot' }, { name: 'Notepad', id: 'note' }],
      open: async (id) => { note(`open ${id}`); this.win(`${id}.exe`, id); return id; },
      chrome: async (url, fresh) => { note(`chrome ${url}${fresh ? ' window' : ''}`); if (fresh || !this.wins.some((w) => w.app === 'chrome.exe')) this.win('chrome.exe', url === '' ? 'New Tab - Google Chrome' : 'Example Site - Google Chrome'); else if (url !== '') this.rename(this.wins.find((w) => w.app === 'chrome.exe') as OpenWindow, 'Example Site - Google Chrome'); },
      look: async (id): Promise<Look> => ({ elements: this.looks.get(id) ?? [], more: false, dialogs: this.dialogs }),
      text: async (id) => this.texts.get(id) ?? '',
      press: async (s, _e, name) => { this.#live(s); note(`press ${name}`); return this.onPress(name); },
      focus: async (s, _e, name) => { this.#live(s); note(`focus ${name}`); },
      point: async () => ({ x: 5, y: 5 }),
      begin: async () => { this.stoppedWhy = ''; return (this.session = this.#next++); },
      end: async (s) => { if (this.session === s) this.session = 0; },
      stop: async () => { this.session = 0; this.stoppedWhy = 'you stopped me'; },
      move: async (s, x, y) => { this.#live(s); return { x, y }; },
      click: async (s, _w, _at, button, count) => { this.#live(s); note(`${button} ${count}`); },
      drag: async (s) => { this.#live(s); note('drag'); },
      scroll: async (s, _w, n) => { this.#live(s); note(`scroll ${n}`); },
      type: async (s, _w, text) => { this.#live(s); note(`type ${text}`); this.onType(text); },
      keys: async (s, w, keys) => { this.#live(s); note(keys); this.onKeys(keys, w); },
      frame: async () => ({ image: '', mark: '', changed: false, width: 0, height: 0, covered: 0, why: '' }),
      ocr: async () => [], release: async () => {},
    };
  }
}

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

describe('stopping', () => {
  it('ends in the middle, and says why', async () => {
    const w = fake.win('chrome.exe', 'Shop - Google Chrome');
    fake.onKeys = (keys) => { if (keys === 'ctrl+t') void desktop.stop(); };
    await expect(desktop.searchChrome('shoes')).rejects.toThrow(/you stopped me/);
    expect(fake.did).toEqual(['ctrl+t']);
    expect(desktop.hands.active).toBe(false);
    expect(w.app).toBe('chrome.exe');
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
