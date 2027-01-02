import { VictorError } from '../core/VictorError.js';
import type { SpatialObject, SpatialScene } from '../spatial/SpatialScene.js';
import { canPlay, pause, play, playing } from '../spatial/live.js';
import type { StageAsked, Where } from '../spatial/ask.js';
import type { SpatialDesk } from '../spatial/SpatialDesk.js';
import type { ActionDefinition } from './action.js';
import { readString } from './action.js';

/**
 * What can be done to an object on the spatial stage (spec 4, 5, 12).
 *
 * These are bound to the one scene that there is, which stays when the screen is
 * left. The palm-out menu asks the registry "what applies to this?" rather than
 * carrying its own hardcoded list - which is the specification's rule that only
 * compatible actions are shown, made true rather than asserted.
 *
 * The specification's menu also names Open, Close, Minimize, Pin, Share, Save,
 * Rename, Send to Victor and Export. None of those is here, because none of
 * them does anything to a stage object today. An action registered here would
 * appear in the menu and be clickable, and a menu item that does nothing is
 * worse than a missing one.
 */

function objectOr404(scene: SpatialScene, id: string): SpatialObject {
  const object = scene.get(id);
  if (!object) {
    throw new VictorError('NOT_FOUND', 'That object is no longer on the stage.', {
      technical: `No spatial object with id ${id}`,
    });
  }
  return object;
}

const objectIdParam = {
  objectId: {
    type: 'string' as const,
    description: 'Which object on the stage.',
    required: true,
    maxLength: 100,
  },
};

/** What only some of them can have done to them is not offered for the others. */
export const fits = (action: ActionDefinition, object: SpatialObject): boolean => (action.id === 'spatial.openSource' ? object.sourceUrl !== undefined : action.id === 'spatial.play' ? canPlay(object.live) : true);
const alone = (scene: SpatialScene) => ({ toggle: (id: string) => { const live = scene.get(id)?.live; if (live === undefined) return false; if (playing(live)) pause(live); else play(live); return playing(live); } });

export function spatialActions(scene: SpatialScene, hooks: { readonly toggle: (id: string) => boolean } = alone(scene)): ActionDefinition[] {
  const nameOf = (id: string): string => scene.get(id)?.label ?? 'that object';

  return [
    {
      id: 'spatial.duplicate',
      label: 'Duplicate',
      group: 'workspace',
      summary: 'Make a copy of an object on the stage.',
      parameters: objectIdParam,
      permission: null,
      confirmation: 'none',
      reversible: true,
      appliesTo: ['spatial-object'],
      describe: (params) => `Duplicate "${nameOf(readString(params, 'objectId'))}".`,
      run: async (params) => {
        const id = readString(params, 'objectId');
        objectOr404(scene, id);
        const copy = scene.duplicate(id);
        if (!copy) throw new VictorError('INTERNAL', 'That could not be duplicated.');
        return { message: `Duplicated "${copy.label}".`, data: { objectId: copy.id } };
      },
    },

    {
      id: 'spatial.delete',
      label: 'Delete',
      group: 'workspace',
      summary: 'Take an object off the stage.',
      parameters: objectIdParam,
      permission: null,
      // The specification's own example of an action that must be confirmed,
      // and the reason the dwell exists: a gesture must not be one slip away
      // from destroying an arrangement.
      confirmation: 'destructive',
      // Nothing puts it back where it was. The file is untouched, but the
      // position, size and rotation are gone.
      reversible: false,
      appliesTo: ['spatial-object'],
      describe: (params) =>
        // Says exactly how far the deletion reaches. Someone who reads this as
        // "my photo is being deleted" would answer a different question from
        // the one being asked.
        `Take "${nameOf(readString(params, 'objectId'))}" off the stage. The file itself is not deleted.`,
      run: async (params) => {
        const id = readString(params, 'objectId');
        const object = objectOr404(scene, id);
        scene.remove(id);
        return { message: `"${object.label}" is off the stage.` };
      },
    },

    {
      id: 'spatial.openSource',
      label: 'Open source',
      group: 'workspace',
      summary: "Open the page an image came from, in the system browser.",
      parameters: objectIdParam,
      permission: null,
      confirmation: 'none',
      reversible: true,
      // Only offered for objects that carry a page. An image on the stage with
      // no source is one Victor cannot credit, and a menu item that does
      // nothing is worse than a missing one.
      appliesTo: ['spatial-object'],
      describe: (params) => {
        const object = scene.get(readString(params, 'objectId'));
        return object?.sourceUrl === undefined
          ? 'This one has no source page to open.'
          : `Open ${object.sourceUrl}`;
      },
      run: async (params) => {
        const object = objectOr404(scene, readString(params, 'objectId'));
        if (object.sourceUrl === undefined) {
          throw new VictorError('NOT_FOUND', 'That image did not come with a source page.');
        }
        // Opened in the browser rather than inside Victor: a page fetched into
        // the app is a page whose scripts run next to your notes.
        window.open(object.sourceUrl, '_blank', 'noopener,noreferrer');
        return { message: `Opened ${object.sourceUrl}` };
      },
    },

    {
      id: 'spatial.bringToFront',
      label: 'Bring to front',
      group: 'workspace',
      summary: 'Put an object in front of the others.',
      parameters: objectIdParam,
      permission: null,
      confirmation: 'none',
      reversible: true,
      appliesTo: ['spatial-object'],
      describe: (params) => `Bring "${nameOf(readString(params, 'objectId'))}" to the front.`,
      run: async (params) => {
        const id = readString(params, 'objectId');
        const object = objectOr404(scene, id);
        scene.bringToFront(id);
        return { message: `"${object.label}" is at the front.` };
      },
    },

    {
      id: 'spatial.sendToBack',
      label: 'Send to back',
      group: 'workspace',
      summary: 'Put an object behind all of the others.',
      parameters: objectIdParam,
      permission: null,
      confirmation: 'none',
      reversible: true,
      appliesTo: ['spatial-object'],
      describe: (params) => `Send "${nameOf(readString(params, 'objectId'))}" all the way to the back.`,
      run: async (params) => {
        const id = readString(params, 'objectId');
        const object = objectOr404(scene, id);
        scene.sendToBack(id);
        return { message: `"${object.label}" is at the back.` };
      },
    },

    {
      id: 'spatial.play',
      label: 'Play or pause',
      group: 'workspace',
      summary: 'Set a simulation on the stage going, or hold it still.',
      parameters: objectIdParam,
      permission: null,
      confirmation: 'none',
      reversible: true,
      appliesTo: ['spatial-object'],
      describe: (params) => `Play or pause "${nameOf(readString(params, 'objectId'))}".`,
      run: async (params) => {
        const object = objectOr404(scene, readString(params, 'objectId'));
        if (!canPlay(object.live)) throw new VictorError('VALIDATION_FAILED', 'There is nothing in that to play.');
        const goes = hooks.toggle(object.id);
        return { message: goes ? `"${object.label}" is going.` : `"${object.label}" is paused.` };
      },
    },

    {
      id: 'spatial.resetSize',
      label: 'Reset size',
      group: 'workspace',
      summary: 'Return an object to its natural size and rotation.',
      parameters: objectIdParam,
      permission: null,
      confirmation: 'none',
      reversible: true,
      appliesTo: ['spatial-object'],
      describe: (params) =>
        `Return "${nameOf(readString(params, 'objectId'))}" to its natural size and rotation.`,
      run: async (params) => {
        const id = readString(params, 'objectId');
        const object = objectOr404(scene, id);
        scene.resetSize(id);
        return { message: `"${object.label}" is back to its natural size.` };
      },
    },
  ];
}

/** The whole stage, for a model that is asked to put something on it or to do something to what is there. */
export function stageActions(desk: () => SpatialDesk): ActionDefinition[] {
  return [
    {
      id: 'spatial.clear', label: 'Clear the stage', group: 'workspace', summary: 'Take everything off the stage in Spatial.', parameters: {}, permission: null,
      confirmation: 'destructive', reversible: false, appliesTo: [],
      describe: () => { const many = desk().scene.objects.length; return `Take ${many === 1 ? 'the one thing' : `all ${many} things`} off the stage. No file is deleted.`; },
      run: async () => { const many = desk().scene.objects.length; desk().scene.clear(); return { message: many === 0 ? 'There was nothing on the stage.' : 'The stage is empty.' }; },
    },
    {
      id: 'spatial.work', label: 'Work on the Spatial stage', group: 'workspace', permission: 'FILES_READ', confirmation: 'none', reversible: true, appliesTo: [],
      summary: 'The Spatial screen, where 3D models, molecules, simulations and pictures stand in front of the camera and are moved by hand. "put" puts something there: a molecule by its name, a 3D model or picture from Files, or what is open on the 3D, Molecular or Pictures screen. "make" designs, draws or simulates something first and then puts it there. "smaller" and "bigger" go by steps of 15, 30, 45 and 60 per cent of its original size. "size" makes it exactly so many per cent of that. "back" and "front" send it all the way, "layer back" and "layer forward" one layer. Also "turn", "spin", "still", "move", "play", "pause", "again", "remove", "copy", "reset", and "list".',
      parameters: {
        do: { type: 'string', required: true, options: ['put', 'make', 'smaller', 'bigger', 'size', 'reset', 'back', 'front', 'layer back', 'layer forward', 'turn', 'spin', 'still', 'move', 'play', 'pause', 'again', 'remove', 'copy', 'list'], description: 'What to do.' },
        what: { type: 'string', required: false, maxLength: 300, description: 'For "put": the name of what to put there, or "this" for what is open now. For "make": a whole sentence, such as "make a 3D mug" or "simulate salt in water". For all others: the name of the thing on the stage, left out for the selected one.' },
        percent: { type: 'number', required: false, description: 'For "size": how large, in per cent of its original size. For "turn": how many degrees.' },
        where: { type: 'string', required: false, options: ['left', 'right', 'up', 'down', 'middle', 'top left', 'top right', 'bottom left', 'bottom right'], description: 'For "move".' },
      },
      describe: (params) => `${{ put: 'Put in Spatial', make: 'Make, and put in Spatial', remove: 'Take off the stage' }[readString(params, 'do')] ?? 'Change what is in Spatial'}${typeof params['what'] === 'string' && params['what'] !== '' ? `: ${params['what']}` : ''}.`,
      run: async (params) => {
        const what = readString(params, 'do');
        const name = typeof params['what'] === 'string' ? params['what'] : '';
        const much = typeof params['percent'] === 'number' ? params['percent'] : null;
        const stage = desk();
        if (what === 'list') return { message: stage.scene.objects.length === 0 ? 'Nothing is on the stage.' : await stage.does({ kind: 'order' }) };
        if (what === 'put') return { message: await stage.does({ kind: 'put', what: name === '' ? 'this' : name, make: false, plainly: true }) };
        if (what === 'make') return { message: name === '' ? 'Say what to make, in "what".' : await stage.does({ kind: 'put', what: name, make: true, plainly: true }) };
        if (stage.scene.objects.length === 0) return { message: 'Nothing is on the stage.' };
        if (what === 'size' && (much === null || much <= 0)) return { message: 'Say how large, in "percent".' };
        const it: StageAsked = what === 'smaller' ? { do: 'size', way: -1 } : what === 'bigger' ? { do: 'size', way: 1 } : what === 'size' ? { do: 'times', by: (much ?? 100) / 100 } : what === 'reset' ? { do: 'reset' }
          : what === 'back' || what === 'front' ? { do: 'layer', to: what } : what === 'layer back' ? { do: 'shift', way: -1 } : what === 'layer forward' ? { do: 'shift', way: 1 }
          : what === 'turn' ? { do: 'turn', round: ((much ?? 45) * Math.PI) / 180, over: 0, flat: ((much ?? 45) * Math.PI) / 180 } : what === 'spin' || what === 'still' ? { do: 'spin', on: what === 'spin' }
          : what === 'move' ? { do: 'move', to: (typeof params['where'] === 'string' ? params['where'] : 'middle') as Where, some: false } : what === 'play' ? { do: 'play' } : what === 'pause' ? { do: 'pause' } : what === 'again' ? { do: 'again' } : what === 'copy' ? { do: 'copy' } : { do: 'remove' };
        return { message: await stage.does({ kind: 'one', all: [{ it, what: name }] }) };
      },
    },
  ];
}

/** What the menu that a palm opens can hold. */
export const SPATIAL_ACTION_IDS: readonly string[] = [
  'spatial.duplicate',
  'spatial.delete',
  'spatial.openSource',
  'spatial.bringToFront',
  'spatial.sendToBack',
  'spatial.play',
  'spatial.resetSize',
];
