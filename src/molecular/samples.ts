import acetic from './samples/c176.sdf?raw';
import ammonia from './samples/c222.sdf?raw';
import benzene from './samples/c241.sdf?raw';
import butane from './samples/c7843.sdf?raw';
import caffeine from './samples/c2519.sdf?raw';
import carbonDioxide from './samples/c280.sdf?raw';
import carbonMonoxide from './samples/c281.sdf?raw';
import ethane from './samples/c6324.sdf?raw';
import ethanol from './samples/c702.sdf?raw';
import ethene from './samples/c6325.sdf?raw';
import ethyne from './samples/c6326.sdf?raw';
import glucose from './samples/c5793.sdf?raw';
import hydrogenPeroxide from './samples/c784.sdf?raw';
import methane from './samples/c297.sdf?raw';
import methanol from './samples/c887.sdf?raw';
import nitricAcid from './samples/c944.sdf?raw';
import octane from './samples/c356.sdf?raw';
import phosphoricAcid from './samples/c1004.sdf?raw';
import propane from './samples/c6334.sdf?raw';
import sulfurDioxide from './samples/c1119.sdf?raw';
import sulfuricAcid from './samples/c1118.sdf?raw';
import water from './samples/c962.sdf?raw';

/** Kept here, so there is something to look at with no internet, and at once. PubChem's own files. */
export const SAMPLES: ReadonlyArray<{ readonly name: string; readonly cid: number; readonly formula: string; readonly also: readonly string[]; readonly sdf: string }> = [
  { name: 'Water', cid: 962, formula: 'H2O', also: [], sdf: water },
  { name: 'Caffeine', cid: 2519, formula: 'C8H10N4O2', also: [], sdf: caffeine },
  { name: 'Glucose', cid: 5793, formula: 'C6H12O6', also: ['d-glucose', 'sugar'], sdf: glucose },
  { name: 'Benzene', cid: 241, formula: 'C6H6', also: [], sdf: benzene },
  { name: 'Methane', cid: 297, formula: 'CH4', also: [], sdf: methane },
  { name: 'Carbon dioxide', cid: 280, formula: 'CO2', also: [], sdf: carbonDioxide },
  { name: 'Ammonia', cid: 222, formula: 'NH3', also: [], sdf: ammonia },
  { name: 'Ethanol', cid: 702, formula: 'C2H5OH', also: ['alcohol', 'ch3ch2oh'], sdf: ethanol },
  { name: 'Acetic acid', cid: 176, formula: 'CH3COOH', also: ['ethanoic acid', 'vinegar'], sdf: acetic },
  { name: 'Hydrogen peroxide', cid: 784, formula: 'H2O2', also: [], sdf: hydrogenPeroxide },
  { name: 'Carbon monoxide', cid: 281, formula: 'CO', also: [], sdf: carbonMonoxide },
  { name: 'Sulfur dioxide', cid: 1119, formula: 'SO2', also: [], sdf: sulfurDioxide },
  { name: 'Ethane', cid: 6324, formula: 'C2H6', also: [], sdf: ethane },
  { name: 'Propane', cid: 6334, formula: 'C3H8', also: [], sdf: propane },
  { name: 'Butane', cid: 7843, formula: 'C4H10', also: [], sdf: butane },
  { name: 'Octane', cid: 356, formula: 'C8H18', also: [], sdf: octane },
  { name: 'Ethylene', cid: 6325, formula: 'C2H4', also: ['ethene'], sdf: ethene },
  { name: 'Acetylene', cid: 6326, formula: 'C2H2', also: ['ethyne'], sdf: ethyne },
  { name: 'Methanol', cid: 887, formula: 'CH3OH', also: [], sdf: methanol },
  { name: 'Nitric acid', cid: 944, formula: 'HNO3', also: [], sdf: nitricAcid },
  { name: 'Phosphoric acid', cid: 1004, formula: 'H3PO4', also: [], sdf: phosphoricAcid },
  { name: 'Sulfuric acid', cid: 1118, formula: 'H2SO4', also: [], sdf: sulfuricAcid },
];
export const BUILT_IN: ReadonlyMap<string, string> = new Map(SAMPLES.map((one) => [one.formula, one.sdf]));
