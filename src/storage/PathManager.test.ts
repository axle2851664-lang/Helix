import { describe, expect, it } from 'vitest';
import { VictorError } from '../core/VictorError.js';
import { joinPath, normalizePath, PathManager } from './PathManager.js';

describe('normalizePath', () => {
  it('converts backslashes to forward slashes', () => {
    expect(normalizePath('E:\\Victor\\projects')).toBe('E:/Victor/projects');
  });

  it('collapses redundant separators and dot segments', () => {
    expect(normalizePath('E:/Victor//./projects/')).toBe('E:/Victor/projects');
  });

  it('resolves parent segments', () => {
    expect(normalizePath('E:/Victor/projects/../models')).toBe('E:/Victor/models');
  });

  it('clamps traversal at an absolute root rather than escaping it', () => {
    expect(normalizePath('E:/Victor/../../../..')).toBe('E:/');
    expect(normalizePath('/a/../../..')).toBe('/');
  });

  it('keeps leading parent segments on a relative path', () => {
    expect(normalizePath('../sibling')).toBe('../sibling');
  });

  it('preserves a UNC prefix', () => {
    expect(normalizePath('\\\\server\\share\\Victor')).toBe('//server/share/Victor');
  });
});

describe('joinPath', () => {
  it('joins and normalises', () => {
    expect(joinPath('E:/Victor', 'projects', 'ironman')).toBe('E:/Victor/projects/ironman');
  });

  it('ignores empty segments', () => {
    expect(joinPath('E:/Victor', '', 'models')).toBe('E:/Victor/models');
  });

  it('returns an empty string when given nothing', () => {
    expect(joinPath()).toBe('');
  });
});

describe('PathManager', () => {
  const portable = () => new PathManager({ root: 'E:/Victor', portable: true });

  it('refuses an empty root with a user-readable message', () => {
    expect(() => new PathManager({ root: '' })).toThrow(VictorError);
    try {
      new PathManager({ root: '' });
    } catch (error) {
      expect((error as VictorError).userMessage).not.toContain('PathManager');
    }
  });

  it('requires an explicit dataRoot when not portable', () => {
    expect(() => new PathManager({ root: 'C:/Program Files/Victor', portable: false })).toThrow(
      VictorError,
    );
  });

  it('resolves each Victor directory under the root when portable', () => {
    const paths = portable();
    expect(paths.getProjectPath()).toBe('E:/Victor/projects');
    expect(paths.getModelPath()).toBe('E:/Victor/models');
    expect(paths.getConfigPath()).toBe('E:/Victor/config');
    expect(paths.getCachePath()).toBe('E:/Victor/cache');
    expect(paths.getLogPath()).toBe('E:/Victor/logs');
    expect(paths.getMemoryPath()).toBe('E:/Victor/memory');
    expect(paths.getTempPath()).toBe('E:/Victor/temp');
    expect(paths.getBackupPath()).toBe('E:/Victor/backups');
  });

  it('accepts trailing path segments', () => {
    expect(portable().getProjectPath('ironman', 'reference.png')).toBe(
      'E:/Victor/projects/ironman/reference.png',
    );
  });

  it('separates data from the app directory when not portable', () => {
    const paths = new PathManager({
      root: 'C:/Program Files/Victor',
      portable: false,
      dataRoot: 'C:/VictorData',
    });
    expect(paths.getAppPath()).toBe('C:/Program Files/Victor/app');
    expect(paths.getProjectPath()).toBe('C:/VictorData/projects');
    expect(paths.isPortable).toBe(false);
  });

  // The requirement this module exists for: E:\Victor -> F:\Victor must be
  // invisible to anything already stored.
  it('survives a drive-letter change for stored paths', () => {
    const onE = new PathManager({ root: 'E:/Victor' });
    const stored = onE.toPortable('E:/Victor/projects/ironman/reference.png');
    expect(stored).toBe('projects/ironman/reference.png');
    expect(stored).not.toMatch(/^[A-Za-z]:/);

    const onF = new PathManager({ root: 'F:/Victor' });
    expect(onF.fromPortable(stored)).toBe('F:/Victor/projects/ironman/reference.png');
  });

  it('round-trips a path through portable form unchanged', () => {
    const paths = portable();
    const absolute = paths.getProjectPath('ironman', 'notes.md');
    expect(paths.fromPortable(paths.toPortable(absolute))).toBe(absolute);
  });

  it('treats a drive letter case-insensitively, as Windows does', () => {
    const paths = new PathManager({ root: 'E:/Victor' });
    expect(paths.toPortable('e:/victor/projects/a.png')).toBe('projects/a.png');
  });

  it('refuses to store a path outside the workspace', () => {
    expect(() => portable().toPortable('C:/Windows/System32/config')).toThrow(VictorError);
  });

  it('refuses an absolute path where a portable one is expected', () => {
    expect(() => portable().fromPortable('E:/Victor/projects/a.png')).toThrow(VictorError);
  });

  describe('workspace containment', () => {
    it('accepts paths inside the workspace', () => {
      const paths = portable();
      expect(paths.isWithinWorkspace('projects/ironman')).toBe(true);
      expect(paths.isWithinWorkspace('E:/Victor/models/llm.gguf')).toBe(true);
      expect(paths.isWithinWorkspace('E:/Victor')).toBe(true);
    });

    it('rejects traversal that escapes the workspace', () => {
      const paths = portable();
      expect(paths.isWithinWorkspace('../outside')).toBe(false);
      expect(paths.isWithinWorkspace('projects/../../outside')).toBe(false);
      expect(paths.isWithinWorkspace('C:/Windows')).toBe(false);
    });

    it('rejects a sibling directory sharing a name prefix', () => {
      // "E:/VictorSecrets" must not pass merely because it starts with "E:/Victor".
      expect(portable().isWithinWorkspace('E:/VictorSecrets/keys.txt')).toBe(false);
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
        'E:/Victor/projects/ironman',
      );
    });
  });
});
