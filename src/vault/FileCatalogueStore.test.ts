import { describe, expect, it, vi } from 'vitest';
import { FileCatalogueStore } from './FileCatalogueStore.js';
import type { CatalogueFile, PlatformAdapter } from '../platform/PlatformAdapter.js';

const file = (path: string): CatalogueFile => ({
  path,
  fileName: path.split('/').pop() ?? path,
  extension: 'pdf',
  sizeBytes: 10,
  modifiedMs: 0,
});

function store(read: () => Promise<{ files: CatalogueFile[]; truncated: boolean }>) {
  let roots: readonly string[] = ['C:/a'];
  const platform = { readFileCatalogue: vi.fn(read) } as unknown as PlatformAdapter;
  const catalogue = new FileCatalogueStore({
    platform,
    roots: () => roots,
    ignoredDirectories: ['node_modules'],
    now: () => 500,
  });
  return { catalogue, platform, setRoots: (next: string[]) => (roots = next) };
}

const ok = (files: CatalogueFile[], truncated = false) => async () => ({ files, truncated });

describe('FileCatalogueStore', () => {
  it('starts with nothing and no scan recorded', () => {
    const { catalogue } = store(ok([]));
    expect(catalogue.state).toMatchObject({ files: [], scannedAt: null, scanning: false });
  });

  it('holds what the scan found', async () => {
    const { catalogue } = store(ok([file('C:/a/one.pdf')]));
    await catalogue.refresh();
    expect(catalogue.state.files).toHaveLength(1);
    expect(catalogue.state.scannedAt).toBe(500);
  });

  it('passes the roots through at scan time, not at construction', async () => {
    const { catalogue, platform, setRoots } = store(ok([]));
    setRoots(['C:/b', 'C:/c']);
    await catalogue.refresh();
    expect(platform.readFileCatalogue).toHaveBeenCalledWith({
      roots: ['C:/b', 'C:/c'],
      ignoredDirectories: ['node_modules'],
    });
  });

  it('reports a truncated scan as truncated', async () => {
    const { catalogue } = store(ok([file('C:/a/one.pdf')], true));
    await catalogue.refresh();
    expect(catalogue.state.truncated).toBe(true);
  });

  /* Two callers must not start two walks of the same disk. */
  it('shares one scan between callers that arrive together', async () => {
    const { catalogue, platform } = store(ok([]));
    await Promise.all([catalogue.refresh(), catalogue.refresh()]);
    expect(platform.readFileCatalogue).toHaveBeenCalledTimes(1);
  });

  it('scans once for ensure, however often it is called', async () => {
    const { catalogue, platform } = store(ok([]));
    await catalogue.ensure();
    await catalogue.ensure();
    expect(platform.readFileCatalogue).toHaveBeenCalledTimes(1);
  });

  /*
    The gap this closes: `ensure` used to mean "scanned once, ever", so
    a folder added in Settings was invisible until a manual rescan -
    and "not found" looks exactly like the file not existing, which is
    a wrong answer somebody acts on.
  */
  it('scans again when a folder has been added', async () => {
    const { catalogue, platform, setRoots } = store(ok([]));
    await catalogue.ensure();
    setRoots(['C:/a', 'C:/newly-added']);
    await catalogue.ensure();
    expect(platform.readFileCatalogue).toHaveBeenCalledTimes(2);
  });

  it('scans again when a folder has been removed', async () => {
    const { catalogue, platform, setRoots } = store(ok([]));
    await catalogue.ensure();
    setRoots([]);
    await catalogue.ensure();
    expect(platform.readFileCatalogue).toHaveBeenCalledTimes(2);
  });

  it('does not scan again when the folders are unchanged', async () => {
    const { catalogue, platform, setRoots } = store(ok([]));
    await catalogue.ensure();
    setRoots(['C:/a']);
    await catalogue.ensure();
    expect(platform.readFileCatalogue).toHaveBeenCalledTimes(1);
  });

  /* Joined with NUL, so ["a,b"] and ["a","b"] are not confused. */
  it('tells a one-folder list from a two-folder list that reads the same', async () => {
    const { catalogue, platform, setRoots } = store(ok([]));
    setRoots(['C:/a,C:/b']);
    await catalogue.ensure();
    setRoots(['C:/a', 'C:/b']);
    await catalogue.ensure();
    expect(platform.readFileCatalogue).toHaveBeenCalledTimes(2);
  });

  it('reports which folders the catalogue covers', async () => {
    const { catalogue, setRoots } = store(ok([]));
    setRoots(['C:/a', 'C:/b']);
    await catalogue.refresh();
    expect(catalogue.coveredRoots).toEqual(['C:/a', 'C:/b']);
  });

  it('covers nothing before the first scan', () => {
    const { catalogue } = store(ok([]));
    expect(catalogue.coveredRoots).toEqual([]);
  });

  /* A failed scan must not claim to cover the folders it never read. */
  it('does not claim coverage after a scan that failed', async () => {
    const { catalogue } = store(async () => {
      throw new Error('disk gone');
    });
    await catalogue.refresh();
    expect(catalogue.coveredRoots).toEqual([]);
  });

  it('scans again when told to refresh', async () => {
    const { catalogue, platform } = store(ok([]));
    await catalogue.ensure();
    await catalogue.refresh();
    expect(platform.readFileCatalogue).toHaveBeenCalledTimes(2);
  });

  /*
    A scan that could not run must not read as "you have no files".
    Those are different answers and only one of them is true.
  */
  it('keeps the previous list when a scan fails', async () => {
    let fail = false;
    const { catalogue } = store(async () => {
      if (fail) throw new Error('disk gone');
      return { files: [file('C:/a/one.pdf')], truncated: false };
    });

    await catalogue.refresh();
    fail = true;
    await catalogue.refresh();

    expect(catalogue.state.files).toHaveLength(1);
  });

  it('does not stamp a time for a scan that failed', async () => {
    const { catalogue } = store(async () => {
      throw new Error('disk gone');
    });
    await catalogue.refresh();
    expect(catalogue.state.scannedAt).toBeNull();
  });

  it('says when it is scanning and when it has stopped', async () => {
    const seen: boolean[] = [];
    const { catalogue } = store(ok([]));
    catalogue.subscribe((state) => seen.push(state.scanning));
    await catalogue.refresh();
    expect(seen).toEqual([true, false]);
  });

  it('stops telling a listener that unsubscribed', async () => {
    const listener = vi.fn();
    const { catalogue } = store(ok([]));
    catalogue.subscribe(listener)();
    await catalogue.refresh();
    expect(listener).not.toHaveBeenCalled();
  });

  it('keeps going when one listener throws', async () => {
    const good = vi.fn();
    const { catalogue } = store(ok([]));
    catalogue.subscribe(() => {
      throw new Error('bad');
    });
    catalogue.subscribe(good);
    await catalogue.refresh();
    expect(good).toHaveBeenCalled();
  });

  /* Structural: there is nowhere for content to live. */
  it('holds no file content', async () => {
    const { catalogue } = store(ok([file('C:/a/one.pdf')]));
    await catalogue.refresh();
    expect(catalogue.state.files[0]).not.toHaveProperty('content');
  });
});
