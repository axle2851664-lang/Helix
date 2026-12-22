import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MODEL_ID,
  formatContext,
  getModel,
  getModelOrDefault,
  MODEL_IDS,
  MODELS,
  resolveModel,
} from './catalog.js';

describe('model catalogue', () => {
  it('lists Mistral first, then the Claude models', () => {
    expect(MODEL_IDS).toEqual([
      'mistral-5-flash',
      'mistral-5-nano',
      'mistral-large-4-0',
      'claude-opus-5',
      'claude-sonnet-5',
      'claude-haiku-4-5',
    ]);
  });

  /**
   * The ids are exact API strings. A constructed or date-suffixed id 404s at
   * request time, so this pins the exact spelling.
   */
  it('uses exact API model ids with no date suffixes', () => {
    for (const model of MODELS) {
      expect(model.id, model.name).not.toMatch(/\d{8}$/);
      expect(model.id, model.name).toMatch(/^(claude|mistral)-/);
    }
  });

  // There is no Haiku 5. Guards against someone "fixing" this to match a
  // request for one.
  it('has no claude-haiku-5', () => {
    expect(MODEL_IDS).not.toContain('claude-haiku-5');
    const haiku = MODELS.find((model) => model.tier === 'haiku');
    expect(haiku?.id).toBe('claude-haiku-4-5');
    expect(haiku?.name).toBe('Haiku 4.5');
  });

  /**
   * Victor only ever talks to Mistral, so the default - and the fallback
   * for an unrecognised id, which is the first entry - has to be a model
   * he can reach. It used to be Opus 5 while the stored setting was a
   * Mistral id, so Victor answered "Opus 5" for a model he had never
   * called.
   */
  it('defaults to Flash, the model Victor actually runs on', () => {
    expect(DEFAULT_MODEL_ID).toBe('mistral-5-flash');
    expect(MODELS[0].id).toBe(DEFAULT_MODEL_ID);
  });

  it('records context windows and pricing', () => {
    const opus = getModel('claude-opus-5');
    expect(opus?.contextTokens).toBe(1_000_000);
    expect(opus?.inputPricePerMTok).toBe(5);
    expect(opus?.outputPricePerMTok).toBe(25);

    const haiku = getModel('claude-haiku-4-5');
    expect(haiku?.contextTokens).toBe(200_000);
  });

  it('returns undefined for an unknown id', () => {
    expect(getModel('claude-haiku-5')).toBeUndefined();
    expect(getModel('gpt-4')).toBeUndefined();
  });

  it('falls back to the default for an unknown id', () => {
    expect(getModelOrDefault('claude-haiku-5').id).toBe('mistral-5-flash');
    expect(getModelOrDefault('').id).toBe('mistral-5-flash');
  });
});

describe('resolveModel', () => {
  it('resolves an exact id', () => {
    expect(resolveModel('claude-sonnet-5')?.name).toBe('Sonnet 5');
  });

  it('resolves short names', () => {
    expect(resolveModel('opus')?.id).toBe('claude-opus-5');
    expect(resolveModel('sonnet')?.id).toBe('claude-sonnet-5');
    expect(resolveModel('haiku')?.id).toBe('claude-haiku-4-5');
  });

  it('resolves versioned names', () => {
    expect(resolveModel('opus 5')?.id).toBe('claude-opus-5');
    expect(resolveModel('sonnet 5')?.id).toBe('claude-sonnet-5');
    expect(resolveModel('haiku 4.5')?.id).toBe('claude-haiku-4-5');
  });

  // A user asking for "Haiku 5" means the current Haiku; it resolves to 4.5
  // rather than failing, and the reply names what was actually selected.
  it('maps a request for "haiku 5" onto Haiku 4.5', () => {
    expect(resolveModel('haiku 5')?.id).toBe('claude-haiku-4-5');
  });

  it('resolves a name inside a sentence', () => {
    expect(resolveModel('switch to sonnet please')?.id).toBe('claude-sonnet-5');
    expect(resolveModel('use opus 5 from now on')?.id).toBe('claude-opus-5');
    expect(resolveModel('change to haiku')?.id).toBe('claude-haiku-4-5');
  });

  it('is case insensitive', () => {
    expect(resolveModel('SWITCH TO OPUS')?.id).toBe('claude-opus-5');
  });

  it('returns null when no model is named', () => {
    expect(resolveModel('')).toBeNull();
    expect(resolveModel('switch to something else')).toBeNull();
    expect(resolveModel('open my Iron Man project')).toBeNull();
  });

  // Word-boundary matching: a model name embedded in another word is not a match.
  it('does not match a model name inside an unrelated word', () => {
    expect(resolveModel('opusculum')).toBeNull();
    expect(resolveModel('sonnets are poems')).toBeNull();
  });
});

describe('formatContext', () => {
  it('formats millions and thousands', () => {
    expect(formatContext(1_000_000)).toBe('1M');
    expect(formatContext(200_000)).toBe('200K');
  });
});

describe('the Mistral models', () => {
  /**
   * Flash and Nano have no `-latest` alias, so they must be pinned by
   * name. Appending a date or inventing an alias fails at request time
   * with a 404.
   */
  it('uses the ids Mistral publishes', () => {
    expect(getModel('mistral-5-flash')).toBeDefined();
    expect(getModel('mistral-5-nano')).toBeDefined();
    expect(getModel('mistral-large-4-0')).toBeDefined();
    expect(getModel('mistral-5-flash-latest')).toBeUndefined();
    expect(getModel('mistral-large-latest')).toBeUndefined();
  });

  it('switches on the words a person would say', () => {
    expect(resolveModel('use Flash')?.id).toBe('mistral-5-flash');
    expect(resolveModel('use Nano')?.id).toBe('mistral-5-nano');
    expect(resolveModel('switch to nano')?.id).toBe('mistral-5-nano');
    expect(resolveModel('go back to Large 4')?.id).toBe('mistral-large-4-0');
  });

  /** "Flash" must not be shadowed by a longer alias of another model. */
  it('does not confuse Flash and Nano with each other', () => {
    expect(resolveModel('mistral 5 flash')?.id).toBe('mistral-5-flash');
    expect(resolveModel('mistral 5 nano')?.id).toBe('mistral-5-nano');
  });

  /** A million tokens each, which is why they are worth the switch. */
  it('records the context Mistral states', () => {
    expect(getModel('mistral-5-flash')?.contextTokens).toBe(1_000_000);
    expect(getModel('mistral-5-nano')?.contextTokens).toBe(1_000_000);
  });

  /**
   * The release note gives one price without saying whether it covers
   * both previews, so neither carries a number. Zero reads as "not
   * confirmed" here, and nothing displays pricing yet.
   */
  it('claims no price it has not confirmed', () => {
    expect(getModel('mistral-5-flash')?.inputPricePerMTok).toBe(0);
    expect(getModel('mistral-5-nano')?.outputPricePerMTok).toBe(0);
  });
});


describe('ordinary words must not switch the model', () => {
  const ignore = [
    'use a large font', 'make the text larger', 'use the flash on the camera',
    'use nanotechnology', 'switch to a large project', 'change to flashcards',
    'use my nano editor', 'flash drive', 'can you use a large heading',
    'the file is too large', 'use flash memory for this',
  ];
  for (const text of ignore) {
    it(`leaves "${text}" alone`, () => {
      expect(resolveModel(text)?.id ?? 'none').toBe('none');
    });
  }
});

describe('but the command itself still works', () => {
  const commands: Array<[string, string]> = [
    ['use Flash', 'mistral-5-flash'],
    ['use Nano', 'mistral-5-nano'],
    ['switch to flash', 'mistral-5-flash'],
    ['switch to nano please', 'mistral-5-nano'],
    ['flash', 'mistral-5-flash'],
    ['go back to large 4', 'mistral-large-4-0'],
    ['use the nano model', 'mistral-5-nano'],
    ['change to flash now', 'mistral-5-flash'],
    ['mistral 5 nano', 'mistral-5-nano'],
    ['use mistral flash from now on', 'mistral-5-flash'],
  ];
  for (const [text, id] of commands) {
    it(`"${text}"`, () => {
      expect(resolveModel(text)?.id).toBe(id);
    });
  }
});
