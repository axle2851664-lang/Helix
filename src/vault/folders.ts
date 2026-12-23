/**
 * The folders Victor may read, as the user maintains them.
 *
 * These used to live in `REAL_VAULT.roots`, a constant in source, so
 * giving Victor a folder meant editing a file and rebuilding. They are a
 * setting now.
 *
 * Stored as one path per line rather than as a list, because the settings
 * schema has string, number, boolean and enum and nothing else. Adding a
 * list kind would mean changing validation, coercion, storage migration
 * and the settings renderer at once; a newline-separated string needs
 * none of that, and the panel presents it as a list regardless. The
 * parsing is here, in one place, so no caller ever splits it itself.
 *
 * THIS LIST IS LOAD-BEARING FOR PRIVACY. It decides both what Victor
 * indexes and which folders he may open files from - one list, so the
 * folders he can read and the folders he can reach cannot disagree.
 */

/** The longest the stored text may be. Enough for many paths, not endless. */
export const MAX_FOLDERS_LENGTH = 4000;

/** How many folders may be listed. */
export const MAX_FOLDERS = 40;

/**
 * Split stored text into folders.
 *
 * Blank lines are dropped, surrounding spaces trimmed, duplicates removed.
 * A path typed twice is one folder, not two passes over the same files.
 */
export function parseFolders(raw: string): string[] {
  const seen = new Set<string>();
  const folders: string[] = [];

  for (const line of raw.split(/\r?\n/)) {
    const path = line.trim();
    if (path === '') continue;

    // Compared with separators normalised, so C:\Users\x and C:/Users/x
    // are not indexed twice. The original spelling is what gets stored:
    // it is what the person typed, and it is what their shell shows.
    const key = path.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
    if (seen.has(key)) continue;

    seen.add(key);
    folders.push(path);
    if (folders.length >= MAX_FOLDERS) break;
  }

  return folders;
}

/** Join folders back into the stored form. */
export function formatFolders(folders: readonly string[]): string {
  return parseFolders(folders.join('\n')).join('\n');
}

/**
 * Why this path cannot be added, or null when it can.
 *
 * Shape only. Whether it exists is the filesystem's answer, not this
 * module's, and guessing at it here would mean two different answers to
 * the same question.
 */
export function folderProblem(path: string): string | null {
  const trimmed = path.trim();
  if (trimmed === '') return 'Type a folder path first.';

  /*
    A whole drive is refused, and checked BEFORE the shape, because a
    bare "D:" is a drive reference that does not look like a path.
    "Scour the computer" sounds like C:\, and C:\ means Windows,
    Program Files and every cache on the machine - an index that takes
    hours, buries your own files in system noise, and quietly widens
    what Victor may open to everything.
  */
  if (/^[A-Za-z]:[\\/]?$/.test(trimmed)) {
    return 'That is a whole drive. Choose the folders you actually want Victor to read.';
  }
  if (trimmed === '/') {
    return 'That is the whole disk. Choose the folders you actually want Victor to read.';
  }

  const windows = /^[A-Za-z]:[\\/]/.test(trimmed);
  const unix = trimmed.startsWith('/');
  if (!windows && !unix) {
    return 'Use a full path, like C:\\Users\\you\\Documents.';
  }

  return null;
}

/** Add a folder to the stored text, or report why not. */
export function addFolder(raw: string, path: string): { text: string } | { error: string } {
  const problem = folderProblem(path);
  if (problem !== null) return { error: problem };

  const existing = parseFolders(raw);
  if (existing.length >= MAX_FOLDERS) {
    return { error: `That is already ${MAX_FOLDERS} folders, which is as many as Victor takes.` };
  }

  const next = formatFolders([...existing, path.trim()]);
  if (next === formatFolders(existing)) {
    return { error: 'Victor already has that folder.' };
  }
  if (next.length > MAX_FOLDERS_LENGTH) {
    return { error: 'That is more folder text than Victor can store.' };
  }

  return { text: next };
}

/** Remove one folder from the stored text. */
export function removeFolder(raw: string, path: string): string {
  const key = path.trim().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  return formatFolders(
    parseFolders(raw).filter(
      (entry) => entry.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase() !== key,
    ),
  );
}

/**
 * The folders "all my files" actually means.
 *
 * Not C:\\. A whole drive is Windows, Program Files and every cache on
 * the machine - hours to scan, your own documents buried under system
 * noise, and everything Victor may open widened to everything there
 * is. These four are where a person's own files live.
 *
 * AppData is deliberately absent even though it is under the home
 * folder: it is where applications keep their state, including
 * credentials, and nobody looking for their passport means it.
 */
export const MAIN_FOLDERS = ['Documents', 'Desktop', 'Downloads', 'Pictures'] as const;

/**
 * Those folders, under a home directory.
 *
 * Takes the home path rather than finding it, so this stays a pure
 * function and the caller - which knows whether it is on Windows and
 * who is logged in - supplies the one fact it cannot know.
 */
export function mainFolders(home: string): string[] {
  const base = home.trim().replace(/[\\/]+$/, '');
  if (base === '') return [];
  const separator = base.includes('\\') ? '\\' : '/';
  return MAIN_FOLDERS.map((name) => `${base}${separator}${name}`);
}

/**
 * Add the main folders to the stored text, skipping any already there.
 *
 * Reports which were added so the UI can say what happened. Adding
 * four folders and saying nothing would leave somebody unsure whether
 * the button worked.
 */
export function addMainFolders(raw: string, home: string): { text: string; added: string[] } {
  let text = raw;
  const added: string[] = [];

  for (const folder of mainFolders(home)) {
    const result = addFolder(text, folder);
    if ('text' in result) {
      text = result.text;
      added.push(folder);
    }
  }

  return { text, added };
}
