import { describe, expect, it } from 'vitest';
import { MistralProvider, controlsItsOwnTemperature } from './MistralProvider.js';
import { CerebrasProvider } from './CerebrasProvider.js';
import type { InferenceTransport } from './types.js';

/**
 * Mistral 5 refuses a `temperature` rather than ignoring one.
 *
 *   400 invalid_request, code 3051
 *   "Temperature is controlled by reasoning effort for this model.
 *    Omit it or use 1.0."
 *
 * Every message failed. From outside that reads as the brain being
 * broken, not as one field too many in the request body - so the test
 * that matters is on the body actually sent, not on the predicate.
 */

/** Captures the body instead of making a request. */
function spy(): { transport: InferenceTransport; bodies: Record<string, unknown>[] } {
  const bodies: Record<string, unknown>[] = [];
  const transport: InferenceTransport = {
    id: 'spy',
    unavailableReason: () => null,
    hasCredential: () => true,
    request: async (options: { providerId: string; path: string; body: unknown }) => {
      bodies.push(options.body as Record<string, unknown>);
      return {
        choices: [{ message: { content: 'ok' } }],
        usage: { prompt_tokens: 1, completion_tokens: 1 },
      };
    },
  } as unknown as InferenceTransport;
  return { transport, bodies };
}

async function bodyFor(model: string): Promise<Record<string, unknown>> {
  const { transport, bodies } = spy();
  const provider = new MistralProvider({ transport });
  await provider.generate({
    model,
    messages: [{ role: 'user', content: 'hello' }],
    temperature: 0.7,
  });
  const body = bodies[0];
  if (!body) throw new Error('no request was made');
  return body;
}

describe('the request body Mistral actually receives', () => {
  it('omits temperature for Flash, which refuses it', async () => {
    expect(await bodyFor('mistral-5-flash')).not.toHaveProperty('temperature');
  });

  it('omits temperature for Nano', async () => {
    expect(await bodyFor('mistral-5-nano')).not.toHaveProperty('temperature');
  });

  it('omits it for the dated form too', async () => {
    expect(await bodyFor('mistral-5-0-flash')).not.toHaveProperty('temperature');
  });

  it('still sends temperature to Large 4, which takes it', async () => {
    expect(await bodyFor('mistral-large-4-0')).toHaveProperty('temperature', 0.7);
  });

  it('still sends the rest of the request', async () => {
    const body = await bodyFor('mistral-5-flash');
    expect(body).toHaveProperty('model', 'mistral-5-flash');
    expect(body).toHaveProperty('messages');
  });

  it('leaves other providers alone', async () => {
    const { transport, bodies } = spy();
    const provider = new CerebrasProvider({ transport });
    await provider.generate({
      model: 'mistral-5-flash',
      messages: [{ role: 'user', content: 'hello' }],
      temperature: 0.7,
    });
    expect(bodies[0]).toHaveProperty('temperature', 0.7);
  });
});

describe('which models govern their own sampling', () => {
  it('matches the Mistral 5 family', () => {
    expect(controlsItsOwnTemperature('mistral-5-flash')).toBe(true);
    expect(controlsItsOwnTemperature('mistral-5-nano')).toBe(true);
    expect(controlsItsOwnTemperature('mistral-5-0-nano')).toBe(true);
  });

  it('does not match Large, Small or Medium', () => {
    expect(controlsItsOwnTemperature('mistral-large-4-0')).toBe(false);
    expect(controlsItsOwnTemperature('mistral-small-latest')).toBe(false);
    expect(controlsItsOwnTemperature('mistral-medium-latest')).toBe(false);
  });

  /* Guessing a rule for a model nobody has tried is how this started. */
  it('does not guess at a future numbering', () => {
    expect(controlsItsOwnTemperature('mistral-50-flash')).toBe(false);
    expect(controlsItsOwnTemperature('mistral-55')).toBe(false);
  });

  it('tolerates stray whitespace', () => {
    expect(controlsItsOwnTemperature('  mistral-5-flash ')).toBe(true);
  });
});
