import { describe, expect, it } from 'vitest';
import { decideAnnouncement } from './announce.js';

const decide = (code: Parameters<typeof decideAnnouncement>[0]['code'], lastSpoken: Parameters<typeof decideAnnouncement>[0]['lastSpoken'] = null) =>
  decideAnnouncement({ code, lastSpoken });

describe('when Victor says a code out loud', () => {
  it('says a security alert', () => {
    expect(decide('red')).toEqual({ speak: true, text: 'We have a code red.' });
  });

  /* The words never vary. Only whether he speaks at all. */
  it('says the same kind of sentence for every code it speaks', () => {
    for (const code of ['red', 'purple', 'orange', 'yellow'] as const) {
      expect(decide(code).text).toBe(`We have a code ${code}.`);
    }
  });

  it('never explains the code', () => {
    expect(decide('purple').text).not.toMatch(/failure|subsystem|because/i);
  });

  /*
    Announcing the ordinary state would mean Victor talking every
    time anything finished, which is how a person learns to stop
    listening.
  */
  it('stays silent about white', () => {
    expect(decide('white').speak).toBe(false);
    expect(decide('white', 'red').speak).toBe(false);
  });

  it('says nothing about a code it has already announced', () => {
    expect(decide('red', 'red').speak).toBe(false);
  });

  it('speaks again when a code returns after clearing', () => {
    expect(decide('red', 'white').speak).toBe(true);
  });

  it('speaks a louder code over one already announced', () => {
    expect(decide('red', 'yellow').speak).toBe(true);
    expect(decide('purple', 'yellow').speak).toBe(true);
    expect(decide('orange', 'yellow').speak).toBe(true);
  });

  /* Information must never interrupt something already being dealt with. */
  it('does not interrupt with information', () => {
    expect(decide('blue', 'red').speak).toBe(false);
    expect(decide('blue', 'yellow').speak).toBe(false);
  });

  it('does speak information when nothing else is going on', () => {
    expect(decide('blue').speak).toBe(true);
    expect(decide('blue', 'white').speak).toBe(true);
  });

  it('does not add a quieter warning on top of a live one', () => {
    expect(decide('yellow', 'orange').speak).toBe(false);
    expect(decide('green', 'yellow').speak).toBe(false);
  });

  it('speaks a warning when nothing was live before', () => {
    expect(decide('yellow').speak).toBe(true);
    expect(decide('yellow', 'white').speak).toBe(true);
  });
});
