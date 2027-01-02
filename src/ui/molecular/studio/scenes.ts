import type { Mix } from '../../../molecular/mix/Mix.js';
import { likely, type Material } from '../../../molecular/outdoors/materials.js';
import { Bob, PIECES, Rope } from '../../../molecular/outdoors/rope.js';
import { placeOf, type PlaceId } from '../../../molecular/outdoors/places.js';
import type { Trial } from '../../../molecular/outdoors/Trial.js';
import { floating, type Yard } from '../../../molecular/outdoors/yard.js';
import type { RealPlay } from '../../../molecular/real/RealPlay.js';
import { noise } from '../outside.js';
import type { Look, Point4, Scene } from './Studio.js';

/** As it is on a screen, to as it is in the light. */
const light = (r: number, g: number, b: number): readonly [number, number, number] => [(r / 255) ** 2.2, (g / 255) ** 2.2, (b / 255) ** 2.2];
const read = (words: string | null, usual: string): readonly [number, number, number] => { const [r = 200, g = 200, b = 200] = (words ?? usual).split(',').map(Number); return light(r, g, b); };
/** Each scene, what it is looked at from, and how far that may be changed. */
export const LOOKS: Readonly<Record<Scene['name'], Look>> = {
  glass: { turn: 0.35, tilt: 0.36, away: 5.7, at: [0, 1.10, 0] }, mix: { turn: 0.3, tilt: 0.16, away: 6.9, at: [0, 1.70, 0] }, hang: { turn: 0.42, tilt: 0.06, away: 6.0, at: [0, 1.52, 0] }, stretch: { turn: 0.38, tilt: 0.09, away: 6.7, at: [0, 1.72, 0] },
  line: { turn: 0.16, tilt: 0.055, away: 7.2, at: [0, 1.45, 0] }, puddle: { turn: 0.2, tilt: 0.28, away: 5.6, at: [0, 0.35, 0] }, heap: { turn: 0.2, tilt: 0.17, away: 5.0, at: [0, 0.62, 0] }, balloon: { turn: 0.1, tilt: 0.045, away: 7.8, at: [0, 1.75, 0] },
};
/** Of each: its colour, whether it is metal, how rough, and whether it is twisted of many. */
const MADE: Readonly<Record<Material['form'], { readonly tint: readonly [number, number, number]; readonly metal: number; readonly rough: number; readonly laid: number }>> = { fibre: { tint: light(226, 217, 200), metal: 0, rough: 0.72, laid: 1 }, wire: { tint: light(190, 197, 207), metal: 1, rough: 0.24, laid: 0.8 }, solid: { tint: light(226, 208, 176), metal: 0, rough: 0.33, laid: 0 }, film: { tint: light(222, 206, 158), metal: 0, rough: 0.28, laid: 0 } };
const faded = (it: Material, gone: number) => { const to = it.rusts !== undefined ? light(150, 78, 40) : light(168, 150, 112); return MADE[it.form].tint.map((one, i) => one + (to[i]! - one) * Math.min(1, gone)) as unknown as readonly [number, number, number]; };
const ZERO: Point4 = [0, 0, 0, 0];

/** What goes on from one picture to the next: a line in the wind, and a weight that bobs. */
export class Motion {
  rope: Rope | null = null;
  #ropeOf = '';
  bob = new Bob(1);
  #bobOf = '';
  #hung = -1;
  /** Seconds on the wall, for what swirls. */
  wall = 0;

  glass(play: RealPlay): Scene {
    const { it, at } = play;
    const look = it.look(at);
    const { wall } = this;
    const stir = { still: 0.1, stirred: 1.5, shaken: 3.4 }[it.how.mixing] * (1 - look.thick * 0.8);
    const lumps = look.grain > 0.8;
    const standing = look.crust > 0 || it.kind === 'rusting' || it.kind === 'plating' ? [1, look.crust] : look.egg > 0 ? [2, look.egg] : look.ice > 0.01 ? [3, look.ice] : look.skates > 0.01 ? [4, look.skates] : [0, 0];
    const points: Point4[] = [];
    const level = 1.62;
    if (standing[0] === 3) {
      const one = look.grain > 0.8;
      for (let i = 0; i < (one ? 1 : 7); i += 1) { const size = (one ? 0.30 : 0.155) * Math.cbrt(look.ice); const by = i * 2.4 + 0.4; const r = one ? 0.05 : 0.18 + 0.36 * noise(i, 3); points.push([Math.cos(by) * r, level - size * 0.72 - (one ? 0 : 0.24 * noise(i, 4)) + 0.012 * Math.sin(wall * 1.3 + i), Math.sin(by) * r, size]); }
    }
    if (standing[0] === 4) { const by = wall * 2.6; const r = 0.12 * Math.cbrt(look.skates); points.push([Math.sin(by) * 0.52 + Math.sin(by * 2.7) * 0.09, level + r * 0.35, Math.cos(by * 1.3) * 0.46, r]); }
    const stained = read(it.colour, '180,150,110');
    return { name: 'glass', points, numbers: [
      [level, standing[0] === 1 ? 0 : look.solid, lumps ? 0.19 : Math.max(0.016, Math.min(0.065, look.grain * 0.1)), look.spread], [look.haze, look.bubbles, look.drops, look.bubbles * 0.34], [...stained, look.stain], [look.layer, look.thick, stir, 0], [...read(it.grains, '236,234,238'), 0], [standing[0]!, standing[1]!, 0, 0], [...(it.kind === 'plating' ? light(196, 112, 58) : light(168, 82, 36)), 0], ZERO, ZERO, ZERO] };
  }

  mix(mix: Mix): Scene {
    const { blend, meets, part } = mix;
    const change = blend.changes[meets];
    const done = change.takes === null ? 0 : part;
    const firm = (form: string) => (form === 'solid' ? 1 : 0);
    const solid = firm(blend.start.form) + (firm(change.form) - firm(blend.start.form)) * done;
    const gone = change.form === 'gas' && blend.start.form !== 'gas' ? done : 0;
    const crumbs = blend.dry === null && change.form === 'solid' && done > 0.5;
    const thick = 0.034 + 0.055 * Math.min(1, blend.start.thick);
    const drops = solid < 0.25 && blend.start.thick < 0.2 && blend.start.form === 'liquid';
    const { wall } = this;
    const points: Point4[] = [];
    const kind = blend.start.form === 'solid' ? 2 : crumbs ? 3 : drops ? 1 : 0;
    if (kind === 1) for (let i = 0; i < 10; i += 1) { const go = (i / 10 + wall * 0.5) % 1; points.push([0, 2.66 - go ** 1.8 * 2.6, 0, thick * (1.1 - 0.35 * go)]); }
    else if (kind === 0) {
      // Poured, it winds itself into rings where it lands, the faster the thinner it is.
      const turn = wall * (1 - solid) * 5.5;
      for (let i = 0; i < 24; i += 1) { const t = i / 23; const y = 2.66 - t * 2.60; const wide = 0.34 * Math.max(0, t - 0.55) ** 2 * 5 * (0.35 + 0.65 * (1 - solid)); const a = turn - t * 3.5; points.push([Math.cos(a) * wide * 0.55 + 0.008 * Math.sin(t * 9 + wall), y, Math.sin(a) * wide * 0.55, thick * (1.12 - 0.3 * Math.sqrt(t) * (1 - solid * 0.6))]); }
    }
    const soft = change.form === 'liquid' ? done : 0;
    return { name: 'mix', points, numbers: [[thick, solid, gone, kind === 1 ? 0.62 + 0.1 * done : 0.55], [...light(150, 196, 236), 0.05], [...light(232, 212, 172), 0.36], [kind, soft, 0, 0], ZERO, ZERO, ZERO, ZERO, ZERO, ZERO] };
  }

  hang(trial: Trial, passed: number): Scene {
    const { material, how, hanging: it } = trial;
    const made = MADE[material.form];
    const end = likely(material.stretch);
    const top = 2.82;
    const rest = Math.min(1.25, 1.95 / (1 + end / 100));
    const size = it.kilos <= 0 ? 0 : 0.105 + 0.15 * Math.sqrt(Math.min(1.2, it.used));
    const to = rest * (1 + it.stretch / 100);
    const name = `${material.name} ${how.thick}`;
    if (this.#bobOf !== name) { this.#bobOf = name; this.bob = new Bob(to); this.#hung = it.kilos; }
    if (this.#hung !== it.kilos) { this.bob.knock(it.kilos === 0 ? 0.1 : 0.16); this.#hung = it.kilos; }
    // As far as it gives under a weight is how slowly it bobs on it.
    const pull = placeOf(how).gravity;
    if (!it.snapped) this.bob.step(passed, to, { pull, beat: Math.sqrt(pull / Math.max(0.004, (to - rest) * 0.5)) / (2 * Math.PI), loss: 2.2 });
    const thick = Math.max(0.011, Math.min(0.075, 0.016 + 0.016 * Math.log2(1 + how.thick)));
    const points: Point4[] = [];
    const gone = trial.since === 0 ? 9 : (performance.now() - trial.since) / 1_000;
    let hook: readonly [number, number, number];
    if (!it.snapped) {
      const { long, swing } = this.bob;
      const narrow = thick / Math.sqrt(1 + it.stretch / 100);
      for (let i = 0; i <= 8; i += 1) { const t = i / 8; points.push([Math.sin(swing * t) * long * t * 0.9, top - Math.cos(swing * t) * long * t, 0, Math.max(0.006, i === 0 || i === 8 ? narrow * 1.15 : narrow)]); }
      hook = points.at(-1)!.slice(0, 3) as unknown as readonly [number, number, number];
    } else {
      const long = rest * (1 + end / 100);
      const back = Math.min(1, gone / 0.1);
      const half = (long / 2) * (1 - back * (end / (100 + end)) * 0.85);
      const shake = Math.exp(-gone * 2.4) * 0.16 * back;
      for (let i = 0; i <= 8; i += 1) { const t = i / 8; points.push([Math.sin(t * 5 - gone * 26) * shake * t, top - half * t, Math.cos(t * 4 - gone * 21) * shake * t * 0.6, Math.max(0.006, thick * (1 - 0.35 * t ** 6))]); }
      points.push([0, 0, 0, 0]);
      const down = Math.max(size * 2.16, top - long - (pull / 2) * gone * gone);
      hook = [0, down, 0];
      // The rest of it goes with the weight, and lies over it.
      const lies = Math.min(1, gone / 0.5);
      for (let i = 0; i <= 8; i += 1) { const t = i / 8; const a = t * 2.2; points.push([(Math.sin(a) * 0.30 * lies + 0.02 * t) * (0.5 + half), Math.max(0.03, down + half * t * (1 - lies) + Math.sin(a * 1.4) * 0.16 * lies * half - t * size * 1.7 * lies), 0.14 * t * lies, Math.max(0.006, thick * (1 - 0.35 * (1 - 0) * t ** 6))]); }
    }
    return { name: 'hang', points: it.gone ? [] : points, numbers: [[...hook, size], [...made.tint, made.metal], [made.rough, it.snapped ? 0 : Math.max(0, it.used - 0.55) / 0.45 * 0.6, size > 0 ? 1 : 0, made.laid], ZERO, ZERO, ZERO, ZERO, ZERO, ZERO, ZERO] };
  }

  stretch(trial: Trial): Scene {
    const { material, pulled, reading } = trial;
    const made = MADE[material.form];
    const end = likely(material.stretch);
    const rest = Math.min(0.85, 1.78 / (1 + end / 100));
    const long = rest * (1 + (Math.min(1, pulled) * end) / 100);
    const low = 0.78;
    const thin = 1 / Math.sqrt(1 + (Math.min(1, pulled) * end) / 100);
    const back = reading.snapped ? Math.min(1, (pulled - 1) / 0.03) : 0;
    const open = reading.snapped ? 0.012 + (long / 2) * back * (end / (100 + end)) * 0.82 : 0;
    return { name: 'stretch', points: [], numbers: [[low, low + long, Math.max(0.013, 0.058 * thin), 0.066], [...made.tint, made.metal], [made.rough, reading.snapped ? 0 : Math.max(0, pulled - 0.6) * 1.3, low + long * 0.54, open], ZERO, ZERO, ZERO, ZERO, ZERO, ZERO, ZERO] };
  }

  line(trial: Trial, passed: number): Scene {
    const { material, how, out } = trial;
    const made = MADE[material.form];
    const [half, high] = [2.15, 2.3];
    const by = (half * 2 - 0.24) / how.long;
    const name = `${material.name} ${how.long}`;
    if (this.#ropeOf !== name || this.rope === null) { this.#ropeOf = name; this.rope = new Rope(how.long); for (let i = 0; i < 40; i += 1) this.rope.step(0.05, material, how, { floor: (high - 0.03) / by }); }
    const { rope } = this;
    if (out.strung.used >= 1) rope.part(); else if (rope.cut !== null) rope.mend();
    if (passed > 0) rope.step(Math.min(0.05, passed), material, how, { floor: (high - 0.03) / by });
    const thick = Math.max(0.010, Math.min(0.06, 0.012 + 0.013 * Math.log2(1 + how.thick)));
    const points: Point4[] = [];
    for (let i = 0; i <= PIECES; i += 1) { const k = i * 3; points.push([rope.at[k]! * by, high + rope.at[k + 1]! * by, rope.at[k + 2]! * by, thick]); if (rope.cut === i) points.push(ZERO); }
    const mid = points[PIECES / 2]!;
    const size = how.load <= 0 ? 0 : 0.10 + 0.055 * Math.log10(1 + how.load * 3);
    const gone = material.rusts !== undefined ? 1 - out.left.rust : 1 - out.left.sun;
    return { name: 'line', points, numbers: [[half, high, 0, size], [...faded(material, gone * 1.1), made.metal * (material.rusts !== undefined ? out.left.rust : 1)], [Math.min(0.95, made.rough + gone * 0.4), rope.cut !== null ? 0 : Math.max(0, Math.min(1, (out.strung.used - 0.4) / 0.6)) * 0.6, how.load > 0 ? 1 : 0, made.laid], [mid[0], rope.cut === null ? mid[1] : size * 2.16, mid[2], 0], ZERO, ZERO, ZERO, ZERO, ZERO, weatherOf(how)] };
  }

  /** Null for a thing, which has a picture of its own. */
  yard(yard: Yard): Scene | null {
    const { profile: it, how, report, part } = yard;
    const sky = weatherOf({ wind: how.wind, wet: how.wet, celsius: how.celsius, sunny: how.sunny });
    if (it.kind === 'liquid') {
      const full = Math.min(1.7, 0.55 + 0.32 * Math.log10(1 + how.amount));
      const washes = report.does === 'washes';
      const fade = washes && it.mixes ? 1 - part * 0.85 : 1;
      const tint = tintOf(LIQUID, it.name, '150,190,214');
      return { name: 'puddle', points: [], numbers: [[full * (washes ? 1 + part * 0.5 : 1), washes ? 1 : Math.max(0, 1 - part), report.does === 'freezes' ? Math.min(1, part * 1.4 + 0.2) : 0, report.does === 'boils' ? 1 : 0], [...tint.light.map((one) => one + (1 - one) * (1 - fade) * 0.6) as unknown as [number, number, number], tint.clear], // Salts and milk dry to something pale. What is oily only darkens the ground.
      it.leaves !== undefined && part > 0.05 ? (/salt|sugar|crust|scale|white|chalk|lime|milk|powder|film|skin|plastic|rubber|dry paint|crystal/i.test(it.leaves) ? [...light(206, 200, 188), 0.6] : [...light(58, 48, 38), 0.4]) : ZERO, [0.10 + Math.min(0.5, how.wind / 120), 0, 0, 0], ZERO, ZERO, ZERO, ZERO, ZERO, sky] };
    }
    if (it.kind === 'powder') {
      const tint = tintOf(HEAP, it.name, it.grain >= 2 ? '178,186,198' : '240,238,241');
      const gone = report.does === 'stays' ? 0 : report.does === 'washes' ? part * 0.75 : part;
      const size = Math.cbrt(Math.max(0, 1 - gone));
      const flat = report.does === 'melts' || report.does === 'washes' || report.does === 'dissolves';
      const wide = Math.min(1.5, 0.5 + 0.26 * Math.log10(1 + how.amount)) * (report.does === 'melts' ? 1 : size);
      return { name: 'heap', points: [], numbers: [[Math.max(0.05, wide), wide * 0.62 * (report.does === 'melts' ? size * (1 - part * 0.5) : 1), it.grain >= 2 ? 0.15 : Math.max(0.018, Math.min(0.06, 0.02 + it.grain * 0.03)), gone], [...tint.light, it.grain >= 2 && /steel|iron|nail|screw|bolt|metal|alumin|copper|silver|gold/i.test(it.name) ? 0.95 : 0.1], [...(report.does === 'melts' ? tint.light : light(120, 160, 190)), flat && part > 0.02 ? wide * (0.9 + part * 0.5) : 0], ZERO, ZERO, ZERO, ZERO, ZERO, ZERO, sky] };
    }
    if (it.kind === 'gas') {
      const up = floating(it, how);
      const speed = how.wind / 3.6;
      const r = Math.max(0.24, Math.min(0.5, 0.17 * Math.cbrt(how.amount)));
      const { does } = report;
      if (does === 'freezes') return null;
      const from = does === 'rises' ? r * 2.1 : does === 'sinks' ? 2.7 : 1.7;
      const slope = Math.min(6, speed / Math.max(0.15, Math.abs(up.speed)));
      const y = does === 'rises' ? from + part * 3.6 : does === 'sinks' ? from + (r * 1.24 - from) * Math.min(1, part * 1.25) : from;
      const x = -1.5 + Math.min(3.9, part * Math.max(0.2, slope * 1.5) * (speed > 0.3 ? 1 : 0)) + 0.05 * Math.sin(this.wall * 1.6);
      const points: Point4[] = [];
      for (let i = 0; i <= 10; i += 1) { const t = i / 10; points.push([x - Math.min(0.5, speed * 0.05) * t * t + 0.03 * Math.sin(t * 8 + this.wall * 3) * t, Math.max(0.01, y - r * 1.27 - t * 0.85), 0.03 * Math.cos(t * 7 + this.wall * 2) * t, 0.007]); }
      return { name: 'balloon', points, numbers: [[x, y, 0, r], [0.62, 0.018, 0.045, 0], ZERO, ZERO, ZERO, ZERO, ZERO, ZERO, ZERO, sky] };
    }
    return null;
  }
}
/** How sunny, how wet, and how white with frost. */
function weatherOf({ wet, celsius, sunny = !wet, place }: { readonly wind: number; readonly wet: boolean; readonly celsius: number; readonly sunny?: boolean; readonly place?: PlaceId }): Point4 {
  const at = (['earth', 'sea', 'moon', 'mars', 'venus', 'jupiter'] as const).indexOf(place ?? 'earth');
  if (at > 0) return [1, 0, 0, at];
  return [sunny ? 1 : 0, wet && celsius >= 0 ? 1 : 0, celsius < 0 ? Math.min(1, 0.45 - celsius / 30 + (wet ? 0.3 : 0)) : 0, 0];
}
const LIQUID: ReadonlyArray<readonly [RegExp, string]> = [[/milk|paint|glue/i, '236,234,230'], [/coffee|tea|cola|coke|soy|engine|motor/i, '92,52,26'], [/blood|wine|ketchup/i, '150,24,34'], [/honey|syrup|beer|olive|oil|whisk|petrol|gasoline|diesel/i, '224,168,70'], [/bleach|acetone|ethanol|alcohol|spirit/i, '200,214,224'], [/mercury/i, '190,196,204']];
const HEAP: ReadonlyArray<readonly [RegExp, string]> = [[/sand|sawdust|rice/i, '214,184,124'], [/soil|dirt|coffee|cocoa|cinnamon|tobacco/i, '110,76,48'], [/charcoal|coal|graphite|soot|pepper/i, '72,70,74'], [/rust|brick/i, '168,84,44'], [/sulfur/i, '232,212,72'], [/copper sul/i, '60,120,214'], [/gold/i, '226,178,74'], [/copper/i, '196,116,70']];
function tintOf(all: ReadonlyArray<readonly [RegExp, string]>, name: string, usual: string): { readonly light: readonly [number, number, number]; readonly clear: number } { const found = all.find(([form]) => form.test(name))?.[1]; return { light: read(found ?? usual, usual), clear: found === undefined ? 1 : /236,234|92,52|150,24/.test(found) ? 0.15 : 0.7 }; }
