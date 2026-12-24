import { describe, expect, it, vi } from 'vitest';
import { fileActions } from './files.js';
import { FileCatalogueStore } from '../vault/FileCatalogueStore.js';
import type { CatalogueFile, PlatformAdapter } from '../platform/PlatformAdapter.js';

const file = (path: string, modifiedMs = 0, sizeBytes = 1000): CatalogueFile => ({
  path,
  fileName: path.split('/').pop() ?? path,
  extension: (path.split('.').pop() ?? '').toLowerCase(),
  sizeBytes,
  modifiedMs,
});

function setup(files: readonly CatalogueFile[], truncated = false) {
  const platform = {
    readFileCatalogue: vi.fn(async () => ({ files, truncated })),
  } as unknown as PlatformAdapter;

  const catalogue = new FileCatalogueStore({
    platform,
    roots: () => ['C:/Users/selam'],
    ignoredDirectories: [],
  });

  const open = vi.fn(async () => {});
  const actions = fileActions({ catalogue, open });
  const by = (id: string) => actions.find((action) => action.id === id)!;
  return { by, open, platform, catalogue };
}

const DOCS = [
  file('C:/Users/selam/Documents/Passport scan 2023.pdf', 300, 5_000_000),
  file('C:/Users/selam/Documents/password-manager-export.txt', 900),
  file('C:/Users/selam/Documents/Tax/tax return 2024.pdf', 700),
  file('C:/Users/selam/Documents/Tax/tax return 2023.pdf', 100),
];

describe('files.open', () => {
  it('opens the passport', async () => {
    const { by, open } = setup(DOCS);
    const result = await by('files.open').run({ description: 'my passport' });
    expect(open).toHaveBeenCalledWith('C:/Users/selam/Documents/Passport scan 2023.pdf');
    expect(result.message).toContain('Opening Passport scan 2023.pdf');
  });

  /*
    The disclosure case. Opening a password export when asked for a
    passport puts credentials on screen; finding nothing would have
    been the better failure, and this must not even be a near miss.
  */
  it('never opens the password file when asked for the passport', async () => {
    const { by, open } = setup(DOCS);
    await by('files.open').run({ description: 'passport' });
    expect(open).not.toHaveBeenCalledWith(expect.stringContaining('password'));
  });

  /* Two close matches: ask, do not flip a coin onto the screen. */
  it('asks which one rather than guessing between two tax returns', async () => {
    const { by, open } = setup(DOCS);
    const result = await by('files.open').run({ description: 'tax return' });
    expect(open).not.toHaveBeenCalled();
    expect(result.message).toContain('Which one?');
    expect(result.message).toContain('tax return 2024.pdf');
    expect(result.message).toContain('tax return 2023.pdf');
  });

  it('opens it once the year is given', async () => {
    const { by, open } = setup(DOCS);
    await by('files.open').run({ description: 'tax return 2024' });
    expect(open).toHaveBeenCalledWith('C:/Users/selam/Documents/Tax/tax return 2024.pdf');
  });

  it('refuses rather than opening something when nothing matches', async () => {
    const { by, open } = setup(DOCS);
    await expect(by('files.open').run({ description: 'birth certificate' })).rejects.toThrow(
      /could not find/i,
    );
    expect(open).not.toHaveBeenCalled();
  });

  /* "Not found" after a partial scan is a weaker claim, and says so. */
  it('admits the scan was cut short when it was', async () => {
    const { by } = setup(DOCS, true);
    await expect(by('files.open').run({ description: 'birth certificate' })).rejects.toThrow(
      /hit its limit/i,
    );
  });

  it('scans before answering, without being told to', async () => {
    const { by, platform } = setup(DOCS);
    await by('files.open').run({ description: 'passport' });
    expect(platform.readFileCatalogue).toHaveBeenCalled();
  });

  it('does not rescan for a second question', async () => {
    const { by, platform } = setup(DOCS);
    await by('files.open').run({ description: 'passport' });
    await by('files.open').run({ description: 'passport' });
    expect(platform.readFileCatalogue).toHaveBeenCalledTimes(1);
  });
});

describe('files.find', () => {
  it('lists matches without opening anything', async () => {
    const { by, open } = setup(DOCS);
    const result = await by('files.find').run({ description: 'tax return' });
    expect(open).not.toHaveBeenCalled();
    expect(result.message).toContain('tax return 2024.pdf');
  });

  it('reports the size in a readable form', async () => {
    const { by } = setup(DOCS);
    const result = await by('files.find').run({ description: 'passport' });
    expect(result.message).toContain('5 MB');
  });

  it('says plainly when nothing matches', async () => {
    const { by } = setup(DOCS);
    const result = await by('files.find').run({ description: 'birth certificate' });
    expect(result.message).toContain('Nothing on this computer matches');
  });

  it('needs permission to read files', () => {
    const { by } = setup(DOCS);
    expect(by('files.find').permission).toBe('FILES_READ');
  });
});

describe('files.rescan', () => {
  it('counts what it found', async () => {
    const { by } = setup(DOCS);
    const result = await by('files.rescan').run({});
    expect(result.message).toContain('4 files');
  });

  it('says when the list was cut short', async () => {
    const { by } = setup(DOCS, true);
    const result = await by('files.rescan').run({});
    expect(result.message).toContain('may be more');
  });

  it('looks again rather than using what it had', async () => {
    const { by, platform } = setup(DOCS);
    await by('files.find').run({ description: 'passport' });
    await by('files.rescan').run({});
    expect(platform.readFileCatalogue).toHaveBeenCalledTimes(2);
  });
});

describe('files.openPath', () => {
  it('opens exactly the path it was given', async () => {
    const { by, open } = setup(DOCS);
    await by('files.openPath').run({ path: 'C:/Users/selam/Documents/Passport scan 2023.pdf' });
    expect(open).toHaveBeenCalledWith('C:/Users/selam/Documents/Passport scan 2023.pdf');
  });

  it('names the file rather than echoing the whole path back', async () => {
    const { by } = setup(DOCS);
    const result = await by('files.openPath').run({ path: 'C:/a/b/report.pdf' });
    expect(result.message).toBe('Opening report.pdf.');
  });

  it('handles a Windows path', async () => {
    const { by } = setup(DOCS);
    const result = await by('files.openPath').run({ path: 'C:\\Users\\x\\scan.pdf' });
    expect(result.message).toBe('Opening scan.pdf.');
  });

  it('refuses an empty path rather than opening something', async () => {
    const { by, open } = setup(DOCS);
    await expect(by('files.openPath').run({ path: '   ' })).rejects.toThrow(/no path/i);
    expect(open).not.toHaveBeenCalled();
  });

  /*
    It opens what it is told, including a path not in the catalogue -
    the shell checks it against the folder list, and that is the check
    that cannot be bypassed. A second copy here could disagree.
  */
  it('does not require the path to be in the catalogue', async () => {
    const { by, open } = setup(DOCS);
    await by('files.openPath').run({ path: 'C:/Users/selam/Documents/brand-new.pdf' });
    expect(open).toHaveBeenCalledWith('C:/Users/selam/Documents/brand-new.pdf');
  });
});

describe('telling the status engine about a real ambiguity', () => {
  function withBus(files: readonly CatalogueFile[]) {
    const emitted: Array<{ what: string; options: number }> = [];
    const platform = {
      readFileCatalogue: vi.fn(async () => ({ files, truncated: false })),
    } as unknown as PlatformAdapter;
    const catalogue = new FileCatalogueStore({
      platform,
      roots: () => ['C:/Users/selam'],
      ignoredDirectories: [],
    });
    const actions = fileActions({
      catalogue,
      open: vi.fn(async () => {}),
      bus: { emit: (_name, payload) => emitted.push(payload) },
    });
    return { by: (id: string) => actions.find((a) => a.id === id)!, emitted };
  }

  /* Ambiguity detected, not guessed: this is the only honest green. */
  it('reports a review when it refuses to choose', async () => {
    const { by, emitted } = withBus(DOCS);
    await by('files.open').run({ description: 'tax return' });
    expect(emitted).toHaveLength(1);
    expect(emitted[0]?.options).toBeGreaterThan(1);
  });

  it('reports nothing when it opened something confidently', async () => {
    const { by, emitted } = withBus(DOCS);
    await by('files.open').run({ description: 'passport' });
    expect(emitted).toEqual([]);
  });

  it('reports nothing when it found nothing at all', async () => {
    const { by, emitted } = withBus(DOCS);
    await expect(by('files.open').run({ description: 'birth certificate' })).rejects.toThrow();
    expect(emitted).toEqual([]);
  });

  it('still works with no bus to tell', async () => {
    const { by } = setup(DOCS);
    const result = await by('files.open').run({ description: 'tax return' });
    expect(result.message).toContain('Which one?');
  });
});
