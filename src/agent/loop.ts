import type { ActionResult } from '../actions/ActionRunner.js';
import { fromToolName } from './tools.js';

/**
 * The tool-use loop.
 *
 * The model proposes actions; this runs them and hands back what happened,
 * until the model stops proposing or the loop refuses to continue. It is
 * written as a plain async function over two injected callbacks - `think`
 * and `act` - so the whole thing is testable without a network, a provider
 * or a registry, which is why every rule below has a test rather than a
 * comment promising it holds.
 *
 * **It never runs an action itself.** `act` is `ActionRunner.run`, which
 * checks permission, decides whether to ask the user, and asks. That order
 * matters: the confirmation gate must sit below the loop, not inside it, so
 * that a model which invents a call, repeats one, or is talked into one by
 * the contents of an email still cannot get past it. Nothing here may be
 * given an "already approved" shortcut.
 *
 * **A declined action ends the loop.** `not-confirmed` means the user said
 * no. A model allowed to see that refusal and try again would turn one
 * refusal into a queue of prompts, which is how consent dialogs get trained
 * out of people. The refusal is reported and the loop stops.
 *
 * **Everything else is reported and the loop continues.** A bad parameter,
 * an unknown action or a failure is information the model can act on - the
 * action layer was written to return one precise correction for exactly this.
 *
 * **It is bounded three ways**: a cap on rounds, a cap on calls per round,
 * and refusal to repeat a call it has already made with the same arguments.
 * The last is the one that matters in practice - a model that cannot make
 * progress tends to try the identical call forever, and a round cap alone
 * turns that into a slow, expensive loop rather than a stopped one.
 */

export interface ToolCall {
  /** The provider's id for this call, echoed back with the result. */
  readonly id: string;
  /** The tool name as the model wrote it, e.g. `mail__archive`. */
  readonly name: string;
  /** Raw arguments. Never trusted: `validateParams` checks them. */
  readonly arguments: unknown;
}

export interface Thought {
  /** What the model said, if anything. */
  readonly text: string;
  /** What it wants run. Empty when it is finished. */
  readonly calls: readonly ToolCall[];
}

export interface ToolReport {
  readonly callId: string;
  readonly action: string;
  readonly result: ActionResult;
}

/** Ask the model what to do next, given everything reported so far. */
export type Think = (reports: readonly ToolReport[]) => Promise<Thought>;

/** Run one action. This is `ActionRunner.run` and nothing else. */
export type Act = (actionId: string, params: unknown) => Promise<ActionResult>;

export interface LoopLimits {
  /** How many times the model may be asked what to do next. */
  readonly maxRounds: number;
  /** How many actions may be proposed in a single round. */
  readonly maxCallsPerRound: number;
}

export const DEFAULT_LIMITS: LoopLimits = { maxRounds: 12, maxCallsPerRound: 8 };

export type StopReason =
  | 'finished'
  | 'declined'
  | 'round-limit'
  | 'call-limit'
  | 'repeated-call';

export interface LoopOutcome {
  /** The model's last words. What the user is shown. */
  readonly text: string;
  readonly reports: readonly ToolReport[];
  readonly rounds: number;
  readonly stopped: StopReason;
}

function fingerprint(call: ToolCall): string {
  // Arguments are compared by value, with object keys ordered, so that the
  // same call written two ways is still recognised as the same call.
  return `${call.name}(${stable(call.arguments)})`;
}

function stable(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'undefined';
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0,
  );
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stable(v)}`).join(',')}}`;
}

export async function runToolLoop(
  think: Think,
  act: Act,
  limits: LoopLimits = DEFAULT_LIMITS,
  /** Whether doing the very same thing again is a thing of its own. */
  repeats: (actionId: string) => boolean = () => false,
): Promise<LoopOutcome> {
  const reports: ToolReport[] = [];
  const seen = new Set<string>();
  let text = '';
  let rounds = 0;

  for (;;) {
    if (rounds >= limits.maxRounds) {
      return { text, reports, rounds, stopped: 'round-limit' };
    }

    const thought = await think(reports);
    rounds += 1;
    // Kept even when there are calls: a model often explains before acting,
    // and throwing that away leaves the user watching silent tool use.
    if (thought.text !== '') text = thought.text;

    if (thought.calls.length === 0) {
      return { text, reports, rounds, stopped: 'finished' };
    }

    if (thought.calls.length > limits.maxCallsPerRound) {
      return { text, reports, rounds, stopped: 'call-limit' };
    }

    for (const call of thought.calls) {
      const mark = fingerprint(call);
      if (seen.has(mark) && !repeats(fromToolName(call.name))) {
        return { text, reports, rounds, stopped: 'repeated-call' };
      }
      seen.add(mark);

      const actionId = fromToolName(call.name);
      const result = await act(actionId, call.arguments);
      reports.push({ callId: call.id, action: actionId, result });

      if (result.status === 'refused' && result.reason === 'not-confirmed') {
        return { text, reports, rounds, stopped: 'declined' };
      }
    }
  }
}
