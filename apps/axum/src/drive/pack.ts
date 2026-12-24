import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, open, readFile, rename, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import { CARRIED_MODELS, driveConfigJson } from './manifest.js';

/**
 * Putting the models on an actual drive.
 *
 * The manifest says what the drive should carry; this is what makes it true.
 * It is a separate step from everything else because 11 GB over somebody's
 * home connection is not a build step, and because it is the one part of the
 * drive that cannot be reproduced from the repository alone.
 *
 * ## It measures rather than trusts
 *
 * The manifest's sizes are planning figures read off publishers' pages, and
 * they are already known to be approximate: one listing gives the 9B at
 * 6.6 GB and the file itself is 5.68 GB, which is a difference of most of a
 * smaller model. So the config written to the drive records what was
 * **actually downloaded**, byte for byte, and the manifest's numbers are
 * never copied onto a stick. Same rule as everywhere else here — measured
 * beats estimated wherever both exist.
 *
 * ## It verifies before it believes, and the magic bytes are not enough
 *
 * An HTML error page saved as `.gguf` is a perfectly valid file that is not a
 * model, so every file is checked for the GGUF magic. That check alone was
 * the first version and it was not sufficient: **a truncated download keeps
 * its first four bytes**, so a connection that dropped at 2 GB produced a
 * file that passed the magic check and was renamed into place as finished.
 * The drive would have carried a third of a model and said it was whole.
 *
 * So the length is checked against what the host said it was sending, and a
 * short file stays a `.part` so the next run resumes it. The two checks catch
 * different lies: the magic catches a file that was never a model, the length
 * catches a model that never finished arriving.
 *
 * ## The download leaves the host it was asked for
 *
 * The listing and the metadata come from the publisher's own domain, and the
 * file itself is a redirect to a separate CDN host — `us.aws.cdn.hf.co` at
 * the time of writing. Anywhere with a restrictive outbound policy has to
 * allow both, and a policy that allows only the first fails at the redirect
 * with a 403 rather than at the request, which reads as a broken script
 * rather than a blocked host.
 *
 * ## It can be run again
 *
 * Interrupted at 9 GB, running it again resumes rather than restarts: a
 * partial file is continued with a range request, and a complete one is
 * skipped. Anything else would make a flaky connection mean starting over,
 * which on a drive this size means never finishing.
 */

/** Where the weights come from. */
export interface Source {
  /** Matches an id in `CARRIED_MODELS`. */
  readonly id: string;
  /** Repository path on the host. */
  readonly repo: string;
  readonly file: string;
  /**
   * Whether this exact path was confirmed against the host's own listing.
   *
   * All three now are. It was two out of three until the host was actually
   * asked, and the field stays because the next model added will start as an
   * inference too — a wrong path fails as a 404, and whoever runs this should
   * know which lines were a guess before they read the error.
   */
  readonly confirmed: boolean;
  /**
   * The file's SHA-256, as the host reports it.
   *
   * The strongest of the three checks by a long way. The magic bytes catch a
   * file that was never a model and the length catches one that stopped
   * arriving; a hash catches both, plus a file that changed under us and a
   * byte that flipped on the way. Null when the host does not publish one,
   * in which case the weaker checks still apply.
   */
  readonly sha256: string | null;
  /** Size the host reports, for a progress figure before anything is fetched. */
  readonly bytes: number;
}

export const DEFAULT_BASE_URL = 'https://huggingface.co';

export const SOURCES: readonly Source[] = [
  {
    id: 'qwen3.5-0.8b',
    repo: 'unsloth/Qwen3.5-0.8B-GGUF',
    file: 'Qwen3.5-0.8B-Q4_K_M.gguf',
    confirmed: true,
    sha256: 'bd258782e35f7f458f8aced1adc053e6e92e89bc735ba3be89d38a06121dc517',
    bytes: 532_517_120,
  },
  {
    id: 'qwen3.5-4b',
    repo: 'unsloth/Qwen3.5-4B-GGUF',
    file: 'Qwen3.5-4B-Q4_K_M.gguf',
    confirmed: true,
    sha256: '00fe7986ff5f6b463e62455821146049db6f9313603938a70800d1fb69ef11a4',
    bytes: 2_740_937_888,
  },
  {
    id: 'qwen3.5-9b',
    repo: 'unsloth/Qwen3.5-9B-GGUF',
    file: 'Qwen3.5-9B-Q4_K_M.gguf',
    confirmed: true,
    sha256: '03b74727a860a56338e042c4420bb3f04b2fec5734175f4cb9fa853daf52b7e8',
    bytes: 5_680_522_464,
  },
];

export function urlFor(source: Source, baseUrl = DEFAULT_BASE_URL): string {
  return `${baseUrl.replace(/\/$/, '')}/${source.repo}/resolve/main/${source.file}`;
}

/** The first four bytes of every GGUF file. */
export const GGUF_MAGIC = 'GGUF';

/**
 * Is this a model, or is it four bytes of something else?
 *
 * A failed download is rarely an empty file. It is an HTML error page, or a
 * redirect notice, or the first megabyte of a model and then nothing — all of
 * which sit on the drive looking like a model until something tries to load
 * one on a machine with no internet.
 */
export async function looksLikeGguf(path: string): Promise<boolean> {
  let handle;
  try {
    handle = await open(path, 'r');
  } catch {
    return false;
  }
  try {
    const buffer = Buffer.alloc(4);
    const { bytesRead } = await handle.read(buffer, 0, 4, 0);
    return bytesRead === 4 && buffer.toString('latin1') === GGUF_MAGIC;
  } finally {
    await handle.close();
  }
}

export interface PackedModel {
  readonly id: string;
  readonly path: string;
  /** Measured, never taken from the manifest. */
  readonly diskBytes: number;
  readonly action: 'downloaded' | 'resumed' | 'already-there';
}

export interface PackOptions {
  /** The drive's root. Everything is written beneath it. */
  readonly destination: string;
  readonly appVersion: string;
  /**
   * What the drive calls itself.
   *
   * Undefined means "leave whatever is already there", which matters because
   * this is a resumable command: a run interrupted at 9 GB is finished by
   * running it again, and the second run should not have to repeat a label
   * to avoid erasing it. Null means explicitly none.
   */
  readonly driveLabel?: string | null;
  readonly baseUrl?: string;
  readonly sources?: readonly Source[];
  readonly fetcher?: typeof fetch;
  readonly log?: (line: string) => void;
}

export interface PackResult {
  readonly models: readonly PackedModel[];
  readonly configPath: string;
  readonly totalBytes: number;
}

export async function packDrive(options: PackOptions): Promise<PackResult> {
  const fetcher = options.fetcher ?? fetch;
  const log = options.log ?? (() => {});
  const sources = options.sources ?? SOURCES;

  const packed: PackedModel[] = [];

  for (const source of sources) {
    const entry = CARRIED_MODELS.find((model) => model.id === source.id);
    if (entry === undefined) {
      throw new Error(`${source.id} is not in the manifest, so there is nowhere to put it`);
    }

    const target = join(options.destination, entry.path);
    await mkdir(dirname(target), { recursive: true });

    if (await looksLikeGguf(target)) {
      const { size } = await stat(target);
      // Checked on every run, not only after a download. A file that rotted
      // on the drive is exactly what a second run should find.
      if (source.sha256 === null || (await sha256Of(target)) === source.sha256) {
        log(`${entry.label}: already there (${gigabytes(size)})`);
        packed.push({ id: source.id, path: entry.path, diskBytes: size, action: 'already-there' });
        continue;
      }
      log(`${entry.label}: what is on the drive does not match the published hash, fetching again`);
    }

    const action = await download(target, urlFor(source, options.baseUrl), fetcher, log, entry.label);

    /**
     * Checked after writing, not before.
     *
     * The check that matters is whether the file on the drive is a model. A
     * response that looked fine and wrote an error page would pass any check
     * made on the response alone.
     */
    if (!(await looksLikeGguf(target))) {
      throw new Error(
        `${entry.label} downloaded but is not a GGUF file. The URL is probably wrong${
          source.confirmed ? '' : ' — this path was an inference, not confirmed'
        }: ${urlFor(source, options.baseUrl)}`,
      );
    }

    if (source.sha256 !== null) {
      const got = await sha256Of(target);
      if (got !== source.sha256) {
        throw new Error(
          `${entry.label}: the file does not match the published hash. ` +
            `Expected ${source.sha256.slice(0, 12)}…, got ${got.slice(0, 12)}…. ` +
            'Delete it and run this again.',
        );
      }
    }

    const { size } = await stat(target);
    log(`${entry.label}: ${action} (${gigabytes(size)})`);
    packed.push({ id: source.id, path: entry.path, diskBytes: size, action });
  }

  /**
   * The config records measured sizes, so the drive describes itself rather
   * than repeating what the manifest hoped.
   */
  const configPath = join(options.destination, 'config', 'drive.json');
  await mkdir(dirname(configPath), { recursive: true });

  const label =
    options.driveLabel === undefined
      ? await existingLabel(configPath)
      : options.driveLabel;

  const measured = JSON.parse(
    driveConfigJson({ appVersion: options.appVersion, driveLabel: label }),
  ) as { catalogue: { models: Array<{ id: string; diskBytes: number }> } };

  for (const model of measured.catalogue.models) {
    const found = packed.find((entry) => entry.id === model.id);
    if (found !== undefined) model.diskBytes = found.diskBytes;
  }
  // Models the run did not cover are not on the drive, whatever the manifest
  // says, and listing them would have the drive advertise what it lacks.
  measured.catalogue.models = measured.catalogue.models.filter((model) =>
    packed.some((entry) => entry.id === model.id),
  );

  await writeText(configPath, `${JSON.stringify(measured, null, 2)}\n`);

  const totalBytes = packed.reduce((sum, model) => sum + model.diskBytes, 0);
  log(`config written: ${configPath}`);
  return { models: packed, configPath, totalBytes };
}

async function download(
  target: string,
  url: string,
  fetcher: typeof fetch,
  log: (line: string) => void,
  label: string,
): Promise<'downloaded' | 'resumed'> {
  const partial = `${target}.part`;
  const already = await sizeOf(partial);

  /**
   * Resume where it stopped.
   *
   * 11 GB over a home connection will be interrupted. Starting again from
   * zero each time is how a drive never gets packed at all.
   */
  const headers: Record<string, string> = {};
  if (already > 0) {
    headers['range'] = `bytes=${already}-`;
    log(`${label}: resuming from ${gigabytes(already)}`);
  }

  const response = await fetcher(url, { headers });
  if (!response.ok) {
    throw new Error(`${label}: the host answered ${response.status} for ${url}`);
  }
  if (response.body === null) {
    throw new Error(`${label}: the host sent no body for ${url}`);
  }

  // 206 means the range was honoured; 200 means it was not and this is the
  // whole file, so anything already written has to go.
  const resumed = already > 0 && response.status === 206;

  /**
   * How long the whole file should end up.
   *
   * On a 206 the host reports only the bytes it is sending now, so the total
   * is that plus what is already on disk. Null when the host says nothing,
   * which is the one case where the length cannot be checked.
   */
  const claimed = response.headers.get('content-length');
  const expected =
    claimed === null ? null : Number(claimed) + (resumed ? already : 0);

  await pipeline(
    Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]),
    createWriteStream(partial, { flags: resumed ? 'a' : 'w' }),
  );

  /**
   * A short file is a dropped connection, not a finished download.
   *
   * It is deliberately left as a `.part` rather than deleted: the bytes are
   * good as far as they go, and the next run continues from them. Deleting
   * would turn every interruption into starting over.
   */
  const written = await sizeOf(partial);
  if (expected !== null && written !== expected) {
    throw new Error(
      `${label}: the download stopped at ${gigabytes(written)} of ${gigabytes(expected)}. ` +
        'Run this again and it will carry on from there.',
    );
  }

  // Renamed only once it is complete, so an interrupted run never leaves
  // something at the real path that later looks finished.
  await rename(partial, target);
  return resumed ? 'resumed' : 'downloaded';
}

/** The label already on the drive, so a second run does not erase it. */
async function existingLabel(configPath: string): Promise<string | null> {
  try {
    const parsed: unknown = JSON.parse(await readFile(configPath, 'utf8'));
    if (typeof parsed !== 'object' || parsed === null) return null;
    const label = (parsed as Record<string, unknown>)['driveLabel'];
    return typeof label === 'string' ? label : null;
  } catch {
    return null;
  }
}

async function sha256Of(path: string): Promise<string> {
  const hash = createHash('sha256');
  await pipeline(createReadStream(path), hash);
  return hash.digest('hex');
}

async function sizeOf(path: string): Promise<number> {
  try {
    return (await stat(path)).size;
  } catch {
    return 0;
  }
}

async function writeText(path: string, contents: string): Promise<void> {
  await pipeline(Readable.from([contents]), createWriteStream(path));
}

function gigabytes(bytes: number): string {
  return bytes < 1024 ** 3
    ? `${(bytes / 1024 ** 2).toFixed(1)} MB`
    : `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}
