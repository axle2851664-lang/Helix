import { VictorError } from '../core/VictorError.js';
import type { ActionDefinition } from './action.js';
import { readString } from './action.js';

/** One desktop window, exactly as the shell reports it. */
export interface DesktopWindow {
  /** The OS handle, as a number. Opaque: it is validated in the shell. */
  id: number;
  title: string;
  x: number;
  y: number;
  width: number;
  height: number;
  state: 'restored' | 'minimised' | 'maximised';
}

/**
 * Validation has already proved the type; this says so without a cast.
 * Throws rather than defaulting, because a missing required number here
 * means validation was skipped, which is a programming error.
 */
function readNumber(params: Parameters<typeof readString>[0], name: string): number {
  const value = params[name];
  if (typeof value !== 'number') throw new Error(`Parameter "${name}" is not a number.`);
  return value;
}

/**
 * Acting on this computer (spec 6).
 *
 * THREE NAMED DOORS, AND NO GENERAL ONE. There is no "run a command" action
 * here and there is not going to be one. The shell's own rule is that it
 * exposes named commands with narrow shapes rather than a filesystem or a
 * terminal, and "control the computer" is precisely the request that tempts
 * you to break it.
 *
 * WHY THE SHAPE MATTERS MORE THAN THE PERMISSION. `SYSTEM_ACTIONS` is high
 * risk and always confirms, which means the user sees every one of these
 * before it happens. That is necessary and it is not sufficient: a
 * confirmation that reads "run: notepad.exe & del /s C:\\" is a confirmation
 * nobody can evaluate. So the dangerous values never become free text -
 * a program is a key into a fixed table, and a path is checked against the
 * folders Victor is allowed to open before anything starts.
 *
 * WHERE THE UNTRUSTED TEXT COMES FROM. Not all of it is typed by the user. A
 * web page Victor summarised, a document it read, a model's own output: any of
 * those can propose a program name or a path. Everything here assumes they
 * will.
 */

/** The shell bridge. Narrow on purpose, as everywhere else that crosses it. */
interface ShellInvoke {
  <T>(command: string, args?: Record<string, unknown>): Promise<T>;
}

export interface ComputerActionServices {
  /** Null in a browser, where none of this exists. */
  invoke: ShellInvoke | null;
  /**
   * The folders Victor may point a file manager at.
   *
   * Supplied rather than decided here, so the list lives with the settings
   * that define it instead of being a second copy that can disagree.
   */
  roots: () => readonly string[];
}

function requireShell(invoke: ShellInvoke | null): ShellInvoke {
  if (!invoke) {
    throw new VictorError(
      'CAPABILITY_UNAVAILABLE',
      'Victor can only act on this computer from the desktop app.',
      { technical: 'A computer action was attempted with no shell bridge.' },
    );
  }
  return invoke;
}

/**
 * The clipboard, which needs no Rust at all.
 *
 * `navigator.clipboard` is already in the web view and is already used by the
 * copy button on a code block. Reaching for a Tauri plugin would have added a
 * dependency to do what the platform does, and a second implementation of the
 * clipboard is a second thing that can disagree about what is on it.
 *
 * Reading is the half that matters. A clipboard holds whatever was last
 * copied, which is routinely a password or a key, so what comes out of it is
 * returned to the caller and never logged - and the caller is the action
 * runner, which logs an action's id and outcome and not its result.
 */
const clipboard = () =>
  typeof navigator !== 'undefined' && 'clipboard' in navigator ? navigator.clipboard : null;

export function computerActions(services: ComputerActionServices): ActionDefinition[] {
  const { invoke, roots } = services;

  return [
    {
      id: 'computer.lock',
      label: 'Lock the screen',
      group: 'desktop',
      summary: 'Lock this computer, so it asks for your Windows password.',
      parameters: {},
      permission: 'DESKTOP_CONTROL',
      // Confirmed anyway by the permission, which always confirms. Stated
      // here too so reading this definition tells the whole story.
      confirmation: 'none',
      // Nothing is lost: the user types their password and everything is as
      // it was. That is what makes this the safest of the three.
      reversible: true,
      appliesTo: [],
      describe: () => 'Lock this computer.',
      run: async () => {
        await requireShell(invoke)<void>('computer_lock');
        // What happened, not what was asked for. The shell reports a failure
        // as a rejection, so reaching this line means it started.
        return { message: 'Screen locked.' };
      },
    },

    {
      id: 'computer.launch',
      label: 'Open an application',
      group: 'desktop',
      summary: 'Open one of the applications Victor knows how to open.',
      parameters: {
        program: {
          type: 'string',
          description: 'Which application, by its key - not a path or a command.',
          required: true,
          maxLength: 40,
        },
      },
      permission: 'DESKTOP_CONTROL',
      confirmation: 'none',
      reversible: true,
      appliesTo: [],
      describe: (params) => `Open ${readString(params, 'program')}.`,
      run: async (params) => {
        const program = readString(params, 'program').trim().toLowerCase();
        // Checked again on the Rust side against the same table. Two checks
        // because this one gives a better message and that one is the gate:
        // a validation that only exists in the caller is not a gate at all.
        if (program === '' || !/^[a-z-]{1,40}$/.test(program)) {
          throw new VictorError(
            'VALIDATION_FAILED',
            'That is not an application key. Victor opens a fixed list of applications, not arbitrary programs.',
            { technical: 'computer.launch rejected a key outside [a-z-]{1,40}.' },
          );
        }
        const started = await requireShell(invoke)<string>('computer_launch', { program });
        return { message: `Opened ${program}.`, data: { program, started } };
      },
    },

    {
      id: 'computer.reveal',
      label: 'Show a folder',
      group: 'desktop',
      summary: 'Open a folder Victor is allowed to open, in File Explorer.',
      parameters: {
        path: {
          type: 'string',
          description: 'The folder or file to show.',
          required: true,
          maxLength: 500,
        },
      },
      permission: 'DESKTOP_CONTROL',
      confirmation: 'none',
      reversible: true,
      appliesTo: [],
      describe: (params) => `Show ${readString(params, 'path')} in File Explorer.`,
      run: async (params) => {
        const path = readString(params, 'path');
        const allowed = [...roots()];
        if (allowed.length === 0) {
          throw new VictorError(
            'PERMISSION_DENIED',
            'Victor has no folders it is allowed to open. Add one in Settings under Files.',
            { technical: 'computer.reveal called with an empty root list.' },
          );
        }
        // The real check is in Rust, on the canonical path, because a path
        // that climbs out with `..` is inside a permitted root right up until
        // it is resolved - and resolving it here would be a second
        // implementation of the rule that matters most.
        await requireShell(invoke)<void>('computer_reveal', { path, roots: allowed });
        return { message: `Showed ${path} in File Explorer.`, data: { path } };
      },
    },
    {
      id: 'computer.focusWindow',
      label: 'Bring a window to the front',
      group: 'desktop',
      summary: 'Raise an open window by part of its title.',
      parameters: {
        title: {
          type: 'string',
          description: 'Part of the window title, as it appears on screen.',
          required: true,
          maxLength: 120,
        },
      },
      permission: 'DESKTOP_CONTROL',
      confirmation: 'none',
      reversible: true,
      appliesTo: [],
      describe: (params) => `Bring the window matching "${readString(params, 'title')}" forward.`,
      run: async (params) => {
        const title = readString(params, 'title').trim();
        // A blank or near-blank match would take the first visible window on
        // the desktop, which nobody asked for. Checked here and again in the
        // shell, because a check that only exists in the caller is not a gate.
        if (title.length < 2) {
          throw new VictorError(
            'VALIDATION_FAILED',
            'Say which window - at least two characters of its title.',
            { technical: 'computer.focusWindow called with a title under two characters.' },
          );
        }
        const focused = await requireShell(invoke)<string>('computer_focus_window', { title });
        // The title Windows actually raised, not the one asked for: matching
        // is loose, so saying which window was chosen is the only way the user
        // can tell it chose the right one.
        return { message: `Brought "${focused}" to the front.`, data: { focused } };
      },
    },

    /**
     * The windows open on the desktop.
     *
     * Handles, not titles. `computer.focusWindow` matches a title substring,
     * which is right for "bring up my browser" and wrong for moving one: a
     * hand dragging a window issues many calls a second, and re-matching a
     * substring each time can land on a different window between frames. A
     * handle names one window or no window.
     *
     * The handle is opaque here and validated in the shell before use - it
     * crosses into the web view as a number, so it comes back as a number
     * anyone could have written.
     */
    {
      id: 'computer.listWindows',
      label: 'List open windows',
      group: 'desktop',
      summary: 'The ordinary windows open on the desktop, with their positions.',
      parameters: {},
      permission: 'DESKTOP_CONTROL',
      discloses: () => 'the titles of your open windows',
      confirmation: 'none',
      reversible: true,
      appliesTo: [],
      describe: () => 'List the windows open on the desktop.',
      run: async () => {
        const windows = await requireShell(invoke)<DesktopWindow[]>('computer_list_windows');
        return {
          message:
            windows.length === 0
              ? 'No ordinary windows are open.'
              : `${windows.length} ${windows.length === 1 ? 'window' : 'windows'} open.`,
          data: { windows },
        };
      },
    },

    /**
     * Move and resize in one action, because they are one call in Win32 and
     * splitting them would make a drag that also resizes flicker.
     *
     * Not confirmed. Moving a window is visible the instant it happens and
     * undone by moving it back, and a confirmation dialog in the middle of a
     * drag would be worse than the thing it was guarding against. The shell
     * clamps the result so a window cannot be put somewhere it can no longer
     * be grabbed.
     */
    {
      id: 'computer.placeWindow',
      label: 'Move or resize a window',
      group: 'desktop',
      summary: 'Put a window at a position and size, by the handle a listing gave.',
      parameters: {
        id: { type: 'number', description: 'The window handle from a listing.', required: true },
        x: { type: 'number', description: 'Left edge, in desktop pixels.', required: true },
        y: { type: 'number', description: 'Top edge, in desktop pixels.', required: true },
        width: { type: 'number', description: 'Width in pixels.', required: true, min: 1 },
        height: { type: 'number', description: 'Height in pixels.', required: true, min: 1 },
      },
      permission: 'DESKTOP_CONTROL',
      confirmation: 'none',
      reversible: true,
      appliesTo: [],
      describe: () => 'Move a window on the desktop.',
      run: async (params) => {
        const id = readNumber(params, 'id');
        const x = readNumber(params, 'x');
        const y = readNumber(params, 'y');
        const width = readNumber(params, 'width');
        const height = readNumber(params, 'height');
        await requireShell(invoke)<void>('computer_place_window', { id, x, y, width, height });
        // What was asked for, not what Windows settled on: the shell clamps,
        // so saying "moved to x, y" here could be untrue. The caller reads
        // the real position from the next listing.
        return { message: 'Moved the window.', data: { id } };
      },
    },

    {
      id: 'computer.setWindowState',
      label: 'Minimise or maximise a window',
      group: 'desktop',
      summary: 'Minimise, maximise or restore a window by its handle.',
      parameters: {
        id: { type: 'number', description: 'The window handle from a listing.', required: true },
        state: {
          type: 'string',
          description: 'What the window should become.',
          required: true,
          options: ['restored', 'minimised', 'maximised'],
        },
      },
      permission: 'DESKTOP_CONTROL',
      confirmation: 'none',
      reversible: true,
      appliesTo: [],
      describe: (params) => `Set a window to ${readString(params, 'state')}.`,
      run: async (params) => {
        const id = readNumber(params, 'id');
        const state = readString(params, 'state');
        await requireShell(invoke)<void>('computer_set_window_state', { id, state });
        return { message: `Window ${state}.`, data: { id, state } };
      },
    },

    {
      id: 'computer.copyToClipboard',
      label: 'Copy to the clipboard',
      group: 'system',
      summary: 'Put text on this computer\u2019s clipboard.',
      parameters: {
        text: {
          type: 'string',
          description: 'The text to copy.',
          required: true,
          maxLength: 100_000,
        },
      },
      permission: 'SYSTEM_ACTIONS',
      confirmation: 'none',
      // The previous clipboard contents are gone, and nothing here can put
      // them back. Flagged rather than described as reversible.
      reversible: false,
      appliesTo: [],
      describe: (params) => {
        const text = readString(params, 'text');
        const preview = text.length > 40 ? `${text.slice(0, 40)}\u2026` : text;
        // The text itself, because the confirmation is the last chance to see
        // what is about to replace what is on the clipboard.
        return `Copy "${preview}" to the clipboard.`;
      },
      run: async (params) => {
        const board = clipboard();
        if (!board) {
          throw new VictorError(
            'CAPABILITY_UNAVAILABLE',
            'This build cannot reach the clipboard.',
            { technical: 'navigator.clipboard is absent.' },
          );
        }
        const text = readString(params, 'text');
        try {
          await board.writeText(text);
        } catch (error) {
          // A refusal is the browser's, and saying so beats "failed".
          throw new VictorError(
            'CAPABILITY_UNAVAILABLE',
            'The clipboard refused the write. Windows or the web view blocked it.',
            { technical: `clipboard.writeText: ${String(error)}` },
          );
        }
        // The length, never the text. An action's outcome is logged.
        return { message: `Copied ${text.length} characters.`, data: { length: text.length } };
      },
    },

    {
      id: 'computer.readClipboard',
      label: 'Read the clipboard',
      group: 'system',
      summary: 'Read what is currently on this computer\u2019s clipboard.',
      parameters: {},
      permission: 'SYSTEM_ACTIONS',
      confirmation: 'none',
      reversible: true,
      appliesTo: [],
      /**
       * Named for what it is, in the confirmation.
       *
       * A clipboard holds whatever was last copied, which is routinely a
       * password, a key or someone else's private text. The user confirming
       * this should be told that rather than told "read the clipboard", which
       * sounds like nothing.
       */
      describe: () =>
        'Read the clipboard. It may hold a password or a key, if that is what you last copied.',
      run: async () => {
        const board = clipboard();
        if (!board) {
          throw new VictorError(
            'CAPABILITY_UNAVAILABLE',
            'This build cannot reach the clipboard.',
            { technical: 'navigator.clipboard is absent.' },
          );
        }
        let text: string;
        try {
          text = await board.readText();
        } catch (error) {
          throw new VictorError(
            'CAPABILITY_UNAVAILABLE',
            'The clipboard refused to be read. Windows or the web view blocked it.',
            { technical: `clipboard.readText: ${String(error)}` },
          );
        }
        // The text goes to the caller in `data` and the message carries only
        // its size, because the runner logs the message.
        return {
          message: text === '' ? 'The clipboard is empty.' : `Read ${text.length} characters.`,
          data: { text },
        };
      },
    },
  ];
}
