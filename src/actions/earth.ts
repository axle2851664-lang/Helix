import { type EarthAsked, type EarthDesk, type MapKind } from '../earth/EarthDesk.js';
import type { ActionDefinition } from './action.js';
import { optionalString, readString } from './action.js';

/** The globe, for a model that is asked about the world. */
export function earthActions({ desk }: { desk: EarthDesk }): ActionDefinition[] {
  return [{
    id: 'earth.work', label: 'Use the globe and the maps', group: 'workspace', permission: 'WEB_ACCESS', confirmation: 'none', reversible: true, appliesTo: [],
    summary: 'The Earth screen: one picture that goes from the whole globe down over real hills and into a street with its houses, with every country and 24,000 towns. "street view" stands in the nearest street of a place (drawn from the map, not photographed), "3d" shows its land and houses from the side, "from above" as a map, "globe" all of it; each without a place is for where it is now. "turn" looks another way, "daylight" lights it as by day and "real light" as it is there now. "go" shows a place and says what and where it is (towns, countries, and streets or buildings through OpenStreetMap). "far" gives the distance between two. "weather" gives the weather there now and tomorrow. "time" gives the time there. "earthquakes" gives those of the last day or week, measured. "photos" puts their own pictures where they were taken. "map" changes what is drawn. "spin", "still" and "clear" do that. Use it for anything about places, and for weather, rather than searching the web.',
    parameters: {
      do: { type: 'string', required: true, options: ['open', 'go', 'street view', '3d', 'from above', 'globe', 'far', 'weather', 'time', 'earthquakes', 'photos', 'map', 'zoom in', 'zoom out', 'turn', 'daylight', 'real light', 'spin', 'still', 'clear'], description: 'What to do.' },
      place: { type: 'string', required: false, maxLength: 160, description: 'The place, such as "Kyoto", "Paris, Texas" or an address.' },
      to: { type: 'string', required: false, maxLength: 160, description: 'For "far": the other place.' },
      kind: { type: 'string', required: false, options: ['ground', 'streets', 'today', 'marble', 'night', 'plain', 'day', 'week', 'north', 'east', 'south', 'west'], description: 'For "map": which one. For "earthquakes": "day" or "week". For "turn": which way to look.' },
    },
    describe: (params) => `${{ open: 'Open the Earth', go: 'Show', 'street view': 'Stand in a street in', '3d': 'Show in 3D', 'from above': 'Show from above', globe: 'Show all of the Earth', turn: 'Look another way', daylight: 'Light it as by day', 'real light': 'Light it as it is there now', far: 'Measure from', weather: 'Get the weather in', time: 'Get the time in', earthquakes: 'Get the latest earthquakes', photos: 'Put your pictures on the globe', map: 'Change the map' }[readString(params, 'do')] ?? 'Move the globe'}${optionalString(params, 'place') === undefined ? '' : ` ${optionalString(params, 'place')}`}${optionalString(params, 'to') === undefined ? '' : ` to ${optionalString(params, 'to')}`}.`,
    run: async (params) => {
      const what = readString(params, 'do');
      const where = optionalString(params, 'place') ?? '';
      const kind = optionalString(params, 'kind');
      const need = ['go', 'far', 'weather', 'time'].includes(what) && where === '';
      if (need) return { message: 'Say which place.' };
      const ways: Readonly<Record<string, EarthAsked>> = { 'street view': { do: 'see', as: 'street', where }, '3d': { do: 'see', as: 'land', where }, 'from above': { do: 'see', as: 'above', where }, globe: { do: 'see', as: 'globe', where: '' }, daylight: { do: 'light', day: true }, 'real light': { do: 'light', day: false }, turn: { do: 'turn', to: { north: 0, east: 90, south: 180, west: 270 }[kind ?? ''] ?? null, by: 90 } };
      const said = await desk.does(
        ways[what] ?? (what === 'go' ? { do: 'go', where, plainly: true, tell: true } : what === 'far' ? { do: 'far', from: where, to: optionalString(params, 'to') ?? '' } : what === 'weather' ? { do: 'weather', where } : what === 'time' ? { do: 'time', where } : what === 'earthquakes' ? { do: 'quakes', span: kind === 'week' ? 'week' : 'day' } : what === 'photos' ? { do: 'photos' }
          : what === 'map' ? { do: 'map', kind: (['ground', 'streets', 'today', 'marble', 'night', 'plain'].includes(kind ?? '') ? kind : 'streets') as MapKind } : what === 'zoom in' ? { do: 'zoom', by: 0.4 } : what === 'zoom out' ? { do: 'zoom', by: 2.5 } : what === 'spin' || what === 'still' ? { do: 'spin', on: what === 'spin' } : what === 'clear' ? { do: 'clear' } : { do: 'open' }));
      return { message: said ?? 'I know no such place. Try its country as well, or a street and its town.' };
    },
  }];
}
