import type { Effort } from './effort.js';
import { OpenAICompatibleProvider } from './OpenAICompatibleProvider.js';

/**
 * Mistral inference.
 *
 * Mistral runs models; it is not one - the same distinction Cerebras is held
 * to, and for the same reason: if "Mistral" ever appears as a model family,
 * the status panel starts reporting the company where the model should be.
 *
 * The API is OpenAI-compatible chat completions, so everything here lives in
 * `OpenAICompatibleProvider`. What is genuinely Mistral's own is the output
 * cap's name: `max_tokens`, where Cerebras takes `max_completion_tokens`.
 * Sending the wrong one is not an error - the provider ignores it, and the
 * first sign is a reply far longer than it was asked for.
 */
/**
 * Whether this Mistral model decides its own sampling.
 *
 * The Mistral 5 family (Flash, Nano) sets temperature from its reasoning
 * effort, and sending one anyway is refused outright:
 *
 *   400 invalid_request, code 3051
 *   "Temperature is controlled by reasoning effort for this model.
 *    Omit it or use 1.0."
 *
 * Refused, note - not ignored. Every message failed, which read as the
 * brain being broken rather than one field too many. Omitting is the
 * documented remedy and the honest one: sending 1.0 would claim a
 * sampling choice Victor is not making.
 *
 * Deliberately narrow. `mistral-5-flash`, `mistral-5-nano` and their
 * dated forms match; a future `mistral-50-something` does not, because
 * guessing a rule for a model nobody has tried is how this started.
 */
export function controlsItsOwnTemperature(model: string): boolean {
  return /^mistral-5(?![0-9])/i.test(model.trim());
}

/**
 * Whether it thinks before it answers. Large 4 does so as hard as it can unless it is told
 * otherwise, by Mistral's own page, and the family of 5 is governed by it as well.
 */
export const thinksFirst = (model: string): boolean => controlsItsOwnTemperature(model) || /^(?:mistral-(?:large-4|large-latest|medium-3-[5-9]|medium-latest|small-4|small-26|small-latest)|magistral)(?![0-9])/i.test(model.trim());

export class MistralProvider extends OpenAICompatibleProvider {
  readonly id = 'mistral';
  readonly name = 'Mistral';
  protected readonly maxTokensParam = 'max_tokens';

  /** The address by itself, and not an object with it inside. */
  protected override pictureOnTheWire(address: string): unknown {
    return address;
  }

  protected override thinks(model: string): boolean {
    return thinksFirst(model);
  }

  /** Large 4 takes three of them, and Small 4 and Medium 3.5 think or do not. Of the family of 5 Mistral says nothing, so it is asked as it is and believed when it refuses. */
  protected override effortFor(model: string, effort: Effort): Effort {
    if (/^mistral-large-(?:4|latest)/i.test(model)) return effort === 'none' ? 'low' : effort;
    if (/^mistral-(?:small-(?:4|26|latest)|medium-(?:3-[5-9]|latest))/i.test(model)) return effort === 'none' || effort === 'low' ? 'none' : 'high';
    return effort;
  }

  /** The same for every question while he runs, so that what they all begin with is read once and remembered. It is a number drawn at the start and says nothing of anybody. */
  readonly #together = `victor-${Math.random().toString(36).slice(2, 12)}`;
  protected override besides(): Record<string, unknown> {
    return { prompt_cache_key: this.#together };
  }

  protected override acceptsTemperature(model: string): boolean {
    return !controlsItsOwnTemperature(model);
  }
}
