import { describe, expect, it, vi } from 'vitest';
import type { ActionDefinition } from '../actions/action.js';
import type { ActionResult } from '../actions/ActionRunner.js';
import type { GenerateRequest, GenerateResult } from '../ai/types.js';
import { Agent } from './Agent.js';

const action = (id: string, params: ActionDefinition['parameters'] = {}): ActionDefinition =>
  ({
    id,
    label: id,
    group: 'workspace',
    summary: `Does ${id}.`,
    parameters: params,
    permission: null,
    confirmation: 'none',
    reversible: true,
    appliesTo: [],
    describe: () => id,
    run: async () => ({ message: 'done' }),
  }) as ActionDefinition;

const reply = (over: Partial<GenerateResult> = {}): GenerateResult => ({
  text: '',
  model: 'mistral-large-4',
  inferenceProvider: 'mistral',
  usage: { inputTokens: null, outputTokens: null },
  stopReason: null,
  ...over,
});

const ok = (a: string): ActionResult => ({ status: 'ok', action: a, message: `${a} done` });

const agentWith = (replies: GenerateResult[], act = vi.fn(async (a: string) => ok(a))) => {
  const seen: GenerateRequest[] = [];
  const generate = async (request: GenerateRequest) => {
    seen.push(request);
    return replies.shift() ?? reply({ text: 'Nothing more.' });
  };
  const agent = new Agent({
    generate,
    model: 'mistral-large-4',
    actions: [action('mail.archive', { ids: { type: 'string', description: 'ids', required: true } })],
    act,
    systemPrompt: 'You are Victor.',
  });
  return { agent, seen, act };
};

describe('Agent', () => {
  it('sends the system prompt, the history and the user turn, in that order', async () => {
    const { agent, seen } = agentWith([reply({ text: 'Hello.' })]);
    await agent.turn('hi', [{ role: 'user', content: 'earlier' }]);
    expect(seen[0]?.messages.map((m) => m.role)).toEqual(['system', 'user', 'user']);
    expect(seen[0]?.messages[0]?.content).toBe('You are Victor.');
    expect(seen[0]?.messages[2]?.content).toBe('hi');
  });

  it('offers the registry as tools', async () => {
    const { agent, seen } = agentWith([reply({ text: 'ok' })]);
    await agent.turn('hi');
    expect(seen[0]?.tools).toHaveLength(1);
    expect(JSON.stringify(seen[0]?.tools)).toContain('mail__archive');
  });

  it('never defaults the model', async () => {
    const { agent, seen } = agentWith([reply({ text: 'ok' })]);
    await agent.turn('hi');
    expect(seen[0]?.model).toBe('mistral-large-4');
  });

  it('runs a proposed call and answers with what the model said after it', async () => {
    const { agent, act } = agentWith([
      reply({ toolCalls: [{ id: 'c1', name: 'mail__archive', arguments: '{"ids":"a"}' }] }),
      reply({ text: 'Archived it.' }),
    ]);
    const turn = await agent.turn('archive that');
    expect(act).toHaveBeenCalledWith('mail.archive', { ids: 'a' });
    expect(turn.text).toBe('Archived it.');
    expect(turn.stopped).toBe('finished');
  });

  // A provider rejects results for calls it has no record of making.
  it('sends the proposal back verbatim with the result beneath it', async () => {
    const { agent, seen } = agentWith([
      reply({ toolCalls: [{ id: 'c1', name: 'mail__archive', arguments: '{"ids":"a"}' }] }),
      reply({ text: 'Done.' }),
    ]);
    await agent.turn('archive that');
    const second = seen[1]?.messages ?? [];
    const assistant = second.find((m) => m.role === 'assistant');
    const tool = second.find((m) => m.role === 'tool');
    expect(assistant?.toolCalls?.[0]).toMatchObject({ id: 'c1', name: 'mail__archive' });
    expect(tool).toMatchObject({ toolCallId: 'c1', content: 'mail.archive done' });
  });

  it('pairs every result with the call it answers', async () => {
    const { agent, seen } = agentWith([
      reply({
        toolCalls: [
          { id: 'c1', name: 'mail__archive', arguments: '{"ids":"a"}' },
          { id: 'c2', name: 'mail__archive', arguments: '{"ids":"b"}' },
        ],
      }),
      reply({ text: 'Both done.' }),
    ]);
    await agent.turn('archive both');
    const tools = (seen[1]?.messages ?? []).filter((m) => m.role === 'tool');
    expect(tools.map((m) => m.toolCallId)).toEqual(['c1', 'c2']);
  });

  // Malformed JSON is routine, and must not end the turn.
  it('treats unparseable arguments as a refusal the model can correct', async () => {
    const act = vi.fn(async (a: string) => ok(a));
    const { agent } = agentWith(
      [
        reply({ toolCalls: [{ id: 'c1', name: 'mail__archive', arguments: '{"ids": ' }] }),
        reply({ text: 'Sorry, retrying.' }),
      ],
      act,
    );
    const turn = await agent.turn('archive');
    expect(act).not.toHaveBeenCalled();
    expect(turn.reports[0]?.result).toMatchObject({ status: 'refused', reason: 'bad-parameters' });
    expect(turn.stopped).toBe('finished');
  });

  it('treats empty arguments as no arguments', async () => {
    const act = vi.fn(async (a: string) => ok(a));
    const { agent } = agentWith(
      [reply({ toolCalls: [{ id: 'c1', name: 'mail__archive', arguments: '' }] }), reply({ text: 'ok' })],
      act,
    );
    await agent.turn('go');
    expect(act).toHaveBeenCalledWith('mail.archive', {});
  });

  // The gate must stay below this class.
  it('stops when the user declines and does not call again', async () => {
    const act = vi.fn(
      async (a: string): Promise<ActionResult> => ({
        status: 'refused',
        action: a,
        reason: 'not-confirmed',
        message: 'No.',
      }),
    );
    const { agent } = agentWith(
      [reply({ toolCalls: [{ id: 'c1', name: 'mail__archive', arguments: '{"ids":"a"}' }] })],
      act,
    );
    const turn = await agent.turn('trash it');
    expect(turn.stopped).toBe('declined');
    expect(act).toHaveBeenCalledTimes(1);
  });

  it('returns a transcript that can be carried into the next turn', async () => {
    const { agent } = agentWith([reply({ text: 'Hello.' })]);
    const turn = await agent.turn('hi');
    expect(turn.messages.at(-1)).toEqual({ role: 'assistant', content: 'Hello.' });
  });

  it('answers plainly when the model proposes nothing', async () => {
    const { agent, act } = agentWith([reply({ text: 'No action needed.' })]);
    const turn = await agent.turn('what time is it');
    expect(act).not.toHaveBeenCalled();
    expect(turn.text).toBe('No action needed.');
  });
});
