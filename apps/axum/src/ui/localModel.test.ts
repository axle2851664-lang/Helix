import { DEFAULT_ORIGIN } from '@hx/ollama';
import { describe, expect, it } from 'vitest';

import { describeChatFailure, describeRuntime } from './localModel.js';

/**
 * AXUM's own words for the local runtime.
 *
 * Each sentence has to name the fix where there is one. "Local AI
 * unavailable" is the failure these are written against: true, useless, and
 * identical for three problems with three different remedies.
 */

describe('what to pull when nothing is installed', () => {
  /**
   * This used to name one model in the sentence, which gave a 4 GB netbook
   * and a 64 GB desktop the same advice.
   */
  it('names the suggestion it was given', () => {
    const said = describeRuntime('reachable', 0, DEFAULT_ORIGIN, {
      label: 'Qwen3.5 4B',
      command: 'ollama pull qwen3.5:4b',
    });
    expect(said).toContain('ollama pull qwen3.5:4b');
    expect(said).toContain('suits this machine');
  });

  /** When there is nothing honest to suggest, it says less rather than guessing. */
  it('suggests nothing when there is nothing that fits', () => {
    const said = describeRuntime('reachable', 0, DEFAULT_ORIGIN, null);
    expect(said).toBe('Ollama is running here but has no models pulled.');
    expect(said).not.toContain('pull ');
  });

  it('suggests nothing when it was told nothing', () => {
    expect(describeRuntime('reachable', 0, DEFAULT_ORIGIN)).not.toContain('pull ');
  });

  it('says nothing about pulling once a model is installed', () => {
    expect(describeRuntime('reachable', 2, DEFAULT_ORIGIN, null)).toBe(
      'Ollama is running here with 2 models.',
    );
    expect(describeRuntime('reachable', 1, DEFAULT_ORIGIN, null)).toContain('1 model.');
  });
});

describe('telling three different problems apart', () => {
  /**
   * The sentence the whole two-fetch probe exists for. Reporting "not
   * running" here sends someone to start a service that is already running.
   */
  it('does not tell someone to start a service that is already running', () => {
    const said = describeRuntime('blocked', 0, DEFAULT_ORIGIN, null);
    expect(said).toContain('running');
    expect(said).toContain('OLLAMA_ORIGINS');
    expect(said).not.toContain('not running');
  });

  it('names the address when nothing is listening', () => {
    const said = describeRuntime('absent', 0, DEFAULT_ORIGIN, null);
    expect(said).toContain(DEFAULT_ORIGIN);
    expect(said).toContain('not running');
  });

  it('admits when it cannot tell what is answering', () => {
    expect(describeRuntime('unknown', 0, DEFAULT_ORIGIN, null)).toContain('may not be Ollama');
  });
});

describe('a turn that produced no reply', () => {
  it('names the model that is missing, and the way out', () => {
    const said = describeChatFailure('model-missing', 'qwen3.5:4b');
    expect(said).toContain('qwen3.5:4b');
    expect(said).toContain('pick another');
  });

  it('has a sentence for each failure, and none of them is a shrug', () => {
    for (const failure of ['unreachable', 'model-missing', 'refused', 'empty-reply'] as const) {
      const said = describeChatFailure(failure, 'qwen3.5:4b');
      expect(said.length).toBeGreaterThan(20);
      expect(said.toLowerCase()).not.toContain('unavailable');
      expect(said.toLowerCase()).not.toContain('unknown error');
    }
  });

  it('is brief when the person stopped it themselves', () => {
    expect(describeChatFailure('cancelled', 'qwen3.5:4b')).toBe('Stopped.');
  });
});
