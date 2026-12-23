import { VictorError } from '../core/VictorError.js';
import type { EventBus } from '../core/EventBus.js';
import type { ActionDefinition } from './action.js';
import { readString } from './action.js';
import { WORKSPACE_LIST, WORKSPACES, resolveWorkspace } from '../ui/workspaces/registry.js';

/**
 * Opening and closing Victor's own screens by asking.
 *
 * You said: "open up anything, close anything, I want it to have access
 * to do that." The camera was one example; this is the rest of the
 * window.
 *
 * These ask rather than act. The action emits WORKSPACE_REQUESTED and the
 * shell moves; the kernel never holds a reference to the interface. That
 * keeps one owner of what is on screen, which matters here because the
 * sidebar, the gestures and now the model can all ask for the same thing.
 *
 * Naming is left to `resolveWorkspace`, which the sidebar and the router
 * already use - one list of names, so "open the models screen" means the
 * same thing however it was said.
 */

export interface WorkspaceActionServices {
  bus: EventBus;
}

/** The screens worth offering: the ones that actually exist. */
function openable(): string[] {
  return WORKSPACE_LIST.filter((entry) => entry.implemented).map((entry) => entry.title);
}

function openWorkspace({ bus }: WorkspaceActionServices): ActionDefinition {
  return {
    id: 'workspace.open',
    label: 'Open a screen',
    group: 'workspace',
    summary:
      'Open one of Victor\'s own screens, such as Settings, Conversations or ' +
      'the Notepad. Use the name the person said.',
    parameters: {
      name: {
        type: 'string',
        description: 'Which screen to open, e.g. "settings" or "conversations".',
        required: true,
        maxLength: 100,
      },
    },
    permission: null,
    confirmation: 'none',
    reversible: true,
    appliesTo: ['none', 'panel'],
    describe: (params) => `Open the ${readString(params, 'name')} screen.`,
    run: async (params) => {
      const asked = readString(params, 'name');
      const id = resolveWorkspace(asked);

      if (id === null) {
        throw new VictorError('NOT_FOUND', `There is no "${asked}" screen in Victor.`, {
          technical: `resolveWorkspace(${JSON.stringify(asked)}) returned null`,
        });
      }

      /*
        Refused rather than opened blank. Three screens are declared but
        not built, and navigating to one shows an empty panel - which
        reads as Victor having broken, not as the screen not existing yet.
      */
      const descriptor = WORKSPACES[id];
      if (!descriptor.implemented) {
        throw new VictorError('CAPABILITY_UNAVAILABLE', `${descriptor.title} is not built yet.`, {
          technical: `workspace ${id} has implemented: false`,
        });
      }

      bus.emit('WORKSPACE_REQUESTED', { workspace: id });
      return { message: `Opened ${descriptor.title}.`, data: { workspace: id } };
    },
  };
}

function closeWorkspace({ bus }: WorkspaceActionServices): ActionDefinition {
  return {
    id: 'workspace.close',
    label: 'Close the current screen',
    group: 'workspace',
    summary: 'Close whatever screen is open and go back to the home screen.',
    parameters: {},
    permission: null,
    confirmation: 'none',
    reversible: true,
    appliesTo: ['none', 'panel'],
    describe: () => 'Go back to the home screen.',
    run: async () => {
      // Home is where closing goes. There is no stack of screens to pop,
      // and inventing one here would disagree with the sidebar, which
      // moves between screens rather than into them.
      bus.emit('WORKSPACE_REQUESTED', { workspace: 'home' });
      return { message: 'Back to the home screen.', data: { workspace: 'home' } };
    },
  };
}

function listWorkspaces(): ActionDefinition {
  return {
    id: 'workspace.list',
    label: 'List the screens',
    group: 'workspace',
    summary: 'List the screens Victor can open, for when the person asks what there is.',
    parameters: {},
    permission: null,
    confirmation: 'none',
    reversible: true,
    appliesTo: ['none'],
    describe: () => 'List the screens Victor can open.',
    run: async () => {
      const names = openable();
      return { message: `Victor can open: ${names.join(', ')}.`, data: { screens: names } };
    },
  };
}

export function workspaceActions(services: WorkspaceActionServices): ActionDefinition[] {
  return [openWorkspace(services), closeWorkspace(services), listWorkspaces()];
}
