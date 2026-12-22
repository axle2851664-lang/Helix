import type { Storage } from './storage.js';
import { asRecordEnvelope, openRecord, sealRecord } from './vault.js';

/**
 * The encrypted-record mechanism, shared by conversations and notes.
 *
 * Both are the same machine: a sealed index, one sealed file per record, and
 * a write order chosen so an interruption leaves the recoverable state. The
 * second caller could have copied the first, and the parts worth copying are
 * exactly the parts worth not duplicating — the ordering rules are three lines
 * each and getting one backwards in one of two places would be invisible until
 * a drive came out mid-write.
 *
 * So this is the factory and the stores are thin bindings over it, which is
 * the shape this project already uses for the event bus, the settings manager
 * and the register.
 *
 * What is *not* shared is anything that knows what a record means: the summary
 * shape, the validation, the directory. Those are supplied, and supplied
 * without defaults — the same rule that keeps one assistant's vocabulary out
 * of the other's.
 */

export interface StoredRecord {
  readonly id: string;
  readonly updatedAt: number;
}

export interface RecordStoreShape<T extends StoredRecord, S extends StoredRecord> {
  /** Directory on the drive, e.g. `conversations`. No trailing slash. */
  readonly directory: string;
  /** What the list screen needs, derived from a whole record. */
  summarise(record: T): S;
  /** Shape-check a parsed record. Never trust what came off disk. */
  isRecord(value: unknown): value is T;
  /** Shape-check a parsed summary. */
  isSummary(value: unknown): value is S;
}

export class RecordStore<T extends StoredRecord, S extends StoredRecord> {
  readonly #storage: Storage;
  readonly #key: CryptoKey;
  readonly #shape: RecordStoreShape<T, S>;

  constructor(storage: Storage, key: CryptoKey, shape: RecordStoreShape<T, S>) {
    this.#storage = storage;
    this.#key = key;
    this.#shape = shape;
  }

  get #indexPath(): string {
    return `${this.#shape.directory}/index.json`;
  }

  #pathFor(id: string): string {
    return `${this.#shape.directory}/${id}.json`;
  }

  /**
   * Every record, newest first.
   *
   * Empty rather than throwing when the index will not open — which happens on
   * a first run, and would also happen if the index were damaged. The records
   * themselves are still on disk in that second case, so nothing is declared
   * lost that is not.
   */
  async list(): Promise<S[]> {
    const parsed = await this.#read(this.#indexPath);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((entry): entry is S => this.#shape.isSummary(entry))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  /** One record, or null when it is missing or will not open. */
  async load(id: string): Promise<T | null> {
    const parsed = await this.#read(this.#pathFor(id));
    return this.#shape.isRecord(parsed) ? parsed : null;
  }

  /**
   * Write a record, then update the index.
   *
   * That order, deliberately. If the process stops between the two, the result
   * is a record on disk that the list does not show — recoverable, and nothing
   * is lost. The other order would leave the list advertising a record that is
   * not there, which is the failure a user actually notices.
   */
  async save(record: T): Promise<void> {
    await this.#write(this.#pathFor(record.id), record);

    const summaries = (await this.list()).filter((entry) => entry.id !== record.id);
    summaries.push(this.#shape.summarise(record));
    await this.#write(this.#indexPath, summaries);
  }

  /**
   * Delete one record: index first, then the file.
   *
   * The opposite order from `save`, for the same reason. Whichever step happens
   * alone should leave the safer state, and a record removed from the list but
   * still on disk is invisible and harmless, where one left in the list after
   * its file is gone is a row that opens onto nothing.
   */
  async forget(id: string): Promise<void> {
    await this.#write(this.#indexPath, (await this.list()).filter((entry) => entry.id !== id));
    await this.#storage.remove(this.#pathFor(id));
  }

  /** Delete every record. Returns how many there were. */
  async wipe(): Promise<number> {
    const summaries = await this.list();
    for (const entry of summaries) await this.#storage.remove(this.#pathFor(entry.id));
    await this.#storage.remove(this.#indexPath);
    return summaries.length;
  }

  /**
   * Roughly how much room these take.
   *
   * Measured from the sealed files, which is what actually occupies the drive,
   * rather than from the plaintext — the two differ by the envelope and the
   * base64, and the figure is compared against a cap on *disk*.
   */
  async sizeBytes(): Promise<number> {
    let total = 0;
    const index = await this.#storage.read(this.#indexPath);
    if (index !== null) total += index.length;
    for (const entry of await this.list()) {
      const raw = await this.#storage.read(this.#pathFor(entry.id));
      if (raw !== null) total += raw.length;
    }
    return total;
  }

  async #read(path: string): Promise<unknown> {
    const raw = await this.#storage.read(path);
    if (raw === null) return null;

    const envelope = asRecordEnvelope(safeParse(raw));
    if (envelope === null) return null;

    const opened = await openRecord(envelope, this.#key);
    return opened === null ? null : safeParse(opened);
  }

  async #write(path: string, value: unknown): Promise<void> {
    const sealed = await sealRecord(JSON.stringify(value), this.#key);
    await this.#storage.write(path, JSON.stringify(sealed));
  }
}

export function safeParse(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}
