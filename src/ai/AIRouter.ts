import { ModelRegistry } from './registry.js';
import { replyTokenCap } from './speed.js';
import type { Effort } from './effort.js';
import type {
  Capability,
  ChatMessage,
  GenerateResult,
  InferenceProvider,
  ModelInfo,
} from './types.js';

/**
 * The Victor AI router.
 *
 * Answers three questions per request, in this order: which model should do
 * this, which inference provider should run it, and what happens when that
 * arrangement fails.
 *
 * The rule the whole file is built to keep: **never claim the requested model
 * handled a request that something else handled.** A fallback is a change in
 * what answered, and sometimes a change in what it is capable of. Both go into
 * the result where the interface can show them, not into a log.
 *
 * Local inference is preferred when it is configured. That is a decision about
 * where the user's words go rather than about speed - cloud inference means
 * sending them to somebody else's machine, and if a local model can do the job
 * it should.
 */

/** What a request needs from a model, inferred from what was asked. */
export interface Requirement {
  capabilities: readonly Capability[];
  /** Why these were chosen, for the interface to explain the routing. */
  reason: string;
}

/**
 * Work out what a request needs.
 *
 * Deliberately conservative: unrecognised requests get `chat` rather than a
 * guess at something more specific, because over-specifying narrows the model
 * choice on no evidence.
 */
export function classify(text: string): Requirement {
  const lower = text.toLowerCase();

  if (/\b(image|photo|picture|screenshot|diagram|what is in this)\b/.test(lower)) {
    return { capabilities: ['vision'], reason: 'This needs to look at an image.' };
  }

  if (/\b(code|function|bug|refactor|compile|stack trace|typescript|rust|python)\b/.test(lower)) {
    return { capabilities: ['coding'], reason: 'This is a coding request.' };
  }

  if (/\b(quick|quickly|briefly|short answer|just tell me|fast)\b/.test(lower)) {
    return { capabilities: ['fast'], reason: 'You asked for something quick.' };
  }

  if (/\b(why|explain|analyse|analyze|compare|reason|prove|design)\b/.test(lower)) {
    return { capabilities: ['reasoning'], reason: 'This needs reasoning rather than recall.' };
  }

  return { capabilities: ['chat'], reason: 'An ordinary request.' };
}

export interface RouteAttempt {
  providerId: string;
  modelId: string;
  /** Why it was not used. Null on the attempt that succeeded. */
  failedBecause: string | null;
}

export interface RoutedResult extends GenerateResult {
  /** What was asked for before any fallback. */
  requestedModel: string;
  requestedProvider: string;
  /** True when something other than the first choice answered. */
  substituted: boolean;
  /**
   * Set when the substitute cannot do something the first choice could. This
   * is the sentence the user must see: a fallback that quietly drops vision
   * has changed the answer, not just the route.
   */
  capabilityLoss: string | null;
  /** Every attempt in order, including the failures. */
  attempts: readonly RouteAttempt[];
}

export interface AIRouterOptions {
  providers: readonly InferenceProvider[];
  registry?: ModelRegistry;
  /** Provider id to try first, when it is configured. */
  preferredProvider?: string;
  /**
   * Model id to try first, when it is available.
   *
   * Set after the local probe, from `preferredLocalModel`, which picks the
   * largest model that actually fits the machine. Without this the router
   * ranked every usable local model equally and took whatever the registry
   * happened to list first - so a machine with a 7B and a 3B installed
   * answered on the 3B, while the careful "largest that fits" calculation
   * was computed, logged, and then ignored by the only code that routes.
   */
  preferredModel?: string;
  /**
   * Model id to try first *among local models only*.
   *
   * Separate from `preferredModel`, and that separation is the whole point.
   * Both the local hardware probe and the cloud pin used to write the one
   * slot, so whichever ran last won - and the local probe repeats until it
   * finds Ollama, so on a machine where Ollama starts late it overwrote a
   * deliberate cloud choice minutes after the fact. A key pasted into
   * Settings appeared to do nothing, because something else had quietly
   * taken the decision back.
   *
   * These are two different questions. "Which local model fits this
   * machine" is about memory; "which model should answer" is the user's.
   * The second one wins, and now cannot be clobbered by the first.
   */
  preferredLocalModel?: string;
  /** Provider id to fall back to. */
  fallbackProvider?: string;
  /** Prefer local inference over cloud whenever local is configured. */
  preferLocal?: boolean;
  /**
   * Refuse cloud inference outright, rather than preferring local.
   *
   * `preferLocal` only ranks, so a machine with no local model running
   * quietly sent the conversation to somebody else's computer - which is the
   * one thing a person who asked for local would never find out had happened.
   * This removes cloud providers from the plan entirely, so the honest
   * failure ("no local model is running") replaces the silent substitution.
   */
  localOnly?: boolean;
  /**
   * Answer only on `preferredProvider`, or say why not.
   *
   * The mirror of `localOnly`, and a filter for the same reason: a rule
   * that ranking can outweigh is not a rule. "Run only on Mistral" has to
   * mean that a Mistral that is missing or failing produces an explanation,
   * not a quiet handover to whatever else is installed - which is how a
   * person ends up talking to a 1B model for a week without being told.
   *
   * Ignored when no preferred provider is known, because refusing every
   * model on the strength of a preference nobody has expressed would make
   * Victor mute for no reason.
   */
  chosenProviderOnly?: boolean;
  temperature?: number;
  maxOutputTokens?: number;
}

export class AIRouter {
  readonly #providers: readonly InferenceProvider[];
  readonly #registry: ModelRegistry;
  #options: AIRouterOptions;

  constructor(options: AIRouterOptions) {
    this.#providers = options.providers;
    this.#registry = options.registry ?? new ModelRegistry();
    this.#options = options;
  }

  get registry(): ModelRegistry {
    return this.#registry;
  }

  provider(id: string): InferenceProvider | undefined {
    return this.#providers.find((provider) => provider.id === id);
  }

  /** Providers that could actually run something now. */
  get configured(): InferenceProvider[] {
    return this.#providers.filter((provider) => provider.isConfigured().configured);
  }

  /**
   * Candidate model-and-provider pairs for a requirement, best first.
   *
   * Ordering, in priority order: local before cloud when asked for, then the
   * preferred provider, then the fallback, then anything else. Within a
   * provider, verified models come before unverified ones - an id written from
   * documentation should never be chosen ahead of one the provider confirmed.
   */
  plan(requirement: Requirement): Array<{ model: ModelInfo; provider: InferenceProvider }> {
    const matching = this.#registry.withCapabilities(requirement.capabilities);

    const scored = matching
      .map((model) => ({ model, provider: this.provider(model.inferenceProvider) }))
      .filter(
        (entry): entry is { model: ModelInfo; provider: InferenceProvider } =>
          entry.provider !== undefined && entry.provider.isConfigured().configured,
      )
      .filter((entry) => entry.model.status !== 'unavailable')
      // Applied here rather than in the ranking, because a rule that can be
      // outweighed by another score is not a rule.
      .filter((entry) => !this.#options.localOnly || entry.provider.location === 'local')
      /*
        LOCAL MODELS ARE AVAILABLE, BUT NEVER AUTOMATIC.

        Vice: "make the ollama models available for usage now. But he
        does not use them unless I ask." So a local model is offered
        only when it was asked for - named outright, or wanted in
        general through preferLocal or localOnly. Otherwise it is not a
        candidate at all.

        A filter rather than a score, for the reason the line above
        says: a rule that another score can outweigh is not a rule.
        Ranking local last would still hand the conversation to a local
        model the moment the cloud failed, which is exactly the silent
        swap being ruled out - someone ends up talking to a 1B model
        for a week without being told.

        preferredLocalModel is deliberately NOT a way in. It answers
        "which local model fits this machine", which is a sizing
        answer, not a request to use one.
      */
      .filter(
        (entry) =>
          entry.provider.location !== 'local' ||
          this.#options.preferLocal === true ||
          this.#options.localOnly === true ||
          entry.model.id === this.#options.preferredModel,
      )
      .filter(
        (entry) =>
          !this.#options.chosenProviderOnly ||
          this.#options.preferredProvider === undefined ||
          entry.provider.id === this.#options.preferredProvider,
      );

    return scored.sort((a, b) => this.#rank(a) - this.#rank(b));
  }

  /**
   * Choose the model that should answer from here on.
   *
   * A setter rather than a constructor option because the answer is not known
   * at construction: it depends on what the runtime turns out to have
   * installed and what fits in this machine's memory, both of which are
   * discovered after startup.
   */
  setPreferredModel(id: string | null): void {
    this.#options = { ...this.#options, ...(id === null ? {} : { preferredModel: id }) };
    if (id === null) delete (this.#options as { preferredModel?: string }).preferredModel;
  }

  /** The largest local model that fits, which ranks only against other local ones. */
  setPreferredLocalModel(id: string | null): void {
    this.#options = { ...this.#options, ...(id === null ? {} : { preferredLocalModel: id }) };
    if (id === null) delete (this.#options as { preferredLocalModel?: string }).preferredLocalModel;
  }

  /**
   * Lower is better. The weights are spread so that the person's own choice
   * cannot be outvoted by a pile of smaller preferences: `preferredModel` is
   * an order of magnitude above everything else put together, because it is
   * the one setting that says "use this". Preferring local and preferring a
   * particular local model can stack, and together they used to beat a named
   * cloud model, which is how a connected Mistral key lost to Ollama.
   */
  #rank(entry: { model: ModelInfo; provider: InferenceProvider }): number {
    let score = 0;
    const local = entry.provider.location === 'local';

    // The named model answers. Nothing below can add up to this.
    if (entry.model.id === this.#options.preferredModel) score -= 10_000;

    if (this.#options.preferLocal && local) score -= 1000;
    // Only among local models: it is the answer to "what fits this machine",
    // which is not a reason to prefer local over cloud in the first place.
    if (local && entry.model.id === this.#options.preferredLocalModel) score -= 1500;

    if (entry.provider.id === this.#options.preferredProvider) score -= 500;
    if (entry.provider.id === this.#options.fallbackProvider) score -= 100;
    // A documented-but-unconfirmed id is a worse bet than a confirmed one.
    if (entry.model.status === 'unverified') score += 50;

    return score;
  }

  /**
   * What the first choice can do that a substitute cannot.
   * Null when nothing is lost.
   */
  #capabilityLoss(first: ModelInfo, used: ModelInfo): string | null {
    const lost = first.capabilities.filter(
      (capability) => !used.capabilities.includes(capability),
    );
    if (lost.length === 0) return null;

    return `${used.name} cannot do what ${first.name} can: ${lost.join(', ')}.`;
  }

  /**
   * Run a request, falling back if it fails.
   *
   * Every attempt is recorded. Nothing is retried on the same provider - a
   * provider that just failed is not more likely to succeed immediately after,
   * and retrying a billable call on a hunch spends money for nothing.
   */
  /**
   * `tools` is passed straight through to whichever model is chosen.
   *
   * It is routed like any other request, which matters: if the first choice
   * is unavailable and a substitute answers, the substitute is offered the
   * same actions. A fallback that silently lost the ability to act would
   * produce a model explaining that it cannot do something it was asked to
   * do, with no indication that the tools were the thing missing.
   */
  async generate(
    messages: readonly ChatMessage[],
    requirement: Requirement = { capabilities: ['chat'], reason: 'An ordinary request.' },
    tools?: readonly unknown[],
    /** For work that is longer than talk: how long the answer may be at the least, and how hard to think about it. */
    how: { readonly atLeast?: number; readonly effort?: Effort } = {},
  ): Promise<RoutedResult> {
    const candidates = this.plan(requirement);

    if (candidates.length === 0) {
      throw new Error(this.#nothingAvailableReason());
    }

    const first = candidates[0];
    if (!first) throw new Error(this.#nothingAvailableReason());

    const attempts: RouteAttempt[] = [];

    for (const candidate of candidates) {
      try {
        const result = await candidate.provider.generate({
          model: candidate.model.id,
          messages,
          ...(tools && tools.length > 0 ? { tools } : {}),
          ...(this.#options.temperature !== undefined
            ? { temperature: this.#options.temperature }
            : {}),
          // Capped for a local model, and only for a local one.
          //
          // The setting defaults to 4096, which is a sensible ceiling for a
          // cloud model and a disaster for a local one: four thousand tokens
          // at a few tokens a second is minutes of waiting for a reply that
          // conversation never needed. Long-form callers that want the full
          // budget - the coding workspace, for one - ask the provider
          // directly and are unaffected.
          maxOutputTokens: Math.max(how.atLeast ?? 0, replyTokenCap(
            this.#options.maxOutputTokens,
            candidate.provider.location === 'local',
          )),
          ...(how.effort === undefined ? {} : { effort: how.effort }),
        });

        attempts.push({
          providerId: candidate.provider.id,
          modelId: candidate.model.id,
          failedBecause: null,
        });

        const substituted = candidate.model.id !== first.model.id;

        return {
          ...result,
          requestedModel: first.model.id,
          requestedProvider: first.provider.id,
          substituted,
          capabilityLoss: substituted
            ? this.#capabilityLoss(first.model, candidate.model)
            : null,
          attempts,
        };
      } catch (error) {
        attempts.push({
          providerId: candidate.provider.id,
          modelId: candidate.model.id,
          failedBecause: error instanceof Error ? error.message : String(error),
        });
      }
    }

    const summary = attempts
      .map((attempt) => `${attempt.modelId} on ${attempt.providerId}: ${attempt.failedBecause}`)
      .join('; ');

    throw new Error(`No inference provider could answer. ${summary}`);
  }

  /**
   * Why nothing can run, in the user's terms.
   *
   * Names the specific missing thing per provider rather than saying "no
   * provider available", because the fix differs: one needs a key, another
   * needs the desktop shell, a third is not built.
   */
  #nothingAvailableReason(): string {
    // In local-only mode the cloud providers are not candidates, so their
    // reasons are not advice - "Gemini needs a key" is a useless thing to
    // read when you have asked for nothing to leave the machine.
    const relevant = this.#options.localOnly
      ? this.#providers.filter((provider) => provider.location === 'local')
      : this.#providers;

    /*
      Named, and said first.

      "No language model is available" is true and useless when the cause
      is one provider the person deliberately chose. They need to hear
      which one, and that the substitution they might expect is the thing
      they asked not to happen.
    */
    /*
      The case this rule creates, and therefore the case it has to
      explain. Local models are held back unless asked for, so a
      machine with Ollama running and no cloud key has candidates it is
      deliberately not using. Saying "no language model is available"
      would be false in a way the person can see is false - Ollama is
      right there - and they would reasonably conclude Victor is
      broken.
    */
    if (
      this.#options.preferLocal !== true &&
      this.#options.localOnly !== true &&
      this.#providers.some(
        (provider) => provider.location === 'local' && provider.isConfigured().configured,
      )
    ) {
      const cloud = this.#providers
        .filter((provider) => provider.location !== 'local')
        .map((provider) => `${provider.name}: ${provider.isConfigured().reason ?? 'not set up'}`)
        .join('; ');
      return (
        'No cloud model can answer right now' +
        (cloud === '' ? '' : ` (${cloud})`) +
        '. A local model is running and Victor will not switch to it on his own - ' +
        'ask for it by name, or turn on "Prefer local inference" in Settings.'
      );
    }

    const only = this.#options.chosenProviderOnly ? this.#options.preferredProvider : undefined;
    if (only !== undefined) {
      const chosen = this.#providers.find((provider) => provider.id === only);
      const why = chosen?.isConfigured().reason ?? 'it is not set up';
      const name = chosen?.name ?? only;
      return (
        `Victor is set to answer only on ${name}, and ${name} cannot answer: ${why}. ` +
        'Add a key in Settings, or turn off "Answer only on my chosen model" to let another model reply.'
      );
    }

    if (this.#options.localOnly && relevant.every((p) => !p.isConfigured().configured)) {
      const detail = relevant
        .map((provider) => `${provider.name}: ${provider.isConfigured().reason}`)
        .join(' ');
      return `Victor is set to run entirely on this machine, and no local model is available. ${detail}`.trim();
    }

    const reasons = relevant
      .map((provider) => {
        const configuration = provider.isConfigured();
        return configuration.configured ? null : `${provider.name}: ${configuration.reason}`;
      })
      .filter((reason): reason is string => reason !== null);

    if (reasons.length === 0) {
      return 'No model in the registry can do what this request needs.';
    }
    return reasons.join(' ');
  }

  /**
   * Run a request, handing back each piece as it arrives.
   *
   * It does not fall through to a second model once there is text. A fallback
   * mid-stream would mean text from one model already on screen and text from
   * another appended to it, which reads as one answer and is two. Before the
   * first word it does, as `generate` does.
   *
   * Providers that cannot stream hand back the whole reply in one piece, so
   * callers need no branch of their own.
   */
  async stream(
    messages: readonly ChatMessage[],
    requirement: Requirement,
    onChunk: (text: string) => void,
    tools?: readonly unknown[],
    how: { readonly atLeast?: number; readonly effort?: Effort } = {},
  ): Promise<RoutedResult> {
    const candidates = this.plan(requirement);
    const first = candidates[0];
    if (!first) throw new Error(this.#nothingAvailableReason());

    let begun = false;
    let result: GenerateResult;
    try {
      result = await first.provider.stream(
        {
          model: first.model.id,
          messages,
          ...(tools && tools.length > 0 ? { tools } : {}),
          ...(this.#options.temperature !== undefined
            ? { temperature: this.#options.temperature }
            : {}),
          maxOutputTokens: Math.max(how.atLeast ?? 0, replyTokenCap(
            this.#options.maxOutputTokens,
            first.provider.location === 'local',
          )),
          ...(how.effort === undefined ? {} : { effort: how.effort }),
        },
        (text) => { begun = true; onChunk(text); },
      );
    } catch (error) {
      // Nothing of it was seen yet, so another may still answer, as for any other request.
      // One on this computer that is not running says so, as it always has.
      if (begun || candidates.length < 2 || first.provider.location === 'local') throw error;
      const other = await this.generate(messages, requirement, tools, how);
      if (other.text !== '') onChunk(other.text);
      return other;
    }

    return {
      ...result,
      requestedModel: first.model.id,
      requestedProvider: first.provider.id,
      substituted: false,
      capabilityLoss: null,
      attempts: [{ providerId: first.provider.id, modelId: first.model.id, failedBecause: null }],
    };
  }

  /** What the status panel shows: the model and the provider, separately. */
  describeSelection(requirement?: Requirement): {
    model: ModelInfo | null;
    provider: InferenceProvider | null;
    reason: string;
  } {
    const plan = this.plan(
      requirement ?? { capabilities: ['chat'], reason: 'An ordinary request.' },
    );
    const first = plan[0];

    if (!first) {
      return { model: null, provider: null, reason: this.#nothingAvailableReason() };
    }
    return {
      model: first.model,
      provider: first.provider,
      reason: requirement?.reason ?? 'An ordinary request.',
    };
  }
}
