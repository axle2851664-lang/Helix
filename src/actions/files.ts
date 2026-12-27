import { VictorError } from '../core/VictorError.js';
import type { ActionDefinition, ActionParams } from './action.js';
import { readString } from './action.js';
import type { FileCatalogueStore } from '../vault/FileCatalogueStore.js';
import { findFiles, isConfident } from '../vault/findFile.js';

/**
 * Finding and opening a file by describing it.
 *
 * Vice: "if i say 'bring up my passport' he will (if its on my
 * computer)". That is two separate problems - knowing the file exists,
 * and being sure enough to open it - and the second is where this has
 * to be careful.
 *
 * OPENING THE WRONG FILE IS NOT A SMALL MISTAKE. It puts a document on
 * the screen, possibly while somebody else is looking at it. So a
 * close second match stops Victor and makes him ask. Finding nothing
 * is a disappointment; opening the wrong thing is a disclosure.
 */
export interface FileActionServices {
  catalogue: FileCatalogueStore;
  /**
   * Told when Victor refuses to choose, so the status engine can
   * raise a review. Absent in tests that do not exercise it.
   */
  bus?: { emit: (name: 'REVIEW_REQUIRED', payload: { subsystem: string; what: string; options: number }) => void };
  /** Opens a path with the system's default application. */
  open: (path: string) => Promise<void>;
  /** Puts files in the Recycle Bin, and says which went and which did not. */
  recycle?: (paths: readonly string[]) => Promise<{ done: readonly string[]; left: ReadonlyArray<readonly [string, string]> }>;
}

const MOST_AT_ONCE = 200;
const nameOf = (path: string) => path.split(/[\\/]/).pop() ?? path;
const folderOf = (path: string) => path.replace(/[\\/][^\\/]*$/, '');
const readPaths = (params: ActionParams): string[] => {
  const { paths } = params;
  return Array.isArray(paths) ? [...new Set(paths.filter((path): path is string => typeof path === 'string' && path.trim() !== ''))] : [];
};

function describeSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${Math.round(bytes / (1024 * 1024))} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} bytes`;
}

export function fileActions(services: FileActionServices): ActionDefinition[] {
  const { catalogue, open, bus, recycle } = services;

  return [
    {
      id: 'files.find',
      label: 'Find a file',
      group: 'files',
      summary:
        'Find files on this computer by describing them, such as "passport" or "tax return 2024". Reports what was found without opening anything.',
      parameters: {
        description: {
          type: 'string',
          required: true,
          description: 'How the person referred to the file, in their words.',
        },
      },
      permission: 'FILES_READ',
      confirmation: 'none',
      reversible: true,
      appliesTo: ['none', 'panel'],
      describe: (params) => `Look for ${readString(params, 'description')}.`,
      run: async (params) => {
        const description = readString(params, 'description').trim();
        await catalogue.ensure();
        const state = catalogue.state;
        const matches = findFiles(description, state.files);

        if (matches.length === 0) {
          return {
            // The truncation is said here rather than kept quiet,
            // because "not found" from a partial scan is not the same
            // claim as "not found" from a complete one.
            message:
              `Nothing on this computer matches "${description}".` +
              (state.truncated ? ' Note that the scan hit its limit, so this is not everything.' : ''),
            data: [],
          };
        }

        return {
          message: matches
            .map((match) => `${match.file.fileName} (${describeSize(match.file.sizeBytes)}) - ${match.file.path}`)
            .join('\n'),
          data: matches.map((match) => match.file),
        };
      },
    },

    {
      id: 'files.open',
      label: 'Open a file',
      group: 'files',
      summary:
        'Find a file by description and open it in whatever application normally opens it. Use this for "bring up my passport" or "open my tax return". If several files match closely, it asks which rather than guessing.',
      parameters: {
        description: {
          type: 'string',
          required: true,
          description: 'How the person referred to the file, in their words.',
        },
      },
      permission: 'FILES_READ',
      confirmation: 'none',
      reversible: true,
      appliesTo: ['none', 'panel'],
      describe: (params) => `Open ${readString(params, 'description')}.`,
      run: async (params) => {
        const description = readString(params, 'description').trim();
        await catalogue.ensure();
        const state = catalogue.state;
        const matches = findFiles(description, state.files);

        if (matches.length === 0) {
          throw new VictorError(
            'NOT_FOUND',
            `I could not find anything matching "${description}" in the folders you have given me.` +
              (state.truncated ? ' The scan hit its limit, so it may exist outside what I managed to list.' : ''),
          );
        }

        /*
          Asking, rather than opening the better-scoring one. With "tax
          return 2023" and "tax return 2024" both present, a coin flip
          puts the wrong year on screen and nothing tells the person it
          happened.
        */
        if (!isConfident(matches)) {
          /*
            A real ambiguity, detected rather than assumed: several
            files match closely enough that picking one would be a
            coin flip. This is the honest source for a review code.
          */
          bus?.emit('REVIEW_REQUIRED', {
            subsystem: 'files',
            what: `more than one file matches "${description}"`,
            options: matches.length,
          });

          return {
            message:
              `More than one of your files matches "${description}". Which one?\n` +
              matches
                .slice(0, 5)
                .map((match) => `${match.file.fileName} - ${match.file.path}`)
                .join('\n'),
            data: matches.slice(0, 5).map((match) => match.file),
          };
        }

        const chosen = matches[0]!.file;
        await open(chosen.path);
        return { message: `Opening ${chosen.fileName}.`, data: chosen };
      },
    },

    {
      id: 'files.openPath',
      label: 'Open a file by its exact path',
      group: 'files',
      summary:
        'Open a file whose full path is already known, for example one that files.find just reported. Use files.open instead when working from a description.',
      parameters: {
        path: { type: 'string', required: true, description: 'The full path of the file.' },
      },
      permission: 'FILES_READ',
      confirmation: 'none',
      reversible: true,
      appliesTo: ['none', 'panel'],
      describe: (params) => `Open ${readString(params, 'path')}.`,
      run: async (params) => {
        const path = readString(params, 'path').trim();
        if (path === '') {
          throw new VictorError('VALIDATION_FAILED', 'There is no path to open.');
        }

        /*
          No root check here, deliberately. The shell does it, against
          the same folder list, and it is the only check that cannot
          be bypassed by whoever calls this. Repeating it here would
          be a second copy of a rule that must never disagree with
          itself.
        */
        await open(path);
        return { message: `Opening ${path.split(/[\\/]/).pop() ?? path}.`, data: { path } };
      },
    },

    ...(recycle === undefined ? [] : [{
      id: 'files.recycle',
      label: 'Delete files',
      group: 'files' as const,
      summary:
        'Move files to the Recycle Bin, by their exact paths, such as ones files.find reported. The person is asked every time. Never use it unless they asked for these files to be deleted.',
      parameters: {
        paths: { type: 'string[]' as const, required: true, description: 'The full path of each file.' },
      },
      permission: 'FILES_DELETE' as const,
      // However Victor is set up. There is no quick way to lose a file.
      confirmation: 'always' as const,
      reversible: true,
      appliesTo: ['file' as const],
      // Every one of them by name, where that can be read, and never only a number.
      describe: (params: ActionParams) => {
        const paths = readPaths(params);
        const named = paths.slice(0, 12).map((path) => `${nameOf(path)}, in ${folderOf(path)}`);
        if (paths.length === 1) return `Move ${named[0] ?? 'it'} to the Recycle Bin.`;
        return `Move ${paths.length} files to the Recycle Bin:\n${named.join('\n')}${paths.length > named.length ? `\nand ${paths.length - named.length} more` : ''}`;
      },
      run: async (params: ActionParams) => {
        const paths = readPaths(params);
        if (paths.length === 0) throw new VictorError('VALIDATION_FAILED', 'There is nothing to delete.');
        if (paths.length > MOST_AT_ONCE) throw new VictorError('VALIDATION_FAILED', `That is ${paths.length} files. I delete at most ${MOST_AT_ONCE} at a time.`);
        const { done, left } = await recycle(paths);
        catalogue.forget(done);
        const went = done.length === 0 ? '' : done.length === 1 ? `${nameOf(done[0] ?? '')} is in the Recycle Bin.` : `${done.length} files are in the Recycle Bin.`;
        const stayed = left.slice(0, 4).map(([path, why]) => `${nameOf(path)} was not deleted. ${why}`).join(' ');
        if (done.length === 0) throw new VictorError('INTERNAL', stayed || 'Nothing was deleted.');
        return { message: `${went}${stayed === '' ? '' : ` ${stayed}`}`, data: { done, left } };
      },
    }]),

    {
      id: 'files.rescan',
      label: 'Look for new files',
      group: 'files',
      summary:
        'Scan the configured folders again. Use when the person has just added or renamed a file and Victor cannot see it.',
      parameters: {},
      permission: 'FILES_READ',
      confirmation: 'none',
      reversible: true,
      appliesTo: ['none', 'panel'],
      describe: () => 'Scan your folders again.',
      run: async () => {
        await catalogue.refresh();
        const state = catalogue.state;
        return {
          message:
            state.scannedAt === null
              ? 'That scan did not complete, so Victor still has the previous list.'
              : `${state.files.length} file${state.files.length === 1 ? '' : 's'} in your folders.` +
                (state.truncated ? ' That is as many as Victor lists in one go, so there may be more.' : ''),
          data: { count: state.files.length, truncated: state.truncated },
        };
      },
    },
  ];
}
