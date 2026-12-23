import type { CatalogueFile } from '../platform/PlatformAdapter.js';

/**
 * Finding a file from how somebody refers to it.
 *
 * "Bring up my passport" is not a filename. The file might be
 * `Passport scan 2023.pdf`, `passport-renewal.jpg`, or
 * `IMG_20230104.pdf` sitting in a folder called Passport. So matching
 * works on the words in the path, not on string similarity: a request
 * is a bag of words, and a file matches when the path contains them.
 *
 * WHY WORDS AND NOT FUZZY DISTANCE. Edit distance would rank
 * `passport.pdf` and `pastport.pdf` as near-identical, and would also
 * rank `passport.pdf` close to `passports.pdf` and `password.txt`. For
 * a thing that opens documents on somebody's behalf, the failure of
 * opening `password.txt` when asked for a passport is much worse than
 * the failure of saying "I could not find it".
 *
 * Scoring prefers, in order: the whole phrase in the file name, the
 * words in the file name, the words anywhere in the path. Recency
 * breaks ties, because of two files with the same name the one touched
 * most recently is nearly always the one meant.
 */

/** Words too common to tell files apart. */
const NOISE = new Set([
  'the', 'a', 'an', 'my', 'me', 'mine', 'our', 'your', 'his', 'her', 'their',
  'bring', 'up', 'open', 'show', 'find', 'get', 'pull', 'fetch', 'load',
  'please', 'can', 'you', 'to', 'for', 'of', 'and', 'with', 'file', 'files',
  'document', 'documents', 'it', 'is', 'that', 'this', 'on', 'in', 'where',
  'i', 'need', 'want', 'look', 'see', 'display', 'again',
]);

export interface FileMatch {
  file: CatalogueFile;
  score: number;
}

/** The meaningful words in a request, lowercased. */
export function requestWords(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length > 1 && !NOISE.has(word));
}

/** The words in a path, including the folders above the file. */
function pathWords(path: string): string[] {
  return path.toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length > 1);
}

function scoreFile(file: CatalogueFile, words: readonly string[], phrase: string): number {
  const name = file.fileName.toLowerCase();
  const inPath = new Set(pathWords(file.path));
  const inName = new Set(pathWords(file.fileName));

  // Every word has to appear somewhere, or this is not the file. A
  // partial match is how "my tax return" opens a holiday photo.
  if (!words.every((word) => inPath.has(word))) return 0;

  let score = 0;
  if (phrase !== '' && name.includes(phrase)) score += 100;
  for (const word of words) {
    if (inName.has(word)) score += 10;
    else score += 2;
  }

  // A file called exactly what was asked for beats one that merely
  // contains it: "passport.pdf" over "passport-application-notes.pdf".
  const stem = name.replace(/\.[^.]+$/, '');
  if (stem === words.join(' ') || stem === words.join('-') || stem === words.join('_')) {
    score += 50;
  }

  return score;
}

/**
 * Candidate files for a request, best first. Empty when nothing matches.
 */
export function findFiles(
  text: string,
  catalogue: readonly CatalogueFile[],
  limit = 10,
): FileMatch[] {
  const words = requestWords(text);
  if (words.length === 0) return [];

  const phrase = words.join(' ');

  return catalogue
    .map((file) => ({ file, score: scoreFile(file, words, phrase) }))
    .filter((match) => match.score > 0)
    .sort((left, right) => {
      if (right.score !== left.score) return right.score - left.score;
      // Same score: the one touched most recently is nearly always the
      // one meant. Falls back to path so the order is never arbitrary.
      if (right.file.modifiedMs !== left.file.modifiedMs) {
        return right.file.modifiedMs - left.file.modifiedMs;
      }
      return left.file.path.localeCompare(right.file.path);
    })
    .slice(0, limit);
}

/**
 * Whether the best match is clear enough to act on without asking.
 *
 * Opening the wrong file is not a neutral mistake - it puts a document
 * on screen that the person may be showing to someone else - so a close
 * second is a reason to ask rather than to pick.
 */
export function isConfident(matches: readonly FileMatch[]): boolean {
  const [best, next] = matches;
  if (!best) return false;
  if (!next) return true;
  return best.score >= next.score * 1.5;
}
