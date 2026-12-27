import { readApproval } from './approval.js';

/**
 * What somebody meant by talking over him.
 *
 * Half of what people say while another is speaking is not a turn at all.
 * "Yeah" and "mm-hm" mean go on, a cough means nothing, and "wait" means stop
 * and does not want an answer. Taking any of them for a question is how an
 * assistant that can be interrupted becomes one that cannot finish.
 */
export type Meant =
  /** Something to answer. */
  | 'take'
  /** Be quiet, and listen. */
  | 'hold'
  /** Carry on from where he was. */
  | 'go on';

export interface Overheard {
  readonly heard: string;
  /** What he was saying. */
  readonly saying: string;
  /** How far through it he was, 0 to 1, or null if that is not known. */
  readonly progress: number | null;
  /** How long they went on once he had stopped. */
  readonly afterMs: number;
}

export interface Judgement {
  readonly meant: Meant;
  /** It was his own voice, coming back. */
  readonly himself?: true;
}

const words = (text: string) => text.toLowerCase().replace(/[\u2018\u2019]/g, "'").split(/[^\p{L}\p{N}']+/u).filter((word) => word !== '');

const AROUND = /\b(?:ok|okay|alright|all right|right|well|so|um|uh|erm|oh|hey|please|just|victor|sir|now|yeah|yes|a|for|there|thanks|thank you)\b/g;
const HOLD =
  /^(?:stop|stop it|stop talking|stop that|wait|wait up|hold on|hold up|hang on|(?:one|1) (?:sec|second|moment|minute)|sec|second|moment|minute|pause|quiet|be quiet|shut up|shush|shh+|hush|enough|that's enough|that is enough|never ?mind|forget it|got it|i got it|i get it|thanks|thank you|okay thanks|cut it out|zip it)$/;
const GO_ON = /^(?:go on|continue|carry on|keep going|resume|go ahead|keep talking|carry on then|sorry go on|sorry)$/;
const NODDING =
  /^(?:(?:yeah|yes|yep|yup|ok|okay|right|sure|cool|nice|great|good|wow|huh|hm+|mm+|m+hm+|mhm|uh[- ]?huh|ah|oh|haha|ha|lol|true|exactly|interesting|really|i see|alright|perfect|awesome)\s*)+$/;
/** Said and finished before he has stopped, so length says nothing about them. */
const SHORT = /\b(?:no|nope|stop|wait|what|why|who|when|where|how|which|hello|victor|help|again|louder|repeat)\b/;
const ENOUGH_AFTER_MS = 120;

/** Words he was saying at about that moment, or most of a run of them. */
export function isHimself({ heard, saying, progress }: Overheard): boolean {
  const theirs = words(heard);
  const his = words(saying);
  if (theirs.length === 0 || his.length === 0) return false;
  const at = progress === null ? null : Math.floor(progress * his.length);
  const near = at === null ? his : his.slice(Math.max(0, at - 9), at + 7);
  if (` ${near.join(' ')} `.includes(` ${theirs.join(' ')} `)) return true;
  return theirs.length >= 4 && theirs.filter((word) => near.includes(word)).length / theirs.length >= 0.75;
}

/** Cutting in on something he is telling them. */
export function judge(over: Overheard): Judgement {
  // Transcribers write noises in brackets: "(coughs)", "[music]".
  const heard = over.heard.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').trim();
  const said = words(heard).join(' ');
  if (said === '') return { meant: 'go on' };
  if (isHimself({ ...over, heard })) return { meant: 'go on', himself: true };
  if (GO_ON.test(said) || NODDING.test(said)) return { meant: 'go on' };
  const bare = said.replace(AROUND, ' ').replace(/\s+/g, ' ').trim();
  // "Wait... okay, go on", all in one. The last thing said is what stands.
  const changed = /^(.+) (?:go on|go ahead|continue|carry on|keep going|resume)$/.exec(bare)?.[1]?.replace(/ (?:sorry|no|actually|never ?mind)$/, '');
  if (changed !== undefined && HOLD.test(changed)) return { meant: 'go on' };
  if (HOLD.test(said) || HOLD.test(bare) || /^(?:hey |ok |okay )?victor$/.test(said)) return { meant: 'hold' };
  // A scrap that ended when he did was most likely him.
  if (over.afterMs < ENOUGH_AFTER_MS && !SHORT.test(said)) return { meant: 'go on', himself: true };
  return { meant: 'take' };
}

export const wantsMore = (heard: string): boolean => GO_ON.test(words(heard).join(' ').replace(/^(?:ok|okay|yeah|yes|please|now|victor) /, ''));

/** How he ends a question. By then he has said all of what it is. */
const ASKED = 'Shall I?';

/**
 * Cutting in on a question. A no counts at once.
 *
 * A yes counts only once he has said what it is to. Before that he goes on to
 * the end and hears the answer then: "send this?" is not something to agree to
 * from the first three words. His own voice saying "yes" is never one.
 */
export function judgeAnswer(over: Overheard): Judgement {
  if (isHimself(over)) return { meant: 'go on', himself: true };
  const answer = readApproval(over.heard, true);
  if (answer?.allowed === false) return { meant: 'take' };
  const asked = over.saying.indexOf(ASKED);
  const needed = asked === -1 ? 1 : asked / over.saying.length;
  return { meant: answer !== null && over.progress !== null && over.progress - 0.03 >= needed ? 'take' : 'go on' };
}
