import { placeOf } from './places.js';
import type { Moment } from '../aware/moment.js';
import { lasting } from '../real/conditions.js';
import { likely, MATERIALS, nearest, toughness, type Material } from './materials.js';
import type { Trial } from './Trial.js';
import { hangSaid } from './hang.js';
import { outlook, strung, TIMES_SAFE, type Outlook, type Weather } from './weather.js';

/** Two figures, which is as much as any of it is worth. */
export const num = (n: number): string => { if (!Number.isFinite(n)) return '\u2013'; if (n === 0) return '0'; const size = 10 ** (Math.floor(Math.log10(Math.abs(n))) - 1); const it = Math.round(n / size) * size; return Math.abs(it) >= 1_000 ? Math.round(it).toLocaleString('en') : String(Number(it.toPrecision(2))); };
const span = (low: number, high: number) => (num(low) === num(high) ? num(low) : `${num(low)} to ${num(high)}`);
export const weigh = (kg: number): string => (kg >= 1_000 ? `${num(kg / 1_000)} tonnes` : kg >= 1 ? `${num(kg)} kg` : kg >= 0.001 ? `${num(kg * 1_000)} g` : `${num(kg * 1e6)} mg`);
export const press = ([low, high]: readonly [number, number]): string => (low >= 1_000 ? `${span(low / 1_000, high / 1_000)} GPa` : `${span(low, high)} MPa`);
export const months = (n: number): string => (n < 0.25 ? 'a few days' : lasting(n * 30.4 * 86_400));
const monthsSpan = ([low, high]: readonly [number, number]) => `${months(low)} to ${months(high)}`;
export const size = (mm: number) => (mm < 0.1 ? `${num(mm * 1_000)} micron` : `${num(mm)} mm`);
const metres = (m: number) => (m < 1 ? `${num(m * 100)} cm` : `${num(m)} m`);
export const FORM: Readonly<Record<Material['form'], readonly [thin: string, thick: string]>> = { fibre: ['thread', 'cord'], wire: ['wire', 'wire'], solid: ['strand', 'rod'], film: ['strand', 'strand'] };
export const formOf = (it: Material, how: Weather) => FORM[it.form][how.thick <= 0.15 ? 0 : 1];
const low = (name: string) => (/^[A-Z]{2,}|^(?:Kevlar|Dyneema)/.test(name) ? name : name.toLowerCase());
const cap = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
/** What is being done to it, as it would be said. */
export const inWeather = (it: Material, how: Weather): string => `a ${size(how.thick)} ${formOf(it, how)}, ${metres(how.long)} long, ${placeOf(how).id === 'earth' ? '' : `${placeOf(how).where}, `}${placeOf(how).id === 'moon' ? 'with no air' : how.wind < 1 ? placeOf(how).id === 'sea' ? 'in still water' : 'in still air' : `in a ${num(how.wind)} km/h ${placeOf(how).flows.toLowerCase()}`}${how.load > 0 ? ` with ${weigh(how.load)} hung on it` : ''}${how.wet ? ', soaked' : ''}${Math.abs(how.celsius - 20) < 1 ? '' : `, at ${Math.round(how.celsius)} \u00b0C`}${how.months > 0 ? `, after ${months(how.months)} in strong sun` : ''}`;

export function verdictOf(it: Material, how: Weather, out: Outlook = outlook(it, how)): string {
  const name = cap(low(it.name));
  const used = Math.round(out.strung.used * 100);
  if (out.verdict === 'falls apart') return `${name} falls apart. ${it.rain}`;
  if (out.left.heat < 0.02) return `${name} is gone at ${Math.round(how.celsius)} \u00b0C. ${it.heat}`;
  if (out.verdict === 'snaps') return `${name} snaps. It is pulled ${out.strung.used >= 1.95 ? `about ${num(out.strung.used)} times as hard as` : 'harder than'} it can take.`;
  if (out.verdict === 'most likely snaps') return `${name} most likely snaps. It is pulled with about ${used}% of what it can take, and only the best of it would hold.`;
  if (out.verdict === 'might snap') return `${name} might snap. It is at about ${used}% of what it can take, and a weaker piece of it would go.`;
  return `${name} holds, at about ${used < 1 ? 'less than 1' : used}% of what it can take.`.replace('about less', 'less');
}
/** What the wind does to it. */
export function windOf(how: Weather, out: Outlook): string {
  const { wind, weight, swing, out: bow } = out.strung;
  const down = /snaps$|apart/.test(out.verdict) && out.verdict !== 'might snap';
  const push = how.wind < 1 || wind === 0 ? `There is no ${placeOf(how).flows.toLowerCase()} on it.` : `The ${placeOf(how).flows.toLowerCase()} pushes on it with ${num(wind * how.long)} newtons in all, ${wind > weight ? `${num(wind / weight)} times its own weight` : 'less than its own weight'}, and ${swing > 70 && !down ? 'blows it out nearly flat' : swing > 20 ? `swings it out ${Math.round(swing)} degrees` : 'hardly swings it'}${down ? '' : swing > 20 ? `, ${metres(bow)} out of line` : `. It hangs ${metres(bow)} down at the middle`}.`;
  const snaps = down || placeOf(how).id === 'moon' ? '' : out.snapsAt === null ? ` No wind ${placeOf(how).id === 'earth' ? 'on Earth' : 'there'} would snap it by itself. Chafing and knots would have it first.` : ` A steady ${placeOf(how).flows.toLowerCase()} of ${out.snapsAt[0] < 1 ? 'hardly anything' : `${num(out.snapsAt[0])}${out.snapsAt[1] >= 499 ? ' km/h' : ` to ${num(out.snapsAt[1])} km/h`}`}${out.snapsAt[1] >= 499 ? ' could be enough to snap a weak piece of it' : ' would snap it'}.`;
  return `${push}${snaps}${out.hums !== null && out.hums > 20 && out.hums < 15_000 ? ` It would hum at about ${num(out.hums)} hertz.` : ''}`;
}
export const airOf = (how: Weather, out: Outlook): string => !Number.isFinite(out.falls) ? 'There is no air here, so nothing holds it up. Let go of, it falls as fast as a hammer would.' : `Let go of, a piece of it falls at ${out.falls < 1 ? `${num(out.falls * 100)} cm` : `${num(out.falls)} m`} a second and no faster, held up by the ${placeOf(how).id === 'sea' ? 'water' : 'air'}${out.falls < 0.3 ? '. It would drift off on any breeze' : ''}. ${how.thick < 1 ? 'Thin things have a lot of side for their weight, so air slows them most.' : 'Twice as thick, and it would fall about 1.5 times as fast.'}`;
export function sunOf(it: Material, how: Weather, out: Outlook): string {
  const warm = out.skin - how.celsius;
  const skin = ` Noon sun warms it by ${warm < 1 ? 'less than a degree' : `about ${num(warm)} degrees`}.`;
  if (it.sun === undefined) return `I have nothing measured of what the sun does to it.${skin}`;
  if (it.sun === null) return `${it.light}${skin}`;
  const thick = Math.max(1, Math.sqrt(how.thick / 0.3));
  return `${it.light} Out in strong sun, ${size(how.thick)} of the bare stuff is down to half its strength after roughly ${monthsSpan([it.sun[0] * thick, it.sun[1] * thick])}.${how.months > 0 ? ` After ${months(how.months)}, ${share(out)} of it is left.` : ''}${skin}`;
}
const share = (out: Outlook) => { const [a, b] = out.leftSpan.map((one) => Math.round(one * 100)) as [number, number]; return a === b ? `${a}%` : `${a} to ${b}%`; };
export const rainOf = (it: Material): string => `${it.rain}${it.rusts === undefined ? '' : ` Rust eats about ${num(it.rusts[0] / 1_000)} to ${num(it.rusts[1] / 1_000)} mm a year from each side.`}`;
export const SURE = 'The size, the weight and the wind are worked out, and can be trusted to about a fifth. Strength is from handbooks and varies with the make. How soon the sun weakens it is the roughest, and could be several times out.';
export const sureOf = (it: Material): string => (it.read === undefined ? SURE : 'These figures were read from the web just now and are not checked. Take them as the right size of number, and no more.');
export function pulledOf(trial: Trial): string | null {
  const top = trial.ceiling;
  if (top === null) return null;
  const named: Readonly<Record<string, string>> = { C: 'carbon', N: 'nitrogen', O: 'oxygen', Si: 'silicon', S: 'sulfur', Cl: 'chlorine', F: 'fluorine' };
  const [a, b] = top.bond.map((one) => named[one] ?? one);
  const many = trial.pull?.runs.length ?? 0;
  return `I pulled a short piece of its chain apart atom by atom${many > 1 ? `, ${many === 2 ? 'twice' : `${many === 3 ? 'three' : many} times`}` : ''}. It went at ${a === b ? `a bond between two ${a}s` : `a bond between ${a} and ${b}`}. If every chain in it lay straight and ran from end to end, it could stand about ${num(top.strength)} GPa. Real ${low(trial.material.name)} reaches ${top.reached >= 0.995 ? 'about as much' : top.reached < 0.01 ? `${num(top.reached * 100)}% of that` : `about ${Math.round(top.reached * 100)}% of that`}, since its chains are crooked and slip past each other.`;
}

/** What would better it, each worked out again that way. */
export interface Tip { readonly what: string; readonly why: string; readonly change: Partial<Weather> | null }
export function tipsFor(it: Material, how: Weather, out: Outlook): Tip[] {
  const tips: Tip[] = [];
  if (out.verdict === 'falls apart') tips.push({ what: 'Keep it dry', why: 'Nothing else helps it in the wet. Coating it only puts that off.', change: { wet: false } });
  const used = (given: Partial<Weather>) => strung(it, { ...how, ...given }, 'low').used;
  if (out.verdict !== 'falls apart' && used({}) > 1 / TIMES_SAFE) {
    let thick = how.thick;
    while (thick < 50 && used({ thick }) > 1 / TIMES_SAFE) thick *= 1.06;
    const to = Number(thick.toPrecision(2));
    if (thick < 50) tips.push({ what: `Make it ${num(to)} mm thick`, why: `Then it is never pulled to more than a fifth of what it can take, which is what ropes are trusted with. Twice as thick is four times as strong.`, change: { thick: to } });
  }
  if (it.sun != null && it.sun[0] < 24) tips.push({ what: 'Keep the sun off it', why: `A sleeve, paint, or a black or stabilised grade. The sun is what ages it soonest.`, change: how.months > 0 ? { months: 0 } : null });
  if (it.rusts !== undefined) tips.push({ what: 'Have it galvanised or stainless', why: 'Zinc goes first, and keeps the rust off for decades.', change: null });
  if (out.verdict !== 'holds' || used({ months: Math.max(how.months, 24) }) > 1) {
    const other = MATERIALS.filter((one) => one !== it && one.cost === 'cheap' && (one.form === 'fibre' || one.form === 'wire')).map((one) => ({ one, used: strung(one, { ...how, months: Math.max(how.months, 24) }, 'low').used })).sort((a, b) => a.used - b.used)[0];
    if (other !== undefined && other.used < 0.9) tips.push({ what: `Use ${low(other.one.name)} instead`, why: `It is cheap, and the same size of it would still hold after two years of sun.`, change: null });
  }
  return tips.slice(0, 4);
}

const beside = (it: Material): string => {
  const silk = MATERIALS[0]!;
  if (it === silk) return '';
  const [s, t] = [likely(it.strength) / likely(silk.strength), toughness(it) / toughness(silk)];
  const as = (n: number) => (n > 1.15 ? `${num(n)} times as` : n > 0.87 ? 'about as' : `${Math.max(1, Math.round(n * 100))}% as`);
  return `Beside spider silk it is ${as(s)} strong and ${as(t)} tough.`;
};
export const besideSilk = beside;
export function sayTrial(trial: Trial, aloud = false): string {
  const { material: it, how, out } = trial;
  if (aloud) return `${verdictOf(it, how, out)} That is ${inWeather(it, how)}. Hung straight, it would take about ${weigh(out.holds)}, and I would trust it with ${weigh(out.safe)}. ${it.sun == null ? it.light : `In strong sun it is down to half its strength in roughly ${monthsSpan(it.sun)}.`}`.replace(/\u00b0C/g, 'degrees').replace(/km\/h/g, 'kilometre an hour').replace(/\bmm\b/g, 'millimetre');
  const pulled = pulledOf(trial);
  return [
    `**${verdictOf(it, how, out)}** That is ${inWeather(it, how)}.`,
    [
      `- **Strength:** it breaks at ${press(it.strength)}, ${span(...it.stretch)}% longer than it was. Hung straight, this ${formOf(it, how)} takes about ${weigh(out.holds)}. Trust it with ${weigh(out.safe)}. ${beside(it)}`.trim(),
      `- **Wind:** ${windOf(how, out)}`, `- **Air resistance:** ${airOf(how, out)}`, `- **Sun:** ${sunOf(it, how, out)}`, `- **Rain:** ${rainOf(it)}`, `- **Heat:** ${it.heat}`,
      ...(pulled === null ? [] : [`- **Its chain:** ${pulled}`]),
    ].join('\n'),
    `_${sureOf(it)}_`,
  ].join('\n\n');
}
export function sayTips(trial: Trial, aloud = false): string {
  const tips = tipsFor(trial.material, trial.how, trial.out);
  if (tips.length === 0) return `${verdictOf(trial.material, trial.how, trial.out)} There is nothing it needs for that.`;
  return aloud ? `${tips.slice(0, 2).map((one) => one.what).join('. ')}.` : `**What would make it last**\n${tips.map((one) => `- **${one.what}.** ${one.why}`).join('\n')}`;
}
const COST: Readonly<Record<Material['cost'], string>> = { cheap: 'cheap', fair: 'fairly cheap', dear: 'expensive', 'not sold': 'not sold by the reel' };
export const costOf = (it: Material) => COST[it.cost];
/** One material against another, in what there are figures for. */
export function versusOf(a: Material, b: Material): { readonly says: string[]; readonly rows: ReadonlyArray<readonly [string, string, string]> } {
  const times = (x: number, y: number, more: string, same: string) => { const r = Math.max(x, y) / Math.min(x, y); const [m, l] = x >= y ? [a, b] : [b, a]; return r < 1.15 ? `They are about as ${same} as each other.` : `${cap(low(m.name))} is about ${num(r)} times as ${more} as ${low(l.name)}.`; };
  const overlap = a.strength[0] <= b.strength[1] && b.strength[0] <= a.strength[1];
  const sun = (it: Material) => (it.sun === undefined ? 'not known' : it.sun === null ? 'hardly touched' : `half in ${monthsSpan(it.sun)}`);
  return {
    says: [`${times(likely(a.strength), likely(b.strength), 'strong', 'strong')}${overlap ? ' Their ranges overlap, so it depends on the make.' : ''}`, times(toughness(a), toughness(b), 'tough', 'tough') + ' That is how much it soaks up before it breaks.', times(likely(a.strength) / a.density, likely(b.strength) / b.density, 'strong for its weight', 'strong for their weight')],
    rows: [['Breaks at', press(a.strength), press(b.strength)], ['Stretches by', `${span(...a.stretch)}%`, `${span(...b.stretch)}%`], ['Toughness', `${num(toughness(a))} MJ/m\u00b3`, `${num(toughness(b))} MJ/m\u00b3`], ['Weight', `${num(a.density)} g/cm\u00b3`, `${num(b.density)} g/cm\u00b3`], ['In strong sun', sun(a), sun(b)], ['Wet', `${Math.round(a.wet * 100)}%`, `${Math.round(b.wet * 100)}%`], ['Price', costOf(a), costOf(b)]],
  };
}
export function sayVersus(a: Material, b: Material, aloud = false): string {
  const { says, rows } = versusOf(a, b);
  return aloud ? says.slice(0, 2).join(' ') : `${says.join(' ')}\n\n| | ${a.name} | ${b.name} |\n|---|---|---|\n${rows.map((row) => `| ${row.join(' | ')} |`).join('\n')}`;
}
export function sayLike(to: Material, aloud = false): string {
  const all = nearest(to);
  const cheap = all.find((one) => one.cost === 'cheap') ?? all[0]!;
  const why = versusOf(cheap, to);
  const first = `The cheapest thing that comes close to ${low(to.name)} is **${low(cheap.name)}**.`;
  if (aloud) return `${first.replace(/\*/g, '')} ${why.says[0]} ${why.says[1]}`;
  return `${first} ${why.says[0]} ${why.says[1]}\n\nNearest first, by strength, stretch and toughness for their weight:\n${all.slice(0, 4).map((one, i) => `${i + 1}. **${one.name}**, ${costOf(one)}: ${press(one.strength)}, stretches ${span(...one.stretch)}%, toughness ${num(toughness(one))} against ${num(toughness(to))} MJ/m\u00b3`).join('\n')}\n\nNone of them is both as strong and as tough. ${to.name === 'Spider silk' ? 'Spider silk gets there by having stiff crystals joined by loose coils in one thread, which nobody makes cheaply yet.' : ''}`.trim();
}

export function momentOfTrial(trial: Trial): Moment {
  const { material: it, how, out, playing, view, hanging: on, reading } = trial;
  const verdict = verdictOf(it, how, out);
  const pulled = pulledOf(trial);
  const time = how.months <= 0 ? 'New, before any sun.' : `${cap(months(how.months))} outside.`;
  return {
    kind: 'glass',
    title: view === 'hang' ? `${it.name}, with weights hung from it` : view === 'stretch' ? `${it.name}, stretched between two grips` : `${it.name}, outside`,
    purpose: view === 'hang' ? `To find how much ${low(it.name)} can hold.` : view === 'stretch' ? `To find how far ${low(it.name)} stretches, and how hard it pulls back.` : `To show what wind, sun, rain, heat and weight do to ${low(it.name)}.`,
    where: view === 'hang' ? { says: on.kilos <= 0 ? 'Nothing is on it yet.' : `${weigh(on.kilos)} is on it.`, part: Math.min(1, on.used), state: trial.filling ? 'running' : 'paused' } : view === 'stretch' ? { says: reading.snapped ? 'It has snapped.' : `${num(reading.stretch)}% longer than it was.`, part: Math.min(1, trial.pulled), state: trial.stretching ? 'running' : 'paused' } : { says: time, part: Math.min(1, how.months / 120), state: playing ? 'running' : 'paused' },
    evidence: { kind: 'computational prediction', says: `${sureOf(it)} The line is drawn, and its thickness is not to scale.` },
    molecules: [], atoms: { total: 0, elements: [] }, bonds: { total: 0, gone: [], made: [], ahead: 0 },
    changes: [{ kind: 'position', says: 'The line stretches and swings. That is not a chemical reaction.' }, ...(how.months > 0 && it.sun != null ? [{ kind: 'chemical transformation' as const, says: `Sunlight is breaking its chains. ${Math.round(out.left.sun * 100)}% of its strength is left from that.` }] : [])],
    events: [], involved: 'There are far too many atoms in a line of it to follow. Pull its chain apart to see which bond gives way first.',
    measures: [['Pulled with', `${num(out.strung.tension)} N`], ['Of what it can take', Number.isFinite(out.strung.used) ? `${Math.round(out.strung.used * 100)}%` : 'all of it'], ['Strength left', share(out)], ['Takes, hung straight', weigh(out.holds)], ['To be trusted with', weigh(out.safe)]],
    result: null,
    now: [...(view === 'hang' ? [[1, hangSaid(trial)] as const] : view === 'stretch' ? [[1, reading.snapped ? `It snapped at about ${num(reading.stretch)}% longer.` : `It is ${num(reading.stretch)}% longer and pulls back with ${num(reading.stress)} MPa.`] as const] : []), [view === 'hang' || view === 'stretch' ? 2 : 1, `${verdict} That is ${inWeather(it, how)}.`], [1, windOf(how, out)], [1, sunOf(it, how, out)], [2, airOf(how, out)], ...(pulled === null ? [] : [[2, pulled] as const])],
    why: `${it.light} ${it.heat} ${it.rain}`,
    says: { why: out.verdict === 'holds' ? `It holds because this weather pulls on it far less hard than it takes to break it. ${beside(it)}` : `${verdict} ${tipsFor(it, how, out)[0]?.why ?? ''}`.trim(), real: sureOf(it), reaction: it.sun != null && how.months > 0 ? `Yes, slowly. ${it.light}` : 'No. Being pulled, blown about and wetted is not a chemical reaction. Sunlight would be, given time.' },
  };
}
