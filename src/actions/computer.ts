import { VictorError } from '../core/VictorError.js';
import type { ActionDefinition } from './action.js';
import { readString } from './action.js';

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

export function computerActions(services: ComputerActionServices): ActionDefinition[] {
  const { invoke, roots } = services;

  return [
    {
      id: 'computer.lock',
      label: 'Lock the screen',
      group: 'system',
      summary: 'Lock this computer, so it asks for your Windows password.',
      parameters: {},
      permission: 'SYSTEM_ACTIONS',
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
      group: 'system',
      summary: 'Open one of the applications Victor knows how to open.',
      parameters: {
        program: {
          type: 'string',
          description: 'Which application, by its key - not a path or a command.',
          required: true,
          maxLength: 40,
        },
      },
      permission: 'SYSTEM_ACTIONS',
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
      group: 'system',
      summary: 'Open a folder Victor is allowed to open, in File Explorer.',
      parameters: {
        path: {
          type: 'string',
          description: 'The folder or file to show.',
          required: true,
          maxLength: 500,
        },
      },
      permission: 'SYSTEM_ACTIONS',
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
  ];
}
