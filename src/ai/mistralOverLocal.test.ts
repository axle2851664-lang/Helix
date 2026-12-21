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
    });
    ai.setPreferredLocalModel('shared-id');

    const plan = ai.plan({ capabilities: ['chat'], reason: 'x' });
    expect(plan[0]?.provider.location).toBe('local');
  });
});
