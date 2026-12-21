import { describe, expect, it, vi } from 'vitest';
import { ActionRegistry } from '../actions/ActionRegistry.js';
import type { ActionDefinition } from '../actions/action.js';
import type { ActionRunner } from '../actions/ActionRunner.js';
import type { AIRouter } from '../ai/AIRouter.js';
import { AGENT_REQUIREMENT, connectAgent } from './connect.js';

const action = (id: string): ActionDefinition =>
  ({
    id,
    label: id,
    group: 'workspace',
    summary: `Does ${id}.`,
    parameters: {},
    permission: null,
    confirmation: 'none',
    reversible: true,
    appliesTo: [],
    describe: () => id,
    run: async () => ({ message: 'done' }),
  }) as ActionDefinition;

function harness() {
  const registry = new ActionRegistry();
  registry.register(action('mail.archive'));

  const calls: Array<{ tools: unknown; requirement: unknown }> = [];
  const router = {
    generate: vi.fn(async (_messages, requirement, tools) => {
      calls.push({ tools, requirement });
      return {
        text: 'ok',
        model: 'mistral-large-4',
        inferenceProvider: 'mistral',
        usage: { inputTokens: null, outputTokens: null },
        stopReason: null,
        requestedModel: 'mistral-large-4',
        requestedProvider: 'mistral',
        substituted: false,
        capabilityLoss: null,
        attempts: [],
      };
    }),
  } as unknown as AIRouter;

  const run = vi.fn(async (id: string) => ({ status: 'ok' as const, action: id, message: 'done' }));
  const runner = { run } as unknown as ActionRunner;

  return { registry, router, runner, run, calls };
}

describe('connectAgent', () => {
  it('sends the registry through as tools', async () => {
    const { registry, router, runner, calls } = harness();
    await connectAgent({ router, registry, runner, systemPrompt: 'p' }).turn('hi');
    expect(JSON.stringify(calls[0]?.tools)).toContain('mail__archive');
  });

  // A model that cannot call a function answers in prose about what it would
  // have done, which looks like success and is not.
  it('asks the router for a model that can reason, not just chat', async () => {
    const { registry, router, runner, calls } = harness();
    await connectAgent({ router, registry, runner, systemPrompt: 'p' }).turn('hi');
    expect(calls[0]?.requirement).toBe(AGENT_REQUIREMENT);
    expect(AGENT_REQUIREMENT.capabilities).toContain('reasoning');
  });

  // Several actions register after start-up, as workspaces load.
  it('sees an action registered after the agent was built', async () => {
    const { registry, router, runner, calls } = harness();
    const agent = connectAgent({ router, registry, runner, systemPrompt: 'p' });
    registry.register(action('calendar.create'));
    await agent.turn('hi');
    expect(JSON.stringify(calls[0]?.tools)).toContain('calendar__create');
  });

  it('runs actions through the runner, where the confirmation gate is', async () => {
    const { registry, router, runner, run } = harness();
    const agent = connectAgent({ router, registry, runner, systemPrompt: 'p' });
    // The fake router proposes nothing, so nothing should run.
    await agent.turn('hi');
    expect(run).not.toHaveBeenCalled();
  });
});
