import { stuffNamed, type SolidDesk } from '../solid/SolidDesk.js';
import type { ActionDefinition } from './action.js';
import { optionalString, readString } from './action.js';

/** Things in 3D, for a model that is asked to show or to make one. */
export function solidActions({ desk }: { desk: SolidDesk }): ActionDefinition[] {
  return [{
    id: 'solid.work', label: 'Work with things in 3D', group: 'workspace', permission: 'FILES_READ', confirmation: 'none', reversible: true, appliesTo: [],
    summary: 'The Victor 3D screen. "make" designs a new object out of simple shapes from a description, which can be 3D printed. "change" changes the one that was designed. "show" opens a GLB, glTF, OBJ, STL or PLY file by its name, from Victor\'s Files or the computer. "size" makes it so large. "measure" says how large it is. "weigh" says what it would weigh in a material. "material", "look" and "cut" change how it is seen. "check" says whether it can be printed. "save" keeps it in Victor\'s Files, and "download" puts it on the computer. Use it for 3D models and 3D printing, and never for molecules.',
    parameters: {
      do: { type: 'string', required: true, options: ['open', 'make', 'change', 'show', 'size', 'measure', 'weigh', 'material', 'look', 'cut', 'whole', 'spin', 'still', 'check', 'save', 'download'], description: 'What to do.' },
      what: { type: 'string', required: false, maxLength: 500, description: 'For "make": what it is, with its sizes and what it is for. For "change": what to change. For "show": the name of the file. For "weigh" and "material": the material, such as steel. For "look": real, clay, wire or glass.' },
      mm: { type: 'number', required: false, description: 'For "size": how many millimetres its longest side is to be.' },
      kind: { type: 'string', required: false, options: ['stl', 'glb'], description: 'For "save" and "download": stl for printing, glb to keep its colours.' },
    },
    describe: (params) => `${{ make: 'Design in 3D', change: 'Change the 3D model', show: 'Open in 3D', save: 'Keep the 3D model', download: 'Save the 3D model on this computer' }[readString(params, 'do')] ?? 'Work with the 3D model'}${optionalString(params, 'what') === undefined ? '' : `: ${optionalString(params, 'what')}`}.`,
    run: async (params) => {
      const what = readString(params, 'do');
      const words = optionalString(params, 'what') ?? '';
      const kind = optionalString(params, 'kind') === 'glb' ? 'glb' as const : 'stl' as const;
      if (['make', 'change', 'show', 'material'].includes(what) && words === '') return { message: 'Say what, in "what".' };
      if (what === 'download') { try { return { message: await desk.save(kind, 'computer') }; } catch (error) { return { message: error instanceof Error ? error.message : 'It could not be saved.' }; } }
      if (what === 'size' && typeof params['mm'] !== 'number') return { message: 'Say how large, in "mm".' };
      if (what === 'material' && stuffNamed(words) === null) return { message: `I have no ${words} to show it in. Try steel, oak, glass or PLA plastic.` };
      const said = await desk.does(
        what === 'make' ? { do: 'make', what: words } : what === 'change' ? { do: 'change', what: words } : what === 'show' ? { do: 'show', name: words } : what === 'size' ? { do: 'size', mm: params['mm'] as number, axis: null } : what === 'measure' ? { do: 'big' } : what === 'weigh' ? { do: 'weigh', stuff: words === '' ? null : words } : what === 'material' ? { do: 'stuff', stuff: words }
          : what === 'look' ? { do: 'style', style: words === 'clay' || words === 'wire' || words === 'glass' ? words : 'real' } : what === 'cut' || what === 'whole' ? { do: 'cut', on: what === 'cut' } : what === 'spin' || what === 'still' ? { do: 'spin', on: what === 'spin' } : what === 'check' ? { do: 'print' } : what === 'save' ? { do: 'save', kind } : { do: 'open' });
      return { message: said ?? 'That could not be done.' };
    },
  }];
}
