import type { ActionRegistry } from '../actions/ActionRegistry.js';
import type { Audience } from '../actions/action.js';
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
  /**
   * Working out of sight. The real mouse, keyboard and Chrome are left out:
   * background work that moves the pointer is not in the background.
   */
  readonly background?: boolean;
}

export function connectAgent(options: ConnectOptions): Agent {
  const { router, registry, runner, systemPrompt } = options;
  const chosen = router.describeSelection?.(AGENT_REQUIREMENT);
  const audience: Audience = {
    to: chosen?.model?.name ?? 'your AI model',
    local: chosen?.provider?.location === 'local',
    agreed: new Set(),
  };

  return new Agent({
    // The router chooses the model, so the id here is only what is asked
    // for; `RoutedResult` reports what actually answered.
    model: options.model ?? '',
    systemPrompt,
    get actions() {
      const all = registry.list();
      return options.background === true ? all.filter((action) => action.group !== 'desktop') : all;
    },
    generate: (request) => router.generate(request.messages, AGENT_REQUIREMENT, request.tools, { effort: 'medium' }),
    act: (actionId, params) => {
      // Not offering it is not refusing it: a model can name what it was not given.
      if (options.background === true && registry.get(actionId)?.group === 'desktop') {
        return Promise.resolve({
          status: 'refused' as const,
          action: actionId,
          reason: 'unknown-action' as const,
          message: 'Background work does not touch the real desktop.',
        });
      }
      return runner.run(actionId, params, audience);
    },
    ...(options.limits ? { limits: options.limits } : {}),
    ...(options.signal ? { signal: options.signal } : {}),
  });
}
