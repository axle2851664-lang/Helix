import { messageFrom } from '../ai/transport.js';
import { VictorError } from '../core/VictorError.js';
import { appName, findElement, findNamed, findWindow, subject, whereabouts, type Found } from './find.js';
import { excludedApps } from '../screen/policy.js';
import type { Application, DesktopPort, Element, Look, OpenWindow, Point, Target, TextLine } from './port.js';
import { consequenceOf, consequenceOfKeys, type Consequence } from './risk.js';

/**
 * Doing things on the real desktop, and saying what actually happened.
 *
 * LOOK, DECIDE, ACT, LOOK AGAIN. Nothing is clicked by position if it can be
 * found by name, and nothing is reported as done because it was attempted.
 * After every action the window is looked at again, and "I clicked it and
 * nothing changed" is a sentence this can say.
 *
 * ONE PAIR OF HANDS. Everything that moves the mouse or types runs inside a
 * session the shell hands out. Any stop kills the session, and the next step
 * of whatever was running finds out and ends there.
 */

export interface Clicking {
  readonly window: OpenWindow;
  readonly element: Element;
  readonly consequence: Consequence | null;
  /** Found as words in the picture. What the picture there looked like. */
  readonly seen?: { readonly area: Target; readonly mark: string };
}

export interface HandsState {
  readonly active: boolean;
  /** What he is in the middle of. */
  readonly doing: string;
  /** Why the last thing stopped early, or empty. */
  readonly stopped: string;
}

export interface DesktopOptions {
  readonly port: DesktopPort;
  readonly wait?: (ms: number) => Promise<void>;
  readonly now?: () => number;
  /** Applications the person added to the ones never looked at. */
  readonly never?: () => Promise<readonly string[]>;
}

const fail = (message: string): never => {
  throw new VictorError('VALIDATION_FAILED', message, { technical: `desktop: ${message}` });
};

export class Desktop {
  readonly port: DesktopPort;
  readonly #wait: (ms: number) => Promise<void>;
  readonly #now: () => number;
  readonly #never: () => Promise<readonly string[]>;
  readonly #listeners = new Set<(state: HandsState) => void>();
  #hands: HandsState = { active: false, doing: '', stopped: '' };
  #installed: { at: number; list: readonly Application[] } | null = null;

  constructor(options: DesktopOptions) {
    this.port = options.port;
    this.#wait = options.wait ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.#now = options.now ?? (() => Date.now());
    this.#never = options.never ?? (async () => []);
  }

  // ------------------------------------------------------------- the hands

  get hands(): HandsState {
    return this.#hands;
  }

  subscribe(listener: (state: HandsState) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #tell(state: HandsState): void {
    this.#hands = state;
    for (const listener of [...this.#listeners]) listener(state);
  }

  /** Stop at once. Safe to call when nothing is running. */
  async stop(): Promise<void> {
    await this.port.stop();
  }

  /** The shell says he was stopped, and why. */
  stopped(why: string): void {
    this.#tell({ active: false, doing: '', stopped: why });
  }

  /** Run something that moves the mouse or types. */
  async #with<T>(doing: string, work: (session: number) => Promise<T>): Promise<T> {
    const front = await this.active();
    if (front !== null) await this.#allowed(front);
    const session = await this.#ask(() => this.port.begin());
    this.#tell({ active: true, doing, stopped: '' });
    try {
      const result = await this.#ask(() => work(session));
      // Stopped during the last step, which there was no next one to refuse.
      if (this.#hands.stopped !== '') {
        return fail(`Stopped, because ${this.#hands.stopped}. The last thing I did may already have gone through.`);
      }
      return result;
    } finally {
      await this.port.end(session).catch(() => undefined);
      this.#tell({ active: false, doing: '', stopped: this.#hands.stopped });
    }
  }

  /** The shell rejects with a plain object. Its message is the useful part. */
  async #ask<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof VictorError) throw error;
      return fail(messageFrom(error));
    }
  }

  async #until(limit: number, holds: () => Promise<boolean>): Promise<boolean> {
    const end = this.#now() + limit;
    for (;;) {
      if (await holds()) return true;
      if (this.#now() >= end) return false;
      await this.#wait(150);
    }
  }

  // ----------------------------------------------------------- the windows

  windows(): Promise<readonly OpenWindow[]> {
    return this.#ask(() => this.port.windows());
  }

  /** The window in use: the one behind Victor, if Victor is in front. */
  async active(): Promise<OpenWindow | null> {
    return (await this.windows()).find((window) => window.state !== 'minimised') ?? null;
  }

  async window(name: string): Promise<OpenWindow> {
    if (name === '' || name === 'this') {
      return (await this.active()) ?? fail('There is no window open.');
    }
    const windows = await this.windows();
    const found = findWindow(windows, name);
    if (found.best !== null) return found.best;
    return found.among.length > 1
      ? fail(`More than one fits: ${found.among.map((w) => `"${w.title}"`).join(', ')}. Say which.`)
      : fail(`${name} is not open.`);
  }

  async installed(): Promise<readonly Application[]> {
    if (this.#installed === null || this.#now() - this.#installed.at > 300_000) {
      this.#installed = { at: this.#now(), list: await this.#ask(() => this.port.applications()) };
    }
    return this.#installed.list;
  }

  /** What "open X" would open, without opening it. Null when nothing fits. */
  async application(name: string): Promise<Application | null> {
    return findNamed(await this.installed(), name).best;
  }

  async #forward(window: OpenWindow): Promise<void> {
    if (!(await this.port.activate(window.id))) {
      fail(`Windows would not bring ${appName(window)} to the front.`);
    }
  }

  async switchTo(name: string): Promise<string> {
    const window = await this.window(name);
    await this.#ask(() => this.#forward(window));
    return `${appName(window)} is in front`;
  }

  async open(name: string): Promise<string> {
    const already = findWindow(await this.windows(), name).best;
    if (already !== null) {
      await this.#ask(() => this.#forward(already));
      return `${appName(already)} was already open, and is in front now`;
    }
    const app = await this.application(name);
    if (app === null) return fail(`I cannot find an application called ${name} on this computer.`);
    const before = new Set((await this.windows()).map((window) => window.id));
    await this.#ask(() => this.port.open(app.id));
    const arrived = await this.#until(10_000, async () => (await this.windows()).some((window) => !before.has(window.id)));
    return arrived ? `${app.name} is open` : `I started ${app.name}, but no window has appeared yet`;
  }

  async close(name: string): Promise<string> {
    const window = await this.window(name);
    const closed = await this.#ask(() => this.port.close(window.id));
    return closed
      ? `${appName(window)} is closed`
      : `I asked ${appName(window)} to close and it is still open. It is probably asking you something`;
  }

  async setState(name: string, state: OpenWindow['state']): Promise<string> {
    const window = await this.window(name);
    await this.#ask(() => this.port.setState(window.id, state));
    const there = await this.#until(1500, async () => (await this.windows()).find((w) => w.id === window.id)?.state === state);
    return there ? `${appName(window)} is ${state}` : `${appName(window)} did not change`;
  }

  async responding(name: string): Promise<string> {
    const window = await this.window(name);
    return window.responding ? `${appName(window)} is responding` : `${appName(window)} has stopped responding`;
  }

  // -------------------------------------------------- clicking and typing

  /** Password managers and whatever else is on the list: not read, not touched. */
  async #allowed(window: OpenWindow): Promise<void> {
    if (excludedApps(await this.#never()).includes(window.app)) {
      fail(`${appName(window)} is one of the applications I never look at or touch.`);
    }
  }

  async look(window: OpenWindow): Promise<Look> {
    await this.#allowed(window);
    return this.#ask(() => this.port.look(window.id));
  }

  /**
   * What clicking `asked` would press, before anything is pressed.
   *
   * Separate, so that the person can be told exactly which button and what it
   * does while there is still time to say no.
   */
  async plan(asked: string, where = 'this'): Promise<Clicking> {
    const window = await this.window(where);
    const look = await this.look(window);
    const found = findElement(look.elements, asked);
    if (found.among.length === 0) {
      const pictured = await this.#inPicture(asked, window);
      if (pictured !== null) return pictured;
    }
    if (found.best === null) return this.#cannotChoose(asked, window, look, found);
    const around = [window.title, ...look.dialogs, ...look.elements.filter((e) => e.role === 'text' && !e.inPage).map((e) => e.name)].join(' ');
    return { window, element: found.best, consequence: consequenceOf(found.best.name, around) };
  }

  /**
   * For a window that does not say what is in it: the words in its picture.
   *
   * The last way, because a word in a picture is not a button. What the place
   * looks like is remembered, and it has to look the same when it is clicked.
   */
  async #inPicture(asked: string, window: OpenWindow): Promise<Clicking | null> {
    const lines = await this.picture(window);
    const words = asked.replace(/^(?:the|a|an|my)\s+/i, '').replace(/\s+(?:button|link|icon|tab|menu|option)$/i, '');
    const line = findNamed(lines.map((entry) => ({ ...entry, name: entry.text })), words).best;
    if (line === null) return null;
    const area: Target = { kind: 'region', x: line.x - 12, y: line.y - 12, width: line.width + 24, height: line.height + 24 };
    const shown = await this.port.frame(area, 480, '', await this.#never());
    if (shown.why !== '') return null;
    return {
      window,
      element: {
        id: 0, role: 'words', name: line.text, value: '', enabled: true, focused: false, selected: false, password: false,
        inPage: false, pressable: false, x: line.x, y: line.y, width: line.width, height: line.height,
      },
      consequence: consequenceOf(line.text, [window.title, ...lines.map((entry) => entry.text)].join(' ')),
      seen: { area, mark: shown.mark },
    };
  }

  async #clickPicture(plan: Clicking, seen: NonNullable<Clicking['seen']>, how: 'click' | 'double-click' | 'right-click'): Promise<string> {
    const { window, element } = plan;
    const whole: Target = { kind: 'window', window: window.id };
    const never = await this.#never();
    let before = '';
    await this.#with(`Clicking "${element.name}"`, async (session) => {
      await this.#forward(window);
      before = (await this.port.frame(whole, 640, '', never)).mark;
      if ((await this.port.frame(seen.area, 480, seen.mark, never)).changed) {
        fail(`The screen changed before I could click "${element.name}", so I did not.`);
      }
      const at = { x: Math.round(element.x + element.width / 2), y: Math.round(element.y + element.height / 2) };
      await this.port.click(session, window.id, at, how === 'right-click' ? 'right' : 'left', how === 'double-click' ? 2 : 1);
    });
    const changed = await this.#until(1500, async () => (await this.port.frame(whole, 640, before, never)).changed);
    return `Clicked where it says "${element.name}" in ${appName(window)}. ${changed ? 'The window changed.' : 'Nothing in the window changed that I can see.'}`;
  }

  #cannotChoose(asked: string, window: OpenWindow, look: Look, found: Found<Element>): never {
    if (found.among.length > 1) {
      const places = found.among.slice(0, 4).map((element) => whereabouts(element, window));
      return fail(`There are ${found.among.length} that fit "${asked}" in ${appName(window)}: ${places.join(', ')}. Say which.`);
    }
    return look.elements.length === 0
      ? fail(`${appName(window)} does not say what is in its window, so I cannot find "${asked}" there.`)
      : fail(`I cannot see "${asked}" in ${appName(window)}.`);
  }

  async click(asked: string, how: 'click' | 'double-click' | 'right-click' = 'click', where = 'this'): Promise<string> {
    const plan = await this.plan(asked, where);
    if (plan.seen !== undefined) return this.#clickPicture(plan, plan.seen, how);
    const { window, element } = plan;
    const before = await this.look(window);
    // Looking again renumbers everything, so find it again in the new look.
    const target = before.elements.find((e) => e.name === element.name && e.role === element.role && e.x === element.x && e.y === element.y)
      ?? fail('That moved while I was looking at it. Ask me again.');

    await this.#with(`Clicking "${element.name}"`, async (session) => {
      await this.#forward(window);
      if (how === 'click' && target.pressable && (await this.port.press(session, target.id, target.name))) return;
      const at = await this.port.point(target.id, target.name);
      await this.port.click(session, window.id, at, how === 'right-click' ? 'right' : 'left', how === 'double-click' ? 2 : 1);
    });
    const did = how === 'click' ? 'Clicked' : how === 'double-click' ? 'Double-clicked' : 'Right-clicked';
    return `${did} "${element.name}" in ${appName(window)}. ${await this.#difference(window, before)}`;
  }

  /** What is different now, in words. The check that makes "done" true. */
  async #difference(window: OpenWindow, before: Look): Promise<string> {
    let after: Look = before;
    let now: OpenWindow | undefined = window;
    const shape = (look: Look) => look.elements.map((e) => `${e.role}|${e.name}|${e.value}|${e.selected}`).join('\n');
    const changed = await this.#until(1500, async () => {
      now = (await this.windows()).find((w) => w.id === window.id);
      if (now === undefined || now.title !== window.title) return true;
      after = await this.look(window).catch(() => before);
      return after.dialogs.join() !== before.dialogs.join() || shape(after) !== shape(before);
    });
    if (now === undefined) return 'The window closed.';
    const box = after.dialogs.find((title) => !before.dialogs.includes(title));
    if (box !== undefined) return box === '' ? 'A box opened.' : `"${box}" opened.`;
    if (now.title !== window.title) return `It now says "${subject(now)}".`;
    return changed ? 'The window changed.' : 'Nothing in the window changed that I can see.';
  }

  async type(text: string, into = '', where = 'this'): Promise<string> {
    const window = await this.window(where);
    const look = await this.look(window);
    const field = into === '' ? null : findElement(look.elements, /\b(?:box|field|bar|input)$/i.test(into) ? into : `${into} box`);
    if (field !== null && field.best === null) this.#cannotChoose(into, window, look, field);
    const target = field?.best ?? null;
    if (target?.password === true) fail('That is a password box. I leave those to you.');

    await this.#with(`Typing into ${appName(window)}`, async (session) => {
      await this.#forward(window);
      if (target !== null) await this.port.focus(session, target.id, target.name);
      await this.port.type(session, window.id, text);
    });

    // Read back what is there, where it can be read.
    const landed = await this.#until(1200, async () => {
      const now = await this.look(window).catch(() => look);
      return now.elements.some((e) => e.value.includes(text.slice(0, 60))) || (await this.port.text(window.id, false).catch(() => '')).includes(text.slice(0, 60));
    });
    const place = target === null ? appName(window) : `"${target.name || into}" in ${appName(window)}`;
    return landed ? `Typed that into ${place}` : `I typed that into ${place}, but I could not read it back to check`;
  }

  async keysWould(keys: string, where = 'this'): Promise<{ window: OpenWindow; consequence: Consequence | null }> {
    const window = await this.window(where);
    const focused = /enter|return/i.test(keys) ? (await this.look(window).catch(() => null))?.elements.find((e) => e.focused) : undefined;
    return { window, consequence: consequenceOfKeys(keys, { app: window.app, title: window.title, ...(focused ? { focused } : {}) }) };
  }

  async press(keys: string, where = 'this'): Promise<string> {
    const window = await this.window(where);
    const before = await this.look(window).catch((): Look => ({ elements: [], more: false, dialogs: [] }));
    await this.#with(`Pressing ${keys}`, async (session) => {
      await this.#forward(window);
      await this.port.keys(session, window.id, keys);
    });
    return `Pressed ${keys} in ${appName(window)}. ${await this.#difference(window, before)}`;
  }

  async scroll(direction: 'up' | 'down', where = 'this'): Promise<string> {
    const window = await this.window(where);
    await this.#with(`Scrolling ${appName(window)}`, async (session) => {
      await this.#forward(window);
      await this.port.move(session, window.x + Math.round(window.width / 2), window.y + Math.round(window.height / 2));
      await this.port.scroll(session, window.id, direction === 'up' ? 5 : -5);
    });
    return `Scrolled ${direction} in ${appName(window)}`;
  }

  async drag(from: string, to: string, where = 'this'): Promise<string> {
    const window = await this.window(where);
    const look = await this.look(window);
    const place = async (asked: string): Promise<{ name: string; at: Point }> => {
      const found = findElement(look.elements, asked);
      const element = found.best ?? this.#cannotChoose(asked, window, look, found);
      return { name: element.name, at: await this.port.point(element.id, element.name) };
    };
    const [start, end] = [await place(from), await place(to)];
    await this.#with(`Dragging "${start.name}"`, async (session) => {
      await this.#forward(window);
      await this.port.drag(session, window.id, start.at, end.at);
    });
    return `Dragged "${start.name}" to "${end.name}" in ${appName(window)}. ${await this.#difference(window, look)}`;
  }

  /** Put the pointer on something without pressing it. */
  async pointAt(asked: string, where = 'this'): Promise<string> {
    const { window, element } = await this.plan(asked, where);
    await this.#with(`Pointing at "${element.name}"`, async (session) => {
      await this.#forward(window);
      const at = element.id === 0
        ? { x: Math.round(element.x + element.width / 2), y: Math.round(element.y + element.height / 2) }
        : await this.port.point(element.id, element.name);
      await this.port.move(session, at.x, at.y);
    });
    return `The pointer is on "${element.name}", ${whereabouts(element, window)} of ${appName(window)}`;
  }

  // --------------------------------------------------------------- Chrome

  async chromeWindow(): Promise<OpenWindow | null> {
    return (await this.windows()).find((window) => window.app === 'chrome.exe') ?? null;
  }

  /** Chrome, started if it was not running, and in front. */
  async #chrome(): Promise<{ window: OpenWindow; started: boolean }> {
    let window = await this.chromeWindow();
    const started = window === null;
    if (window === null) {
      await this.#ask(() => this.port.chrome('', false));
      await this.#until(15_000, async () => (window = await this.chromeWindow()) !== null);
      if (window === null) return fail('I started Chrome, but its window has not appeared.');
    }
    const found: OpenWindow = window;
    await this.#ask(() => this.#forward(found));
    return { window: found, started };
  }

  async tabs(window: OpenWindow): Promise<readonly Element[]> {
    // Pages have tabs of their own. Only the browser's count.
    return (await this.look(window)).elements
      .filter((element) => element.role === 'tab' && !element.inPage)
      .map((element) => ({ ...element, name: element.name.replace(/ - (?:Memory usage - .*|Audio (?:playing|muted)|Part of group .*|High memory usage.*|Camera or microphone.*)$/i, '') }));
  }

  async openChrome(): Promise<string> {
    const { started } = await this.#chrome();
    return started ? 'Chrome is open' : 'Chrome is in front';
  }

  async #shortcut(window: OpenWindow, keys: string, doing: string): Promise<void> {
    await this.#with(doing, (session) => this.port.keys(session, window.id, keys));
  }

  async #retitled(window: OpenWindow, limit = 6000): Promise<string | null> {
    let title: string | null = null;
    await this.#until(limit, async () => {
      const now = (await this.windows()).find((w) => w.id === window.id);
      if (now === undefined || now.title === window.title || /^(?:new tab|untitled|loading)/i.test(subject(now))) return false;
      title = subject(now);
      return true;
    });
    return title;
  }

  async newTab(): Promise<string> {
    const { window, started } = await this.#chrome();
    if (started) return 'Chrome is open on a new tab';
    const before = (await this.tabs(window)).length;
    await this.#shortcut(window, 'ctrl+t', 'Opening a tab in Chrome');
    const opened = await this.#until(3000, async () => (await this.tabs(window)).length > before);
    return opened ? 'A new tab is open in Chrome' : 'I pressed for a new tab in Chrome, but could not see one appear';
  }

  async newChromeWindow(url = ''): Promise<string> {
    const before = new Set((await this.windows()).map((window) => window.id));
    await this.#ask(() => this.port.chrome(url, true));
    const opened = await this.#until(8000, async () => (await this.windows()).some((w) => w.app === 'chrome.exe' && !before.has(w.id)));
    return opened ? 'A new Chrome window is open' : 'I asked Chrome for a new window, but none has appeared';
  }

  async #tab(asked: string, window: OpenWindow): Promise<Element> {
    const tabs = await this.tabs(window);
    if (tabs.length === 0) fail('Chrome is not telling me what tabs it has open.');
    const found = findNamed(tabs, asked);
    return found.best
      ?? (found.among.length > 1
        ? fail(`More than one tab fits: ${found.among.map((tab) => `"${tab.name}"`).join(', ')}. Say which.`)
        : fail(`I cannot see a tab called ${asked}. Open now: ${tabs.map((tab) => `"${tab.name}"`).join(', ')}.`));
  }

  async switchTab(asked: string): Promise<string> {
    const window = (await this.chromeWindow()) ?? fail('Chrome is not open.');
    await this.#ask(() => this.#forward(window));
    const tab = await this.#tab(asked, window);
    // The number is good for the last look, and finding the tab was one. The
    // name has to be the one Windows gave, not the one tidied for reading.
    const raw = (await this.look(window)).elements.find((e) => e.role === 'tab' && !e.inPage && e.x === tab.x && e.y === tab.y)
      ?? fail('The tabs changed while I was looking. Ask me again.');
    await this.#with(`Switching to "${tab.name}"`, async (session) => {
      if (!(await this.port.press(session, raw.id, raw.name))) {
        await this.port.click(session, window.id, await this.port.point(raw.id, raw.name), 'left', 1);
      }
    });
    const there = await this.#until(2500, async () => (await this.tabs(window)).some((t) => t.selected && t.name === tab.name));
    return there ? `On the "${tab.name}" tab` : `I chose the "${tab.name}" tab, but Chrome has not switched to it`;
  }

  async closeTab(asked = ''): Promise<string> {
    const window = (await this.chromeWindow()) ?? fail('Chrome is not open.');
    await this.#ask(() => this.#forward(window));
    if (asked !== '') await this.switchTab(asked);
    const before = await this.tabs(window);
    const name = before.find((tab) => tab.selected)?.name ?? subject(window);
    await this.#shortcut(window, 'ctrl+w', 'Closing a tab in Chrome');
    const closed = await this.#until(3000, async () => {
      const now = (await this.windows()).find((w) => w.id === window.id);
      return now === undefined || (await this.tabs(now)).length < before.length;
    });
    return closed ? `Closed "${name}"` : `I pressed to close "${name}", but the tab is still there`;
  }

  /** Search from Chrome's own address bar, so the person's own engine is used. */
  async searchChrome(query: string, fresh?: 'tab' | 'window'): Promise<string> {
    if (fresh === 'window') await this.newChromeWindow();
    const { window, started } = await this.#chrome();
    const blank = started || fresh === 'window' || /^new tab$/i.test(subject(window));
    await this.#with(`Searching in Chrome for "${query}"`, async (session) => {
      // A new tab unless this one is empty: what was open stays open.
      await this.port.keys(session, window.id, blank ? 'ctrl+l' : 'ctrl+t');
      await this.#wait(400);
      await this.port.type(session, window.id, query.replace(/\s+/g, ' ').trim());
      // Chrome finishes what is typed with an address it has seen before.
      // Delete takes its suggestion off, so the search is for what was asked.
      await this.port.keys(session, window.id, 'delete');
      await this.port.keys(session, window.id, 'enter');
    });
    const title = await this.#retitled(window);
    return title === null ? `I typed "${query}" into Chrome, but the results have not appeared yet` : `Chrome is showing "${title}"`;
  }

  /** Open an address. In a tab of its own, so what was open stays open. */
  async goChrome(url: string, fresh?: 'tab' | 'window'): Promise<string> {
    const before = await this.chromeWindow();
    await this.#ask(() => this.port.chrome(url, fresh === 'window'));
    let title = '';
    const arrived = await this.#until(12_000, async () => {
      const now = await this.chromeWindow();
      if (now === null || (before !== null && now.id === before.id && now.title === before.title)) return false;
      title = subject(now);
      return !/^(?:new tab|untitled)?$/i.test(title);
    });
    const now = await this.chromeWindow();
    if (now !== null) await this.port.activate(now.id).catch(() => false);
    const host = new URL(url).hostname.replace(/^www\./, '');
    return arrived ? `${host} is open in Chrome: "${title}"` : `I sent Chrome to ${host}, and it has not finished opening`;
  }

  async moveInChrome(way: 'back' | 'forward' | 'refresh'): Promise<string> {
    const window = (await this.chromeWindow()) ?? fail('Chrome is not open.');
    await this.#ask(() => this.#forward(window));
    await this.#shortcut(window, way === 'back' ? 'alt+left' : way === 'forward' ? 'alt+right' : 'f5', `Chrome: ${way}`);
    if (way === 'refresh') return 'Refreshed the page';
    const title = await this.#retitled(window, 4000);
    return title === null ? `I pressed ${way}, but the page has not changed` : `Went ${way}, to "${title}"`;
  }

  /** The address in Chrome's bar, or null when it cannot be read. */
  async chromeUrl(): Promise<string | null> {
    const window = await this.chromeWindow();
    if (window === null) return null;
    const bar = (await this.look(window)).elements.find((e) => e.role === 'edit' && !e.inPage && e.value !== '');
    if (bar === undefined) return null;
    try {
      const url = new URL(/^[a-z]+:/i.test(bar.value) ? bar.value : `https://${bar.value}`);
      return /^https?:$/.test(url.protocol) && url.hostname.includes('.') ? url.href : null;
    } catch {
      return null;
    }
  }

  /** Words read out of a picture of a window, on this computer. */
  async picture(window: OpenWindow): Promise<readonly TextLine[]> {
    await this.#allowed(window);
    return this.port.ocr({ kind: 'window', window: window.id }, await this.#never()).catch(() => []);
  }

  /** The words in a part of the screen, read from a picture of it on this computer. What may not be looked at is covered first. */
  async part(area: Target): Promise<string> {
    return (await this.port.ocr(area, await this.#never())).map((line) => line.text).join('\n').trim();
  }

  /** The words in a window: the ones Windows gives, or else from its picture. */
  async words(window: OpenWindow): Promise<string> {
    const said = await this.read(window).catch((error: unknown) => {
      if (error instanceof VictorError && /never look/.test(error.userMessage)) throw error;
      return '';
    });
    return said !== '' ? said : (await this.picture(window)).map((line) => line.text).join('\n');
  }

  /** The words of the page in a window. */
  async read(window: OpenWindow, whole = true): Promise<string> {
    await this.#allowed(window);
    let text = await this.#ask(() => this.port.text(window.id, whole));
    if (text.trim() === '') {
      // Chrome only describes a page once something asks. Ask, wait, ask again.
      await this.#wait(800);
      text = await this.#ask(() => this.port.text(window.id, whole));
    }
    return text.replace(/\n{3,}/g, '\n\n').trim();
  }
}
