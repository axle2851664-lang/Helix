/**
 * The model catalogue.
 *
 * Model ids here are the exact strings the provider's API accepts. They are
 * complete as written - never append a date suffix, and never construct an id
 * by pattern (there is, for example, no `claude-haiku-5`; the current Haiku is
 * 4.5, and Mistral 5 Flash and Nano have no `-latest` alias at all). A wrong
 * id fails at request time with a 404, so this file is the single place ids
 * are allowed to live.
 *
 * MISTRAL IS FIRST, AND MISTRAL IS THE DEFAULT. This was a Claude-only
 * catalogue while `settings.languageModel` already defaulted to a Mistral id,
 * so `getModelOrDefault` fell through to its first entry and answered "Opus 5"
 * for a Victor that only ever talks to Mistral. That is the same class of
 * fault as the one described on the model tool below: a confident wrong answer
 * about what is running. The order is load-bearing, because the fallback is
 * the first entry.
 *
 * Pricing and context windows are recorded for display and cost estimation.
 * They are a cached snapshot, not a live feed, and are labelled as such in the
 * UI rather than presented as authoritative billing figures.
 */

export type ModelTier = 'opus' | 'sonnet' | 'haiku' | 'flash' | 'nano' | 'large';

export interface ModelSpec {
  /** Exact API model id. */
  id: string;
  /** Short name used in the UI and recognised in switch commands. */
  name: string;
  tier: ModelTier;
  /** One line on when to reach for this model. */
  summary: string;
  /** Maximum input context, in tokens. */
  contextTokens: number;
  /** Maximum output tokens the model can produce in one response. */
  maxOutputTokens: number;
  /** USD per million input tokens. Zero means the price was not confirmed. */
  inputPricePerMTok: number;
  /** USD per million output tokens. Zero means the price was not confirmed. */
  outputPricePerMTok: number;
  /** Spoken or typed aliases that should select this model. */
  aliases: readonly string[];
  /**
   * Aliases that are ordinary English words, and so only count when the
   * whole sentence is the command.
   *
   * "flash", "nano" and "large" cannot be matched the way "opus" can.
   * Treated as ordinary aliases they turn "use a large font", "use the
   * flash on the camera" and "use my nano editor" into model switches -
   * all three were tried, and all three switched. So these match only
   * when nothing else is being asked for: "use Flash" yes, "use the
   * flash on the camera" no.
   */
  bareAliases?: readonly string[];
}

/**
 * Mistral first, then Claude, each ordered most to least capable.
 *
 * The first entry is what an unrecognised stored id falls back to, so it has
 * to be a model Victor can actually reach. Victor is Mistral-only.
 */
export const MODELS = [
  {
    id: 'mistral-5-flash',
    name: 'Mistral 5 Flash',
    tier: 'flash',
    summary: 'The main brain. A million tokens of context, and quick with it.',
    contextTokens: 1_000_000,
    maxOutputTokens: 256_000,
    // Not confirmed per-model: the release note gives one price without
    // saying whether it covers both previews. Zero rather than a number
    // copied from the other one.
    inputPricePerMTok: 0,
    outputPricePerMTok: 0,
    aliases: ['mistral flash', 'mistral 5 flash', '5 flash', 'mistral-5-flash'],
    bareAliases: ['flash'],
  },
  {
    id: 'mistral-5-nano',
    name: 'Mistral 5 Nano',
    tier: 'nano',
    summary: 'Smaller and cheaper than Flash, with the same million-token context.',
    contextTokens: 1_000_000,
    maxOutputTokens: 256_000,
    inputPricePerMTok: 0,
    outputPricePerMTok: 0,
    aliases: ['mistral nano', 'mistral 5 nano', '5 nano', 'mistral-5-nano'],
    bareAliases: ['nano'],
  },
  {
    id: 'mistral-large-4-0',
    name: 'Mistral Large 4',
    tier: 'large',
    summary: 'The previous main brain. Generally available, where Flash and Nano are previews.',
    contextTokens: 1_000_000,
    maxOutputTokens: 128_000,
    inputPricePerMTok: 0,
    outputPricePerMTok: 0,
    aliases: ['mistral large', 'mistral large 4', 'mistral-large-4-0'],
    bareAliases: ['large', 'large 4'],
  },
  {
    id: 'claude-opus-5',
    name: 'Opus 5',
    tier: 'opus',
    summary: 'Most capable. Best for hard reasoning and long agentic work.',
    contextTokens: 1_000_000,
    maxOutputTokens: 128_000,
    inputPricePerMTok: 5,
    outputPricePerMTok: 25,
    aliases: ['opus', 'opus 5', 'opus5', 'claude opus', 'claude opus 5'],
  },
  {
    id: 'claude-sonnet-5',
    name: 'Sonnet 5',
    tier: 'sonnet',
    summary: 'Balanced capability and cost for everyday work.',
    contextTokens: 1_000_000,
    maxOutputTokens: 128_000,
    inputPricePerMTok: 2,
    outputPricePerMTok: 10,
    aliases: ['sonnet', 'sonnet 5', 'sonnet5', 'claude sonnet', 'claude sonnet 5'],
  },
  {
    id: 'claude-haiku-4-5',
    name: 'Haiku 4.5',
    tier: 'haiku',
    // Worth stating plainly in the UI: there is no Haiku 5 to select.
    summary: 'Fastest and cheapest. The current Haiku is 4.5; there is no Haiku 5.',
    contextTokens: 200_000,
    maxOutputTokens: 64_000,
    inputPricePerMTok: 1,
    outputPricePerMTok: 5,
    aliases: ['haiku', 'haiku 4.5', 'haiku 45', 'haiku4.5', 'claude haiku', 'haiku 5'],
  },
] as const satisfies readonly ModelSpec[];

/** One catalogue entry, with its id narrowed to a literal. */
export type Model = (typeof MODELS)[number];

/** The exact set of ids Victor can select. Keep settings/schema.ts in step. */
export type ModelId = Model['id'];

export const DEFAULT_MODEL_ID: ModelId = 'mistral-5-flash';

export const MODEL_IDS: readonly ModelId[] = MODELS.map((model) => model.id);

export function getModel(id: string): Model | undefined {
  return MODELS.find((model) => model.id === id);
}

/** The model to use when a stored id is unrecognised. */
export function getModelOrDefault(id: string): Model {
  return getModel(id) ?? MODELS[0];
}

/**
 * Resolve free text to a model.
 *
 * Longest alias first, so "opus 5" is not shadowed by "opus". Returns null when
 * nothing matches rather than guessing - switching to the wrong model silently
 * would be worse than declining.
 */
export function resolveModel(input: string): Model | null {
  const normalized = input.trim().toLowerCase();
  if (normalized === '') return null;

  const exact = MODELS.find((model) => model.id === normalized);
  if (exact) return exact;

  /*
     A bare alias counts only when the sentence is the command and nothing
     else. Checked before the ordinary aliases so "large 4" is settled
     here rather than by a looser match later.
  */
  for (const model of MODELS) {
    for (const alias of (model as ModelSpec).bareAliases ?? []) {
      if (ONLY_THE_COMMAND(alias).test(normalized)) return model;
    }
  }

  const candidates: Array<{ model: Model; text: string }> = [];
  for (const model of MODELS) {
    candidates.push({ model, text: model.name.toLowerCase() });
    for (const alias of model.aliases) candidates.push({ model, text: alias });
  }
  candidates.sort((a, b) => b.text.length - a.text.length);

  for (const candidate of candidates) {
    // Word-boundary match so "haiku" inside an unrelated word does not count.
    const pattern = new RegExp(`(^|[^a-z0-9])${escapeRegExp(candidate.text)}([^a-z0-9]|$)`);
    if (pattern.test(normalized)) return candidate.model;
  }

  return null;
}

/**
 * Matches a sentence that is a switch command and nothing more.
 *
 * Leading politeness and a verb, the alias, and at most a trailing
 * "please" or "now". Anything else in the sentence means the word was
 * being used for its ordinary meaning.
 */
function ONLY_THE_COMMAND(alias: string): RegExp {
  const verb =
    '(?:switch\\s+to|switch|use|change\\s+to|set\\s+(?:the\\s+)?model\\s+to|' +
    'go\\s+back\\s+to|run\\s+on|talk\\s+on)';
  const tail = '(?:\\s+(?:please|now|model|instead|from\\s+now\\s+on))*';
  return new RegExp(
    `^(?:please\\s+)?(?:${verb}\\s+)?(?:the\\s+)?${escapeRegExp(alias)}${tail}[.!?]?$`,
  );
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, (match) => `\\${match}`);
}

/** Human-readable context size, e.g. "1M" or "200K". */
export function formatContext(tokens: number): string {
  // Zero means the runtime never said, and "0K" reads as a measured figure
  // rather than a missing one. A locally probed model reported exactly that,
  // and the status panel showed "0K context" beside a model that was working
  // perfectly well.
  if (tokens <= 0) return 'unstated';
  if (tokens >= 1_000_000) return `${tokens / 1_000_000}M`;
  return `${Math.round(tokens / 1000)}K`;
}
