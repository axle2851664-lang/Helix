/**
 * The files Victor most recently found, so the galaxy can show them.
 *
 * You asked for found files to be marked "in the file place or whatever.
 * The galaxy." A search and the Graph screen are rarely on screen at the
 * same moment - you ask Victor to find something, then go and look - so
 * the result has to outlive the search rather than being an event the
 * Graph missed because it was not mounted.
 *
 * Deliberately only the last one. A history of searches would need
 * clearing, expiring and a way to choose between them, and none of that
 * was asked for; the question "what did he just find" has one answer.
 */
export interface FoundSet {
  query: string;
  /** Absolute paths, as the search reported them. */
  paths: readonly string[];
  at: number;
}

type Listener = (found: FoundSet | null) => void;

export class FoundFiles {
  #current: FoundSet | null = null;
  readonly #listeners = new Set<Listener>();

  get current(): FoundSet | null {
    return this.#current;
  }

  subscribe(listener: Listener): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  record(query: string, paths: readonly string[], now: number = Date.now()): void {
    // Kept even when empty. "He found nothing" is an answer, and leaving
    // the previous marks lit would answer a question nobody asked.
    this.#current = { query, paths: [...paths], at: now };
    this.#announce();
  }

  clear(): void {
    if (this.#current === null) return;
    this.#current = null;
    this.#announce();
  }

  #announce(): void {
    for (const listener of this.#listeners) {
      // One bad listener must not stop the others being told.
      try {
        listener(this.#current);
      } catch {
        /* ignored */
      }
    }
  }
}

/**
 * Which graph nodes correspond to what was found.
 *
 * Takes full paths or bare file names, because the two searches report
 * different things. `KnowledgeIndex` indexes assets and returns a
 * `fileName`; the galaxy is built from vault documents, which carry a
 * full `path`. A file name is the only join available between them.
 *
 * THAT JOIN IS APPROXIMATE, and the imprecision is upward: two files
 * called `notes.md` in different folders both light up. Marking one
 * file too many is visible and self-correcting - you can see both and
 * tell them apart by position - whereas marking none, or silently
 * picking one, looks like the search having missed. Full paths, when
 * they are given, match exactly and are not affected.
 *
 * Separators are normalised and case ignored: on Windows the same file
 * is spelled differently by different layers.
 */
export function markedNodeIds(
  nodes: readonly { id: string; path?: string | undefined }[],
  found: readonly string[],
): string[] {
  const wantedPaths = new Set<string>();
  const wantedNames = new Set<string>();

  for (const entry of found) {
    const clean = normalise(entry);
    if (clean === '') continue;
    wantedPaths.add(clean);
    // A bare name has no separator; anything else is treated as a path
    // and also contributes its last segment, so a path from one layer
    // still matches a name from the other.
    wantedNames.add(clean.slice(clean.lastIndexOf('/') + 1));
  }

  if (wantedPaths.size === 0) return [];

  const ids: string[] = [];
  for (const node of nodes) {
    if (node.path === undefined) continue;
    const path = normalise(node.path);
    const name = path.slice(path.lastIndexOf('/') + 1);
    if (wantedPaths.has(path) || wantedNames.has(name)) ids.push(node.id);
  }
  return ids;
}

function normalise(path: string): string {
  return path.trim().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}
