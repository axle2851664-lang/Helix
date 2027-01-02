import type { Skin } from './solid.js';

/**
 * What things are made of, as far as it can be seen: how each takes the light, and which
 * of the patterns in `SURFACE` (the shader) is drawn into it. The patterns are worked out in
 * millimetres, so bone has pores the size that bone has them, however large the thing is.
 */
export interface Surface { readonly name: string; /** Which pattern. Nought has none. */ readonly kind: number; readonly tint: string; readonly metal: number; readonly rough: number; readonly through: number; /** How far light goes into it, 0 to 1. */ readonly soft: number }
const all = (rows: ReadonlyArray<readonly [name: string, kind: number, tint: string, metal: number, rough: number, through?: number, soft?: number]>): readonly Surface[] => rows.map(([name, kind, tint, metal, rough, through = 0, soft = 0]) => ({ name, kind, tint, metal, rough, through, soft }));
export const SURFACES = all([
  ['bone', 1, '#d6c49c', 0, 0.56, 0, 0.45], ['tooth', 2, '#e9dfc6', 0, 0.2, 0, 0.6], ['wood', 3, '#9a6a3c', 0, 0.5], ['stone', 4, '#86827d', 0, 0.82], ['marble', 5, '#e6e2dc', 0, 0.14, 0, 0.35],
  ['brushed steel', 6, '#c3c6cb', 1, 0.34], ['steel', 7, '#c9ccd1', 1, 0.18], ['iron', 7, '#6f7276', 1, 0.46], ['gold', 7, '#f2c14e', 1, 0.14], ['silver', 7, '#f0eee9', 1, 0.12], ['copper', 7, '#d98a63', 1, 0.2], ['brass', 7, '#d9b25a', 1, 0.2], ['aluminium', 6, '#d6d9dd', 1, 0.36], ['rusty iron', 8, '#6b5a50', 1, 0.5],
  ['plastic', 9, '#b9b2b5', 0, 0.34], ['rubber', 10, '#232225', 0, 0.86], ['leather', 11, '#6a3d24', 0, 0.48], ['cloth', 12, '#7c2a36', 0, 0.92], ['skin', 13, '#c98d6e', 0, 0.44, 0, 0.8], ['flesh', 14, '#8e2420', 0, 0.26, 0, 0.6], ['fur', 15, '#8a5f3b', 0, 0.95, 0, 0.25], ['feathers', 15, '#5d6b7d', 0, 0.8, 0, 0.15],
  ['ceramic', 16, '#e8e4df', 0, 0.1, 0, 0.15], ['clay', 17, '#a9603f', 0, 0.86], ['concrete', 18, '#9d9a95', 0, 0.9], ['paper', 10, '#ece7dc', 0, 0.94, 0, 0.3], ['leaf', 19, '#3f6b2c', 0, 0.5, 0, 0.5], ['wax', 9, '#efe3c0', 0, 0.42, 0, 0.9], ['shell', 5, '#e9d6c4', 0, 0.24, 0, 0.5], ['horn', 2, '#4b3a2c', 0, 0.3, 0, 0.3], ['scales', 20, '#4f6b46', 0, 0.36, 0, 0.1],
  ['glass', 0, '#dff3ee', 0, 0.03, 0.85], ['ice', 0, '#cfe8f2', 0, 0.1, 0.7], ['water', 0, '#8fc4d8', 0, 0.02, 0.85], ['eye', 2, '#f1ece6', 0, 0.05, 0, 0.3], ['painted metal', 16, '#a3202c', 0, 0.2], ['snow', 4, '#eef2f6', 0, 0.9, 0, 0.5], ['soil', 18, '#4a3526', 0, 0.97],
]);
const ALSO: Readonly<Record<string, string>> = { metal: 'steel', enamel: 'tooth', teeth: 'tooth', rock: 'stone', granite: 'stone', fabric: 'cloth', textile: 'cloth', wool: 'cloth', cotton: 'cloth', hair: 'fur', muscle: 'flesh', meat: 'flesh', organ: 'flesh', porcelain: 'ceramic', pottery: 'clay', terracotta: 'clay', brick: 'clay', oak: 'wood', pine: 'wood', walnut: 'wood', bark: 'wood', aluminum: 'aluminium', rust: 'rusty iron', chrome: 'steel', bronze: 'brass', paint: 'painted metal', painted: 'painted metal', 'painted steel': 'painted metal', grass: 'leaf', plant: 'leaf', dirt: 'soil', earth: 'soil', sand: 'soil', crystal: 'glass', cartilage: 'bone', ivory: 'bone', claw: 'horn', beak: 'horn', hoof: 'horn', feather: 'feathers', cardboard: 'paper', foam: 'rubber', tyre: 'rubber', tire: 'rubber' };
export function surfaceNamed(said: unknown): Surface | null {
  if (typeof said !== 'string') return null;
  const name = said.trim().toLowerCase();
  return SURFACES.find((one) => one.name === (ALSO[name] ?? name)) ?? null;
}
const PLASTIC = SURFACES.find((one) => one.name === 'plastic')!;
export const linear = (hex: string): [number, number, number] => [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2) as [number, number, number];
/** As a skin, in the colour that was asked for or in its own. */
export const skinned = (surface: Surface | null, colour: string | null): Skin => { const it = surface ?? PLASTIC; return { name: surface === null ? colour ?? it.name : it.name.replace(/^./, (one) => one.toUpperCase()), tint: linear(colour ?? it.tint), metal: it.metal, rough: it.rough, through: it.through, kind: it.kind, soft: it.soft }; };
