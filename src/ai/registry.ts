import type { Capability, ModelInfo } from './types.js';

/**
 * The model registry.
 *
 * One entry per model, each recording which inference provider serves it. The
 * same family can appear more than once under different providers, which is
 * the point: Llama on Cerebras and Llama running locally are the same model
 * and two entirely different arrangements of cost, speed and privacy.
 *
 * On the seeded entries below, and why several say `unverified`:
 *
 * Cerebras publishes its own model list through the API, and that list is the
 * authority. What is written here is a seed so the interface has something to
 * show before a key exists, and every id in it is marked according to how well
 * I actually know it. `gpt-oss-120b` appears in their documentation. The
 * others are families Cerebras is known to serve, whose exact wire ids I have
 * not confirmed - so they are `unverified`, and the router will not choose one
 * without saying so. Writing a plausible id here and letting it 404 at request
 * time would be worse than admitting the gap.
 */

/**
 * Infrastructures Victor has a provider class for.
 *
 * A static fact about this codebase, not about what is configured or what a
 * router was handed - which is the distinction that matters when saying why a
 * request could not be answered. "No key" and "no implementation" send the
 * user to two different places, and conflating them sent them to the wrong
 * one: the message used to tell everybody the connection was not built, which
 * stopped being true the moment the Mistral provider existed.
 *
 * Anthropic is deliberately absent. `inference.rs` can reach api.anthropic.com
 * and the registry lists Claude models, but nothing on this side implements
 * the provider - see the note on those entries.
 *
 * `providers.test.ts` asserts this matches the classes that actually exist, so
 * it cannot drift from the truth it claims to state.
 */
export const IMPLEMENTED_INFERENCE_PROVIDERS: readonly string[] = [
  'ollama',
  'gemini',
  'cerebras',
  'mistral',
];

export const MODEL_REGISTRY: readonly ModelInfo[] = [
  // -------------------------------------------------------- Gemini (cloud)
  //
  // Seeds only. Google's own model list is fetched at startup and replaces
  // these entirely, which is why they are `unverified` - the ids here are
  // written from documentation and the live list is the authority.
  {
    id: 'gemini-2.5-flash',
    name: 'Gemini 2.5 Flash',
    family: 'Gemini',
    author: 'Google',
    inferenceProvider: 'gemini',
    capabilities: ['chat', 'reasoning', 'coding', 'fast', 'long-context', 'vision'],
    contextLength: 1_000_000,
    maxOutputTokens: null,
    status: 'unverified',
    note: 'Written from Google\u2019s documentation. The live model list replaces this at startup.',
  },
  {
    id: 'gemini-2.5-pro',
    name: 'Gemini 2.5 Pro',
    family: 'Gemini',
    author: 'Google',
    inferenceProvider: 'gemini',
    capabilities: ['chat', 'reasoning', 'coding', 'long-context', 'vision'],
    contextLength: 1_000_000,
    maxOutputTokens: null,
    status: 'unverified',
    note: 'Written from Google\u2019s documentation. The live model list replaces this at startup.',
  },
  // ------------------------------------------------------ Cerebras (cloud)
  {
    id: 'gpt-oss-120b',
    name: 'gpt-oss 120B',
    family: 'gpt-oss',
    author: 'OpenAI',
    inferenceProvider: 'cerebras',
    capabilities: ['chat', 'reasoning', 'coding', 'fast'],
    contextLength: 128_000,
    maxOutputTokens: null,
    status: 'unverified',
    note: 'Named in the Cerebras documentation. Context length and output limit are not confirmed; the live model list is authoritative.',
  },
  {
    id: 'llama-3.3-70b',
    name: 'Llama 3.3 70B',
    family: 'Llama',
    author: 'Meta',
    inferenceProvider: 'cerebras',
    capabilities: ['chat', 'reasoning', 'coding', 'fast'],
    contextLength: 128_000,
    maxOutputTokens: null,
    status: 'unverified',
    note: 'A family Cerebras is known to serve. The exact wire id is not confirmed - check the live model list before relying on it.',
  },
  {
    id: 'qwen-3-32b',
    name: 'Qwen 3 32B',
    family: 'Qwen',
    author: 'Alibaba',
    inferenceProvider: 'cerebras',
    capabilities: ['chat', 'reasoning', 'coding'],
    contextLength: 128_000,
    maxOutputTokens: null,
    status: 'unverified',
    note: 'A family Cerebras is known to serve. The exact wire id is not confirmed - check the live model list before relying on it.',
  },

  // ----------------------------------------------------- Anthropic (cloud)
  //
  // Anthropic is the inference provider for Claude models; it is not the model
  // either. These three were marked `available`, and nothing could run them:
  // there is no AnthropicProvider, only Cerebras, Ollama and Local. The router
  // filtered them out silently - so nothing ever broke - while the Models
  // screen went on presenting them as working configurations.
  //
  // `available` is a claim that a thing works, so they are `unavailable` with
  // a reason, the same treatment the local placeholder already had. The Rust
  // side does know how to reach api.anthropic.com; what is missing is the
  // provider on this side. A note costs less than a false green light.
  {
    id: 'claude-opus-5',
    name: 'Opus 5',
    family: 'Claude',
    author: 'Anthropic',
    inferenceProvider: 'anthropic',
    capabilities: ['chat', 'reasoning', 'coding', 'vision', 'long-context'],
    contextLength: 1_000_000,
    maxOutputTokens: 128_000,
    status: 'unavailable',
    note: 'No Anthropic provider is built on this side yet, so nothing can run this. The Anthropic API is also paid, per token.',
  },
  {
    id: 'claude-sonnet-5',
    name: 'Sonnet 5',
    family: 'Claude',
    author: 'Anthropic',
    inferenceProvider: 'anthropic',
    capabilities: ['chat', 'reasoning', 'coding', 'vision', 'long-context'],
    contextLength: 1_000_000,
    maxOutputTokens: 128_000,
    status: 'unavailable',
    note: 'No Anthropic provider is built on this side yet, so nothing can run this. The Anthropic API is also paid, per token.',
  },
  {
    id: 'claude-haiku-4-5',
    name: 'Haiku 4.5',
    family: 'Claude',
    author: 'Anthropic',
    inferenceProvider: 'anthropic',
    capabilities: ['chat', 'coding', 'vision', 'fast'],
    contextLength: 200_000,
    maxOutputTokens: 64_000,
    status: 'unavailable',
    note: 'No Anthropic provider is built on this side yet, so nothing can run this. The Anthropic API is also paid, per token.',
  },

  // ----------------------------------------------------------- Mistral
  // Seeded, not discovered. The provider asks Mistral for its real list on
  // first use and replaces these; until then they are what the Models screen
  // has to go on, and they are marked `unverified` so nothing here can turn a
  // guess into a claim about what is runnable.
  /*
    These ids must agree with `src/models/catalog.ts`. They are two lists
    for two jobs - the catalogue resolves what a person says into an id,
    this one says which provider can run it - and a model in one but not
    the other produces a working switch that then cannot be routed. That
    is not hypothetical: adding Flash to the catalogue alone made Victor
    accept "use Flash" and then answer that no provider was implemented.
  */
  {
    id: 'mistral-5-flash',
    name: 'Mistral 5 Flash',
    family: 'Mistral',
    author: 'Mistral AI',
    inferenceProvider: 'mistral',
    capabilities: ['chat', 'reasoning', 'coding', 'long-context', 'fast', 'vision'],
    contextLength: 1_000_000,
    maxOutputTokens: 256_000,
    status: 'unverified',
    note: 'Public preview. Seeded from Mistral\u2019s release notes; the live list replaces this once a key is set. Mistral is paid, per token.',
  },
  {
    id: 'mistral-5-nano',
    name: 'Mistral 5 Nano',
    family: 'Mistral',
    author: 'Mistral AI',
    inferenceProvider: 'mistral',
    capabilities: ['chat', 'coding', 'fast', 'long-context', 'vision'],
    contextLength: 1_000_000,
    maxOutputTokens: 256_000,
    status: 'unverified',
    note: 'Public preview. Seeded from Mistral\u2019s release notes; the live list replaces this once a key is set. Mistral is paid, per token.',
  },
  {
    id: 'mistral-large-4-0',
    name: 'Mistral Large 4',
    family: 'Mistral',
    author: 'Mistral AI',
    inferenceProvider: 'mistral',
    capabilities: ['chat', 'reasoning', 'coding', 'long-context', 'vision'],
    contextLength: 1_000_000,
    maxOutputTokens: 128_000,
    status: 'unverified',
    note: 'Generally available, where Flash and Nano are previews. The live list replaces this once a key is set. Mistral is paid, per token.',
  },
  {
    id: 'mistral-small-latest',
    name: 'Mistral Small',
    family: 'Mistral',
    author: 'Mistral AI',
    inferenceProvider: 'mistral',
    capabilities: ['chat', 'coding', 'fast', 'vision'],
    contextLength: 128_000,
    maxOutputTokens: 8_192,
    status: 'unverified',
    note: 'Seeded from documentation. The live list replaces this once a key is set. Mistral is paid, per token.',
  },

  // ------------------------------------------------------- Local inference
  // Nothing runs locally yet. The entry exists so the router and the settings
  // can refer to local inference as a real option rather than a hypothetical,
  // and it says plainly that it is not installed.
  {
    id: 'local-gguf',
    name: 'Local model',
    family: 'Local',
    author: 'Whichever you install',
    inferenceProvider: 'ollama',
    capabilities: ['chat'],
    contextLength: 8_192,
    maxOutputTokens: null,
    status: 'unavailable',
    // A placeholder, and it says so. The moment the runtime answers, this
    // entry is replaced wholesale by whatever is genuinely installed -
    // `OllamaProvider` is the only authority on that, and this exists purely
    // so the settings screen has something to name before then.
    note: 'A placeholder until the local runtime reports what is installed. Victor runs Whisper locally for speech, which is a different thing from a local language model.',
  },
];

export class ModelRegistry {
  readonly #models: ModelInfo[];

  constructor(models: readonly ModelInfo[] = MODEL_REGISTRY) {
    this.#models = [...models];
  }

  get all(): readonly ModelInfo[] {
    return this.#models;
  }

  get(id: string): ModelInfo | undefined {
    return this.#models.find((model) => model.id === id);
  }

  byProvider(providerId: string): ModelInfo[] {
    return this.#models.filter((model) => model.inferenceProvider === providerId);
  }

  /** Models that can do all of these. */
  withCapabilities(required: readonly Capability[]): ModelInfo[] {
    return this.#models.filter((model) =>
      required.every((capability) => model.capabilities.includes(capability)),
    );
  }

  /**
   * Replace one provider's entries with what the provider itself reports.
   *
   * The live list is the authority, so this drops the seeded guesses for that
   * provider entirely rather than merging - a stale invented id surviving
   * alongside real ones is exactly the confusion the seed is trying not to
   * cause.
   */
  replaceProviderModels(providerId: string, models: readonly ModelInfo[]): void {
    const others = this.#models.filter((model) => model.inferenceProvider !== providerId);
    this.#models.length = 0;
    this.#models.push(...others, ...models);
  }

  /** Every distinct inference provider named in the registry. */
  get providerIds(): string[] {
    return [...new Set(this.#models.map((model) => model.inferenceProvider))];
  }
}
