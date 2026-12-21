import { describe, expect, it } from 'vitest';
import { readToolCalls } from './OpenAICompatibleProvider.js';

describe('readToolCalls', () => {
  it('reads a well-formed call', () => {
    expect(
      readToolCalls([
        { id: 'c1', type: 'function', function: { name: 'mail__archive', arguments: '{"ids":"a"}' } },
      ]),
    ).toEqual([{ id: 'c1', name: 'mail__archive', arguments: '{"ids":"a"}' }]);
  });

  it('finds nothing where there is nothing', () => {
    expect(readToolCalls(undefined)).toEqual([]);
    expect(readToolCalls(null)).toEqual([]);
    expect(readToolCalls('tool_calls')).toEqual([]);
    expect(readToolCalls([])).toEqual([]);
  });

  // One unreadable call must not cost the others.
  it('drops a malformed call and keeps the rest', () => {
    const calls = readToolCalls([
      { id: 'c1', function: { name: 'mail__archive', arguments: '{}' } },
      { id: 'c2' },
      null,
      { id: 'c3', function: { name: '', arguments: '{}' } },
      { id: 'c4', function: { name: 'mail__star', arguments: '{}' } },
    ]);
    expect(calls.map((c) => c.name)).toEqual(['mail__archive', 'mail__star']);
  });

  it('stands in an id when the provider omits one', () => {
    const calls = readToolCalls([{ function: { name: 'mail__archive', arguments: '{}' } }]);
    expect(calls[0]?.id).toBe('call_0');
  });

  it('gives distinct stand-in ids, so results cannot be matched to the wrong call', () => {
    const calls = readToolCalls([
      { function: { name: 'a', arguments: '{}' } },
      { function: { name: 'b', arguments: '{}' } },
    ]);
    expect(new Set(calls.map((c) => c.id)).size).toBe(2);
  });

  // Kept as a string on purpose: parsing here would throw where the model
  // cannot be told. The Agent parses it and reports a failure as a refusal.
  it('keeps the arguments as the string the model wrote, malformed or not', () => {
    const calls = readToolCalls([{ id: 'c1', function: { name: 'a', arguments: '{"ids": ' } }]);
    expect(calls[0]?.arguments).toBe('{"ids": ');
  });

  it('substitutes an empty object when arguments are missing', () => {
    const calls = readToolCalls([{ id: 'c1', function: { name: 'a' } }]);
    expect(calls[0]?.arguments).toBe('{}');
  });
});

import { AIRouter } from './AIRouter.js';
import { ModelRegistry } from './registry.js';
import type { GenerateRequest, GenerateResult, InferenceProvider, ModelInfo } from './types.js';

const model: ModelInfo = {
  id: 'mistral-large-4',
  name: 'Mistral Large 4',
  family: 'Mistral',
  author: 'Mistral',
  inferenceProvider: 'mistral',
  capabilities: ['chat'],
  contextLength: 128_000,
  maxOutputTokens: null,
  status: 'available',
};

function fakeProvider(seen: GenerateRequest[]): InferenceProvider {
  return {
    id: 'mistral',
    name: 'Mistral',
    location: 'cloud',
    isConfigured: () => ({ configured: true }),
    getAvailableModels: async () => [model],
    getModelInfo: async () => model,
    generate: async (request): Promise<GenerateResult> => {
      seen.push(request);
      return {
        text: 'hi',
        model: model.id,
        inferenceProvider: 'mistral',
        usage: { inputTokens: null, outputTokens: null },
        stopReason: null,
      };
    },
    stream: async (_request, onChunk) => {
      onChunk('hi');
      return {
        text: 'hi',
        model: model.id,
        inferenceProvider: 'mistral',
        usage: { inputTokens: null, outputTokens: null },
        stopReason: null,
      };
    },
  };
}

describe('AIRouter and tools', () => {
  const ask = () => [{ role: 'user' as const, content: 'hello' }];

  it('passes tools through to the chosen model', async () => {
    const seen: GenerateRequest[] = [];
    const router = new AIRouter({ providers: [fakeProvider(seen)], registry: new ModelRegistry([model]) });
    await router.generate(ask(), { capabilities: ['chat'], reason: 'test' }, [
      { type: 'function', function: { name: 'mail__archive' } },
    ]);
    expect(JSON.stringify(seen[0]?.tools)).toContain('mail__archive');
  });

  it('sends no tools key when there are none', async () => {
    const seen: GenerateRequest[] = [];
    const router = new AIRouter({ providers: [fakeProvider(seen)], registry: new ModelRegistry([model]) });
    await router.generate(ask());
    expect(seen[0]?.tools).toBeUndefined();
  });

  it('sends no tools key for an empty list, which some providers refuse', async () => {
    const seen: GenerateRequest[] = [];
    const router = new AIRouter({ providers: [fakeProvider(seen)], registry: new ModelRegistry([model]) });
    await router.generate(ask(), { capabilities: ['chat'], reason: 'test' }, []);
    expect(seen[0]?.tools).toBeUndefined();
  });
});
