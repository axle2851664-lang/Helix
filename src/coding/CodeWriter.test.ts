import { describe, expect, it, vi } from 'vitest';
import { AIRouter } from '../ai/AIRouter.js';
import { Logger } from '../core/Logger.js';
import { VictorError } from '../core/VictorError.js';
import { CodeWriter, codePrompt, extractCode } from './CodeWriter.js';
import type { GenerateRequest, InferenceProvider, ModelInfo } from '../ai/types.js';

const silentLogger = () => new Logger('test', { level: 'ERROR', sinks: [] });

function provider(options: {
  id: string;
  location: 'local' | 'cloud';
  reply?: string;
  fail?: string;
  configured?: boolean;
}): InferenceProvider & { calls: GenerateRequest[] } {
  const calls: GenerateRequest[] = [];
  const model: ModelInfo = {
    id: `${options.id}-model`,
    name: options.id,
    inferenceProvider: options.id,
    capabilities: ['chat'],
    contextTokens: 8192,
    verified: true,
  } as unknown as ModelInfo;

  return {
    calls,
    id: options.id,
    name: options.id,
    location: options.location,
    isConfigured: () => ({ configured: options.configured ?? true, reason: null }) as never,
    getAvailableModels: async () => [model],
    getModelInfo: async () => model,
    generate: async (request: GenerateRequest) => {
      calls.push(request);
      if (options.fail) throw new Error(options.fail);
      return { text: options.reply ?? '```python\nprint("hi")\n```', model: model.id } as never;
    },
    stream: async () => ({ text: '', model: model.id }) as never,
  } as unknown as InferenceProvider & { calls: GenerateRequest[] };
}

function writerWith(providers: InferenceProvider[]) {
  const router = new AIRouter({ providers });
  // The catalogue is what plan() ranks, so register what these providers serve.
  vi.spyOn(router, 'plan').mockImplementation(() =>
    providers
      .filter((entry) => entry.isConfigured().configured)
      .map((entry) => ({
        model: { id: `${entry.id}-model`, inferenceProvider: entry.id } as ModelInfo,
        provider: entry,
      })),
  );
  return new CodeWriter({ router, logger: silentLogger() });
}

describe('using the model that was chosen', () => {
  it('writes with a local model when that is what is offered', async () => {
    const local = provider({ id: 'ollama', location: 'local' });
    const result = await writerWith([local]).write({ instruction: 'print hi', language: 'python' });

    expect(result.code).toBe('print("hi")');
    expect(result.providerId).toBe('ollama');
    expect(local.calls).toHaveLength(1);
  });

  /**
   * This replaces a test that asserted the opposite, and the reversal is
   * the point of the change.
   *
   * Refusing every cloud model here meant that someone with a paid Mistral
   * key had their code written by whatever small model was installed, and
   * were never told. The decision belongs to the settings, which already
   * express it, and is applied by the router for everything at once.
   */
  it('uses the cloud model the router offers, rather than refusing it', async () => {
    const cloud = provider({ id: 'mistral', location: 'cloud' });
    const writer = writerWith([cloud]);

    expect(writer.available().available).toBe(true);
    const result = await writer.write({ instruction: 'print hi' });

    expect(result.providerId).toBe('mistral');
    expect(cloud.calls).toHaveLength(1);
  });

  /**
   * The local-only guarantee survives: it is just enforced once, by the
   * router, instead of twice. A plan with nothing but local models in it
   * can only produce a local answer.
   */
  it('cannot reach a model the router left out of the plan', async () => {
    const local = provider({ id: 'ollama', location: 'local', fail: 'connection refused' });
    const cloud = provider({ id: 'mistral', location: 'cloud' });
    const router = new AIRouter({ providers: [local, cloud] });
    vi.spyOn(router, 'plan').mockImplementation(() => [
      { model: { id: 'ollama-model', inferenceProvider: 'ollama' } as ModelInfo, provider: local },
    ]);

    const error = await new CodeWriter({ router, logger: silentLogger() })
      .write({ instruction: 'print hi' })
      .catch((e: unknown) => e);

    expect((error as VictorError).code).toBe('PROVIDER_UNREACHABLE');
    expect(cloud.calls).toHaveLength(0);
  });

  it('tries the next model when the first fails', async () => {
    const broken = provider({ id: 'ollama', location: 'local', fail: 'connection refused' });
    const working = provider({ id: 'llamacpp', location: 'local', reply: '```js\nconsole.log(1)\n```' });

    const result = await writerWith([broken, working]).write({ instruction: 'log one' });

    expect(result.providerId).toBe('llamacpp');
    expect(result.code).toBe('console.log(1)');
  });

  it('points at the setting responsible when nothing is available', () => {
    const writer = writerWith([]);
    expect(writer.available().reason).toContain('Answer only on my chosen model');
  });

  it('refuses an empty instruction rather than asking a model to guess', async () => {
    const writer = writerWith([provider({ id: 'ollama', location: 'local' })]);
    await expect(writer.write({ instruction: '   ' })).rejects.toThrow(/Tell me what to write/);
  });
});

describe('fixing code that already exists', () => {
  const broken = 'def half(n):\n    return n / 0';

  it('sends the code verbatim rather than a description of it', async () => {
    const model = provider({ id: 'mistral', location: 'cloud' });
    await writerWith([model]).fix({ instruction: 'it divides by zero', existing: broken });

    expect(model.calls[0]?.messages.at(-1)?.content).toContain('return n / 0');
  });

  it('demands the whole file back, not a fragment', async () => {
    const prompt = codePrompt({ instruction: 'fix it', existing: broken }, 'fix');
    expect(prompt.system).toContain('complete corrected file');
    expect(prompt.system).toMatch(/never abbreviate/i);
  });

  it('asks for the fix to stay small', async () => {
    const prompt = codePrompt({ instruction: 'fix it', existing: broken }, 'fix');
    expect(prompt.system).toMatch(/do not reformat, rename or restructure/i);
  });

  it('refuses when there is nothing to fix', async () => {
    const writer = writerWith([provider({ id: 'mistral', location: 'cloud' })]);
    await expect(writer.fix({ instruction: 'fix it' })).rejects.toThrow(/no code here/i);
  });

  it('works without being told what is wrong', async () => {
    const model = provider({ id: 'mistral', location: 'cloud' });
    const result = await writerWith([model]).fix({ instruction: '', existing: broken });

    expect(result.code).toBe('print("hi")');
  });
});

describe('reading code rather than replacing it', () => {
  const code = 'function add(a, b) { return a - b; }';

  it('returns what it found, in prose', async () => {
    const model = provider({ id: 'mistral', location: 'cloud', reply: 'Line 1 subtracts.' });
    const reading = await writerWith([model]).review({ instruction: '', existing: code });

    expect(reading.text).toBe('Line 1 subtracts.');
    expect(reading.modelId).toBe('mistral-model');
  });

  /** A review that rewrote the file would be a fix nobody asked for. */
  it('is told not to rewrite the code', () => {
    const prompt = codePrompt({ instruction: '', existing: code }, 'review');
    expect(prompt.system).toMatch(/do not rewrite/i);
  });

  it('is told to say so when nothing is wrong', () => {
    const prompt = codePrompt({ instruction: '', existing: code }, 'review');
    expect(prompt.system).toMatch(/inventing a concern/i);
  });

  it('refuses when there is nothing to read', async () => {
    const writer = writerWith([provider({ id: 'mistral', location: 'cloud' })]);
    await expect(writer.review({ instruction: 'look' })).rejects.toThrow(/no code here/i);
  });
});

describe('separating code from chatter', () => {
  it('takes the fenced block and keeps what was said around it', () => {
    const result = extractCode('Here you go:\n```python\nprint(1)\n```\nIt assumes Python 3.');
    expect(result.code).toBe('print(1)');
    expect(result.language).toBe('python');
    expect(result.notes).toBe('Here you go:\n\nIt assumes Python 3.');
  });

  it('shows a reply with no fence as code rather than throwing it away', () => {
    // A working answer must not be lost over formatting.
    const result = extractCode('print(1)', 'python');
    expect(result.code).toBe('print(1)');
    expect(result.language).toBe('python');
  });

  it('keeps the requested language when the fence is unlabelled', () => {
    expect(extractCode('```\nprint(1)\n```', 'python').language).toBe('python');
  });

  /**
   * An empty block must not end the attempt while another model sits
   * unasked. This briefly regressed when the retry moved out of the loop.
   */
  it('tries the next model when one returns an empty block', async () => {
    const empty = provider({ id: 'ollama', location: 'local', reply: '```\n\n```' });
    const good = provider({ id: 'llamacpp', location: 'local', reply: '```js\nconsole.log(1)\n```' });

    const result = await writerWith([empty, good]).write({ instruction: 'log one' });

    expect(result.providerId).toBe('llamacpp');
    expect(result.code).toBe('console.log(1)');
  });

  it('does not treat an empty answer as code', async () => {
    const empty = provider({ id: 'ollama', location: 'local', reply: '```\n\n```' });
    await expect(
      writerWith([empty]).write({ instruction: 'print hi' }),
    ).rejects.toThrow(/could not write that/);
  });
});

describe('what the model is told', () => {
  it('asks for one fenced block, so the answer can be separated reliably', () => {
    expect(codePrompt({ instruction: 'x' }).system).toContain('exactly one fenced code block');
  });

  it('keeps explanation outside the code', () => {
    expect(codePrompt({ instruction: 'x' }).system).toContain('Never inside it');
  });

  it('asks for an assumption to be stated rather than guessed at silently', () => {
    expect(codePrompt({ instruction: 'x' }).system).toContain('say what you assumed');
  });

  it('names the language when one was asked for', () => {
    expect(codePrompt({ instruction: 'x', language: 'rust' }).system).toContain('Write it in rust');
  });
});
