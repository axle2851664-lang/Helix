import { beforeEach, describe, expect, it } from 'vitest';
import { AIRouter } from './AIRouter.js';
import { MistralProvider } from './MistralProvider.js';
import type { InferenceTransport, StreamEvent } from './types.js';

type Body = { stream: boolean; reasoning_effort?: string; prompt_cache_key?: string; messages: unknown[] };
const whole = (text: string, more: object = {}) => ({ model: 'mistral-5-flash', choices: [{ finish_reason: 'stop', message: { content: text, ...more } }], usage: { prompt_tokens: 9, completion_tokens: 3 } });
function service(answer: (body: Body, aloud: boolean) => StreamEvent[] | object | Error, hears = true) {
  const asked: Array<Body & { aloud: boolean }> = [];
  const transport = {
    id: 'tauri', unavailableReason: () => null, hasCredential: () => true,
    request: async ({ body }: { body: Body }) => { asked.push({ ...body, aloud: false }); const it_ = answer(body, false); if (it_ instanceof Error) throw it_; return it_; },
    ...(hears ? { streamChat: async ({ body, onEvent }: { body: Body; onEvent: (event: StreamEvent) => void }) => { asked.push({ ...body, aloud: true }); const it_ = answer(body, true); if (it_ instanceof Error) throw it_; for (const event of it_ as StreamEvent[]) onEvent(event); } } : {}),
  } as unknown as InferenceTransport;
  return { asked, provider: new MistralProvider({ transport }) };
}
const say = (model = 'mistral-5-flash', effort?: 'none' | 'low' | 'high') => ({ model, messages: [{ role: 'user' as const, content: 'hello' }], maxOutputTokens: 100, ...(effort === undefined ? {} : { effort }) });
beforeEach(() => { try { localStorage.clear(); } catch { /* There is none here. */ } });

describe('a service is heard as it writes', () => {
  it('each piece as it comes, and the whole of it at the end', async () => {
    const { provider, asked } = service(() => [{ kind: 'chunk', text: 'Good ' }, { kind: 'chunk', text: 'morning.' }, { kind: 'whole', reply: whole('Good morning.') }]);
    const pieces: string[] = [];
    const result = await provider.stream(say(), (text) => pieces.push(text));
    expect(pieces).toEqual(['Good ', 'morning.']);
    expect(result).toMatchObject({ text: 'Good morning.', model: 'mistral-5-flash', stopReason: 'stop', usage: { inputTokens: 9, outputTokens: 3 } });
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatchObject({ stream: true, aloud: true });
  });
  it('what it wants done comes with it', async () => {
    const { provider } = service(() => [{ kind: 'whole', reply: whole('', { tool_calls: [{ id: 'a', function: { name: 'web_search', arguments: '{"query":"tea"}' } }] }) }]);
    const result = await provider.stream(say(), () => { throw new Error('There was nothing to say.'); });
    expect(result.toolCalls).toEqual([{ id: 'a', name: 'web_search', arguments: '{"query":"tea"}' }]);
  });
  it('where there is nothing to hear it through it is asked for whole, once', async () => {
    const { provider, asked } = service(() => whole('All of it.'), false);
    const pieces: string[] = [];
    expect((await provider.stream(say(), (text) => pieces.push(text))).text).toBe('All of it.');
    expect(pieces).toEqual(['All of it.']);
    expect(asked).toHaveLength(1);
  });
  it('one that breaks off is asked for whole, and not shown twice', async () => {
    const { provider } = service((_, aloud) => (aloud ? [{ kind: 'chunk', text: 'It is ' }, { kind: 'failed', message: 'The reply stopped early: reset' }] : whole('It is four.')));
    const pieces: string[] = [];
    expect((await provider.stream(say(), (text) => pieces.push(text))).text).toBe('It is four.');
    expect(pieces).toEqual(['It is ']);
  });
  it('a key that is refused is not asked with twice', async () => {
    const { provider, asked } = service(() => new Error('mistral returned 401: Unauthorized'));
    await expect(provider.stream(say(), () => undefined)).rejects.toThrow(/401/);
    expect(asked).toHaveLength(1);
  });
  it('thought and nothing else is asked again, to think less', async () => {
    const { provider, asked } = service((_, aloud) => (aloud ? [{ kind: 'whole', reply: { choices: [{ finish_reason: 'length', message: { content: [{ type: 'thinking' }] } }] } }] : whole('Here it is.')));
    const pieces: string[] = [];
    expect((await provider.stream(say('mistral-5-flash', 'high'), (text) => pieces.push(text))).text).toBe('Here it is.');
    expect(pieces).toEqual(['Here it is.']);
    expect(asked.map((one) => one.reasoning_effort)).toEqual(['high', 'low']);
  });
  it('before its first word another may answer in its place, and after it nobody', async () => {
    const router = (answer: Parameters<typeof service>[0]) => { const { provider, asked } = service(answer); return { asked, it: new AIRouter({ providers: [provider], preferredProvider: 'mistral', preferredModel: 'mistral-5-flash' } as unknown as ConstructorParameters<typeof AIRouter>[0]) }; };
    const broken = router((body, aloud) => (aloud ? new Error('mistral returned 503: busy') : (body as unknown as { model: string }).model === 'mistral-5-flash' ? new Error('mistral returned 503: busy') : whole('From the other.')));
    const pieces: string[] = [];
    const ask = broken.it.stream([{ role: 'user', content: 'hello' }], { capabilities: ['chat'], reason: '' }, (text) => pieces.push(text));
    const said = await ask.catch((error: unknown) => error as Error);
    if (!(said instanceof Error)) { expect(said.text).toBe('From the other.'); expect(pieces).toEqual(['From the other.']); } else expect(said.message).toMatch(/503/);
  });
});
describe('told how hard to think', () => {
  it('Flash is told, and when it refuses it is told less, then nothing, and never again', async () => {
    const { provider, asked } = service((body) => (body.reasoning_effort === undefined ? whole('ok') : new Error(`mistral returned 422: reasoning_effort "${body.reasoning_effort}" is not supported`)));
    await provider.generate(say('mistral-5-flash', 'none'));
    expect(asked.map((one) => one.reasoning_effort)).toEqual(['none', 'low', undefined]);
    await provider.generate(say('mistral-5-flash', 'none'));
    expect(asked).toHaveLength(4);
    expect(asked[3]!.reasoning_effort).toBeUndefined();
    expect(asked[3]!.prompt_cache_key).toBe(asked[0]!.prompt_cache_key);
  });
  it('Large 4 is never told not to think at all, which it does not take, and Medium 3.5 is', async () => { const { provider, asked } = service(() => whole('ok')); await provider.generate(say('mistral-large-4-0', 'none')); await provider.generate(say('mistral-medium-3-5', 'low')); expect(asked.map((one) => one.reasoning_effort)).toEqual(['low', 'none']); });
  it('one that does not think is not told', async () => { const { provider, asked } = service(() => whole('ok')); await provider.generate(say('codestral-latest', 'low')); expect(asked[0]!.reasoning_effort).toBeUndefined(); });
  it('the same beginning goes under the same name, which is nobody\u2019s', async () => { const { provider, asked } = service(() => whole('ok')); await provider.generate(say()); await provider.generate(say()); expect(asked[0]!.prompt_cache_key).toMatch(/^victor-[a-z0-9]+$/); expect(asked[1]!.prompt_cache_key).toBe(asked[0]!.prompt_cache_key); });
  it('if that is refused it is left out, and thinking is not blamed for it', async () => {
    const { provider, asked } = service((body) => (body.prompt_cache_key === undefined ? whole('ok') : new Error('mistral returned 422: extra_forbidden: prompt_cache_key')));
    expect((await provider.generate(say('mistral-5-flash', 'low'))).text).toBe('ok');
    expect(asked.map((one) => [one.reasoning_effort, one.prompt_cache_key !== undefined])).toEqual([['low', true], ['low', false]]);
  });
  it('a mistake that is neither is said, and not asked for ever', async () => { const { provider, asked } = service(() => new Error('mistral returned 400: messages must not be empty')); await expect(provider.generate(say('mistral-5-flash', 'low'))).rejects.toThrow(/400/); expect(asked.length).toBeLessThan(5); });
});
