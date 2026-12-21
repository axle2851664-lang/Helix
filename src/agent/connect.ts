import type { ActionRegistry } from '../actions/ActionRegistry.js';
import type { ActionRunner } from '../actions/ActionRunner.js';
import type { AIRouter, Requirement } from '../ai/AIRouter.js';
import { Agent, type AgentOptions } from './Agent.js';

/**
 * Building an `Agent` out of the parts Victor already has.
 *
 * One place knows how these fit together, because the wiring has three
 * decisions in it that are easy to get subtly wrong and impossible to see
 * afterwards.
 *
 * **It routes rather than picking a provider.** The agent's `generate` goes
 * through `AIRouter`, so an agent turn gets the same model selection,
 * substitution and fallback reporting as an ordinary reply, and the tools
 * travel with it to whichever model answers.
 *
 * **It asks for a model that can do this.** Tool use is a capability, and a
 * small local model that cannot call a function will simply answer in prose
 * about what it would have done. The requirement says `reasoning`, so the
 * router prefers a model equal to it and reports a substitution if one has
 * to stand in.
 *
 * **Actions come from the registry, live.** Not a snapshot taken at
 * construction: an action registered later - and several are, as workspaces
 * load - would otherwise be invisible to the model for the lifetime of the
 * process.
 */

export const AGENT_REQUIREMENT: Requirement = {
  capabilities: ['chat', 'reasoning'],
  reason: 'Choosing and running actions needs a model that can call tools.',
};

export interface ConnectOptions {
  readonly router: AIRouter;
  readonly registry: ActionRegistry;
  readonly runner: ActionRunner;
  readonly systemPrompt: string;
  readonly model?: string;
  readonly limits?: AgentOptions['limits'];
  readonly signal?: AbortSignal;
}

export function connectAgent(options: ConnectOptions): Agent {
  const { router, registry, runner, systemPrompt } = options;

  return new Agent({
    // The router chooses the model, so the id here is only what is asked
    // for; `RoutedResult` reports what actually answered.
    model: options.model ?? '',
    systemPrompt,
    get actions() {
      return registry.list();
    },
    generate: (request) => router.generate(request.messages, AGENT_REQUIREMENT, request.tools),
    act: (actionId, params) => runner.run(actionId, params),
    ...(options.limits ? { limits: options.limits } : {}),
    ...(options.signal ? { signal: options.signal } : {}),
  });
}
