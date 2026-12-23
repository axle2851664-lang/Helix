import { describe, expect, it } from 'vitest';
import { findFiles, isConfident, requestWords } from './findFile.js';
import type { CatalogueFile } from '../platform/PlatformAdapter.js';

const file = (path: string, modifiedMs = 0): CatalogueFile => ({
  path,
  fileName: path.split('/').pop() ?? path,
  extension: (path.split('.').pop() ?? '').toLowerCase(),
  sizeBytes: 1000,
  modifiedMs,
});

const CATALOGUE = [
  file('C:/Users/selam/Documents/Passport scan 2023.pdf', 300),
  file('C:/Users/selam/Documents/password-manager-export.txt', 900),
  file('C:/Users/selam/Pictures/holiday/IMG_2201.jpg', 800),
  file('C:/Users/selam/Documents/Tax/tax return 2024.pdf', 700),
  file('C:/Users/selam/Documents/Tax/tax return 2023.pdf', 100),
];

const best = (text: string) => findFiles(text, CATALOGUE)[0]?.file.fileName;

describe('requestWords', () => {
  it('keeps the words that identify a file', () => {
    expect(requestWords('bring up my passport')).toEqual(['passport']);
  });

  it('drops the asking words, not the subject', () => {
    expect(requestWords('can you please open my tax return')).toEqual(['tax', 'return']);
  });

  it('is empty when nothing identifying was said', () => {
    expect(requestWords('bring up my file please')).toEqual([]);
  });
});

describe('findFiles', () => {
  it('finds the passport', () => {
    expect(best('bring up my passport')).toBe('Passport scan 2023.pdf');
  });

  /*
    The failure that matters most. Edit distance would call password a
    near-miss for passport; opening someone's password file when they
    asked for their passport is far worse than finding nothing.
  */
  it('does not confuse a password file with a passport', () => {
    const matches = findFiles('passport', CATALOGUE);
    expect(matches.every((match) => !match.file.fileName.includes('password'))).toBe(true);
  });

  it('matches on folder names as well as file names', () => {
    expect(findFiles('holiday', CATALOGUE)[0]?.file.fileName).toBe('IMG_2201.jpg');
  });

  it('requires every word, so a partial match does not win', () => {
    expect(findFiles('passport holiday', CATALOGUE)).toEqual([]);
  });

  it('prefers the file name over a folder match', () => {
    const matches = findFiles('tax return', CATALOGUE);
    expect(matches[0]?.file.fileName).toContain('tax return');
  });

  /* Two files of the same name: the recent one is nearly always meant. */
  it('breaks a tie on how recently the file changed', () => {
    expect(best('tax return')).toBe('tax return 2024.pdf');
  });

  it('finds nothing for a request with no identifying words', () => {
    expect(findFiles('bring up my file', CATALOGUE)).toEqual([]);
  });

  it('finds nothing in an empty catalogue', () => {
    expect(findFiles('passport', [])).toEqual([]);
  });

  it('is case insensitive', () => {
    expect(best('PASSPORT')).toBe('Passport scan 2023.pdf');
  });

  it('ignores punctuation in the request', () => {
    expect(best('passport, please!')).toBe('Passport scan 2023.pdf');
  });

  it('returns at most the limit asked for', () => {
    expect(findFiles('tax return', CATALOGUE, 1)).toHaveLength(1);
  });

  it('orders by path when score and date are equal, never arbitrarily', () => {
    const same = [file('C:/b/doc.pdf', 5), file('C:/a/doc.pdf', 5)];
    expect(findFiles('doc', same).map((m) => m.file.path)).toEqual([
      'C:/a/doc.pdf',
      'C:/b/doc.pdf',
    ]);
  });
});

describe('isConfident', () => {
  it('is not confident about nothing', () => {
    expect(isConfident([])).toBe(false);
  });

  it('is confident when there is only one match', () => {
    expect(isConfident(findFiles('passport', CATALOGUE))).toBe(true);
  });

  /*
    A close second is a reason to ask. Opening the wrong document puts
    it on screen, possibly in front of somebody else.
  */
  it('is not confident between two near-equal matches', () => {
    const matches = findFiles('tax return', CATALOGUE);
    expect(matches.length).toBeGreaterThan(1);
    expect(isConfident(matches)).toBe(false);
  });

  it('is confident when the best clearly beats the next', () => {
    const catalogue = [
      file('C:/docs/passport.pdf'),
      file('C:/misc/notes-about-passport-renewal/other.txt'),
    ];
    expect(isConfident(findFiles('passport', catalogue))).toBe(true);
  });
});
