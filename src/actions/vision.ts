import { VictorError } from '../core/VictorError.js';
import type { SettingsManager } from '../settings/SettingsManager.js';
import type { VisionDesk } from '../vision/VisionDesk.js';
import type { ActionDefinition } from './action.js';
import { readString } from './action.js';

/** Asking before a picture leaves this computer, with the picture beside the question. */
export function visionActions({ vision, settings }: { vision: () => VisionDesk; settings: SettingsManager }): ActionDefinition[] {
  return [{
    id: 'picture.send', label: 'Send this picture', group: 'media', internal: true, permission: null, confirmation: 'none', reversible: true, appliesTo: [],
    summary: 'Ask before a picture is sent to a model.',
    parameters: { id: { type: 'string', required: true, maxLength: 60, description: 'The picture.' }, to: { type: 'string', required: true, maxLength: 120, description: 'The model.' } },
    describe: (params) => {
      const it = vision().picture(readString(params, 'id'));
      return `To ${readString(params, 'to')}, so that Victor can say what is in it. ${it === null ? '' : `This is all that would go: ${it.width} by ${it.height}, about ${Math.max(1, Math.round(it.bytes / 1024)).toLocaleString('en')} KB. `}Where and when it was taken is not in it.`;
    },
    shows: (params) => vision().picture(readString(params, 'id'))?.address ?? null,
    escalate: () => (settings.get('pictureSharing') === 'ask' ? 'always' : 'none'),
    standing: { label: 'Yes, and stop asking', remember: () => settings.set('pictureSharing', 'always') },
    run: async () => {
      if (settings.get('pictureSharing') === 'never') throw new VictorError('PERMISSION_DENIED', 'Sending pictures is switched off in Settings, under Privacy.', { technical: 'pictureSharing is never' });
      return { message: 'Agreed.' };
    },
  }];
}
