import { describe, expect, it } from 'vitest';
import { newestMistralLarge, pinDecision, shouldRepin } from './pinLarge.js';

describe('newestMistralLarge', () => {
  /**
   * The case this exists for. `mistral-large-2512` is Large 3 and deprecated;
   * Large 4 is version 26.10, and 2610 sorts above 2512 as a number.
   */
  it('picks the newest dated Large, not the first or the best known', () => {
    const pinned = newestMistralLarge([
      'mistral-small-2506',
      'mistral-large-2411',
      'mistral-large-2512',
      'mistral-large-2610',
      'mistral-medium-latest',
    ]);
    expect(pinned).toEqual({ id: 'mistral-large-2610', how: 'dated', version: 2610 });
  });

  it('is not fooled by the order the account lists them in', () => {
    expect(newestMistralLarge(['mistral-large-2610', 'mistral-large-2512'])?.id)
      .toBe('mistral-large-2610');
    expect(newestMistralLarge(['mistral-large-2512', 'mistral-large-2610'])?.id)
      .toBe('mistral-large-2610');
  });

  /**
   * A dated id names exactly one model; the alias names whichever Mistral
   * points it at today. A reply that changed because the alias moved is
   * indistinguishable from one that changed for any other reason.
   */
  it('prefers a dated id over the moving alias', () => {
    const pinned = newestMistralLarge(['mistral-large-latest', 'mistral-large-2610']);
    expect(pinned?.how).toBe('dated');
    expect(pinned?.id).toBe('mistral-large-2610');
  });

  it('falls back to the alias only when no dated id is served', () => {
    expect(newestMistralLarge(['mistral-large-latest', 'mistral-small-2506'])).toEqual({
      id: 'mistral-large-latest',
      how: 'alias',
    });
  });

  /**
   * A silent downgrade to a cheaper model is the substitution the router
   * exists to report rather than make.
   */
  it('answers null rather than reaching past the family', () => {
    expect(newestMistralLarge(['mistral-medium-latest', 'mistral-small-2506'])).toBeNull();
    expect(newestMistralLarge([])).toBeNull();
    // Nearly-right names are not Larges.
    expect(newestMistralLarge(['mistral-large', 'mistral-large-26', 'mistral-largest-2610']))
      .toBeNull();
  });
});

describe('shouldRepin', () => {
  it('re-pins a seeded alias the account does not serve', () => {
    expect(shouldRepin('mistral-large-latest', ['mistral-large-2610'])).toBe(true);
  });

  it('re-pins a dated Large that has since been retired', () => {
    expect(shouldRepin('mistral-large-2411', ['mistral-large-2610'])).toBe(true);
  });

  /** "Do not change my model" has to mean something. */
  it('leaves a selection the account still serves exactly where it is', () => {
    expect(shouldRepin('mistral-large-2512', ['mistral-large-2512', 'mistral-large-2610']))
      .toBe(false);
    expect(shouldRepin('mistral-large-latest', ['mistral-large-latest'])).toBe(false);
  });

  /** And never touches a choice from another family. */
  it('leaves anything that is not a Mistral Large alone', () => {
    expect(shouldRepin('claude-opus-5', ['mistral-large-2610'])).toBe(false);
    expect(shouldRepin('mistral-small-latest', ['mistral-large-2610'])).toBe(false);
    expect(shouldRepin('codestral-latest', ['mistral-large-2610'])).toBe(false);
  });
});

describe('pinDecision', () => {
  const served = ['mistral-5-flash', 'mistral-5-nano', 'mistral-large-2610', 'mistral-small-2506'];

  it('pins the chosen model when the account serves it', () => {
    expect(pinDecision('mistral-5-flash', served)).toEqual({ kind: 'chosen' });
    expect(pinDecision('mistral-5-nano', served)).toEqual({ kind: 'chosen' });
  });

  it('still rescues a stale Mistral Large selection', () => {
    expect(pinDecision('mistral-large-latest', served)).toEqual({
      kind: 'repin',
      id: 'mistral-large-2610',
    });
  });

  it('says so when the account serves no Large at all', () => {
    expect(pinDecision('mistral-large-latest', ['mistral-5-nano'])).toEqual({ kind: 'no-large' });
  });

  /**
   * The branch this function was extracted for. Flash and Nano are public
   * previews and preview access is not automatic, so an account that does
   * not serve the chosen model is an ordinary case, not an exotic one.
   *
   * Re-pinning rescues only a Mistral *Large* selection - which was the
   * whole story while the default was `mistral-large-latest`. With Flash
   * as the default this falls through, and without a verdict here nothing
   * would be pinned and Victor would answer on another Mistral model
   * without a word. That is the Ollama failure in a new costume.
   */
  /*
    This asserted `unavailable` when it was written, because that was all
    the decision could say. Reporting was never the goal though - the goal
    was that Victor not go quiet - and the account here does serve a Large.
    So the verdict now names it, and the kernel pins it.
  */
  it('falls back to a model the account does serve', () => {
    expect(pinDecision('mistral-5-flash', ['mistral-large-2610', 'mistral-small-2506'])).toEqual({
      kind: 'fallback',
      id: 'mistral-large-2610',
    });
  });

  it('does not quietly treat an unavailable Flash as a Large to re-pin', () => {
    const verdict = pinDecision('mistral-5-flash', ['mistral-large-2610']);
    expect(verdict.kind).not.toBe('repin');
    expect(verdict.kind).not.toBe('chosen');
  });
});

describe('falling back when the chosen model is not served', () => {
  /*
    The bug this was written for: the decision said "unavailable", the
    kernel logged that Victor would answer on another Mistral model, and
    nothing was ever pinned. Every request then went to a model the
    account does not serve.
  */
  it('names a model to use instead of the one that is missing', () => {
    const decision = pinDecision('mistral-5-flash', ['mistral-5-nano', 'mistral-small-latest']);
    expect(decision).toEqual({ kind: 'fallback', id: 'mistral-5-nano' });
  });

  it('prefers the models Victor knows, in its own order', () => {
    const served = ['mistral-small-latest', 'mistral-large-4-0', 'mistral-5-nano'];
    const decision = pinDecision('mistral-5-flash', served);
    expect(decision).toEqual({ kind: 'fallback', id: 'mistral-5-nano' });
  });

  it('never falls back to something that is not a brain', () => {
    const decision = pinDecision('mistral-5-flash', ['mistral-embed', 'mistral-moderation-latest']);
    expect(decision).toEqual({ kind: 'unavailable' });
  });

  it('uses an unfamiliar Mistral chat model rather than nothing', () => {
    const decision = pinDecision('mistral-5-flash', ['mistral-embed', 'ministral-8b-latest']);
    expect(decision).toEqual({ kind: 'fallback', id: 'ministral-8b-latest' });
  });

  it('picks the same one every time, whatever order the API lists them', () => {
    const one = pinDecision('mistral-5-flash', ['ministral-8b-latest', 'ministral-3b-latest']);
    const two = pinDecision('mistral-5-flash', ['ministral-3b-latest', 'ministral-8b-latest']);
    expect(one).toEqual(two);
  });

  it('still reports unavailable when the account serves nothing at all', () => {
    expect(pinDecision('mistral-5-flash', [])).toEqual({ kind: 'unavailable' });
  });

  it('leaves a served choice alone', () => {
    expect(pinDecision('mistral-5-nano', ['mistral-5-nano'])).toEqual({ kind: 'chosen' });
  });
});
