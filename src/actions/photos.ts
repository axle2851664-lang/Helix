import type { PhotoDesk } from '../photos/PhotoDesk.js';
import type { ActionDefinition } from './action.js';
import { optionalString, readString } from './action.js';

/** Their own pictures, for a model that is asked about them. */
export function photoActions({ desk }: { desk: PhotoDesk }): ActionDefinition[] {
  const words = { type: 'string' as const, required: false, maxLength: 200, description: 'What is in them, and when: "the beach june 2023", "dogs last summer", "2019". Leave it out for all.' };
  return [{
    id: 'photos.work', label: 'Work with their photos', group: 'files', permission: 'FILES_READ', confirmation: 'none', reversible: true, appliesTo: [],
    summary: 'The pictures on this computer. "scan" looks through their folders and finds when each was taken. "find" finds them by time, place, camera or what is in them, and shows them. "when" says when one file was taken. "understand" looks at what is in them and writes it down, which asks the person first. Use it for anything about their own photos or pictures.',
    parameters: { do: { type: 'string', required: true, options: ['scan', 'find', 'when', 'understand'], description: 'What to do.' }, words, name: { type: 'string', required: false, maxLength: 260, description: 'For "when": the name of the file.' } },
    describe: (params) => `${{ scan: 'Look through your pictures', find: 'Find pictures', when: 'See when a picture was taken', understand: 'Look at what is in your pictures' }[readString(params, 'do')] ?? 'Your pictures'}${optionalString(params, 'words') === undefined ? '' : `: ${optionalString(params, 'words')}`}.`,
    run: async (params) => {
      const what = readString(params, 'do');
      const said = optionalString(params, 'words') ?? '';
      return { message: await desk.does(what === 'scan' ? { do: 'scan' } : what === 'when' ? { do: 'when', name: optionalString(params, 'name') ?? said } : what === 'understand' ? { do: 'understand', words: said } : { do: 'find', words: said, end: null }) };
    },
  }];
}
