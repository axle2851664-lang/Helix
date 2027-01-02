/** Where it is put to the test. What pulls on it, what blows against it and what shines on it there. */
export type PlaceId = 'earth' | 'sea' | 'moon' | 'mars' | 'venus' | 'jupiter';
export interface Place {
  readonly id: PlaceId; readonly name: string;
  /** "on the Moon". */
  readonly where: string;
  /** Metres a second, every second. */
  readonly gravity: number;
  /** What blows, or flows: how heavy it is (kg in a cubic metre) and how thick (kg in a metre second), so warm. Nought is nothing at all. */
  readonly air: (celsius: number) => { readonly density: number; readonly thick: number; /** Heat that it carries off (W/m K). */ readonly carries: number };
  /** Watts on a square metre at noon, and how fast that fades things, next to the Earth's. */
  readonly sun: number; readonly fades: number;
  /** How fast steel rusts there, next to the open air. */
  readonly rusts: number;
  /** What it is usually like, which is what it is set to on going there. */
  readonly celsius: number; readonly wind: number;
  /** Always wet, or never. Null where it can be either. */
  readonly wet: boolean | null;
  readonly flows: string;
  readonly says: string;
}
const kelvin = (c: number) => c + 273.15;
/** A gas that is so hard pressed, by its own weight and how it gets thicker as it warms (Sutherland). */
const gas = (pascals: number, grams: number, [thick, at, s]: readonly [number, number, number], carries: number) => (celsius: number) => { const t = kelvin(celsius); return { density: (pascals * grams) / 1_000 / (8.314 * t), thick: thick * (t / at) ** 1.5 * ((at + s) / (t + s)), carries: carries * (t / 300) ** 0.81 }; };
const CO2 = [1.48e-5, 293, 240] as const;
export const PLACES: Readonly<Record<PlaceId, Place>> = {
  earth: { id: 'earth', name: 'Earth', where: 'on Earth', gravity: 9.81, air: gas(101_325, 28.965, [1.716e-5, 273.15, 110.4], 0.0262), sun: 1_000, fades: 1, rusts: 1, celsius: 20, wind: 30, wet: null, flows: 'Wind', says: 'Ordinary air, and the weather that you set.' },
  sea: { id: 'sea', name: 'In the sea', where: 'in the sea', gravity: 9.81, air: (c) => ({ density: 1_025, thick: 1.08e-3 * Math.exp(-0.024 * (Math.max(-2, Math.min(40, c)) - 20)), carries: 0.6 }), sun: 250, fades: 0.2, rusts: 2.5, celsius: 12, wind: 3, wet: true, flows: 'Current', says: 'Water is eight hundred times as heavy as air, so a slow current pushes as hard as a storm. It also holds up part of what hangs in it.' },
  moon: { id: 'moon', name: 'The Moon', where: 'on the Moon', gravity: 1.62, air: () => ({ density: 0, thick: 1e-5, carries: 0 }), sun: 1_361, fades: 2.5, rusts: 0, celsius: 110, wind: 0, wet: false, flows: 'Wind', says: 'A sixth of the pull, no air, and so no wind. Noon is over 100 \u00b0C and the night is under \u2212170.' },
  mars: { id: 'mars', name: 'Mars', where: 'on Mars', gravity: 3.71, air: gas(610, 43.3, CO2, 0.0166), sun: 590, fades: 1.3, rusts: 0, celsius: -60, wind: 40, wet: false, flows: 'Wind', says: 'A little over a third of the pull. The air is so thin that a storm there feels like a breeze.' },
  venus: { id: 'venus', name: 'Venus', where: 'on Venus', gravity: 8.87, air: gas(9.2e6, 43.5, CO2, 0.0166), sun: 20, fades: 0.02, rusts: 1, celsius: 464, wind: 3, wet: false, flows: 'Wind', says: 'Air ninety times as hard pressed as ours, and 464 \u00b0C: hot enough to melt lead.' },
  jupiter: { id: 'jupiter', name: 'Jupiter', where: 'in Jupiter\u2019s clouds', gravity: 24.79, air: gas(101_325, 2.22, [8.76e-6, 293.85, 72], 0.18), sun: 50, fades: 0.05, rusts: 0, celsius: -108, wind: 360, wet: false, flows: 'Wind', says: 'Two and a half times the pull, and winds of hundreds of kilometres an hour. There is no ground: this is at the height where it is as hard pressed as air is here.' },
};
export const PLACE_IDS = Object.keys(PLACES) as readonly PlaceId[];
export const placeOf = (it: { readonly place?: PlaceId | undefined }): Place => PLACES[it.place ?? 'earth'] ?? PLACES.earth;
/** How heavy something is where it is, in metres a second every second, less what the water it hangs in holds up. Air such as ours holds up too little to count. */
export const pullOn = (place: Place, celsius: number, /** g/cm3 */ density: number): number => { const round = place.air(celsius).density; return place.gravity * (round < 10 ? 1 : Math.max(0, 1 - round / (density * 1_000))); };
/** What hangs there is taken to be of steel. */
export const WEIGHTS = 7.85;
const SAID: ReadonlyArray<readonly [RegExp, PlaceId]> = [[/\b(?:on|at|to) the moon\b|\bin (?:space|a vacuum)\b/i, 'moon'], [/\b(?:on|at|to) mars\b/i, 'mars'], [/\b(?:on|at|to) venus\b/i, 'venus'], [/\b(?:on|at|in|to) jupiter(?:'s clouds)?\b/i, 'jupiter'], [/\b(?:in|under|beneath|below) the (?:sea|ocean)\b|\bunder ?water\b|\b(?:at|on) the bottom of the (?:sea|ocean)\b/i, 'sea'], [/\b(?:back )?(?:on|to) (?:the )?earth\b/i, 'earth']];
/** Where it was said to be, and the words without that. */
export function placeIn(text: string): { readonly place: PlaceId; readonly rest: string } | null {
  for (const [form, place] of SAID) { const hit = form.exec(text); if (hit !== null) return { place, rest: `${text.slice(0, hit.index)} ${text.slice(hit.index + hit[0].length)}`.replace(/\s+/g, ' ').trim() }; }
  return null;
}
