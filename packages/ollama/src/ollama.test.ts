import { describe, expect, it, vi } from 'vitest';

import { chat, probe, readModels } from '@hx/ollama';

const TAGS = {
  models: [
    {
      name: 'llama3.2:3b',
      size: 2_019_377_376,
      details: { parameter_size: '3.2B', family: 'llama' },
    },
    { name: 'llama3.1:8b', size: 4_920_000_000, details: { family: 'llama' } },
  ],
};

/** A fetcher standing in for each of the states a browser can be in. */
function fetcherFor(state: 'reachable' | 'blocked' | 'absent'): typeof fetch {
  return (async (_url: string, init?: RequestInit) => {
    if (state === 'reachable') return new Response(JSON.stringify(TAGS), { status: 200 });
    // Both of the other states throw on a normal read. The difference is only
    // visible on the opaque probe.
    if (init?.mode !== 'no-cors') throw new TypeError('Failed to fetch');
    if (state === 'absent') throw new TypeError('Failed to fetch');
    // The Response constructor rejects status 0, so an opaque response is
    // built from a valid one with its `type` overridden — which is what a
    // browser hands back: resolved, readable by nobody.
    return Object.defineProperty(new Response(null, { status: 204 }), 'type', {
      value: 'opaque',
    });
  }) as unknown as typeof fetch;
}

describe('the three states a browser has to tell apart', () => {
  /**
   * Measured in Chromium before it was coded: a cross-origin rejection and a
   * dead port both surface as the same `TypeError`, by design, so that a page
   * cannot port-scan the machine it is on. Only the opaque probe separates
   * them, and guessing wrong sends someone to start a service that is already
   * running.
   */
  it('reads a runtime that answers', async () => {
    const result = await probe({ fetcher: fetcherFor('reachable') });
    expect(result.reachability).toBe('reachable');
    expect(result.models.map((m) => m.id)).toEqual(['llama3.2:3b', 'llama3.1:8b']);
  });

  it('calls a refused origin blocked, not absent', async () => {
    expect((await probe({ fetcher: fetcherFor('blocked') })).reachability).toBe('blocked');
  });

  it('calls a dead port absent, not blocked', async () => {
    expect((await probe({ fetcher: fetcherFor('absent') })).reachability).toBe('absent');
  });

  /**
   * A fetcher that does not implement no-cors the way a browser does would
   * otherwise be read as a CORS rejection, which is a confident wrong answer.
   * `unknown` exists so the interface can say it does not know.
   */
  it('says unknown rather than guessing when the opaque probe behaves oddly', async () => {
    const odd = (async (_url: string, init?: RequestInit) => {
      if (init?.mode !== 'no-cors') throw new TypeError('Failed to fetch');
      // Resolves, but not opaque: not a shape this code models.
      return new Response('{}', { status: 200 });
    }) as unknown as typeof fetch;
    expect((await probe({ fetcher: odd })).reachability).toBe('unknown');
  });

  it('treats an answer of "no" as a running service', async () => {
    const forbidden = (async () => new Response('no', { status: 403 })) as unknown as typeof fetch;
    expect((await probe({ fetcher: forbidden })).reachability).toBe('blocked');
  });

  it('treats something speaking another dialect as unknown', async () => {
    const other = (async () => new Response('<html>hello</html>', { status: 200 })) as unknown as typeof fetch;
    expect((await probe({ fetcher: other })).reachability).toBe('unknown');
  });

  it('never throws, whatever the fetcher does', async () => {
    const hostile = (() => {
      throw new Error('synchronous explosion');
    }) as unknown as typeof fetch;
    await expect(probe({ fetcher: hostile })).resolves.toBeDefined();
  });

  it('gives up rather than hanging forever', async () => {
    const silent = (() => new Promise<Response>(() => {})) as unknown as typeof fetch;
    const result = await probe({ fetcher: silent, timeoutMs: 20 });
    expect(result.reachability).toBe('absent');
  });
});

describe('reading the tag list, which is not our type', () => {
  it('keeps what the runtime says and nothing it does not', () => {
    const [small, large] = readModels(TAGS);
    expect(small).toEqual({
      id: 'llama3.2:3b',
      parameterSize: '3.2B',
      family: 'llama',
      diskBytes: 2_019_377_376,
    });
    // No parameter_size reported, so null — not a guess from the name.
    expect(large?.parameterSize).toBeNull();
  });

  /** Zero would render as "0 GB on disk", which reads as a fact rather than a gap. */
  it('uses null for a size the runtime does not report', () => {
    expect(readModels({ models: [{ name: 'x' }] })[0]?.diskBytes).toBeNull();
  });

  /** A model called "unknown" in a picker is a model someone will try to select. */
  it('drops an entry with no usable name instead of naming it', () => {
    expect(readModels({ models: [{ size: 1 }, { name: '' }, { name: 'real' }] })).toHaveLength(1);
  });

  it('survives every shape of rubbish', () => {
    for (const rubbish of [null, undefined, 42, 'text', {}, { models: 'no' }, { models: [null, 7] }]) {
      expect(readModels(rubbish)).toEqual([]);
    }
  });
});

describe('one turn of conversation', () => {
  const reply = { message: { role: 'assistant', content: 'The ferry leaves at 06:40.' } };

  it('returns the content', async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify(reply), { status: 200 }));
    const outcome = await chat({
      model: 'llama3.2:3b',
      messages: [{ role: 'user', content: 'when is the ferry' }],
      fetcher: fetcher as unknown as typeof fetch,
    });
    expect(outcome).toEqual({ ok: true, content: 'The ferry leaves at 06:40.' });
  });

  /**
   * Not streaming, and the reason is the register check: it works on whole
   * sentences, so a streamed reply would be text the character layer is about
   * to change under the reader.
   */
  it('asks for the whole reply at once', async () => {
    const seen: RequestInit[] = [];
    const fetcher = (async (_url: string, init: RequestInit) => {
      seen.push(init);
      return new Response(JSON.stringify(reply), { status: 200 });
    }) as unknown as typeof fetch;

    await chat({ model: 'm', messages: [], fetcher });
    expect(JSON.parse(seen[0]?.body as string).stream).toBe(false);
  });

  /** A missing model and a refusing service need different fixes. */
  it('tells a missing model from a refusal', async () => {
    const notFound = (async () => new Response('', { status: 404 })) as unknown as typeof fetch;
    expect(await chat({ model: 'nope', messages: [], fetcher: notFound })).toEqual({
      ok: false,
      failure: 'model-missing',
    });

    const serverError = (async () => new Response('', { status: 500 })) as unknown as typeof fetch;
    expect(await chat({ model: 'm', messages: [], fetcher: serverError })).toEqual({
      ok: false,
      failure: 'refused',
    });
  });

  /** A blank bubble is worse than a sentence saying the model returned nothing. */
  it('reports an empty reply rather than showing one', async () => {
    for (const body of [{ message: { content: '' } }, { message: { content: '   ' } }, {}]) {
      const fetcher = (async () => new Response(JSON.stringify(body), { status: 200 })) as unknown as typeof fetch;
      const outcome = await chat({ model: 'm', messages: [], fetcher });
      expect(outcome.ok).toBe(false);
    }
  });

  it('reports an unreachable runtime rather than throwing', async () => {
    const dead = (async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;
    expect(await chat({ model: 'm', messages: [], fetcher: dead })).toEqual({
      ok: false,
      failure: 'unreachable',
    });
  });

  it('distinguishes a cancelled turn from an unreachable one', async () => {
    const controller = new AbortController();
    controller.abort();
    const dead = (async () => {
      throw new DOMException('aborted', 'AbortError');
    }) as unknown as typeof fetch;
    expect(
      await chat({ model: 'm', messages: [], fetcher: dead, signal: controller.signal }),
    ).toEqual({ ok: false, failure: 'cancelled' });
  });
});
