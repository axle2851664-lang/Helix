# VICTOR EARTH

"Show me Tokyo on the map", "how far is it from London to New York", "what's the
weather in Madrid", "earthquakes this week", "where were my photos taken".
`src/earth/`, `src/ui/earth/`, `src-tauri/src/tiles.rs`.

## On this computer, asking nobody

- **The globe**, lit by the sun where it is at this minute (`sun.ts`, tested against the
  almanac), with the lamps of the towns on the dark side. The clouds are a picture, and
  not today's, and the button says so.
- **Every country and 24,000 towns** (`Atlas.ts`): where, how large, the time there, what
  is spoken. "Paris, Texas" is not the one in France. Words that are the names of small
  towns and nearly always mean something else, such as "bed", are left alone.
- **The plain map**: borders and towns, at any size.
- **Your pictures**, where they were taken. What they say of that never leaves.
- The side of the world it opens on is from the clock of the computer. Nobody is asked
  where you are.

## From outside, and only when asked

| What | From | What it is told |
|---|---|---|
| Streets | OpenStreetMap | Which pieces of map are on the screen |
| An address | OpenStreetMap's Nominatim | The words that were typed |
| Satellite, no clouds, city lights | NASA GIBS | Which pieces |
| Earthquakes | US Geological Survey | Nothing |
| Weather | Open-Meteo | Where, to about a kilometre |

No key and no account for any of them, and none costs anything. OpenStreetMap is run on
gifts, and asks for some care, which `tiles.rs` and `live.ts` keep to: Victor says who he
is; a piece of map is kept for a week; nothing is fetched that is not looked at, and
nothing while the globe flies past; addresses are asked for when Find is pressed, not
as they are typed, once a second at most, and never the same one twice. There is no
"save this area for later", since they ask for none.

Satellite pictures are of yesterday and can tell a town from a field, not a house. Finer
ones are sold, or need an account.
