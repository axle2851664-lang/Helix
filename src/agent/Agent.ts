import type { ActionDefinition } from '../actions/action.js';
import type { ActionResult } from '../actions/ActionRunner.js';
import type { ChatMessage, GenerateRequest, GenerateResult } from '../ai/types.js';
import { describeTools } from './tools.js';
import {
  DEFAULT_LIMITS,
  runToolLoop,
  type Act,
  type LoopLimits,
  type LoopOutcome,
  type ToolCall,
} from './loop.js';

/**
 * One turn of Victor acting, rather than only answering.
 *
 * This joins three things that are each testable on their own and were built
 * that way: `describeTools` turns the action registry into schemas, a
 * provider runs the model, and `runToolLoop` decides how far to let it go.
 * What is left here is the bookkeeping between them, which is where tool use
 * actually goes wrong in practice.
 *
 * **The transcript is kept, not reconstructed.** Every round appends the
 * assistant turn that proposed the calls, with its `tool_calls` intact, then
 * one `tool` message per result. Providers reject results for calls they have
 * no record of making, so the proposal has to travel back verbatim - and
 * rebuilding it from the loop's reports would mean inventing ids that have to
 * match ones already sent.
 *
 * **Arguments are parsed here, and a parse failure is a refusal, not a
 * throw.** A model writes malformed JSON often enough that it has to be an
 * ordinary outcome: the round reports what was wrong and the model gets to
 * correct it, which is exactly what the action layer's one-problem-at-a-time
 * validation was written for. Throwing would end the turn over a typo.
 *
 * **Nothing here decides whether the user is asked.** `act` is
 * `ActionRunner.run`. The only thing this adds in front of it is the refusal
 * above, which runs *less*, never more.
 */

export type Generate = (request: GenerateRequest) => Promise<GenerateResult>;

export interface AgentOptions {
  readonly generate: Generate;
  /** Wire id of the model. Never defaulted here - see InferenceProvider. */
  readonly model: string;
  /** The actions this turn may use. Usually the whole registry. */
  readonly actions: readonly ActionDefinition[];
  /** `ActionRunner.run`, bound. The confirmation gate lives behind it. */
  readonly act: Act;
  readonly systemPrompt: string;
  readonly limits?: LoopLimits;
  readonly signal?: AbortSignal;
}

export interface AgentTurn extends LoopOutcome {
  /**
   * Everything said this turn, including the tool traffic, ready to be
   * carried into the next turn.
   */
  readonly messages: readonly ChatMessage[];
}

function badArguments(action: string, problem: string): ActionResult {
  return {
    status: 'refused',
    action,
    reason: 'bad-parameters',
    message: problem,
  };
}

export class Agent {
  readonly #options: AgentOptions;

  constructor(options: AgentOptions) {
    this.#options = options;
  }

  async turn(
    userText: string,
    history: readonly ChatMessage[] = [],
  ): Promise<AgentTurn> {
    const { generate, model, actions, act, systemPrompt, limits, signal } = this.#options;
    const tools = describeTools(actions);

    const messages: ChatMessage[] = [
      { role: 'system', content: systemPrompt },
      ...history,
      { role: 'user', content: userText },
    ];

    // The calls the last round proposed, awaiting their results.
    let pending: readonly ToolCall[] = [];
    let consumed = 0;

    const think = async (reports: readonly { callId: string; result: ActionResult }[]) => {
      if (pending.length > 0) {
        messages.push({
          role: 'assistant',
          content: '',
          toolCalls: pending.map((call) => ({
            id: call.id,
            name: call.name,
            arguments: JSON.stringify(call.arguments),
          })),
        });
        for (const report of reports.slice(consumed)) {
          messages.push({
            role: 'tool',
            toolCallId: report.callId,
            content: report.result.message,
          });
        }
        consumed = reports.length;
      }

      const result = await generate({
        model,
        // A copy, not the live array. The transcript keeps growing after
        // this call is made, and a provider that reads its request
        // asynchronously would otherwise see a list that had changed
        // underneath it.
        messages: [...messages],
        tools,
        ...(signal ? { signal } : {}),
      });

      const calls: ToolCall[] = (result.toolCalls ?? []).map((call) => ({
        id: call.id,
        name: call.name,
        // Kept as the raw string; parsed in `guarded` so a failure is an
        // outcome the model is told about rather than an exception here.
        arguments: call.arguments,
      }));

      if (calls.length === 0 && result.text !== '') {
        messages.push({ role: 'assistant', content: result.text });
      }

      pending = calls;
      return { text: result.text, calls };
    };

    const guarded: Act = async (actionId, params) => {
      if (typeof params !== 'string') return act(actionId, params);
      let parsed: unknown;
      try {
        parsed = JSON.parse(params === '' ? '{}' : params);
      } catch {
        return badArguments(
          actionId,
          'The arguments were not valid JSON. Send them again as a JSON object.',
        );
      }
      return act(actionId, parsed);
    };

    const outcome = await runToolLoop(think, guarded, limits ?? DEFAULT_LIMITS);
    return { ...outcome, messages };
  }
}
