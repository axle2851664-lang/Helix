import { describe, expect, it } from 'vitest';
import { MistralProvider } from '../ai/MistralProvider.js';
import type { ChatMessage } from '../ai/types.js';
import { conversation } from './talkHarness.js';

/** What Mistral answers 400 to: "must have either content or tool_calls". */
const refused = (messages: readonly ChatMessage[]) => messages.some((one) => one.role === 'assistant' && one.content.trim() === '' && (one.toolCalls?.length ?? 0) === 0);
const search = { toolCalls: [{ name: 'web__search', arguments: { query: 'cats' } }] };
const wantsWords = (messages: readonly ChatMessage[]) => /in words\. Do not use any more tools/.test(messages.at(-1)?.content ?? '');
const ASK = 'tell me something nice about cats and dogs';

describe('a reply with nothing in it', () => {
  it('is asked for again in words, with what was found out', async () => {
    const t = await conversation((messages) => (wantsWords(messages) ? { text: 'Cats purr.' } : search));
    expect((await t.say(ASK)).text).toMatch(/^Cats purr/);
    expect(t.asked.at(-1)?.at(-1)?.content).toContain('About cats.');
  });

  it('is never saved, whatever the model does', async () => {
    const t = await conversation(() => ({ text: '  ' }));
    expect((await t.say(ASK)).text).toMatch(/nothing to say to that/);
    await t.say('and now');
    for (const sent of t.asked) expect(refused(sent)).toBe(false);
  });

  it('left in a conversation from before, does not stop the next message', async () => {
    const t = await conversation(() => ({ text: 'Fine.' }));
    await t.conversations.appendMessage(t.id, { role: 'user', text: 'hello' });
    await t.conversations.appendMessage(t.id, { role: 'victor', text: '' });
    expect((await t.say(ASK)).text).toMatch(/^Fine/);
    for (const sent of t.asked) expect(refused(sent)).toBe(false);
  });

  it('does not reach Mistral from anywhere else either', async () => {
    let body: { messages: Array<{ role: string }> } | null = null;
    const transport = { id: 't', unavailableReason: () => null, hasCredential: () => true, request: async (options: { body: unknown }) => { body = options.body as never; return { choices: [{ message: { content: 'Yes.' } }] }; } };
    const call = { id: 'c1', name: 'web__search', arguments: '{}' };
    await new MistralProvider({ transport: transport as never }).generate({ model: 'm', messages: [{ role: 'user', content: 'a' }, { role: 'assistant', content: ' ' }, { role: 'assistant', content: '', toolCalls: [call] }, { role: 'tool', toolCallId: 'c1', content: 'x' }, { role: 'user', content: 'b' }] });
    expect(body!.messages.map((one) => one.role)).toEqual(['user', 'assistant', 'tool', 'user']);
  });
});
