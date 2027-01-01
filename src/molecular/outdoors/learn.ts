import { concern } from '../safety.js';
import type { Material } from './materials.js';

/**
 * A strength read off the web, for what is not kept here.
 *
 * What others wrote is only looked through for numbers with their units, beside
 * the word that says what they are of. One page is a rumour, so two have to
 * agree, within a few times. What nobody says is left out, and said to be.
 */
export interface Page { readonly title: string; readonly url: string; readonly text: string }
const N = '(\\d{1,5}(?:[.,]\\d+)?)';
const TO = '(?:\\s?(?:-|\u2013|to|\u2212|~)\\s?)';
const read = (text: string) => Number(/,\d{3}$/.test(text) ? text.replace(',', '') : text.replace(',', '.'));
function near(text: string, words: string, unit: string, scale: (unit: string) => number): number[] {
  const found: number[] = [];
  const figure = new RegExp(`${N}(?:${TO}${N})?\\s?(${unit})`, 'gi');
  for (const it of text.matchAll(new RegExp(`(?:${words})(.{0,70})`, 'gis'))) {
    // Only as far as the next thing that is being talked about.
    const after = (it[1] ?? '').split(/modulus|density|flexural|compressive|yield|melting|[;\n|]/i)[0] ?? '';
    figure.lastIndex = 0;
    const one = figure.exec(after);
    if (one?.[1] === undefined) continue;
    const by = scale(one[3] ?? '');
    found.push(one[2] === undefined ? read(one[1]) * by : Math.sqrt(read(one[1]) * read(one[2])) * by);
  }
  return found.filter((n) => Number.isFinite(n) && n > 0);
}
const middle = (all: readonly number[]) => [...all].sort((a, b) => a - b)[Math.floor(all.length / 2)]!;
export function materialFrom(name: string, pages: readonly Page[]): Material | null {
  if (concern(name) !== null) return null;
  const word = name.toLowerCase().split(/[^a-z0-9]+/).filter((one) => one.length > 2);
  // Of a page that never names it, whatever the figure is of, it is not of this.
  const about = pages.filter((page) => { const all = `${page.title} ${page.text}`.toLowerCase(); return word.every((one) => all.includes(one)); });
  const per = (words: string, unit: string, scale: (unit: string) => number, [least, most]: readonly [number, number]) => about.flatMap((page) => { const all = near(page.text, words, unit, scale).filter((n) => n >= least && n <= most); return all.length === 0 ? [] : [{ page, n: middle(all) }]; });
  const strong = per('tensile strength|breaking strength|strength at break|ultimate strength|tenacity', 'GPa|MPa|N/mm(?:2|\u00b2)|psi|ksi', (unit) => (/^g/i.test(unit) ? 1_000 : /^psi/i.test(unit) ? 0.006895 : /^ksi/i.test(unit) ? 6.895 : 1), [0.1, 150_000]);
  if (strong.length < 2) return null;
  const centre = middle(strong.map((one) => one.n));
  const agree = strong.filter(({ n }) => n > centre / 4 && n < centre * 4);
  if (agree.length < 2) return null;
  const figures = agree.map((one) => one.n);
  const strength = [Math.min(...figures) * 0.9, Math.max(...figures) * 1.1] as const;
  const long = per('elongation|strain at break|stretch\\w*|extensibility|extension', '%|percent', () => 1, [0.1, 2_000]);
  const heavy = per('density|specific gravity', 'g\\s?/\\s?cm(?:3|\u00b3)|g\\s?/\\s?cc|g\\s?/\\s?ml', () => 1, [0.02, 23]);
  const stretch = long.length === 0 ? [2, 40] as const : [Math.min(...long.map((one) => one.n)) * 0.8, Math.max(...long.map((one) => one.n)) * 1.2] as const;
  const density = heavy.length === 0 ? 1.3 : middle(heavy.map((one) => one.n));
  // As stiff as it has to be to get from nothing to there, if it pulls back evenly.
  const straight = Math.sqrt(strength[0] * strength[1]) / (Math.sqrt(stretch[0] * stretch[1]) / 100) / 1_000;
  return {
    name: name.charAt(0).toUpperCase() + name.slice(1), also: [], form: 'solid', strength, stretch, stiff: [straight, straight * 3], density, wet: 1, cost: 'fair', melts: 1_000,
    rain: 'I found nothing I can use on what water does to it, so I take it as doing nothing.', heat: 'I found nothing I can use on how heat weakens it.', light: '',
    read: agree.slice(0, 3).map(({ page }) => ({ title: page.title, url: page.url })),
  };
}
