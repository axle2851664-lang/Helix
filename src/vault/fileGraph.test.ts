import { describe, expect, it } from 'vitest';
import { buildFileGraph } from './fileGraph.js';
import type { CatalogueFile } from '../platform/PlatformAdapter.js';

const file = (path: string, modifiedMs = 0): CatalogueFile => ({
  path,
  fileName: path.split(/[\\/]/).pop() ?? path,
  extension: 'pdf',
  sizeBytes: 100,
  modifiedMs,
});

const FILES = [
  file('C:/Users/x/Documents/passport.pdf', 5),
  file('C:/Users/x/Documents/Tax/2024.pdf', 4),
  file('C:/Users/x/Pictures/holiday.jpg', 3),
];

describe('buildFileGraph', () => {
  it('is empty for no files', () => {
    expect(buildFileGraph([])).toMatchObject({ nodes: [], edges: [], total: 0, shown: 0 });
  });

  it('draws a node for every file', () => {
    const graph = buildFileGraph(FILES);
    const titles = graph.nodes.map((node) => node.title);
    expect(titles).toContain('passport.pdf');
    expect(titles).toContain('holiday.jpg');
  });

  /*
    The structural point. Files have no links of their own, so without
    the folder tree this would be unconnected dots rather than a graph.
  */
  it('joins each file to its folder', () => {
    const graph = buildFileGraph(FILES);
    expect(graph.edges).toContainEqual({
      source: 'C:/Users/x/Documents/passport.pdf',
      target: 'C:/Users/x/Documents',
      weight: 1,
    });
  });

  it('joins each folder to its parent', () => {
    const graph = buildFileGraph(FILES);
    expect(graph.edges).toContainEqual({
      source: 'C:/Users/x/Documents/Tax',
      target: 'C:/Users/x/Documents',
      weight: 1,
    });
  });

  it('draws a folder node even when it holds no file directly', () => {
    const graph = buildFileGraph([file('C:/a/b/c/deep.pdf')]);
    expect(graph.nodes.map((node) => node.title)).toEqual(
      expect.arrayContaining(['a', 'b', 'c', 'deep.pdf']),
    );
  });

  it('gives a busy folder a higher degree, so it reads as a hub', () => {
    const many = Array.from({ length: 5 }, (_, i) => file(`C:/Users/x/Documents/f${i}.pdf`));
    const graph = buildFileGraph(many);
    const documents = graph.nodes.find((node) => node.title === 'Documents');
    // Five files plus the link up to C:/Users/x. Degree counts every
    // connection, the parent included - which is right: a folder deep
    // in a tree really is joined to one more thing than a root is.
    expect(documents?.degree).toBe(6);
  });

  it('makes a busy folder bigger than a quiet one', () => {
    const graph = buildFileGraph([
      ...Array.from({ length: 8 }, (_, i) => file(`C:/x/Busy/f${i}.pdf`)),
      file('C:/x/Quiet/one.pdf'),
    ]);
    const busy = graph.nodes.find((node) => node.title === 'Busy')?.degree ?? 0;
    const quiet = graph.nodes.find((node) => node.title === 'Quiet')?.degree ?? 0;
    expect(busy).toBeGreaterThan(quiet);
  });

  it('keeps the path on a file node, so it can be opened', () => {
    const graph = buildFileGraph(FILES);
    const passport = graph.nodes.find((node) => node.title === 'passport.pdf');
    expect(passport?.path).toBe('C:/Users/x/Documents/passport.pdf');
  });

  it('handles backslash paths as Windows reports them', () => {
    const graph = buildFileGraph([file('C:\\Users\\x\\Documents\\scan.pdf')]);
    expect(graph.edges).toContainEqual({
      source: 'C:\\Users\\x\\Documents\\scan.pdf',
      target: 'C:\\Users\\x\\Documents',
      weight: 1,
    });
  });

  it('does not duplicate a folder shared by several files', () => {
    const graph = buildFileGraph(FILES);
    const documents = graph.nodes.filter((node) => node.id === 'C:/Users/x/Documents');
    expect(documents).toHaveLength(1);
  });

  /* Every edge must point at a node, or the layout has nothing to anchor. */
  it('never leaves an edge pointing at a node that is not there', () => {
    const graph = buildFileGraph(FILES);
    const ids = new Set(graph.nodes.map((node) => node.id));
    for (const edge of graph.edges) {
      expect(ids.has(edge.source)).toBe(true);
      expect(ids.has(edge.target)).toBe(true);
    }
  });

  describe('the cap', () => {
    const many = Array.from({ length: 50 }, (_, i) => file(`C:/docs/f${i}.pdf`, i));

    it('draws no more files than it is allowed', () => {
      const graph = buildFileGraph(many, 10);
      expect(graph.shown).toBe(10);
      expect(graph.total).toBe(50);
    });

    /*
      Most recent first. Taking them alphabetically would show the
      beginning of a folder and nothing the person has touched.
    */
    it('keeps the most recently changed files', () => {
      const graph = buildFileGraph(many, 3);
      const titles = graph.nodes.filter((n) => n.type === 'document').map((n) => n.title);
      expect(titles).toEqual(expect.arrayContaining(['f49.pdf', 'f48.pdf', 'f47.pdf']));
      expect(titles).not.toContain('f0.pdf');
    });

    it('reports the full total even when it drew fewer', () => {
      expect(buildFileGraph(many, 5).total).toBe(50);
    });

    it('draws nothing at all for a limit of zero', () => {
      const graph = buildFileGraph(many, 0);
      expect(graph.nodes).toEqual([]);
      expect(graph.total).toBe(50);
    });
  });
});
