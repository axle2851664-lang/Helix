import type { TauriInvoke } from '../platform/TauriPlatform.js';

/** The real desktop, as the shell reports it. Mirrors `desktop.rs`. */
export interface OpenWindow {
  readonly id: number;
  readonly title: string;
  /** `chrome.exe`. Empty when Windows will not say. */
  readonly app: string;
  readonly pid: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly state: 'restored' | 'minimised' | 'maximised';
  readonly monitor: number;
  readonly responding: boolean;
}

export interface Monitor {
  readonly number: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly primary: boolean;
  readonly scale: number;
}

export interface Application {
  readonly name: string;
  readonly id: string;
}

/** Something in a window. Mirrors `sight.rs`. */
export interface Element {
  readonly id: number;
  readonly role: string;
  readonly name: string;
  readonly value: string;
  readonly enabled: boolean;
  readonly focused: boolean;
  readonly selected: boolean;
  readonly password: boolean;
  readonly inPage: boolean;
  readonly pressable: boolean;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface Look {
  readonly elements: readonly Element[];
  readonly more: boolean;
  readonly dialogs: readonly string[];
}

export interface Target {
  readonly kind: 'all' | 'monitor' | 'window' | 'region';
  readonly monitor?: number;
  readonly window?: number;
  readonly x?: number;
  readonly y?: number;
  readonly width?: number;
  readonly height?: number;
}

export interface Shown {
  /** JPEG, base64. Empty when unchanged or not allowed. */
  readonly image: string;
  readonly mark: string;
  readonly changed: boolean;
  readonly width: number;
  readonly height: number;
  readonly covered: number;
  readonly why: string;
}

export interface TextLine {
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface Point {
  readonly x: number;
  readonly y: number;
}

/**
 * Everything the shell can do to the desktop, as one interface, so the code
 * that decides can be tested against a desktop that is not there.
 */
export interface DesktopPort {
  windows(): Promise<readonly OpenWindow[]>;
  monitors(): Promise<readonly Monitor[]>;
  activate(id: number): Promise<boolean>;
  close(id: number): Promise<boolean>;
  setState(id: number, state: OpenWindow['state']): Promise<void>;
  applications(): Promise<readonly Application[]>;
  open(id: string): Promise<string>;
  chrome(url: string, newWindow: boolean): Promise<void>;

  look(window: number): Promise<Look>;
  text(window: number, whole: boolean): Promise<string>;
  press(session: number, element: number, name: string): Promise<boolean>;
  focus(session: number, element: number, name: string): Promise<void>;
  point(element: number, name: string): Promise<Point>;

  begin(): Promise<number>;
  end(session: number): Promise<void>;
  stop(): Promise<void>;
  move(session: number, x: number, y: number): Promise<Point>;
  click(session: number, window: number, at: Point, button: 'left' | 'right', count: 1 | 2): Promise<void>;
  drag(session: number, window: number, from: Point, to: Point): Promise<void>;
  scroll(session: number, window: number, notches: number): Promise<void>;
  type(session: number, window: number, text: string): Promise<void>;
  keys(session: number, window: number, keys: string): Promise<void>;

  frame(of: Target, most: number, seen: string, hide: readonly string[]): Promise<Shown>;
  ocr(of: Target, hide: readonly string[]): Promise<readonly TextLine[]>;
  release(): Promise<void>;
}

export function shellDesktop(invoke: TauriInvoke): DesktopPort {
  const call = <T>(command: string, args?: Record<string, unknown>) => invoke<T>(command, args);
  return {
    windows: () => call('desktop_windows'),
    monitors: () => call('desktop_monitors'),
    activate: (id) => call('desktop_activate', { id }),
    close: (id) => call('desktop_close', { id }),
    setState: (id, state) => call('computer_set_window_state', { id, state }),
    applications: () => call('desktop_applications'),
    open: (id) => call('desktop_open', { id }),
    chrome: (url, newWindow) => call('desktop_chrome', { url, newWindow }),

    look: (window) => call('sight_look', { window }),
    text: (window, whole) => call('sight_text', { window, whole }),
    press: (session, element, name) => call('sight_press', { session, element, name }),
    focus: (session, element, name) => call('sight_focus', { session, element, name }),
    point: (element, name) => call('sight_point', { element, name }),

    begin: () => call('hands_begin'),
    end: (session) => call('hands_end', { session }),
    stop: () => call('hands_stop'),
    move: (session, x, y) => call('hands_move', { session, x, y }),
    click: (session, window, at, button, count) =>
      call('hands_click', { session, window, x: at.x, y: at.y, button, count }),
    drag: (session, window, from, to) =>
      call('hands_drag', { session, window, fromX: from.x, fromY: from.y, toX: to.x, toY: to.y }),
    scroll: (session, window, notches) => call('hands_scroll', { session, window, notches }),
    type: (session, window, text) => call('hands_type', { session, window, text }),
    keys: (session, window, keys) => call('hands_press', { session, window, keys }),

    frame: (of, most, seen, hide) => call('screen_frame', { of, most, seen, hide }),
    ocr: (of, hide) => call('screen_text', { of, hide }),
    release: () => call('screen_release'),
  };
}
