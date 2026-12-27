import type { Galaxy } from '../galaxy/Galaxy.js';
import { GOOGLE_SERVICES, ownHost } from '../galaxy/google.js';
import type { ActionDefinition } from './action.js';
import { readString } from './action.js';

const MOST = 15;

/**
 * Finding something the person keeps in Chrome, or a Google service.
 *
 * A model asks for what matches some words and is given only that. All of
 * somebody's bookmarks and habits are not a thing to hand over at once.
 */
export function libraryActions(galaxy: Galaxy): ActionDefinition[] {
  return [
    {
      id: 'chrome.library',
      label: 'Find a bookmark, a site or a Google service',
      group: 'knowledge',
      summary:
        "Look through the person's own Chrome bookmarks, the sites they go to most, and Google's services, for some words. Gives names and web addresses; open one with chrome.do go. Use it for \"open my bookmark about X\" or \"which Google services are there\".",
      parameters: { words: { type: 'string', required: true, maxLength: 200, description: 'What to look for, such as "maths". Say "google" for the list of Google services.' } },
      permission: 'BROWSER_CONTROL',
      confirmation: 'none',
      reversible: true,
      appliesTo: ['none'],
      describe: (params) => `Look for ${readString(params, 'words')} in your bookmarks and sites.`,
      discloses: () => 'the bookmarks and sites that match',
      run: async (params) => {
        await galaxy.look();
        const { chrome } = galaxy.state;
        const words = readString(params, 'words').toLowerCase().split(/\s+/).filter((word) => word !== '' && !/^(?:my|the|a|an|about|for|bookmarks?|sites?|services?)$/.test(word));
        if (words.length === 1 && words[0] === 'google') {
          const visits = new Map((chrome?.sites ?? []).map((site) => [site.host, site.visits]));
          return { message: GOOGLE_SERVICES.map((service) => `${service.name}${(visits.get(ownHost(service) ?? '') ?? 0) > 0 ? ' (used)' : ''} - ${service.url}`).join('\n'), data: GOOGLE_SERVICES };
        }
        const fits = (...texts: string[]) => words.length > 0 && words.every((word) => texts.some((text) => text.toLowerCase().includes(word)));
        const found = [
          ...(chrome?.bookmarks ?? []).filter((mark) => fits(mark.title, mark.url, ...mark.folder)).map((mark) => ({ what: 'bookmark', name: mark.title, url: mark.url })),
          ...GOOGLE_SERVICES.filter((service) => fits(`Google ${service.name}`)).map((service) => ({ what: 'Google service', name: service.name, url: service.url })),
          ...(chrome?.sites ?? []).filter((site) => fits(site.host)).map((site) => ({ what: 'site', name: site.host, url: site.url })),
        ].slice(0, MOST);
        return {
          message: found.length === 0 ? `Nothing in Chrome matches that.${chrome === null ? ' Chrome has not been read, so this is only what I know of Google.' : ''}` : found.map((one) => `${one.name} (${one.what}) - ${one.url}`).join('\n'),
          data: found,
        };
      },
    },
  ];
}
