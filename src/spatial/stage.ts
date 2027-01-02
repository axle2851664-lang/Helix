import { inFull, sort } from './live.js';
import type { SpatialObject, SpatialScene } from './SpatialScene.js';

/**
 * What is on the spatial stage, for the parts of Victor that do not draw it.
 *
 * Asked "what are these?" he had never been told there was a stage, so he made
 * something up about a blank square. A test object is there to practise on and
 * stands for nothing, and that is the whole truth about it.
 */
export class Stage {
  #scene: SpatialScene | null = null;
  /** What was on it when it was put away. */
  #before: { objects: readonly SpatialObject[]; at: number } | null = null;
  readonly #now: () => number;

  constructor(now: () => number = () => Date.now()) {
    this.#now = now;
  }

  /** The stage is on screen. Returns what takes it off again. */
  show(scene: SpatialScene): () => void {
    this.#scene = scene;
    return () => {
      if (this.#scene !== scene) return;
      this.#before = { objects: scene.objects, at: this.#now() };
      this.#scene = null;
    };
  }
  get open(): boolean {
    return this.#scene !== null;
  }
  get objects(): readonly SpatialObject[] {
    return this.#scene?.objects ?? [];
  }
  /** What was on it a little while ago, once it has been closed. */
  get justLeft(): readonly SpatialObject[] {
    return this.open || this.#before === null || this.#now() - this.#before.at > LINGERS_MS ? [] : this.#before.objects;
  }
  get selected(): SpatialObject | null {
    return this.#scene?.selected ?? null;
  }
}

const LINGERS_MS = 15 * 60_000;

const TEST = 'a test object: a blank square for practising picking up, moving, turning and resizing. It is not a real thing and there is nothing behind it';

export function describeObject(object: SpatialObject): string {
  if (object.test === true) return TEST;
  // What it is doing now, from the very object that is drawn. What is not in it is not known.
  if (object.live !== undefined) return sort(object.live);
  if (object.sourceUrl !== undefined) return 'a picture from an image search';
  if (object.projectId !== undefined) return 'a picture from one of your projects';
  return object.src === undefined ? 'a blank object' : 'a picture';
}

/** For the model, as background. The names may be words off the internet. */
export function stageNote(stage: Stage | undefined): string {
  if (stage === undefined) return '';
  if (!stage.open) {
    return stage.justLeft.length === 0 ? '' : ['The Spatial screen was open a little while ago and is closed now. On it were:', ...stage.justLeft.slice(0, 20).map((object) => `- "${object.label.slice(0, 120)}": ${describeObject(object)}.`)].join('\n');
  }
  const { objects, selected } = stage;
  if (objects.length === 0) return 'The Spatial screen is open, where things are moved about by hand in front of the camera. Nothing is on it.';
  return [
    'The Spatial screen is open, where things are moved about by hand in front of the camera. On it, from the back to the front:',
    ...objects.slice(0, 20).map((object) => `- "${object.label.slice(0, 120)}" (${object.id})${object.id === selected?.id ? ', selected now' : ''}: ${describeObject(object)}.`),
    ...(selected?.live === undefined ? [] : [`About "${selected.label.slice(0, 120)}", at this moment: ${inFull(selected.live, selected.label)}`]),
  ].join('\n');
}

const KIND = '(?:(?:test|spatial|blank|red|black) )*';
const MANY = `${KIND}(?:objects|squares|shapes|boxes|cubes)`;
const ONE = `${KIND}(?:object|square|shape|box|cube|thing)`;
const HERE = '(?:\\W*$|\\s+(?:on|in|here|there|for|i)\\b)';
const ABOUT_THEM: readonly RegExp[] = [
  new RegExp(`\\b(?:what|which|how many|are|explain|describe|tell me about|list|name)\\b.*\\b(?:these|those|the|test|any|many|my)\\s+${MANY}${HERE}`, 'i'),
  new RegExp(`\\b(?:what|explain|describe|tell me about|is)\\b.*\\b(?:this|that|the|a|test)\\s+${ONE}\\W*$`, 'i'),
  new RegExp(`\\b(?:what|which|how many)\\s+${MANY}\\s+(?:are|is|do|have)\\b`, 'i'),
  /\bwhat are (?:these|those) (?:things|test objects)\W*$/i,
  /\b(?:what(?:'s| is| are)|is there anything|anything|how many)\b.*\bon (?:the |my |this )?(?:stage|spatial)\b/i,
];
const SELECTED = /^\W*(?:(?:ok|okay|victor|hey|so|and)[,\s]+)*(?:what(?:'s| is| am i| are)|tell me about|explain|describe)\s+(?:this|that|it|these|those|selected|i holding|i touching|this one|that one)\W*$/i;
const ASKING = /^\W*(?:(?:ok|okay|victor|hey|so|and|can you|could you|please)[,\s]+)*(?:what(?:'s| is| are)?|tell me(?: more)? about|explain|describe|is|are)\b/i;

const count = (n: number) => (['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'][n] ?? String(n));

/**
 * What can be said about it without a model, because it is simply known. Null
 * for everything else, a real picture among it.
 */
export function aboutStage(text: string, stage: Stage | undefined): string | null {
  if (stage === undefined) return null;
  // Asked about by name, which is only what the button for them calls them.
  if (!stage.open) return ASKING.test(text) && /\btest objects?\b(?!-)/i.test(text) && (stage.justLeft.some((object) => object.test === true) || /\byour\b|\bspatial\b/i.test(text)) ? 'Test objects are blank squares on the Spatial screen, for practising picking up, moving, turning and resizing. They are not real things and there is nothing behind them.' : null;
  const { objects, selected } = stage;
  const said = text.toLowerCase();
  const named = ASKING.test(text) ? objects.filter((object) => new RegExp(`\\b${object.label.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\w)`).test(said)) : [];
  const meant = named.length > 0 ? named : SELECTED.test(text) && selected !== null ? [selected] : null;
  if (meant !== null) return meant.every((object) => object.test === true) ? `${meant.map((object) => object.label).join(' and ')} ${meant.length === 1 ? `is ${TEST}` : 'are test objects: blank squares for practising with. There is nothing behind them'}.` : null;
  if (!ABOUT_THEM.some((pattern) => pattern.test(text))) return null;
  if (objects.length === 0) return /\b(?:stage|spatial|test object)/i.test(text) ? 'Nothing is on the stage. Add test object puts a blank square on it to practise with.' : null;
  const tests = objects.filter((object) => object.test === true);
  const real = objects.filter((object) => object.test !== true);
  const practice = tests.length === 0 ? '' : tests.length === 1
    ? `${tests[0]?.label ?? 'One'} is ${TEST}.`
    : `${count(tests.length)} ${real.length === 0 ? 'objects, and all of them are' : 'of them are'} test objects: blank squares for practising picking up, moving, turning and resizing. They are not real things and there is nothing behind them.`;
  const pictures = real.every((object) => object.live === undefined);
  const rest = real.length === 0 ? '' : pictures ? `${real.length === 1 ? 'There is' : 'There are'} ${real.length === 1 ? 'a picture' : `${count(real.length).toLowerCase()} pictures`} on the stage: ${real.slice(0, 6).map((object) => object.label).join(', ')}${real.length > 6 ? ' and more' : ''}.`
    : real.length === 1 ? `On the stage is ${real[0]?.label ?? 'something'}: ${describeObject(real[0] as SpatialObject)}.` : `There are ${count(real.length).toLowerCase()} things on the stage. ${real.slice(0, 6).map((object) => `${object.label} is ${describeObject(object)}`).join('. ')}${real.length > 6 ? '. And more' : ''}.`;
  return [rest, practice].filter((part) => part !== '').join(' ');
}
