# VICTOR EARTH

"Show me Tokyo on the map", "how far is it from London to New York", "what's the
weather in Madrid", "earthquakes this week", "where were my photos taken",
"street view of the Opera in Paris", "3D map of Zermatt", "look north", "make it day".
`src/earth/`, `src/ui/earth/`, `src-tauri/src/tiles.rs`.

## One picture, from space to the pavement

There is no map that the globe changes over to. It is one picture all the way, and one
camera (`camera.ts`), which leans over by itself as it comes down and ends up standing in
the street. The wheel does all of it, and so do the three buttons **Globe**, **3D** and
**Street view**, in one movement each (`flightOf`, after van Wijk and Nuij: up, over and
down so that the ground goes by at an even pace).

| From | What is there |
|---|---|
| Space | The globe, its air, clouds and city lights. Everything is on this computer |
| About 5,000 km | The land as two satellites saw it, with its hills. Mountains are drawn up to twice as high from far off, and as high as they are from near |
| About 7 km | Streets, parks and water are painted on it |
| About 5 km | The houses come up out of the ground |
| 15 m | One stands in the street. Drag to look round, press where you want to go, walk with the arrows |

- **The light is real** (`light.ts`, `shaders.ts`): where the sun is at this minute, through
  real air. So it is dark there when it is dark there, with lamps in the streets and lit
  windows. **Daylight** lights it as by day.
- **The houses are OpenStreetMap's**: each with its own outline, and as high as somebody has
  written down. Where nobody has, the map says five metres; that is not believed, and it is
  drawn as high as its neighbours. The line at the bottom says how many of those there are.
  Windows, colours and shop fronts are made up. `city.ts` and `vector.ts` read and build
  them, on a thread of their own (`groundWork.ts`), so the window never stands still.
- **Trees** stand where the map has a wood, a park or a churchyard, close together in the one
  and with room between them in the others, and never in a street, a pond or a house. That
  there are trees is known. Which stands where is not, and is made up.
- **They are not photographs.** Pictures taken in the street belong to Google and a few
  others, and need an account that is paid for. Victor never spends money, so there are none.
- On a computer that cannot keep up, fewer points are drawn while it moves, and all of them
  when it is still. Where there is no graphics card at all there is a flat map.

## On this computer, asking nobody

- **The globe**, lit by the sun where it is at this minute (`sun.ts`, tested against the
  almanac), with air round it, and with the lamps of the towns on the dark side. The clouds are a picture, and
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
| The land without clouds | Sentinel-2 cloudless 2020, by EOX | Which pieces of map are on the screen |
| How high it is | Terrain Tiles, on Amazon's open data | Which pieces |
| Houses, streets and names | OpenFreeMap, from OpenStreetMap | Which pieces, and only within a few kilometres |
| The street map | OpenStreetMap | Which pieces |
| An address | OpenStreetMap's Nominatim | The words that were typed |
| Satellite, no clouds, city lights | NASA GIBS | Which pieces |
| Earthquakes | US Geological Survey | Nothing |
| Weather | Open-Meteo | Where, to about a kilometre |

No key and no account for any of them, and none costs anything. OpenStreetMap is run on
gifts, and asks for some care, which `tiles.rs` and `live.ts` keep to: Victor says who he
is; a piece of map is kept for a week; nothing is fetched that is not looked at, and
while it flies only what will be seen on the way down and from where it lands; addresses are asked for when Find is pressed, not
as they are typed, once a second at most, and never the same one twice. There is no
"save this area for later", since they ask for none.

The land without clouds is from 2020, and shows a street but not a car. "Satellite today"
is of yesterday and can tell a town from a field. Finer ones are sold, or need an account.

EOX gives its picture of 2020 for use that earns no money (CC BY-NC-SA 4.0). If Victor is
ever sold, that one line in `tiles.rs` has to change to their picture of 2016, which is free
for everything (CC BY 4.0), or be paid for.
