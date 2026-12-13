/**
 * The backup archive format.
 *
 * An archive is a file that leaves Victor and later comes back, which makes it
 * two quite different things at once: on the way out it is everything Victor
 * knows about the user, and on the way in it is untrusted input from disk.
 * Both halves are handled here, and the second is where the care goes.
 *
 * Three rules are enforced by the parser rather than left to the caller:
 *
 * 1. **Only namespaces Victor owns may be restored.** A crafted archive naming
 *    some other namespace is refused outright rather than trusted to be
 *    harmless. Restore writes to storage, so the list of places it can write
 *    is fixed here and nowhere else.
 *
 * 2. **An unknown version is refused, never guessed at.** A future archive
 *    read by an older Victor would restore a shape the code does not
 *    understand, and the damage would not show up until much later.
 *
 * 3. **Nothing in an archive is an instruction.** It is data, restored as
 *    data. That is worth stating because an archive is exactly the sort of
 *    file someone might hand you.
 */

export const ARCHIVE_FORMAT = 'victor.backup';

/**
 * The markers written before each rename, all still accepted on the way in.
 *
 * This is the one the user's existing backups carry. `readArchive` rejects any
 * file whose format does not match, so renaming the constant and nothing else
 * made every backup already on disk unreadable - "that file is not a Victor
 * backup", about a file Victor itself wrote. The rename found this by
 * accident, which is the argument for the list of names that were left alone.
 *
 * Read, never written: a new archive is branded Victor. This exists so an old
 * one still restores.
 */
export const LEGACY_ARCHIVE_FORMATS = ['havoc.backup', 'helix.backup'] as const;
/**
 * Bumped to 2 when the Notepad was added.
 *
 * Not cosmetic. An archive carrying a `notepad` section handed to a Victor
 * that has never heard of one is refused by the namespace check below, with
 * the message "that backup contains notepad, which is not part of Victor" -
 * true, unhelpful, and alarming. With the version raised, the older Victor
 * refuses it one check earlier and says what is actually wrong: the backup
 * was written by a newer Victor, update before restoring. Archives at version
 * 1 still read here, which is the half of compatibility that matters.
 */
export const ARCHIVE_VERSION = 2;

/**
 * Every namespace an archive may contain, and what each holds.
 *
 * Restore will write to these and to nothing else. Adding a namespace to
 * Victor means adding it here deliberately, which is the point: a subsystem
 * cannot start appearing in backups by accident, and it cannot be written to
 * by a crafted file.
 */
export const ARCHIVABLE = {
  settings: 'Your preferences.',
  memory: 'What you asked Victor to remember.',
  notepad: 'The notes you wrote in the Notepad.',
  conversations: 'Saved conversation history.',
  'project-assets': 'The record of each imported file: name, size, kind.',
  'asset-blobs': 'The contents of those files.',
  knowledge: 'Extracted text, so files stay searchable without re-indexing.',
} as const;

export type ArchivableNamespace = keyof typeof ARCHIVABLE;

export function isArchivable(namespace: string): namespace is ArchivableNamespace {
  return Object.prototype.hasOwnProperty.call(ARCHIVABLE, namespace);
}

/** File contents are large. Whether to carry them is the user's choice. */
export type ArchiveScope = 'full' | 'records-only';

export interface ArchiveSection {
  namespace: ArchivableNamespace;
  entries: Array<[string, unknown]>;
}

export interface Archive {
  format: typeof ARCHIVE_FORMAT;
  version: number;
  createdAt: number;
  scope: ArchiveScope;
  sections: ArchiveSection[];
  /** What was deliberately left out, so a restore can say what is missing. */
  omitted: Array<{ namespace: string; reason: string }>;
}

export class ArchiveError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ArchiveError';
  }
}

/* ------------------------------------------------------------------ */
/* Binary                                                             */
/* ------------------------------------------------------------------ */

/**
 * Base64, in chunks.
 *
 * `String.fromCharCode(...bytes)` on a whole file overflows the argument
 * limit and throws on anything of a reasonable size, which is a failure that
 * only appears once someone has real data - the worst time to find it.
 */
export function encodeBase64(bytes: Uint8Array): string {
  const chunk = 0x8000;
  let binary = '';

  for (let offset = 0; offset < bytes.length; offset += chunk) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunk));
  }
  return btoa(binary);
}

export function decodeBase64(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);

  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

/**
 * How a blob travels: tagged, so a restore knows to turn it back.
 *
 * Two tags, because the old one is written into every export made before the
 * rename and `isEncodedBlob` is what a restore uses to tell an attachment from
 * an ordinary object. Renaming it alone would have let every existing backup
 * restore silently with its images and files turned into meaningless objects -
 * the worst shape of failure here, because the restore reports success.
 *
 * The new tag is written; either is read. Nobody ever sees either string.
 */
export interface EncodedBlob {
  __victorBinary: true;
  type: string;
  base64: string;
}

/**
 * The tags written before each rename. Read, never written.
 *
 * Both, because there have been two renames and an export carries whichever
 * tag was current when it was made. `isEncodedBlob` is what a restore uses to
 * tell an attachment from an ordinary object, so a tag that is not recognised
 * does not fail - it restores, reports success, and turns every image and
 * file into a meaningless object.
 */
interface LegacyEncodedBlob {
  __havocBinary?: true;
  __helixBinary?: true;
  type: string;
  base64: string;
}

/**
 * Either tag, for the places that only need the payload.
 *
 * Decoding reads `base64` and `type`, which both shapes carry - so the reader
 * is widened rather than the old tag being cast into the new one. A cast would
 * have claimed the field was there.
 */
export type AnyEncodedBlob = EncodedBlob | LegacyEncodedBlob;

export function isEncodedBlob(value: unknown): value is AnyEncodedBlob {
  if (typeof value !== 'object' || value === null) return false;
  const tagged =
    (value as EncodedBlob).__victorBinary === true ||
    (value as LegacyEncodedBlob).__havocBinary === true ||
    (value as LegacyEncodedBlob).__helixBinary === true;
  return tagged && typeof (value as EncodedBlob).base64 === 'string';
}

export async function encodeBinary(value: Blob | ArrayBuffer): Promise<EncodedBlob> {
  const buffer = value instanceof Blob ? await value.arrayBuffer() : value;
  return {
    __victorBinary: true,
    type: value instanceof Blob ? value.type : 'application/octet-stream',
    base64: encodeBase64(new Uint8Array(buffer)),
  };
}

export function decodeBinary(value: AnyEncodedBlob): Blob {
  return new Blob([decodeBase64(value.base64) as BlobPart], { type: value.type });
}

/* ------------------------------------------------------------------ */
/* Building and parsing                                               */
/* ------------------------------------------------------------------ */

export function buildArchive(
  sections: ArchiveSection[],
  options: { scope: ArchiveScope; omitted?: Archive['omitted']; now?: number },
): Archive {
  return {
    format: ARCHIVE_FORMAT,
    version: ARCHIVE_VERSION,
    createdAt: options.now ?? Date.now(),
    scope: options.scope,
    sections,
    omitted: options.omitted ?? [],
  };
}

export function serialiseArchive(archive: Archive): string {
  return JSON.stringify(archive);
}

/**
 * Read an archive from a file.
 *
 * Every failure names what is wrong with the file rather than saying it is
 * invalid, because the commonest cause is picking the wrong file and the user
 * needs to be able to tell that from a corrupt one.
 */
export function parseArchive(text: string): Archive {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new ArchiveError('That file is not a Victor backup - it is not readable as JSON.');
  }

  if (typeof raw !== 'object' || raw === null) {
    throw new ArchiveError('That file is not a Victor backup.');
  }

  const candidate = raw as Partial<Archive>;

  const known: readonly string[] = [ARCHIVE_FORMAT, ...LEGACY_ARCHIVE_FORMATS];
  if (typeof candidate.format !== 'string' || !known.includes(candidate.format)) {
    throw new ArchiveError('That file is not a Victor backup - it has no Victor backup marker.');
  }

  if (typeof candidate.version !== 'number') {
    throw new ArchiveError('That backup does not say which version it is, so it cannot be read.');
  }

  // Newer archives are refused rather than partially understood. Restoring a
  // shape this code does not know would corrupt quietly and surface later.
  if (candidate.version > ARCHIVE_VERSION) {
    throw new ArchiveError(
      `That backup was written by a newer Victor (version ${candidate.version}, this reads ${ARCHIVE_VERSION}). Update Victor before restoring it.`,
    );
  }

  if (!Array.isArray(candidate.sections)) {
    throw new ArchiveError('That backup has no contents.');
  }

  const sections: ArchiveSection[] = [];
  for (const section of candidate.sections) {
    if (typeof section !== 'object' || section === null) {
      throw new ArchiveError('That backup contains a section Victor cannot read.');
    }
    const { namespace, entries } = section as ArchiveSection;

    // The security property. A crafted archive naming anything else is
    // refused, not ignored: silently dropping it would restore a partial
    // state the user believed was complete.
    if (typeof namespace !== 'string' || !isArchivable(namespace)) {
      throw new ArchiveError(
        `That backup contains "${String(namespace)}", which is not part of Victor. It has not been restored.`,
      );
    }

    if (!Array.isArray(entries)) {
      throw new ArchiveError(`The ${namespace} section of that backup is malformed.`);
    }

    for (const entry of entries) {
      if (!Array.isArray(entry) || entry.length !== 2 || typeof entry[0] !== 'string') {
        throw new ArchiveError(`The ${namespace} section of that backup is malformed.`);
      }
    }

    sections.push({ namespace, entries: entries as Array<[string, unknown]> });
  }

  return {
    format: ARCHIVE_FORMAT,
    version: candidate.version,
    createdAt: typeof candidate.createdAt === 'number' ? candidate.createdAt : 0,
    scope: candidate.scope === 'records-only' ? 'records-only' : 'full',
    sections,
    omitted: Array.isArray(candidate.omitted) ? candidate.omitted : [],
  };
}

/* ------------------------------------------------------------------ */
/* Describing                                                         */
/* ------------------------------------------------------------------ */

export interface ArchiveSummary {
  namespace: ArchivableNamespace;
  label: string;
  items: number;
}

export function summariseArchive(archive: Archive): ArchiveSummary[] {
  return archive.sections.map((section) => ({
    namespace: section.namespace,
    label: ARCHIVABLE[section.namespace],
    items: section.entries.length,
  }));
}

/**
 * What restoring would replace.
 *
 * Computed before anything is written and shown to the user, because restore
 * is not a merge: a namespace in the archive replaces the one in Victor. That
 * is the right behaviour for a backup and the wrong thing to discover
 * afterwards.
 */
export interface RestorePlan {
  namespace: ArchivableNamespace;
  label: string;
  incoming: number;
  existing: number;
  /** Records that exist now and are not in the archive. These are lost. */
  lost: number;
}

export function planRestore(
  archive: Archive,
  existing: Record<string, number>,
): RestorePlan[] {
  return archive.sections.map((section) => {
    const have = existing[section.namespace] ?? 0;
    return {
      namespace: section.namespace,
      label: ARCHIVABLE[section.namespace],
      incoming: section.entries.length,
      existing: have,
      lost: Math.max(0, have - section.entries.length),
    };
  });
}

/** A filename that sorts chronologically and says what it is. */
export function archiveFileName(createdAt: number, scope: ArchiveScope): string {
  const stamp = new Date(createdAt).toISOString().replace(/[:.]/g, '-').slice(0, 19);
  return `helix-backup-${stamp}${scope === 'records-only' ? '-records' : ''}.json`;
}
