/**
 * What Victor is running on: the brain, the keys, and the voice.
 *
 * Read from the parts that know, at the moment of being asked. A model has no
 * idea which model it is, and one asked says whatever the text it learnt from
 * said, so these are answered here and never by one. They are also put in front
 * of it, so that they are right when they come up in passing.
 *
 * About a key there is one thing to know, and that is whether it is filled in.
 * The key itself is held by the shell, which has no way to give it back.
 */
export interface KeyStanding {
  readonly name: string;
  readonly label: string;
  readonly set: boolean;
}

export interface Brain {
  /** Null when nothing would answer. */
  readonly model: string | null;
  readonly provider: string | null;
  readonly providerId: string | null;
  readonly local: boolean;
  readonly reason: string;
  /** What wrote the last reply, where that was something else. */
  readonly last: string | null;
}

export interface Running {
  /** Null where they cannot be seen, which is anywhere but the desktop app. */
  keys(): Promise<readonly KeyStanding[] | null>;
  voice(): Promise<{ readonly text: string; readonly elevenLabs: boolean } | null>;
}

export type Subject = 'brain' | 'keys' | 'voice';

/** What people call them, and whose key it is. */
const PROVIDERS: ReadonlyArray<readonly [RegExp, string, string]> = [
  [/\bmistral\b/i, 'mistral', 'MISTRAL_API_KEY'],
  [/\b(?:gemini)\b/i, 'gemini', 'GEMINI_API_KEY'],
  [/\bcerebras\b/i, 'cerebras', 'CEREBRAS_API_KEY'],
  [/\b(?:claude|anthropic)\b/i, 'anthropic', 'ANTHROPIC_API_KEY'],
  [/\b(?:ollama|local (?:brain|model|ai)|llama|qwen)\b/i, 'ollama', ''],
  [/\b(?:eleven ?labs|11 ?labs)\b/i, 'elevenlabs', 'ELEVENLABS_API_KEY'],
  [/\btavily\b/i, 'tavily', 'TAVILY_API_KEY'],
  [/\bbrave\b/i, 'brave', 'BRAVE_API_KEY'],
  [/\bunsplash\b/i, 'unsplash', 'UNSPLASH_ACCESS_KEY'],
  [/\bpexels\b/i, 'pexels', 'PEXELS_API_KEY'],
  [/\bgoogle\b/i, 'google', 'GOOGLE_SEARCH_API_KEY'],
];
const NAMED = '(?:mistral|gemini|cerebras|claude|anthropic|ollama|llama|qwen|gpt|chat ?gpt|open ?ai|(?:a |the |my |your )?local (?:brain|model|ai))';
const YOU = '(?:you|u|he|victor)';
const NOW = '(?:(?:now|still|currently|really|actually|even|just|right now)\\s+)*';

const BRAIN: readonly RegExp[] = [
  new RegExp(`\\b(?:are|r|is) ${YOU} ${NOW}(?:using|on|running(?: on| with)?|powered by|connected to|set to|hooked up to|talking through)\\s+(?:a |the |my |your )?${NAMED}\\b`, 'i'),
  new RegExp(`\\b(?:are|r|is) ${YOU} ${NOW}(?:a |the )?${NAMED}(?:\\s+(?:brain|model|ai|5|large|flash|nano))*\\W*$`, 'i'),
  new RegExp(`\\b(?:do|does) ${YOU} (?:use|run on|have)\\s+(?:a |the |my )?${NAMED}\\b(?!.*\\bkeys?\\b)`, 'i'),
  new RegExp(`\\bis (?:the |my |your )?${NAMED}(?:'s)?(?: brain| model| ai)? ${NOW}(?:working|connected|on|running|answering|active|being used|hooked up)\\b`, 'i'),
  /\b(?:what|which)(?:'s| is)? (?:\w+ )?(?:brain|model|ai|llm|language model) (?:are|r|is|do|does|am) (?:you|u|he|victor|this|that|it|answering|running|i (?:talking|speaking))\b(?! (?:recommend|suggest|think|prefer|like|good|best))/i,
  /\b(?:what|which) (?:brain|ai|llm) (?:are|is) (?:you|this)\b/i,
  /\b(?:what|who)(?:'s| is) (?:your brain|answering me|running you|powering you)\b/i,
  /\bwhat (?:are|r) (?:you|u) (?:running on|powered by|running)\b/i,
  /\bis your brain (?:working|connected|on|local|running|online|offline)\b/i,
];

const KEYS: readonly RegExp[] = [
  /\b(?:what|which|any|how many|list|show(?: me)?|check|tell me)\b.*\bapi keys?\b/i,
  /\b(?:do|have) (?:i|you|we)\b.*\bapi keys?\b/i,
  /\b(?:are|is) (?:my|the|your|all|any)\b.*\bapi keys?\b/i,
  /\b(?:what|which) keys? (?:are|is|have|do|did) (?:i |you |we )?(?:filled|set|saved|missing|empty|entered|added|there|have|got|need|not)\b/i,
  /\b(?:are|is) (?:my|the|your|all (?:my|the)|any(?: of)?(?: my| the)?) keys? (?:filled|set|saved|missing|empty|entered)\b/i,
];
const NOT_ABOUT_THESE = /\bwhat(?:'s| is| are) (?:an? |the point of )?api keys?\b|\b(?:keyboard|piano|house|car|door|song|music|answer|hot ?keys?|short ?cut|success)\b|^\W*(?:(?:please|victor|can you|could you)[,\s]+)*(?:how|where|add|put|save|change|delete|remove|forget|replace|get|buy|create|make|generate|write|open)\b/i;

const VOICE: readonly RegExp[] = [
  new RegExp(`\\b(?:what|which) voice (?:are|is|do) (?:${YOU}|this|that|it)\\b`, 'i'),
  new RegExp(`\\b(?:are|r|is) ${YOU} ${NOW}(?:back )?(?:using|on|with|speaking (?:with|through)|talking (?:with|through))\\s+(?:the )?(?:eleven ?labs|11 ?labs)\\b`, 'i'),
  /\b(?:is|has|did|are) (?:my |the )?(?:eleven ?labs|11 ?labs)(?: voice| credits?)? (?:\w+ )?(?:working|on|running|run|ran|out|back|gone|finished|used up|down|empty)\b/i,
  /\bwhy (?:do|did|does|has|is|are) (?:you|your voice|he|his voice) (?:sound|sounding|change|changed|different|robotic)\b/i,
];

export function asksWhatHeRunsOn(text: string): readonly Subject[] {
  const subjects: Subject[] = [];
  if (BRAIN.some((one) => one.test(text))) subjects.push('brain');
  if (!NOT_ABOUT_THESE.test(text)) {
    const named = PROVIDERS.some(([pattern, , key]) => key !== '' && pattern.test(text));
    const oneKey = named && /\bkeys?\b/i.test(text) && /^\W*(?:and |so |ok |okay |victor |hey )*(?:is|are|do|does|did|have|has|what|which)\b/i.test(text);
    if (oneKey || KEYS.some((one) => one.test(text))) subjects.push('keys');
  }
  if (VOICE.some((one) => one.test(text))) subjects.push('voice');
  return subjects;
}

/** "Tavily (web search, 1,000 a month free)" on a list of ten is too much. */
const plain = (label: string) => label.replace(/,[^)]*\)/, ')').replace(/ \((?:voice|web search|images)\)/, (kind) => kind);
const bare = (label: string) => label.replace(/\s*\(.*$/, '');
const list = (labels: readonly string[]) => (labels.length < 2 ? labels.join('') : `${labels.slice(0, -1).join(', ')} and ${labels.at(-1) ?? ''}`);

export function aboutKeys(text: string, keys: readonly KeyStanding[] | null): string {
  if (keys === null) return 'I can only see which keys are filled in from the Victor desktop app.';
  // "Which keys" is about them all, whoever else is mentioned.
  const all = /\b(?:which|what|list|all|any|every)\b[^.,?]*\bkeys\b/i.test(text);
  const asked = all ? [] : PROVIDERS.filter(([pattern, , name]) => name !== '' && pattern.test(text)).flatMap(([, , name]) => keys.filter((key) => key.name === name));
  if (asked.length > 0) {
    return asked.map((key) => `The ${bare(key.label)} key is ${key.set ? 'filled in' : 'not filled in. It goes in Settings, under Keys'}.`).join(' ');
  }
  const set = keys.filter((key) => key.set).map((key) => plain(key.label));
  const empty = keys.filter((key) => !key.set).map((key) => plain(key.label));
  return [
    set.length === 0 ? 'No keys are filled in.' : `Filled in: ${list(set)}.`,
    ...(empty.length === 0 ? [] : [`Empty: ${list(empty)}.`]),
    'I can see whether a key is there, not what it is.',
  ].join(' ');
}

export function aboutBrain(text: string, brain: Brain, keys: readonly KeyStanding[] | null): string {
  const asked = PROVIDERS.find(([pattern, id]) => pattern.test(text) && ['mistral', 'gemini', 'cerebras', 'anthropic', 'ollama'].includes(id));
  if (brain.model === null) return `${asked === undefined ? '' : 'No. '}Nothing is answering at the moment. ${brain.reason}`;
  const what = `${brain.model} is what thinks for me, ${brain.local ? 'running on this computer. Nothing you say to it is sent anywhere.' : `through ${brain.provider ?? 'its own service'}, which is a service off this computer.`}`;
  const last = brain.last === null ? '' : ` The last reply was written by ${brain.last}.`;
  if (asked === undefined) return `${what}${last}`;
  const [, id, name] = asked;
  const right = brain.providerId === id || new RegExp(`\\b${id}\\b`, 'i').test(brain.model);
  const key = right ? undefined : keys?.find((one) => one.name === name);
  return `${right ? 'Yes' : 'No'}. ${what}${last}${key === undefined ? '' : ` The ${bare(key.label)} key is ${key.set ? 'filled in' : 'not filled in'}.`}`;
}

/** The same, for the model, so it is right about itself in passing. */
export function runningNote(brain: Brain, keys: readonly KeyStanding[] | null, voice: string | null): string {
  if (brain.model === null) return '';
  return [
    '\n\nWHAT YOU ARE RUNNING ON',
    'Read from this program just now, so it is known and not a guess. Say so plainly if it comes up, and do not bring it up yourself.',
    `- Thinking: ${brain.model}, ${brain.local ? 'on this computer' : `through ${brain.provider ?? 'a service'}, off this computer`}.`,
    ...(voice === null ? [] : [`- Speaking, on calls only: ${voice}`]),
    ...(keys === null ? [] : [`- API keys filled in: ${list(keys.filter((key) => key.set).map((key) => bare(key.label))) || 'none'}. Not filled in: ${list(keys.filter((key) => !key.set).map((key) => bare(key.label))) || 'none'}. You cannot see the keys themselves.`]),
  ].join('\n');
}
