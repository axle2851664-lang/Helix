import acetone from './samples/c180.sdf?raw';
import adrenaline from './samples/c5816.sdf?raw';
import aspirin from './samples/c2244.sdf?raw';
import cholesterol from './samples/c5997.sdf?raw';
import citricAcid from './samples/c311.sdf?raw';
import dopamine from './samples/c681.sdf?raw';
import fructose from './samples/c2723872.sdf?raw';
import glycerol from './samples/c753.sdf?raw';
import glycine from './samples/c750.sdf?raw';
import ibuprofen from './samples/c3672.sdf?raw';
import lacticAcid from './samples/c612.sdf?raw';
import melatonin from './samples/c896.sdf?raw';
import menthol from './samples/c1254.sdf?raw';
import naphthalene from './samples/c931.sdf?raw';
import nicotine from './samples/c89594.sdf?raw';
import paracetamol from './samples/c1983.sdf?raw';
import quercetin from './samples/c5280343.sdf?raw';
import serotonin from './samples/c5202.sdf?raw';
import sucrose from './samples/c5988.sdf?raw';
import theobromine from './samples/c5429.sdf?raw';
import toluene from './samples/c1140.sdf?raw';
import urea from './samples/c1176.sdf?raw';
import vanillin from './samples/c1183.sdf?raw';
import vitaminC from './samples/c54670067.sdf?raw';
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

/**
 * More that people ask about, so that they need not wait for PubChem either. By
 * name only: another thing can be made of the same atoms, as fructose is of
 * glucose's, so a formula is not enough to mean one of these.
 */
export const MORE: ReadonlyArray<{ readonly name: string; readonly cid: number; readonly also: readonly string[]; readonly sdf: string }> = [
  { name: 'Aspirin', cid: 2244, also: ['acetylsalicylic acid'], sdf: aspirin },
  { name: 'Paracetamol', cid: 1983, also: ['acetaminophen', 'tylenol'], sdf: paracetamol },
  { name: 'Ibuprofen', cid: 3672, also: ['advil'], sdf: ibuprofen },
  { name: 'Theobromine', cid: 5429, also: [], sdf: theobromine },
  { name: 'Fructose', cid: 2723872, also: ['d-fructose', 'fruit sugar'], sdf: fructose },
  { name: 'Sucrose', cid: 5988, also: ['cane sugar'], sdf: sucrose },
  { name: 'Vitamin C', cid: 54670067, also: ['ascorbic acid'], sdf: vitaminC },
  { name: 'Dopamine', cid: 681, also: [], sdf: dopamine },
  { name: 'Serotonin', cid: 5202, also: [], sdf: serotonin },
  { name: 'Adrenaline', cid: 5816, also: ['epinephrine'], sdf: adrenaline },
  { name: 'Cholesterol', cid: 5997, also: [], sdf: cholesterol },
  { name: 'Nicotine', cid: 89594, also: [], sdf: nicotine },
  { name: 'Menthol', cid: 1254, also: [], sdf: menthol },
  { name: 'Vanillin', cid: 1183, also: ['vanilla'], sdf: vanillin },
  { name: 'Citric acid', cid: 311, also: [], sdf: citricAcid },
  { name: 'Acetone', cid: 180, also: ['propanone'], sdf: acetone },
  { name: 'Urea', cid: 1176, also: [], sdf: urea },
  { name: 'Glycine', cid: 750, also: [], sdf: glycine },
  { name: 'Lactic acid', cid: 612, also: [], sdf: lacticAcid },
  { name: 'Toluene', cid: 1140, also: ['methylbenzene'], sdf: toluene },
  { name: 'Naphthalene', cid: 931, also: ['mothballs'], sdf: naphthalene },
  { name: 'Glycerol', cid: 753, also: ['glycerin', 'glycerine'], sdf: glycerol },
  { name: 'Melatonin', cid: 896, also: [], sdf: melatonin },
  { name: 'Quercetin', cid: 5280343, also: [], sdf: quercetin },
];
