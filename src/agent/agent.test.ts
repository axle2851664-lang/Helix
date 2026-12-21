import { describe, expect, it, vi } from 'vitest';
import type { ActionDefinition } from '../actions/action.js';
import type { ActionResult } from '../actions/ActionRunner.js';
import { describeTool, describeTools, fromToolName, toToolName } from './tools.js';
import { DEFAULT_LIMITS, runToolLoop, type Thought, type ToolCall } from './loop.js';

const action = (over: Partial<ActionDefinition> = {}): ActionDefinition =>
  ({
    id: 'mail.archive',
    label: 'Archive',
    group: 'mail',
    summary: 'Move messages out of the inbox.',
    parameters: {},
    permission: null,
    confirmation: 'none',
    reversible: true,
    appliesTo: [],
    describe: () => 'Archive',
    run: async () => ({ ok: true, message: 'done' }),
    ...over,
  }) as ActionDefinition;

describe('tool names', () => {
  it('survives a round trip', () => {
    expect(fromToolName(toToolName('mail.archive'))).toBe('mail.archive');
    expect(fromToolName(toToolName('computer.setWindowState'))).toBe('computer.setWindowState');
  });

  it('removes the dot, which some providers reject', () => {
    expect(toToolName('mail.archive')).not.toContain('.');
  });
});

describe('describeTool', () => {
  it('names the tool after the action and describes it with the summary', () => {
    const tool = describeTool(action());
    expect(tool.function.name).toBe('mail__archive');
    expect(tool.function.description).toBe('Move messages out of the inbox.');
  });

  it('gives a parameterless action an empty object schema, not no schema', () => {
    const tool = describeTool(action());
    expect(tool.function.parameters).toEqual({
      type: 'object',
      properties: {},
      required: [],
      additionalProperties: false,
    });
  });

  it('carries each parameter type across', () => {
    const tool = describeTool(
      action({
        parameters: {
          ids: { type: 'string[]', description: 'Message ids', required: true },
          count: { type: 'number', description: 'How many', required: false, min: 1, max: 50 },
          loud: { type: 'boolean', description: 'Noisy', required: false },
          note: { type: 'string', description: 'A note', required: false, maxLength: 200 },
        },
      }),
    );
    const p = tool.function.parameters.properties;
    expect(p.ids).toMatchObject({ type: 'array', items: { type: 'string' } });
    expect(p.count).toMatchObject({ type: 'number', minimum: 1, maximum: 50 });
    expect(p.loud).toMatchObject({ type: 'boolean' });
    expect(p.note).toMatchObject({ type: 'string', maxLength: 200 });
  });

  it('lists only the required parameters as required', () => {
    const tool = describeTool(
      action({
        parameters: {
          ids: { type: 'string[]', description: 'ids', required: true },
          note: { type: 'string', description: 'note', required: false },
        },
      }),
    );
    expect(tool.function.parameters.required).toEqual(['ids']);
  });

  it('passes a choice through as an enum', () => {
    const tool = describeTool(
      action({
        parameters: {
          state: {
            type: 'string',
            description: 'state',
            required: true,
            options: ['restored', 'minimised'],
          },
        },
      }),
    );
    expect(tool.function.parameters.properties.state?.enum).toEqual(['restored', 'minimised']);
  });

  // Confirmation is enforced below the model; telling it the rule invites the
  // belief that a model which has read the rule will follow it.
  it('does not tell the model about permission or confirmation', () => {
    const json = JSON.stringify(
      describeTool(action({ permission: 'SYSTEM_ACTIONS', confirmation: 'always', reversible: false })),
    );
    expect(json).not.toContain('SYSTEM_ACTIONS');
    expect(json).not.toContain('confirmation');
    expect(json).not.toContain('reversible');
  });

  it('describes every action it is given', () => {
    expect(describeTools([action(), action({ id: 'mail.star' })])).toHaveLength(2);
  });
});

const ok = (a: string): ActionResult => ({ status: 'ok', action: a, message: 'done' });
const call = (name: string, args: unknown = {}, id = name): ToolCall => ({ id, name, arguments: args });
const says = (text: string): Thought => ({ text, calls: [] });

describe('runToolLoop', () => {
  it('returns the answer when the model proposes nothing', async () => {
    const out = await runToolLoop(async () => says('Nothing to do.'), async () => ok('x'));
    expect(out).toMatchObject({ text: 'Nothing to do.', stopped: 'finished', rounds: 1 });
    expect(out.reports).toEqual([]);
  });

  it('runs a proposed action and reports the outcome back', async () => {
    const acted: string[] = [];
    const rounds = [
      { text: '', calls: [call('mail__archive', { ids: 'a' })] },
      says('Archived.'),
    ];
    const out = await runToolLoop(
      async () => rounds.shift() as Thought,
      async (id) => {
        acted.push(id);
        return ok(id);
      },
    );
    expect(acted).toEqual(['mail.archive']);
    expect(out.text).toBe('Archived.');
    expect(out.stopped).toBe('finished');
    expect(out.reports[0]).toMatchObject({ action: 'mail.archive', callId: 'mail__archive' });
  });

  it('passes the model its own earlier reports', async () => {
    const seen: number[] = [];
    const rounds = [{ text: '', calls: [call('mail__archive')] }, says('ok')];
    await runToolLoop(
      async (reports) => {
        seen.push(reports.length);
        return rounds.shift() as Thought;
      },
      async (id) => ok(id),
    );
    expect(seen).toEqual([0, 1]);
  });

  // The rule that matters most.
  it('never runs an action itself - everything goes through act', async () => {
    const act = vi.fn(async (id: string) => ok(id));
    const rounds = [{ text: '', calls: [call('mail__trash')] }, says('done')];
    await runToolLoop(async () => rounds.shift() as Thought, act);
    expect(act).toHaveBeenCalledTimes(1);
    expect(act).toHaveBeenCalledWith('mail.trash', {});
  });

  it('stops when the user declines, and does not ask again', async () => {
    const act = vi.fn(
      async (a: string): Promise<ActionResult> => ({
        status: 'refused',
        action: a,
        reason: 'not-confirmed',
        message: 'You said no.',
      }),
    );
    const think = vi.fn(async () => ({ text: '', calls: [call('mail__trash')] }));
    const out = await runToolLoop(think, act);
    expect(out.stopped).toBe('declined');
    expect(act).toHaveBeenCalledTimes(1);
    expect(think).toHaveBeenCalledTimes(1);
  });

  it('keeps going after a correctable refusal, so the model can fix it', async () => {
    const rounds: Thought[] = [
      { text: '', calls: [call('mail__archive', { nope: 1 }, 'c1')] },
      { text: '', calls: [call('mail__archive', { ids: 'a' }, 'c2')] },
      says('Archived.'),
    ];
    const out = await runToolLoop(
      async () => rounds.shift() as Thought,
      async (a, params) =>
        (params as { ids?: string }).ids === undefined
          ? { status: 'refused', action: a, reason: 'bad-parameters', message: 'needs ids' }
          : ok(a),
    );
    expect(out.stopped).toBe('finished');
    expect(out.reports).toHaveLength(2);
  });

  it('keeps going after a failure', async () => {
    const rounds: Thought[] = [{ text: '', calls: [call('mail__archive')] }, says('Could not.')];
    const out = await runToolLoop(
      async () => rounds.shift() as Thought,
      async (a) => ({ status: 'failed', action: a, message: 'network' }),
    );
    expect(out.stopped).toBe('finished');
  });

  it('refuses to make the same call twice', async () => {
    const act = vi.fn(async (a: string) => ok(a));
    const out = await runToolLoop(
      async () => ({ text: '', calls: [call('mail__archive', { ids: 'a' })] }),
      act,
    );
    expect(out.stopped).toBe('repeated-call');
    expect(act).toHaveBeenCalledTimes(1);
  });

  it('sees through reordered arguments when spotting a repeat', async () => {
    const rounds: Thought[] = [
      { text: '', calls: [call('mail__archive', { a: 1, b: 2 }, 'c1')] },
      { text: '', calls: [call('mail__archive', { b: 2, a: 1 }, 'c2')] },
    ];
    const out = await runToolLoop(async () => rounds.shift() as Thought, async (a) => ok(a));
    expect(out.stopped).toBe('repeated-call');
  });

  it('allows the same action again with different arguments', async () => {
    const rounds: Thought[] = [
      { text: '', calls: [call('mail__archive', { ids: 'a' }, 'c1')] },
      { text: '', calls: [call('mail__archive', { ids: 'b' }, 'c2')] },
      says('Both archived.'),
    ];
    const out = await runToolLoop(async () => rounds.shift() as Thought, async (a) => ok(a));
    expect(out.stopped).toBe('finished');
    expect(out.reports).toHaveLength(2);
  });

  it('stops at the round limit rather than running forever', async () => {
    let n = 0;
    const out = await runToolLoop(
      async () => ({ text: '', calls: [call('mail__archive', { n: n++ })] }),
      async (a) => ok(a),
      { maxRounds: 3, maxCallsPerRound: 8 },
    );
    expect(out.stopped).toBe('round-limit');
    expect(out.rounds).toBe(3);
  });

  it('refuses a round that proposes too many actions at once', async () => {
    const act = vi.fn(async (a: string) => ok(a));
    const out = await runToolLoop(
      async () => ({ text: '', calls: [call('a'), call('b'), call('c')] }),
      act,
      { maxRounds: 4, maxCallsPerRound: 2 },
    );
    expect(out.stopped).toBe('call-limit');
    expect(act).not.toHaveBeenCalled();
  });

  it('keeps what the model said while it was acting', async () => {
    const rounds: Thought[] = [
      { text: 'Let me look.', calls: [call('mail__archive')] },
      says(''),
    ];
    const out = await runToolLoop(async () => rounds.shift() as Thought, async (a) => ok(a));
    expect(out.text).toBe('Let me look.');
  });

  it('has limits by default', () => {
    expect(DEFAULT_LIMITS.maxRounds).toBeGreaterThan(0);
    expect(DEFAULT_LIMITS.maxCallsPerRound).toBeGreaterThan(0);
  });
});
