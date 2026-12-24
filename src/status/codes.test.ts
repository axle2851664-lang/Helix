import { describe, expect, it } from 'vitest';
import {
  CODE_COLOUR,
  CODE_MEANING,
  PRIORITY,
  announcement,
  moreUrgent,
  rank,
  worthAnnouncing,
  type StatusCode,
} from './codes.js';

const ALL: StatusCode[] = ['red', 'purple', 'orange', 'black', 'yellow', 'green', 'blue', 'white'];

describe('the eight codes', () => {
  it('are all eight, in the order given', () => {
    expect(PRIORITY).toEqual(['red', 'purple', 'orange', 'black', 'yellow', 'green', 'blue', 'white']);
  });

  it('each have a meaning and a colour', () => {
    for (const code of ALL) {
      expect(CODE_MEANING[code]).toBeTruthy();
      expect(CODE_COLOUR[code]).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });

  it('give every code a different colour', () => {
    expect(new Set(Object.values(CODE_COLOUR)).size).toBe(ALL.length);
  });

  /* Black must read as a colour, not as a hole in a black screen. */
  it('does not make black actually black', () => {
    expect(CODE_COLOUR.black).not.toBe('#000000');
  });
});

describe('priority', () => {
  it('puts security above everything', () => {
    for (const code of ALL.filter((c) => c !== 'red')) {
      expect(moreUrgent('red', code)).toBe('red');
    }
  });

  it('puts white below everything', () => {
    for (const code of ALL.filter((c) => c !== 'white')) {
      expect(moreUrgent('white', code)).toBe(code);
    }
  });

  /*
    Not severity order. Orange is the one state that never clears on
    its own - Victor is stopped, waiting for a person - so burying it
    under a warning means waiting forever.
  */
  it('puts action-required above warnings and restrictions', () => {
    expect(moreUrgent('orange', 'yellow')).toBe('orange');
    expect(moreUrgent('orange', 'black')).toBe('orange');
    expect(moreUrgent('orange', 'green')).toBe('orange');
  });

  it('puts system failure above action required', () => {
    expect(moreUrgent('purple', 'orange')).toBe('purple');
  });

  it('is the same whichever way round it is asked', () => {
    for (const a of ALL) {
      for (const b of ALL) {
        expect(moreUrgent(a, b)).toBe(moreUrgent(b, a));
      }
    }
  });

  it('ranks each code distinctly', () => {
    expect(new Set(ALL.map(rank)).size).toBe(ALL.length);
  });
});

describe('what Victor says', () => {
  /*
    Vice: it "should not explain the code or what it does it should
    just say 'we have a code (what the code is)'".
  */
  it('says only that there is a code, and which', () => {
    expect(announcement('red')).toBe('We have a code red.');
  });

  it('never explains the code in the announcement', () => {
    for (const code of ALL) {
      expect(announcement(code)).not.toContain(CODE_MEANING[code]);
    }
  });

  it('is one short sentence for every code', () => {
    for (const code of ALL) {
      expect(announcement(code).split('.').filter(Boolean)).toHaveLength(1);
    }
  });

  /* Announcing the ordinary state trains a person to ignore Victor. */
  it('stays quiet about white', () => {
    expect(worthAnnouncing('white')).toBe(false);
  });

  it('speaks for every other code', () => {
    for (const code of ALL.filter((c) => c !== 'white')) {
      expect(worthAnnouncing(code)).toBe(true);
    }
  });
});
