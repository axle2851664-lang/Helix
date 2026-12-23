import { describe, expect, it } from 'vitest';
import { AIRouter } from './AIRouter.js';
import { ModelRegistry } from './registry.js';
import type { InferenceProvider, ModelInfo } from './types.js';

/**
 * A connected Mistral key must actually be used.
 *
 * The complaint was "I connected the Mistral API, but it's still functioning
 * on Ollama", and it was accurate. Two separate faults, either of which was
 * enough on its own:
 *
 * 1. Nothing ever told the router which cloud model had been chosen. The key
 *    added candidates and changed no preference, and "prefer local
 *    inference" - on by default - then won every time.
 *
 * 2. The local hardware probe and the cloud pin wrote the same slot. That
 *    probe repeats until it finds Ollama, so even a correct cloud pin was
 *    overwritten the moment Ollama turned up, which could be minutes after
 *    the key was pasted in.
 *
 * None of this had a test, which is why it shipped.
 */

const model = (id: string, provider: string, status: ModelInfo['status'] = 'available'): ModelInfo => ({
  id,
  name: id,
  family: id,
  author: 'somebody',
  inferenceProvider: provider,
  capabilities: ['chat'],
  contextLength: 8192,
  maxOutputTokens: 1024,
  status,
});

const provider = (id: string, location: 'local' | 'cloud', configured = true): InferenceProvider =>
  ({
    id,
    name: id,
    location,
    isConfigured: () => ({ configured, reason: configured ? null : 'no key' }),
    generate: async () => ({ text: `from ${id}` }),
  }) as unknown as InferenceProvider;

const MODELS = [
  model('llama3.1:1b', 'ollama'),
  model('qwen2.5:7b', 'ollama'),
  model('mistral-large-2512', 'mistral'),
];

function router(mistralKey: boolean) {
  return new AIRouter({
    registry: new ModelRegistry(MODELS),
    // The shipped default, and the setting the user never touched.
    preferLocal: true,
    providers: [provider('ollama', 'local'), provider('mistral', 'cloud', mistralKey)],
  });
}

const first = (ai: AIRouter) => ai.plan({ capabilities: ['chat'], reason: 'x' })[0]?.model.id;

describe('a connected Mistral key, with Ollama also running', () => {
  it('answers on Mistral once the chosen model is pinned', () => {
    const ai = router(true);
    ai.setPreferredLocalModel('qwen2.5:7b');
    ai.setPreferredModel('mistral-large-2512');

    expect(first(ai)).toBe('mistral-large-2512');
  });

  /**
   * The exact shape of the bug. Preferring local and preferring a specific
   * local model used to stack to -2500 against the named model's -2000, so
   * the person's own choice lost to two defaults added together.
   */
  it('is not outvoted by preferring local plus a local pin', () => {
    const ai = router(true);
    ai.setPreferredModel('mistral-large-2512');
    // Both local preferences in force at once.
    ai.setPreferredLocalModel('qwen2.5:7b');

    expect(first(ai)).toBe('mistral-large-2512');
  });

  /**
   * The clobber. The local probe repeats, so this is not a startup-order
   * curiosity: it happened whenever Ollama appeared after the key.
   */
  it('keeps the cloud choice when the local probe reports later', () => {
    const ai = router(true);
    ai.setPreferredModel('mistral-large-2512');
    expect(first(ai)).toBe('mistral-large-2512');

    // Ollama turns up a minute later and says what fits the machine.
    ai.setPreferredLocalModel('qwen2.5:7b');

    expect(first(ai)).toBe('mistral-large-2512');
  });
});

describe('without a key, nothing changes', () => {
  /** Ollama remains the fallback, and the hardware choice still decides. */
  it('answers on the local model that fits when Mistral is not configured', () => {
    const ai = router(false);
    ai.setPreferredLocalModel('qwen2.5:7b');

    expect(first(ai)).toBe('qwen2.5:7b');
  });

  /**
   * The local pin is local. Applying it to a cloud model of the same id
   * would be a different rule wearing this one's name.
   */
  it('does not let the local pin promote a cloud model', () => {
    const ai = new AIRouter({
      // The cloud one listed FIRST on purpose. If the pin were applied
      // without regard to location both would score the same, the stable
      // sort would hand back registry order, and the cloud model would win
      // - so this ordering is what makes the test able to fail.
      registry: new ModelRegistry([model('shared-id', 'mistral'), model('shared-id', 'ollama')]),
      providers: [provider('ollama', 'local'), provider('mistral', 'cloud')],
      // Needed now that local models are candidates only when asked for.
      // Without it there is no local entry to rank at all, and the test
      // would pass for the wrong reason.
      preferLocal: true,
    });
    ai.setPreferredLocalModel('shared-id');

    const plan = ai.plan({ capabilities: ['chat'], reason: 'x' });
    expect(plan[0]?.provider.location).toBe('local');
  });
});

describe('answering only on the chosen model', () => {
  const only = (mistralKey: boolean) =>
    new AIRouter({
      registry: new ModelRegistry(MODELS),
      preferLocal: true,
      preferredProvider: 'mistral',
      chosenProviderOnly: true,
      providers: [provider('ollama', 'local'), provider('mistral', 'cloud', mistralKey)],
    });

  it('leaves the local models out of the plan entirely', () => {
    const plan = only(true).plan({ capabilities: ['chat'], reason: 'x' });

    expect(plan).toHaveLength(1);
    expect(plan[0]?.provider.id).toBe('mistral');
  });

  /**
   * The whole point. Preferring a model can be outweighed; this cannot, so
   * a missing Mistral produces an explanation rather than a quiet handover
   * to whatever else happens to be installed.
   */
  it('refuses rather than handing the conversation to Ollama', async () => {
    const ai = only(false);
    expect(ai.plan({ capabilities: ['chat'], reason: 'x' })).toHaveLength(0);

    await expect(ai.generate([{ role: 'user', content: 'hello' }])).rejects.toThrow(/mistral/i);
  });

  /**
   * "No language model is available" is true and useless when the cause is
   * one provider the person chose on purpose. The message has to name it
   * and say which switch is responsible.
   */
  it('names the model and the switch, not just a failure', async () => {
    await expect(
      only(false).generate([{ role: 'user', content: 'hello' }]),
    ).rejects.toThrow(/Answer only on my chosen model/);
  });

  /**
   * Refusing every model on the strength of a preference nobody expressed
   * would make Victor mute for no reason.
   */
  it('does not refuse everything when no provider has been chosen', () => {
    const ai = new AIRouter({
      // A configured CLOUD provider, because the point being made is
      // about chosenProviderOnly and nothing else. This used to lean on
      // Ollama answering, which is no longer something that happens
      // unasked - the test would have been measuring the wrong rule.
      registry: new ModelRegistry([...MODELS, model('gemini-2.5', 'gemini')]),
      chosenProviderOnly: true,
      providers: [
        provider('ollama', 'local'),
        provider('mistral', 'cloud', false),
        provider('gemini', 'cloud'),
      ],
    });

    expect(ai.plan({ capabilities: ['chat'], reason: 'x' }).length).toBeGreaterThan(0);
  });
});
