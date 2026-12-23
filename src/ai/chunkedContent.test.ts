import { describe, expect, it } from 'vitest';
import { readAnswer } from './OpenAICompatibleProvider.js';
import { MistralProvider } from './MistralProvider.js';
import type { InferenceTransport } from './types.js';

/**
 * A reasoning model answers in chunks, not in a string.
 *
 * From Mistral's reasoning documentation, verbatim: "When reasoning_effort
 * is set to high, the response message.content is a list of chunks instead
 * of a plain string." The chunk shapes are `ThinkChunk (type: "thinking")`,
 * whose `thinking` field is itself a list of text chunks, and `TextChunk
 * (type: "text")`, which "contains the final answer".
 *
 * Victor accepted only a string. So Mistral answered, Victor could not read
 * the envelope, and reported "a response with no text in it" - which reads
 * as the model failing when it had in fact replied.
 */

/** The shape the documentation gives for a reasoning reply. */
const REASONED = [
  { type: 'thinking', thinking: [{ type: 'text', text: 'Let me work through this.' }] },
  { type: 'text', text: 'Yes, that works.' },
];

describe('readAnswer', () => {
  it('passes a plain string straight through', () => {
    expect(readAnswer('hello')).toBe('hello');
  });

  it('reads the answer out of a reasoning reply', () => {
    expect(readAnswer(REASONED)).toBe('Yes, that works.');
  });

  /* The trace is the model working out loud, not its answer. */
  it('leaves the thinking trace out', () => {
    expect(readAnswer(REASONED)).not.toContain('work through this');
  });

  it('joins several text chunks in order', () => {
    const chunks = [
      { type: 'text', text: 'one ' },
      { type: 'thinking', thinking: [{ type: 'text', text: 'ignore me' }] },
      { type: 'text', text: 'two' },
    ];
    expect(readAnswer(chunks)).toBe('one two');
  });

  it('skips chunk types it does not understand', () => {
    const chunks = [
      { type: 'reference', reference_ids: [1] },
      { type: 'image_url', image_url: 'http://example.invalid/a.png' },
      { type: 'text', text: 'the answer' },
    ];
    expect(readAnswer(chunks)).toBe('the answer');
  });

  it('tolerates bare strings in the list', () => {
    expect(readAnswer(['a', { type: 'text', text: 'b' }])).toBe('ab');
  });

  /*
    Null rather than empty: a model that spent its whole output budget
    thinking has not answered, and saying so is honest. An empty string
    would show the person a blank reply and call it a success.
  */
  it('is null when the model only thought', () => {
    expect(readAnswer([{ type: 'thinking', thinking: [{ type: 'text', text: 'hm' }] }])).toBeNull();
  });

  it('is null for an empty list', () => {
    expect(readAnswer([])).toBeNull();
  });

  it('is null for nothing at all', () => {
    expect(readAnswer(undefined)).toBeNull();
    expect(readAnswer(null)).toBeNull();
    expect(readAnswer(42)).toBeNull();
  });

  it('survives malformed chunks without throwing', () => {
    expect(readAnswer([null, 7, { type: 'text' }, { text: 'no type' }])).toBeNull();
    expect(readAnswer([null, { type: 'text', text: 'ok' }])).toBe('ok');
  });
});

describe('the whole way through the provider', () => {
  function transportReturning(content: unknown): InferenceTransport {
    return {
      id: 'spy',
      unavailableReason: () => null,
      hasCredential: () => true,
      request: async () => ({
        choices: [{ message: { content } }],
        usage: { prompt_tokens: 1, completion_tokens: 1 },
      }),
    } as unknown as InferenceTransport;
  }

  it('returns the answer from a chunked reply instead of throwing', async () => {
    const provider = new MistralProvider({ transport: transportReturning(REASONED) });
    const result = await provider.generate({
      model: 'mistral-5-flash',
      messages: [{ role: 'user', content: 'does this work?' }],
    });
    expect(result.text).toBe('Yes, that works.');
  });

  it('still says so when there is genuinely no answer', async () => {
    const provider = new MistralProvider({ transport: transportReturning([]) });
    await expect(
      provider.generate({
        model: 'mistral-5-flash',
        messages: [{ role: 'user', content: 'hello' }],
      }),
    ).rejects.toThrow('no text in it');
  });

  it('still handles an ordinary string reply', async () => {
    const provider = new MistralProvider({ transport: transportReturning('plain') });
    const result = await provider.generate({
      model: 'mistral-large-4-0',
      messages: [{ role: 'user', content: 'hello' }],
    });
    expect(result.text).toBe('plain');
  });
});
