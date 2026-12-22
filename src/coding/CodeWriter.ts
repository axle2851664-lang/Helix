import { VictorError } from '../core/VictorError.js';
import type { Logger } from '../core/Logger.js';
import type { AIRouter, Requirement } from '../ai/AIRouter.js';

/**
 * Writing, fixing and reading code.
 *
 * THIS USED TO BE LOCAL-ONLY, AND THAT IS WHY IT WAS WEAK. It picked its own
 * provider from the local models and refused every cloud one, which was the
 * right reading of an earlier instruction that code never leave the machine.
 * The effect by the end was that every coding request went to whatever small
 * model happened to be installed while a paid Mistral key sat unused two
 * settings away - a 1B model writing code for someone who had bought
 * something far better.
 *
 * The rule now lives in one place instead of two. `AIRouter.plan` already
 * applies "run entirely on this machine" and "answer only on my chosen
 * model"; this asks it for candidates and uses what it gets. Turning the
 * local-only setting on still keeps code on the machine, by the same
 * mechanism that keeps everything else there - and it is the same lesson as
 * the Ollama business: a rule enforced in two places is a rule that will
 * disagree with itself.
 *
 * Three things it can do, rather than one. Writing new code was all there
 * was, which left the two commoner jobs - this is broken, and what does this
 * do - with nowhere to go.
 */

export const CODE_REQUIREMENT: Requirement = {
  capabilities: ['chat'],
  reason: 'Writing code.',
};

export interface CodeRequest {
  instruction: string;
  /** Hint for the model and for the fence label. Free text: "python", "rust". */
  language?: string;
  /**
   * Code to work on, for a fix or a review.
   *
   * Sent verbatim and never summarised: a model asked to fix a paraphrase of
   * a bug fixes the paraphrase.
   */
  existing?: string;
}

/** What is being asked of the model. */
export type CodeTask = 'write' | 'fix' | 'review';

/** A reading of code, in prose rather than as a replacement for it. */
export interface CodeReading {
  text: string;
  modelId: string;
  providerId: string;
}

export interface CodeResult {
  code: string;
  /** What the model actually labelled it, or the requested language. */
  language: string;
  /** Anything the model said outside the code, kept rather than discarded. */
  notes: string;
  modelId: string;
  providerId: string;
}

export interface CodeWriterOptions {
  router: AIRouter;
  logger: Logger;
}

/**
 * The instruction given to the model.
 *
 * Small local models are chatty and apologetic, and they explain code that was
 * not asked about. The prompt asks for one fenced block so the answer can be
 * separated reliably, rather than hoping prose and code are distinguishable
 * afterwards.
 */
export function codePrompt(
  request: CodeRequest,
  task: CodeTask = 'write',
): { system: string; user: string } {
  const language = request.language?.trim();

  if (task === 'review') {
    return {
      system: [
        'You review code and report what is actually wrong with it.',
        'Lead with the most serious problem. For each one, say what breaks and under what input or condition.',
        'Point at specific lines. Do not restate what the code does.',
        'Say plainly when you find nothing serious, rather than inventing a concern to look thorough.',
        'Do not rewrite the code; this is a reading, not a replacement.',
      ].join(' '),
      user: [
        request.instruction.trim() === '' ? 'Review this code.' : request.instruction,
        '',
        fence(request.existing ?? '', language ?? ''),
      ].join('\n'),
    };
  }

  if (task === 'fix') {
    return {
      system: [
        'You fix code. Reply with exactly one fenced code block containing the complete corrected file.',
        'Never abbreviate: no "unchanged", no "...", no placeholder comments. What you return replaces what was sent.',
        'Change what is wrong and what that forces. Do not reformat, rename or restructure anything else.',
        'After the block, in one or two sentences, say what was wrong and what you changed.',
        language ? `It is ${language}.` : '',
      ]
        .filter(Boolean)
        .join(' '),
      user: [
        request.instruction.trim() === '' ? 'Fix the problem in this code.' : request.instruction,
        '',
        fence(request.existing ?? '', language ?? ''),
      ].join('\n'),
    };
  }

  return {
    system: [
      'You write code. Reply with exactly one fenced code block.',
      language ? `Write it in ${language}.` : 'Choose a language that suits the request, and label the fence with it.',
      'Label the fence with the language, like ```python.',
      'Write it complete and runnable. No placeholder comments, no "implementation goes here", nothing left as an exercise.',
      'Handle the error cases that would actually happen. Skip the ones that cannot.',
      'Put anything you need to say after the block, in one or two sentences. Never inside it.',
      'Do not apologise, do not restate the request, and do not explain code that works.',
      'If the request is ambiguous, make the smallest reasonable assumption and say what you assumed after the block.',
    ]
      .filter(Boolean)
      .join(' '),
    user: request.existing
      ? [request.instruction, '', 'For context, the code this concerns:', '', fence(request.existing, language ?? '')].join('\n')
      : request.instruction,
  };
}

/** Wrap code so the model can tell it from the instruction around it. */
function fence(code: string, language: string): string {
  return ['```' + language, code, '```'].join('\n');
}

const FENCE = /```([\w+#.-]*)\r?\n([\s\S]*?)```/;

/**
 * Separate the code from whatever else the model said.
 *
 * A model that ignores the instruction and replies in prose still gets its
 * answer shown - as code, because that is what was asked for, and hiding it
 * behind "no code block found" would throw away a working answer over
 * formatting.
 */
export function extractCode(text: string, fallbackLanguage = ''): { code: string; language: string; notes: string } {
  const match = FENCE.exec(text);
  if (!match) {
    return { code: text.trim(), language: fallbackLanguage, notes: '' };
  }

  const [whole, fenceLanguage = '', body = ''] = match;
  const notes = (text.slice(0, match.index) + text.slice(match.index + whole.length))
    .replace(/```[\s\S]*?```/g, '')
    .trim();

  return {
    code: body.replace(/\s+$/, ''),
    language: fenceLanguage.trim() || fallbackLanguage,
    notes,
  };
}

export class CodeWriter {
  readonly #router: AIRouter;
  readonly #logger: Logger;

  constructor(options: CodeWriterOptions) {
    this.#router = options.router;
    this.#logger = options.logger;
  }

  /**
   * The models that could write code, best first.
   *
   * Whatever the router offers, which is the point. It has already applied
   * "run entirely on this machine" and "answer only on my chosen model", so
   * a second filter here could only disagree with the settings rather than
   * add to them.
   */
  #candidates() {
    return this.#router.plan(CODE_REQUIREMENT);
  }

  /**
   * Whether code can be written without leaving this machine.
   *
   * Reported separately from writing, so the screen can say "no local model"
   * before somebody types a request rather than after.
   */
  available(): { available: boolean; reason: string | null } {
    if (this.#candidates().length > 0) return { available: true, reason: null };

    return {
      available: false,
      reason:
        'No model is available for writing code. Check the model you chose in Settings, or turn off "Answer only on my chosen model" to let another one answer.',
    };
  }

  async write(request: CodeRequest): Promise<CodeResult> {
    return this.#code(request, 'write');
  }

  /**
   * Fix code that is already written.
   *
   * The complete corrected file comes back, never a fragment: a reply that
   * says "the rest unchanged" cannot be applied without someone merging it
   * by hand, which is where the mistake gets made.
   */
  async fix(request: CodeRequest): Promise<CodeResult> {
    if ((request.existing ?? '').trim() === '') {
      throw new VictorError('VALIDATION_FAILED', 'There is no code here to fix.');
    }
    return this.#code(request, 'fix');
  }

  /**
   * Read code and say what is wrong with it.
   *
   * Prose, deliberately. A review that returned a rewrite would be a fix
   * nobody asked for, and the two are different requests: one wants an
   * opinion, the other wants the file changed.
   */
  async review(request: CodeRequest): Promise<CodeReading> {
    if ((request.existing ?? '').trim() === '') {
      throw new VictorError('VALIDATION_FAILED', 'There is no code here to review.');
    }

    const { text, candidate } = await this.#ask(request, 'review');
    return {
      text: text.trim(),
      modelId: candidate.model.id,
      providerId: candidate.provider.id,
    };
  }

  async #code(request: CodeRequest, task: CodeTask): Promise<CodeResult> {
    const language = request.language?.trim() ?? '';
    /*
      An empty fenced block counts as a failure, not as an answer.

      It has to be judged inside the loop rather than after it. Judged
      afterwards, a model that replies with an empty block ends the attempt
      outright while a perfectly good second model sits unasked - which is
      the behaviour this had briefly, and it is worse than the one it
      replaced.
    */
    const { text, candidate } = await this.#ask(
      request,
      task,
      (reply) => extractCode(reply, language).code.trim() !== '',
    );

    return {
      ...extractCode(text, language),
      modelId: candidate.model.id,
      providerId: candidate.provider.id,
    };
  }

  async #ask(request: CodeRequest, task: CodeTask, accept?: (text: string) => boolean) {
    const instruction = request.instruction.trim();
    if (instruction === '' && task === 'write') {
      throw new VictorError('VALIDATION_FAILED', 'Tell me what to write.');
    }

    const candidates = this.#candidates();
    if (candidates.length === 0) {
      throw new VictorError(
        'PROVIDER_NOT_CONFIGURED',
        this.available().reason ?? 'No model is available.',
        { remedy: 'settings:providers' },
      );
    }

    const prompt = codePrompt(request, task);
    const failures: string[] = [];

    /*
      Falling through the candidates is safe because the router built the
      list. Every one of them already satisfies whatever the settings
      require, so a substitute cannot break a rule the first choice kept -
      which is exactly what this could not promise while it filtered on its
      own.
    */
    for (const candidate of candidates) {
      try {
        const result = await candidate.provider.generate({
          model: candidate.model.id,
          messages: [
            { role: 'system', content: prompt.system },
            { role: 'user', content: prompt.user },
          ],
        });
        if (result.text.trim() === '' || (accept !== undefined && !accept(result.text))) {
          failures.push(`${candidate.model.id} returned nothing usable`);
          continue;
        }
        return { text: result.text, candidate };
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        this.#logger.warn('A model could not do that.', { model: candidate.model.id, reason });
        failures.push(`${candidate.model.id}: ${reason}`);
      }
    }

    throw new VictorError('PROVIDER_UNREACHABLE', 'The model could not write that.', {
      technical: failures.join('; '),
      remedy: 'settings:providers',
    });
  }
}
