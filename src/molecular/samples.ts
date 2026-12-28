import acetic from './samples/c176.sdf?raw';
import ammonia from './samples/c222.sdf?raw';
import benzene from './samples/c241.sdf?raw';
import caffeine from './samples/c2519.sdf?raw';
import carbonDioxide from './samples/c280.sdf?raw';
import methane from './samples/c297.sdf?raw';
import glucose from './samples/c5793.sdf?raw';
import ethanol from './samples/c702.sdf?raw';
import water from './samples/c962.sdf?raw';

/** Kept here, so there is something to look at with no internet. PubChem's own files. */
export const SAMPLES: ReadonlyArray<{ readonly name: string; readonly cid: number; readonly also: readonly string[]; readonly sdf: string }> = [
  { name: 'Water', cid: 962, also: ['h2o'], sdf: water },
  { name: 'Caffeine', cid: 2519, also: ['c8h10n4o2'], sdf: caffeine },
  { name: 'Glucose', cid: 5793, also: ['d-glucose', 'c6h12o6', 'sugar'], sdf: glucose },
  { name: 'Benzene', cid: 241, also: ['c6h6'], sdf: benzene },
  { name: 'Methane', cid: 297, also: ['ch4'], sdf: methane },
  { name: 'Carbon dioxide', cid: 280, also: ['co2'], sdf: carbonDioxide },
  { name: 'Ammonia', cid: 222, also: ['nh3'], sdf: ammonia },
  { name: 'Ethanol', cid: 702, also: ['alcohol', 'c2h5oh', 'ch3ch2oh'], sdf: ethanol },
  { name: 'Acetic acid', cid: 176, also: ['ch3cooh', 'vinegar'], sdf: acetic },
];
