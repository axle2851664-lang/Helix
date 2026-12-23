import { describe, expect, it } from 'vitest';
import {
  MAX_FOLDERS,
  addFolder,
  folderProblem,
  formatFolders,
  parseFolders,
  removeFolder,
} from './folders.js';

describe('parseFolders', () => {
  it('reads one folder per line', () => {
    expect(parseFolders('C:/a\nC:/b')).toEqual(['C:/a', 'C:/b']);
  });

  it('ignores blank lines and stray spacing', () => {
    expect(parseFolders('  C:/a  \n\n\n  C:/b\n')).toEqual(['C:/a', 'C:/b']);
  });

  it('is empty for empty text', () => {
    expect(parseFolders('')).toEqual([]);
    expect(parseFolders('   \n  \n')).toEqual([]);
  });

  /* The same folder twice is one folder, not two passes over it. */
  it('drops a repeated folder', () => {
    expect(parseFolders('C:/a\nC:/a')).toEqual(['C:/a']);
  });

  it('treats backslashes and forward slashes as the same folder', () => {
    expect(parseFolders('C:\\Users\\x\nC:/Users/x')).toEqual(['C:\\Users\\x']);
  });

  it('ignores a trailing separator when comparing', () => {
    expect(parseFolders('C:/a/\nC:/a')).toEqual(['C:/a/']);
  });

  it('keeps the spelling the person typed', () => {
    expect(parseFolders('C:\\Users\\Selam\\Notes')).toEqual(['C:\\Users\\Selam\\Notes']);
  });

  it('stops at the limit rather than growing without end', () => {
    const many = Array.from({ length: MAX_FOLDERS + 10 }, (_, i) => `C:/f${i}`).join('\n');
    expect(parseFolders(many)).toHaveLength(MAX_FOLDERS);
  });
});

describe('folderProblem', () => {
  it('accepts a Windows path', () => {
    expect(folderProblem('C:\\Users\\you\\Documents')).toBeNull();
    expect(folderProblem('C:/Users/you/Documents')).toBeNull();
  });

  it('accepts a unix path', () => {
    expect(folderProblem('/home/you/notes')).toBeNull();
  });

  it('refuses a relative path, which would mean nothing here', () => {
    expect(folderProblem('Documents')).toContain('full path');
  });

  it('refuses nothing at all', () => {
    expect(folderProblem('   ')).toContain('Type a folder path');
  });

  /*
    "Scour the computer" sounds like C:\, and C:\ is Windows, Program
    Files and every cache on the machine. It also widens what Victor may
    OPEN to everything, which is the part that matters.
  */
  it('refuses a whole drive', () => {
    expect(folderProblem('C:\\')).toContain('whole drive');
    expect(folderProblem('C:/')).toContain('whole drive');
    expect(folderProblem('D:')).toContain('whole drive');
  });

  it('refuses the whole disk on unix', () => {
    expect(folderProblem('/')).toContain('whole disk');
  });

  it('allows a folder that merely starts at the drive root', () => {
    expect(folderProblem('C:/Projects')).toBeNull();
  });
});

describe('addFolder', () => {
  it('adds to the end', () => {
    expect(addFolder('C:/a', 'C:/b')).toEqual({ text: 'C:/a\nC:/b' });
  });

  it('adds to an empty list', () => {
    expect(addFolder('', 'C:/a')).toEqual({ text: 'C:/a' });
  });

  it('says so rather than adding a folder twice', () => {
    expect(addFolder('C:/a', 'C:/a')).toEqual({ error: 'Victor already has that folder.' });
  });

  it('catches a duplicate written the other way round', () => {
    expect(addFolder('C:\\Users\\x', 'C:/Users/x')).toEqual({
      error: 'Victor already has that folder.',
    });
  });

  it('refuses a bad path with the reason', () => {
    expect(addFolder('', 'Documents')).toEqual({ error: expect.stringContaining('full path') });
  });

  it('refuses past the limit', () => {
    const full = Array.from({ length: MAX_FOLDERS }, (_, i) => `C:/f${i}`).join('\n');
    expect(addFolder(full, 'C:/one-more')).toEqual({
      error: expect.stringContaining(`${MAX_FOLDERS} folders`),
    });
  });
});

describe('removeFolder', () => {
  it('removes the one named', () => {
    expect(removeFolder('C:/a\nC:/b', 'C:/a')).toBe('C:/b');
  });

  it('removes it however it was spelled', () => {
    expect(removeFolder('C:\\Users\\x\nC:/b', 'C:/users/X')).toBe('C:/b');
  });

  it('leaves the list alone when the folder is not in it', () => {
    expect(removeFolder('C:/a', 'C:/zzz')).toBe('C:/a');
  });

  it('can empty the list', () => {
    expect(removeFolder('C:/a', 'C:/a')).toBe('');
  });
});

describe('formatFolders', () => {
  it('round-trips', () => {
    const text = 'C:/a\nC:/b';
    expect(formatFolders(parseFolders(text))).toBe(text);
  });
});
