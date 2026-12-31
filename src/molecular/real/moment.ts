import type { Moment } from '../aware/moment.js';
import type { ChangeKind } from '../aware/events.js';
import { inWords, lasting } from './conditions.js';
import { sayReal, TRUST, type Kind } from './estimate.js';
import type { RealPlay } from './RealPlay.js';

/** Those that end in something else than they began with. */
const CHEMICAL: ReadonlySet<Kind> = new Set<Kind>(['fizzing', 'clouding', 'rusting', 'plating', 'breaking down', 'reacting', 'setting']);
const DOING: Readonly<Record<Kind, readonly [string, string]>> = {
  dissolving: ['dissolved', 'Dissolving is not a chemical reaction. The same stuff is there, spread out, and drying the water brings it back.'], thickening: ['swollen', 'It is not a chemical reaction. The chains uncurl and take up water, and dried out they are what they were.'], separating: ['separated', 'It is not a chemical reaction. They only part, the lighter one to the top.'], mixing: ['mixed', 'It is not a chemical reaction. Each molecule stays what it is, with others round it.'],
  fizzing: ['reacted', 'It is a chemical reaction: a gas is made that was not there before.'], clouding: ['settled', 'It is a chemical reaction: a solid is made that will not dissolve.'], 'taking up gas': ['taken up', 'Nearly all of it is not a chemical reaction. The gas only goes into the water.'], rusting: ['done', 'It is a chemical reaction, and a slow one: the metal gives electrons to oxygen.'], plating: ['done', 'It is a chemical reaction: one metal hands its electrons to the ions of the other.'],
  steeping: ['brewed', 'It is not a chemical reaction. The water carries out what was in the leaf or the bean already.'], melting: ['melted', 'It is not a chemical reaction. It is water before and water after, with its molecules let loose from each other.'], waking: ['awake', 'It is alive, and is doing chemistry of its own: it turns sugar into carbon dioxide and a little alcohol.'], 'losing gas': ['over', 'It is not a chemical reaction. The gas was in the drink already, and comes out all at once.'], setting: ['set', 'It is a chemical reaction: the water becomes part of the crystals, and they lock together.'], curdling: ['curdled', 'It is hardly one. The proteins lose the charge that kept them apart, and clump. They are the same proteins.'],
  'breaking down': ['broken down', 'It is a chemical reaction: it comes apart into something simpler.'], reacting: ['done', 'It is a chemical reaction.'], nothing: ['changed', 'Neither. Nothing is happening between them.'],
};
export function momentOfReal(play: RealPlay): Moment {
  const { it, at } = play;
  const share = it.part(at);
  const chemical = CHEMICAL.has(it.kind);
  const [done, answer] = DOING[it.kind];
  const stage = it.stages.filter((one) => one.from <= at + 1e-9).at(-1);
  const state = play.playing ? 'running' as const : at >= it.ends ? 'finished' as const : 'paused' as const;
  const time = at <= 0 ? 'At the start.' : `${lasting(at).charAt(0).toUpperCase()}${lasting(at).slice(1)} in.`;
  const kind: ChangeKind = chemical ? 'chemical transformation' : 'position';
  const percent = Math.round(share * 100);
  const progress = it.kind === 'nothing' ? '' : it.takes === null ? '' : it.kind === 'dissolving' ? `${percent}% of what will dissolve has dissolved.` : `It is ${percent}% ${done}.`;
  return {
    kind: 'glass', title: `${it.put} in ${it.into}, in real life`,
    purpose: `To show what ${it.put} and ${it.into} do in a glass, in ordinary time.`,
    where: { says: time, part: at / it.ends, state },
    evidence: { kind: it.source.origin === 'computed' ? 'computational prediction' : 'known from experience', says: `${it.source.origin === 'computed' ? `It is ${it.source.name}` : 'It goes by usual times, from general reference'}, and not measured here or worked out from the atoms. The times are ${it.trust}: ${TRUST[it.trust]}. ${it.because} The picture is only a drawing of it.` },
    molecules: [], atoms: { total: 0, elements: [] }, bonds: { total: 0, gone: [], made: [], ahead: 0 },
    changes: [...(it.kind === 'nothing' || share <= 0 ? [] : [{ kind, says: chemical ? `Something new is being made. ${progress}` : `${progress} Nothing new is made.` }]), { kind: 'visual effect' as const, says: 'The glass and the grains are drawn, and are not to scale.' }],
    events: it.stages.filter((one) => one.from <= at + 1e-9).map((one) => ({ at: one.from, what: one.says, kind: null })),
    measures: [['Time', at <= 0 ? '0 seconds' : lasting(at)], ...(it.takes === null ? [] : [['Done', `${percent}%`] as const, ['Takes about', lasting(it.takes.likely)] as const])],
    involved: 'In a glass of it there are more atoms than could ever be followed, about a million million million million. Switch to the atoms to see which ones take part.',
    result: null,
    now: [[1, [stage?.says ?? it.headline, progress].filter((one) => one !== '').join(' ')], [2, it.usesConditions ? `That is for ${inWords(it.how, it.solid, it.into)}.` : ''], ...(it.safety[0] === undefined ? [] : [[1, it.safety[0]] as const])].filter((one): one is [number, string] => one[1] !== ''),
    why: it.because,
    says: { reaction: answer, result: chemical ? `${it.headline} Switch to the atoms to see what is made.` : `Nothing new is made. It is still ${it.put} and ${it.into}.`, why: it.tips[0]?.why ?? answer, different: `${progress || it.headline} ${answer}`, real: `The times are an estimate: ${it.trust}, ${TRUST[it.trust]}. ${it.because} The picture is only a drawing.` },
  };
}
export { sayReal };
