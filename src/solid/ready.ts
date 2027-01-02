import { readRecipe, type Recipe } from './recipe.js';

/**
 * Designs that are kept here, made and looked at by hand. What is asked for by one of these
 * names is there at once, with no model asked and nothing spent, and can be changed like
 * any other.
 */
const SKULL = { name: 'Human skull', parts: [
  {shape: 'ball', size: [142, 136, 172], at: [0, 140, -20], colour: '#d8c8a2'},
  {shape: 'ball', size: [124, 92, 92], at: [0, 148, 30], blend: 24, colour: '#d8c8a2'},
  {shape: 'ball', size: [104, 56, 90], at: [0, 94, -50], blend: 24, colour: '#d8c8a2'},
  {shape: 'ball', size: [20, 44, 60], at: [60, 106, -22], blend: 18, mirror: true, colour: '#d8c8a2'},
  {shape: 'pill', size: [12, 40], at: [24, 121, 71], turn: [0, 0, 82], blend: 8, mirror: true, colour: '#d8c8a2'},
  {shape: 'pill', size: [11, 40], at: [47, 107, 60], turn: [10, 0, 14], blend: 9, mirror: true, colour: '#d8c8a2'},
  {shape: 'ball', size: [78, 64, 56], at: [0, 86, 46], blend: 18, colour: '#d8c8a2'},
  {shape: 'ball', size: [30, 22, 30], at: [42, 85, 57], turn: [0, 30, 0], blend: 12, mirror: true, colour: '#d8c8a2'},
  {shape: 'pill', size: [9, 64], at: [59, 88, 24], turn: [84, -12, 0], blend: 7, mirror: true, colour: '#d8c8a2'},
  {shape: 'ball', size: [63, 34, 62], at: [0, 61, 48], blend: 12, colour: '#d8c8a2'},
  {shape: 'pill', size: [11, 26], at: [0, 106, 76], turn: [-24, 0, 0], blend: 7, colour: '#d8c8a2'},
  {shape: 'ball', size: [37, 34, 74], at: [23, 104, 76], turn: [0, 14, -10], blend: 5, mirror: true, cut: true},
  {shape: 'ball', size: [13, 30, 56], at: [6.2, 80, 84], turn: [0, 0, 12], blend: 3, mirror: true, cut: true},
  {shape: 'ball', size: [23, 40, 56], at: [63, 100, 20], blend: 6, mirror: true, cut: true},
  {shape: 'ball', size: [44, 30, 56], at: [0, 60, 22], blend: 6, cut: true},
  {shape: 'ball', size: [40, 26, 22], at: [0, 15, 64], blend: 8, colour: '#d2c199'},
  {shape: 'pill', size: [16, 70], at: [28, 18, 40], turn: [86, -33, 0], blend: 10, mirror: true, colour: '#d2c199'},
  {shape: 'ball', size: [10, 34, 34], at: [46, 26, 10], blend: 10, mirror: true, colour: '#d2c199'},
  {shape: 'box', size: [9, 64, 30], at: [51, 50, 2], turn: [-12, 0, 4], round: 4, blend: 12, mirror: true, colour: '#d2c199'},
  {shape: 'ball', size: [17, 12, 13], at: [53, 82, -6], blend: 7, mirror: true, colour: '#d2c199'},
  {shape: 'ball', size: [10, 20, 12], at: [52, 80, 10], turn: [-10, 0, 0], blend: 7, mirror: true, colour: '#d2c199'},
  {shape: 'pill', size: [9.4, 16], at: [4.6, 45, 77.5], blend: 0.8, mirror: true, colour: '#efe6cf'},
  {shape: 'pill', size: [8, 15], at: [13, 45, 75], blend: 0.8, mirror: true, colour: '#efe6cf'},
  {shape: 'pill', size: [8.6, 17], at: [20.2, 45, 69.5], blend: 0.8, mirror: true, colour: '#efe6cf'},
  {shape: 'pill', size: [9, 14], at: [25.4, 45, 61], blend: 0.8, mirror: true, colour: '#efe6cf'},
  {shape: 'pill', size: [11, 13], at: [28.6, 45, 50.5], blend: 0.8, mirror: true, colour: '#efe6cf'},
  {shape: 'pill', size: [9.4, 14], at: [4.6, 31, 77.5], blend: 0.8, mirror: true, colour: '#efe6cf'},
  {shape: 'pill', size: [8, 14], at: [13, 31, 75], blend: 0.8, mirror: true, colour: '#efe6cf'},
  {shape: 'pill', size: [8.6, 15], at: [20.2, 31, 69.5], blend: 0.8, mirror: true, colour: '#efe6cf'},
  {shape: 'pill', size: [9, 13], at: [25.4, 31, 61], blend: 0.8, mirror: true, colour: '#efe6cf'},
  {shape: 'pill', size: [11, 13], at: [28.6, 31, 50.5], blend: 0.8, mirror: true, colour: '#efe6cf'},
] };
const KEPT: ReadonlyArray<readonly [name: RegExp, recipe: unknown]> = [
  [/^(?:(?:an?|the|some|one) )?(?:(?:human|real|realistic|whole|full|complete|detailed|life-?size|3-?d|anatomical) )*(?:skull|cranium|human head bones?)$/i, SKULL],
];
/** The one that goes by this name, if there is one. Nothing more may have been said about it: "a skull with horns" is another thing. */
export function kept(what: string): Recipe | null {
  const found = KEPT.find(([name]) => name.test(what.trim().replace(/[.!?]+$/, '')));
  if (found === undefined) return null;
  const recipe = readRecipe(JSON.stringify(found[1]));
  return typeof recipe === 'string' ? null : recipe;
}
