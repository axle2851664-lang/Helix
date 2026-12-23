import { describe, expect, it } from 'vitest';
import { AIRouter } from './AIRouter.js';
import { ModelRegistry } from './registry.js';
import type { InferenceProvider, ModelInfo } from './types.js';

/**
 * Local models are available, and never used unasked.
 *
 * Vice: "make the ollama models available for usage now. But he does
 * not use them unless I ask."
 *
 * The distinction that matters is between ranking local last and
 * excluding it. Ranked last, a local model still answers the moment the
 * cloud fails - which is the silent handover that had someone talking
 * to a 1B model without being told. Excluded, it answers only when
 * asked for.
 */

const model = (id: string, provider: string): ModelInfo => ({
  id,
  name: id,
  family: id,
  author: 'somebody',
  inferenceProvider: provider,
  capabilities: ['chat'],
  contextLength: 8192,
  maxOutputTokens: 1024,
  status: 'available',
});

const provider = (id: string, location: 'local' | 'cloud', configured = true): InferenceProvider =>
  ({
    id,
    name: id,
    location,
    isConfigured: () => ({ configured, reason: configured ? null : 'no key' }),
    generate: async () => ({ text: `from ${id}` }),
  }) as unknown as InferenceProvider;

const MODELS = [model('llama3.1:8b', 'ollama'), model('mistral-5-flash', 'mistral')];

function router(options: {
  mistral?: boolean;
  preferLocal?: boolean;
  localOnly?: boolean;
} = {}) {
  return new AIRouter({
    registry: new ModelRegistry(MODELS),
    providers: [
      provider('ollama', 'local'),
      provider('mistral', 'cloud', options.mistral ?? true),
    ],
    ...(options.preferLocal !== undefined ? { preferLocal: options.preferLocal } : {}),
    ...(options.localOnly !== undefined ? { localOnly: options.localOnly } : {}),
  });
}

const ids = (ai: AIRouter) =>
  ai.plan({ capabilities: ['chat'], reason: 'x' }).map((entry) => entry.model.id);

describe('a local model is not a candidate unless asked for', () => {
  it('is left out when the cloud is working', () => {
    expect(ids(router())).toEqual(['mistral-5-flash']);
  });

  /*
    The case ranking would get wrong. With local merely ranked last it
    would answer here, and the handover would be invisible.
  */
  it('is still left out when the cloud cannot answer', () => {
    expect(ids(router({ mistral: false }))).toEqual([]);
  });

  it('is offered when it is named outright', () => {
    const ai = router({ mistral: false });
    ai.setPreferredModel('llama3.1:8b');
    expect(ids(ai)).toEqual(['llama3.1:8b']);
  });

  it('is offered when prefer-local is on', () => {
    expect(ids(router({ preferLocal: true }))).toContain('llama3.1:8b');
  });

  it('is first when prefer-local is on', () => {
    expect(ids(router({ preferLocal: true }))[0]).toBe('llama3.1:8b');
  });

  it('is offered when local-only is on', () => {
    expect(ids(router({ localOnly: true }))).toEqual(['llama3.1:8b']);
  });

  /*
    The hardware probe answers "which local model fits this machine".
    That is a sizing answer, not a request to use one.
  */
  it('is not let in by the local hardware pin alone', () => {
    const ai = router({ mistral: false });
    ai.setPreferredLocalModel('llama3.1:8b');
    expect(ids(ai)).toEqual([]);
  });

  it('does not stop the cloud being used normally', () => {
    const ai = router();
    ai.setPreferredModel('mistral-5-flash');
    expect(ids(ai)).toEqual(['mistral-5-flash']);
  });
});

describe('what Victor says when only a local model could answer', () => {
  /*
    Saying "no model is available" would be false in a way the person
    can check - Ollama is plainly running - so they would conclude
    Victor is broken rather than deliberate.
  */
  it('says a local model is there and that he will not switch to it alone', async () => {
    const ai = router({ mistral: false });
    await expect(ai.generate([{ role: 'user', content: 'hello' }])).rejects.toThrow(
      /will not switch to it on his own/i,
    );
  });

  it('says how to use it', async () => {
    const ai = router({ mistral: false });
    await expect(ai.generate([{ role: 'user', content: 'hello' }])).rejects.toThrow(
      /ask for it by name|Prefer local inference/i,
    );
  });

  it('says why the cloud could not answer', async () => {
    const ai = router({ mistral: false });
    await expect(ai.generate([{ role: 'user', content: 'hello' }])).rejects.toThrow(/no key/i);
  });
});
