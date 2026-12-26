import type { DesktopPort, Element, Look, OpenWindow, TextLine } from './port.js';

/** A desktop for tests. It behaves, until a test tells it not to. */
export class FakeDesktop {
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
  /** Words in the picture, for a window that describes nothing. */
  words: TextLine[] = [];
  regionMark: () => string = () => 'same';
  windowMark: () => string = () => 'same';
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
      frame: async (of, _most, seen) => { const mark = of.kind === 'region' ? this.regionMark() : this.windowMark(); return { image: '', mark, changed: mark !== seen, width: 0, height: 0, covered: 0, why: '' }; },
      ocr: async () => this.words, release: async () => {},
    };
  }
}
