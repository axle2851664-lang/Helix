import { describe, expect, it } from 'vitest';
import { compareBuilds, describeMismatch } from './mismatch.js';

const A = 'f743ea51111111111111111111111111111111aa';
const B = '0320a58222222222222222222222222222222bb';

describe('compareBuilds', () => {
  it('is a match when both sides came from the same commit', () => {
    expect(compareBuilds(A, A)).toEqual({ kind: 'match' });
  });

  it('ignores surrounding whitespace, which git output carries', () => {
    expect(compareBuilds(`${A}\n`, `  ${A}  `)).toEqual({ kind: 'match' });
  });

  /* The case this module was written for. */
  it('reports a mismatch when the interface is from another commit', () => {
    const match = compareBuilds(A, B);
    expect(match.kind).toBe('mismatch');
    if (match.kind !== 'mismatch') throw new Error('unreachable');
    expect(match.ui).toBe('f743ea5');
    expect(match.shell).toBe('0320a58');
    expect(match.advice).toContain('5173');
  });

  it('names the port and the remedy, because the remedy is not obvious', () => {
    const line = describeMismatch(compareBuilds(A, B));
    expect(line).toContain('not what was built');
    expect(line).toContain('5173');
  });

  it('says nothing for a match', () => {
    expect(describeMismatch(compareBuilds(A, A))).toBeNull();
  });
});

describe('an unstamped build is never an accusation', () => {
  it('is unknown when the interface has no stamp', () => {
    expect(compareBuilds(null, A).kind).toBe('unknown');
  });

  it('is unknown when the shell has no stamp', () => {
    expect(compareBuilds(A, null).kind).toBe('unknown');
  });

  it('is unknown when neither has one', () => {
    expect(compareBuilds(null, null).kind).toBe('unknown');
  });

  /* `build.rs` writes the literal word when git cannot answer. */
  it('treats the word unknown as no stamp at all', () => {
    expect(compareBuilds(A, 'unknown').kind).toBe('unknown');
    expect(compareBuilds('unknown', A).kind).toBe('unknown');
  });

  it('treats an empty stamp as no stamp at all', () => {
    expect(compareBuilds(A, '   ').kind).toBe('unknown');
  });

  it('never describes a line for anything but a real mismatch', () => {
    expect(describeMismatch(compareBuilds(A, null))).toBeNull();
    expect(describeMismatch(compareBuilds(null, null))).toBeNull();
  });
});

describe('the two commits are always shown as different', () => {
  /*
    Found by looking at the banner rather than at a test: a fake shell
    commit happened to share seven characters with the real one, and the
    banner read "interface 0320a58 against shell 0320a58. They are
    different commits" - which reads as a bug in the banner.
  */
  it('grows the prefix when seven characters are not enough', () => {
    const match = compareBuilds('0320a58aaaa111', '0320a58bbbb222');
    if (match.kind !== 'mismatch') throw new Error('expected a mismatch');
    expect(match.ui).not.toBe(match.shell);
    expect(match.ui).toBe('0320a58a');
    expect(match.shell).toBe('0320a58b');
  });

  it('never prints the same text for both sides, however long the shared prefix', () => {
    const shared = 'abcdef1234567890abcdef1234567890abcdef12';
    const match = compareBuilds(`${shared}aa`, `${shared}bb`);
    if (match.kind !== 'mismatch') throw new Error('expected a mismatch');
    expect(match.ui).not.toBe(match.shell);
  });

  it('still shortens to seven when that already tells them apart', () => {
    const match = compareBuilds(A, B);
    if (match.kind !== 'mismatch') throw new Error('expected a mismatch');
    expect(match.ui).toHaveLength(7);
  });
});
