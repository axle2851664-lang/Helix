import { describe, expect, it } from 'vitest';
import { newestMistralLarge, shouldRepin } from './pinLarge.js';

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
