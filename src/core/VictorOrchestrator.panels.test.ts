import { describe, expect, it } from 'vitest';
import { understand } from '../understanding/understand.js';
import { ConversationState } from '../understanding/state.js';

/**
 * The two floating panels, and the one that must never reach a model.
 *
 * Asking a language model for a forecast gets a forecast: confident, plausible
 * and invented. A number in a box with a degree sign after it cannot be told
 * from a measurement, so the request has to be caught before it gets there.
 */

function read(text: string, focusKind?: string) {
  const state = new ConversationState();
  if (focusKind !== undefined) {
    state.focusOn({ kind: focusKind, id: 'x', label: `the ${focusKind}` });
  }
  const step = understand(text, state).steps[0];
  return step?.outcome === 'act' && step.match
    ? { capability: step.match.capability.id, verb: step.match.verb }
    : null;
}

describe('asking for the weather', () => {
  it('leaves the weather somewhere else to the Earth, and Victor 3D to its own screen', () => { expect(read('what is the weather in Madrid')?.capability).not.toBe('weather'); expect(read('weather for Leeds')?.capability).not.toBe('weather'); expect(read('what is the weather for today')).toEqual({ capability: 'weather', verb: 'open' }); expect(read('open victor 3d')?.capability).not.toBe('window'); expect(read('open victor')).toEqual({ capability: 'window', verb: 'open' }); });
  it.each([
    'what is the weather',
    "what's the weather",
    'show me the weather',
    'is it going to rain',
    'how cold is it',
  ])('%s is caught rather than left to a model', (phrase) => {
    expect(read(phrase)).toEqual({ capability: 'weather', verb: 'open' });
  });

  it('closes on request', () => {
    expect(read('close the weather')).toEqual({ capability: 'weather', verb: 'close' });
  });
});

describe('asking what the machine is doing', () => {
  it.each([
    'show me system performance',
    'open the system monitor',
    'how much memory is free',
    'how is the machine',
  ])('%s opens the performance panel', (phrase) => {
    expect(read(phrase)).toEqual({ capability: 'performance', verb: 'open' });
  });

  it('closes on request', () => {
    expect(read('close the performance panel')).toEqual({
      capability: 'performance',
      verb: 'close',
    });
  });
});

describe('what the panels must not claim', () => {
  /**
   * The capabilities each own words the other screens also use, and a request
   * for a workspace must still reach the workspace.
   */
  it('does not swallow the screens that already existed', () => {
    expect(read('show me the time')).toEqual({ capability: 'clock', verb: 'open' });
    expect(read('open my notes')).toEqual({ capability: 'notepad', verb: 'open' });
    expect(read('open the sidebar')).toEqual({ capability: 'sidebar', verb: 'open' });
  });

  /** And ordinary conversation is still ordinary conversation. */
  it.each([
    'what should I cook tonight',
    'explain how a diesel engine works',
    'remember that the project is called AXUM',
  ])('leaves "%s" alone', (phrase) => {
    const result = read(phrase);
    expect(result?.capability).not.toBe('weather');
    expect(result?.capability).not.toBe('performance');
  });
});
