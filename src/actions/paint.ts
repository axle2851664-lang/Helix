import { PRICE } from '../images/painting.js';
import type { PaintDesk } from '../images/PaintDesk.js';
import type { ActionDefinition } from './action.js';
import { optionalString, readString } from './action.js';

/** Pictures that are made, for a model that is asked for one. */
export function paintActions({ desk }: { desk: () => PaintDesk }): ActionDefinition[] {
  return [{
    // Money, so it is asked every time, and there is no way to stop it asking.
    id: 'picture.paint', label: 'Paint this for money', group: 'media', internal: true, permission: null, confirmation: 'always', reversible: false, appliesTo: [],
    summary: 'Ask before a picture is painted by Mistral, which costs money.',
    parameters: { what: { type: 'string', required: true, maxLength: 1_000, description: 'What is to be painted.' } },
    describe: (params) => `Mistral would paint \u201c${readString(params, 'what')}\u201d. It costs ${PRICE} on your own Mistral account. The words go to Mistral, and nothing else does.`,
    run: async () => ({ message: 'Agreed.' }),
  }, {
    id: 'picture.make', label: 'Draw or edit a picture', group: 'media', permission: null, confirmation: 'none', reversible: true, appliesTo: [],
    summary: 'The Pictures screen. "draw" makes an illustration out of shapes, for next to nothing. "paint" has Mistral make one like a photograph or a painting, which costs money and asks the person first: use it only when they want it realistic. "edit" changes the picture that is open, in words such as "brighter", "black and white", "square" or "turn it right". "save" keeps it in Victor\'s Files, and "download" puts it on the computer. Never say that there is a picture unless this said so.',
    parameters: { do: { type: 'string', required: true, options: ['draw', 'paint', 'edit', 'save', 'download'], description: 'What to do.' }, what: { type: 'string', required: false, maxLength: 800, description: 'For "draw" and "paint": all that should be in it, and its style. For "edit": what to change.' } },
    describe: (params) => `${{ draw: 'Draw', paint: 'Paint', edit: 'Change the picture', save: 'Keep the picture', download: 'Save the picture on this computer' }[readString(params, 'do')] ?? 'Work with the picture'}${optionalString(params, 'what') === undefined ? '' : `: ${optionalString(params, 'what')}`}.`,
    run: async (params) => {
      const what = readString(params, 'do');
      const words = optionalString(params, 'what') ?? '';
      const it = desk();
      if (what === 'save' || what === 'download') { try { return { message: await it.save(what === 'save' ? 'files' : 'computer') }; } catch (error) { return { message: error instanceof Error ? error.message : 'It could not be saved.' }; } }
      if (words === '') return { message: 'Say what, in "what".' };
      if (what === 'edit') { const was = it.showing; it.showing = true; const said = await it.answer(/^(?:make|turn|rotate|flip|crop|invert|blur|sharpen|undo|more|less)/i.test(words) ? words : `make it ${words}`); it.showing = was; return { message: said ?? 'I can make it brighter, warmer, sharper, black and white, turned, flipped or cut to shape. I cannot put things in it or take them out.' }; }
      return { message: await it.answer(what === 'paint' ? `paint a picture of ${words}` : `draw a picture of ${words}`) ?? 'That did not work.' };
    },
  }];
}
