import { hill, readFormula, type Source } from './molecule.js';

/**
 * Measured values of common substances, so that two can be compared at once and
 * with no internet. In degrees Celsius at ordinary pressure, from the CRC
 * Handbook. What each is used for is general knowledge.
 *
 * formula | melts | boils | in water | used for | in living things | take care
 */
const TABLE = `
H2O|0|100|is water|Drinking, cooling, dissolving things|Most of every living thing|Safe to drink
CH4|-182.5|-161.5|hardly at all|Natural gas, making hydrogen|Made by microbes in wetlands and cattle|Extremely flammable
CO2||-78.5 (straight from solid to gas)|a little|Fizzy drinks, fire extinguishers, dry ice|Breathed out by animals, taken in by plants|Displaces air in closed spaces
NH3|-77.7|-33.3|very well|Fertiliser, refrigeration, cleaning|Made as protein is broken down|Toxic and corrosive gas
C6H6|5.5|80.1|hardly at all|Making plastics and other chemicals|No use in the body|Causes cancer; flammable
C2H5OH|-114.1|78.2|in any amount|Drinks, disinfectant, fuel|Made by yeast; affects the brain|Flammable; harmful in quantity
C8H10N4O2|236|178 (goes straight to gas)|a little|Coffee, tea, some medicines|Keeps you awake by blocking adenosine, the signal that makes you sleepy|Harmful in large doses
C6H12O6|146|breaks down first|very well|Food, medical drips|The main fuel of cells|Safe as food
CH3COOH|16.6|117.9|in any amount|Vinegar, making plastics|Cells use it as acetyl groups|Corrosive when strong
H2O2|-0.4|150.2|in any amount|Bleaching, disinfecting|Made in cells and quickly broken down|Strong oxidiser; burns skin when strong
CO|-205|-191.5|hardly at all|Making metals and chemicals|Holds on to haemoglobin in place of oxygen|Silent poison
SO2|-75.5|-10|well|Preserving dried fruit and wine|Irritates the airways|Toxic gas
C2H6|-182.8|-88.6|hardly at all|Making ethylene|No use in the body|Extremely flammable
C3H8|-187.6|-42.1|hardly at all|Bottled gas for heating and cooking|No use in the body|Extremely flammable
C4H10|-138.3|-0.5|hardly at all|Lighters, bottled gas|No use in the body|Extremely flammable
C8H18|-56.8|125.6|hardly at all|Part of petrol|No use in the body|Very flammable
C2H4|-169.2|-103.8|hardly at all|Making polyethylene|A plant hormone that ripens fruit|Extremely flammable
C2H2||-84.7 (straight from solid to gas)|a little|Welding|No use in the body|Extremely flammable, and unstable under pressure
CH3OH|-97.6|64.7|in any amount|Fuel, solvent, making chemicals|Turned into formic acid, which harms the eyes|Poisonous; flammable
HNO3|-41.6|83|in any amount|Fertiliser, cleaning metals|No use in the body|Corrosive and a strong oxidiser
H3PO4|42.4|breaks down first|very well|Fertiliser, cola drinks|As phosphate, in DNA, bones and ATP|Corrosive when strong
H2SO4|10.3|337|in any amount, getting very hot|Fertiliser, car batteries|No use in the body|Very corrosive
NaCl|801|1465|well|Food, melting ice, making chlorine|Nerves and the balance of water|Safe as food
KCl|771|1420 (straight from solid to gas)|well|Fertiliser, low-sodium salt|Nerves and heartbeat|Harmful in quantity
MgO|2825|3600|hardly at all|Furnace linings, antacids|A source of magnesium|Low
CaO|2613|2850|reacts with it|Cement, steelmaking|No use in the body|Corrosive; gets hot with water`;
export interface WellKnown { readonly melts: string | null; readonly boils: string | null; readonly water: string; readonly uses: string; readonly living: string; readonly care: string }
const key = (formula: string) => hill(readFormula(formula)?.counts ?? new Map());
const ALL: ReadonlyMap<string, WellKnown> = new Map(TABLE.trim().split('\n').map((line) => {
  const [formula = '', melts = '', boils = '', water = '', uses = '', living = '', care = ''] = line.split('|');
  return [key(formula), { melts: melts === '' ? null : melts, boils: boils === '' ? null : boils, water, uses, living, care }];
}));
/** By formula, so it has to be asked for by something that says which of several it is. */
export const wellKnown = (formula: string): WellKnown | null => ALL.get(key(formula)) ?? null;
export const MEASURED: Source = { origin: 'experiment', name: 'CRC Handbook, standard values' };
export const GENERAL: Source = { origin: 'theory', name: 'general reference, written for Victor' };
