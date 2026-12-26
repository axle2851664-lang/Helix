import { describe, expect, it } from 'vitest';
import { VictorError } from '@hx/core';
import { joinPath, normalizePath, PathManager } from './PathManager.js';

// Fixtures, not an identity. This package is shared, so its own tests must not
// read as though one application owned it.
const APP = 'Testbed';
const ROOT = 'E:/Workspace';

describe('normalizePath', () => {
  it('converts backslashes to forward slashes', () => {
    expect(normalizePath('E:\\Workspace\\projects')).toBe('E:/Workspace/projects');
  });

  it('collapses redundant separators and dot segments', () => {
    expect(normalizePath('E:/Workspace//./projects/')).toBe('E:/Workspace/projects');
  });

  it('resolves parent segments', () => {
    expect(normalizePath('E:/Workspace/projects/../models')).toBe('E:/Workspace/models');
  });

  it('clamps traversal at an absolute root rather than escaping it', () => {
    expect(normalizePath('E:/Workspace/../../../..')).toBe('E:/');
    expect(normalizePath('/a/../../..')).toBe('/');
  });

  it('keeps leading parent segments on a relative path', () => {
    expect(normalizePath('../sibling')).toBe('../sibling');
  });

  it('preserves a UNC prefix', () => {
    expect(normalizePath('\\\\server\\share\\Workspace')).toBe('//server/share/Workspace');
  });
});

describe('joinPath', () => {
  it('joins and normalises', () => {
    expect(joinPath('E:/Workspace', 'projects', 'ironman')).toBe('E:/Workspace/projects/ironman');
  });

  it('ignores empty segments', () => {
    expect(joinPath('E:/Workspace', '', 'models')).toBe('E:/Workspace/models');
  });

  it('returns an empty string when given nothing', () => {
    expect(joinPath()).toBe('');
  });
});

describe('PathManager', () => {
  const portable = () => new PathManager({ appName: APP, root: ROOT, portable: true });

  it('refuses an empty root with a user-readable message', () => {
    expect(() => new PathManager({ appName: APP, root: '' })).toThrow(VictorError);
    try {
      new PathManager({ appName: APP, root: '' });
    } catch (error) {
      expect((error as VictorError).userMessage).not.toContain('PathManager');
    }
  });

  it('requires an explicit dataRoot when not portable', () => {
    expect(() => new PathManager({ appName: APP, root: 'C:/Program Files/App', portable: false })).toThrow(
      VictorError,
    );
  });

  it('resolves each workspace directory under the root when portable', () => {
    const paths = portable();
    expect(paths.getProjectPath()).toBe('E:/Workspace/projects');
    expect(paths.getModelPath()).toBe('E:/Workspace/models');
    expect(paths.getConfigPath()).toBe('E:/Workspace/config');
    expect(paths.getCachePath()).toBe('E:/Workspace/cache');
    expect(paths.getLogPath()).toBe('E:/Workspace/logs');
    expect(paths.getMemoryPath()).toBe('E:/Workspace/memory');
    expect(paths.getTempPath()).toBe('E:/Workspace/temp');
    expect(paths.getBackupPath()).toBe('E:/Workspace/backups');
  });

  it('accepts trailing path segments', () => {
    expect(portable().getProjectPath('ironman', 'reference.png')).toBe(
      'E:/Workspace/projects/ironman/reference.png',
    );
  });

  it('separates data from the app directory when not portable', () => {
    const paths = new PathManager({
      appName: APP,
      root: 'C:/Program Files/App',
      portable: false,
      dataRoot: 'C:/AppData',
    });
    expect(paths.getAppPath()).toBe('C:/Program Files/App/app');
    expect(paths.getProjectPath()).toBe('C:/AppData/projects');
    expect(paths.isPortable).toBe(false);
  });

  // The requirement this module exists for: E:\Workspace -> F:\Workspace must be
  // invisible to anything already stored.
  it('survives a drive-letter change for stored paths', () => {
    const onE = new PathManager({ appName: APP, root: ROOT });
    const stored = onE.toPortable('E:/Workspace/projects/ironman/reference.png');
    expect(stored).toBe('projects/ironman/reference.png');
    expect(stored).not.toMatch(/^[A-Za-z]:/);

    const onF = new PathManager({ appName: APP, root: 'F:/Workspace' });
    expect(onF.fromPortable(stored)).toBe('F:/Workspace/projects/ironman/reference.png');
  });

  it('round-trips a path through portable form unchanged', () => {
    const paths = portable();
    const absolute = paths.getProjectPath('ironman', 'notes.md');
    expect(paths.fromPortable(paths.toPortable(absolute))).toBe(absolute);
  });

  it('treats a drive letter case-insensitively, as Windows does', () => {
    const paths = new PathManager({ appName: APP, root: ROOT });
    expect(paths.toPortable('e:/workspace/projects/a.png')).toBe('projects/a.png');
  });

  it('refuses to store a path outside the workspace', () => {
    expect(() => portable().toPortable('C:/Windows/System32/config')).toThrow(VictorError);
  });

  it('refuses an absolute path where a portable one is expected', () => {
    expect(() => portable().fromPortable('E:/Workspace/projects/a.png')).toThrow(VictorError);
  });

  /**
   * The gap this closes. Refusing an absolute path was not enough:
   * `normalizePath` collapses `..` instead of refusing it, so a stored record
   * reading "../../etc/passwd" is relative, passed the absolute-path check,
   * and resolved cleanly to a location outside the workspace. Every other
   * resolver on this class was guarded; this one - the one persisted records
   * are read through - was not.
   */
  describe('fromPortable refuses a stored path that escapes the data root', () => {
    for (const stored of [
      '../../etc/passwd',
      '../secrets.txt',
      'projects/../../../etc/shadow',
      '..\\..\\Windows\\System32\\config',
      './../../outside/file.txt',
    ]) {
      it(`refuses ${JSON.stringify(stored)}`, () => {
        try {
          portable().fromPortable(stored);
          expect.unreachable('should have thrown');
        } catch (error) {
          expect(error).toBeInstanceOf(VictorError);
          expect((error as VictorError).code).toBe('PERMISSION_DENIED');
        }
      });
    }

    it('names the resolved location in the technical detail, not just the input', () => {
      try {
        portable().fromPortable('../../etc/passwd');
        expect.unreachable('should have thrown');
      } catch (error) {
        expect((error as VictorError).technical).toContain('E:/Workspace');
        expect((error as VictorError).technical).toContain('/etc/passwd');
      }
    });

    it('still resolves an ordinary stored path, and the empty path, unchanged', () => {
      const paths = portable();
      expect(paths.fromPortable('projects/ironman/a.png')).toBe('E:/Workspace/projects/ironman/a.png');
      expect(paths.fromPortable('')).toBe('E:/Workspace');
    });

    it('whatever it returns is inside the workspace, for any stored input', () => {
      const paths = portable();
      for (const stored of ['projects/a', 'models/b.gguf', '', 'a/b/c/../d']) {
        expect(paths.isWithinWorkspace(paths.fromPortable(stored))).toBe(true);
      }
    });
  });

  describe('workspace containment', () => {
    it('accepts paths inside the workspace', () => {
      const paths = portable();
      expect(paths.isWithinWorkspace('projects/ironman')).toBe(true);
      expect(paths.isWithinWorkspace('E:/Workspace/models/llm.gguf')).toBe(true);
      expect(paths.isWithinWorkspace('E:/Workspace')).toBe(true);
    });

    it('rejects traversal that escapes the workspace', () => {
      const paths = portable();
      expect(paths.isWithinWorkspace('../outside')).toBe(false);
      expect(paths.isWithinWorkspace('projects/../../outside')).toBe(false);
      expect(paths.isWithinWorkspace('C:/Windows')).toBe(false);
    });

    it('rejects a sibling directory sharing a name prefix', () => {
      // "E:/WorkspaceSecrets" must not pass merely because it starts with "E:/Workspace".
      expect(portable().isWithinWorkspace('E:/WorkspaceSecrets/keys.txt')).toBe(false);
    });

    it('assertWithinWorkspace throws a permission error on escape', () => {
      try {
        portable().assertWithinWorkspace('../../etc/passwd');
        expect.unreachable('should have thrown');
      } catch (error) {
        expect(error).toBeInstanceOf(VictorError);
        expect((error as VictorError).code).toBe('PERMISSION_DENIED');
      }
    });

    it('assertWithinWorkspace returns the resolved path when valid', () => {
      expect(portable().assertWithinWorkspace('projects/ironman')).toBe(
        'E:/Workspace/projects/ironman',
      );
    });
  });
});
