import { describe, expect, it, vi } from 'vitest';
import { FoundFiles, markedNodeIds } from './FoundFiles.js';

describe('FoundFiles', () => {
  it('starts with nothing found', () => {
    expect(new FoundFiles().current).toBeNull();
  });

  it('remembers the last search', () => {
    const found = new FoundFiles();
    found.record('invoices', ['C:/a.md'], 10);
    expect(found.current).toEqual({ query: 'invoices', paths: ['C:/a.md'], at: 10 });
  });

  /*
    The galaxy is usually opened after the search, not during it, so the
    result has to outlive the moment rather than being an event the Graph
    was not mounted to hear.
  */
  it('is still there for a listener that subscribes afterwards', () => {
    const found = new FoundFiles();
    found.record('invoices', ['C:/a.md']);
    expect(found.current?.paths).toEqual(['C:/a.md']);
  });

  it('tells subscribers', () => {
    const found = new FoundFiles();
    const heard: Array<string | null> = [];
    found.subscribe((set) => heard.push(set?.query ?? null));
    found.record('one', []);
    found.record('two', []);
    expect(heard).toEqual(['one', 'two']);
  });

  it('stops telling them once they unsubscribe', () => {
    const found = new FoundFiles();
    const listener = vi.fn();
    const stop = found.subscribe(listener);
    stop();
    found.record('x', []);
    expect(listener).not.toHaveBeenCalled();
  });

  /* "He found nothing" is an answer; stale marks would answer differently. */
  it('records an empty result rather than keeping the old one', () => {
    const found = new FoundFiles();
    found.record('one', ['C:/a.md']);
    found.record('two', []);
    expect(found.current?.paths).toEqual([]);
  });

  it('replaces rather than accumulates', () => {
    const found = new FoundFiles();
    found.record('one', ['C:/a.md']);
    found.record('two', ['C:/b.md']);
    expect(found.current?.paths).toEqual(['C:/b.md']);
  });

  it('clears', () => {
    const found = new FoundFiles();
    found.record('one', ['C:/a.md']);
    found.clear();
    expect(found.current).toBeNull();
  });

  it('does not announce a clear when nothing was found', () => {
    const found = new FoundFiles();
    const listener = vi.fn();
    found.subscribe(listener);
    found.clear();
    expect(listener).not.toHaveBeenCalled();
  });

  it('keeps going when one listener throws', () => {
    const found = new FoundFiles();
    const good = vi.fn();
    found.subscribe(() => {
      throw new Error('bad listener');
    });
    found.subscribe(good);
    found.record('x', []);
    expect(good).toHaveBeenCalled();
  });

  it('copies the paths, so a later change by the caller cannot alter it', () => {
    const found = new FoundFiles();
    const paths = ['C:/a.md'];
    found.record('q', paths);
    paths.push('C:/b.md');
    expect(found.current?.paths).toEqual(['C:/a.md']);
  });
});

describe('markedNodeIds', () => {
  const nodes = [
    { id: 'n1', path: 'C:/Users/x/Notes/one.md' },
    { id: 'n2', path: 'C:/Users/x/Notes/two.md' },
    { id: 'n3' },
  ];

  it('finds the nodes for the paths', () => {
    expect(markedNodeIds(nodes, ['C:/Users/x/Notes/two.md'])).toEqual(['n2']);
  });

  /* The search and the indexer each report their own layer's spelling. */
  it('matches across separator and case differences', () => {
    expect(markedNodeIds(nodes, ['c:\\users\\x\\notes\\one.md'])).toEqual(['n1']);
  });

  it('ignores nodes that have no file, such as a missing link', () => {
    expect(markedNodeIds(nodes, ['C:/Users/x/Notes/one.md'])).not.toContain('n3');
  });

  it('is empty when nothing was found', () => {
    expect(markedNodeIds(nodes, [])).toEqual([]);
  });

  it('ignores a path with no node', () => {
    expect(markedNodeIds(nodes, ['C:/elsewhere/gone.md'])).toEqual([]);
  });

  it('marks several at once', () => {
    const ids = markedNodeIds(nodes, ['C:/Users/x/Notes/one.md', 'C:/Users/x/Notes/two.md']);
    expect(ids).toEqual(['n1', 'n2']);
  });
});

describe('matching by file name, which is all the knowledge search gives', () => {
  const nodes = [
    { id: 'n1', path: 'C:/Users/x/Notes/one.md' },
    { id: 'n2', path: 'C:/Users/x/Archive/one.md' },
    { id: 'n3', path: 'C:/Users/x/Notes/other.md' },
  ];

  it('marks by bare file name', () => {
    expect(markedNodeIds(nodes, ['other.md'])).toEqual(['n3']);
  });

  /*
    The imprecision is upward on purpose. Two files with one name both
    light up, which you can see and tell apart; marking none, or
    silently picking one, looks like the search having missed.
  */
  it('marks every file with that name, rather than guessing one', () => {
    expect(markedNodeIds(nodes, ['one.md'])).toEqual(['n1', 'n2']);
  });

  it('still matches a full path exactly as well', () => {
    expect(markedNodeIds(nodes, ['C:/Users/x/Archive/one.md'])).toContain('n2');
  });

  it('ignores an empty entry rather than matching everything', () => {
    expect(markedNodeIds(nodes, ['   '])).toEqual([]);
  });

  it('matches a name case-insensitively', () => {
    expect(markedNodeIds(nodes, ['OTHER.MD'])).toEqual(['n3']);
  });
});
