import { editDistance } from '../understanding/normalise.js';
import { ELEMENTS, findElement } from './elements.js';
import { CHAINS, chainNamed } from './polymers.js';
import { MORE, SAMPLES } from './samples.js';
import { KNOWN_NAMES, readSpecies } from './species.js';

/** "Hydrogyn" is hydrogen and "xanthum gum" is xanthan gum. Dictation and hurry both do it. */
const NAMES: readonly string[] = [...new Set([...ELEMENTS.map((one) => one.name), ...KNOWN_NAMES, ...[...SAMPLES, ...MORE, ...CHAINS].flatMap((one) => [one.name, ...one.also])].map((one) => one.toLowerCase()).filter((one) => /^[a-z][a-z \-]{4,}$/.test(one)))];
const kept = (name: string) => { const words = name.toLowerCase(); return NAMES.includes(words) || chainNamed(name) !== null || findElement(name) !== undefined || readSpecies(name) !== null; };

/**
 * The name that was meant, when it is one that is known here. Null when nothing is near,
 * or two are as near as each other: ethane and ethene are a letter apart, and
 * choosing for somebody would be worse than asking.
 */
export function mended(name: string): string | null {
  const words = name.trim().toLowerCase().replace(/\s+/g, ' ');
  if (kept(words) || kept(name.trim())) return name.trim();
  const most = words.length >= 8 ? 2 : words.length >= 6 ? 1 : 0;
  if (most === 0) return null;
  let best: string[] = [];
  let least = most + 1;
  for (const one of NAMES) {
    if (one[0] !== words[0]) continue;
    const away = editDistance(words, one, most);
    if (away < least) [best, least] = [[one], away];
    else if (away === least && away <= most) best.push(one);
  }
  return best.length === 1 && least <= most ? (best[0] as string) : null;
}
