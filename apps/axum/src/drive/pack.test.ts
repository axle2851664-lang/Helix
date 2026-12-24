import { createServer, type Server } from 'node:http';
import { mkdtemp, readFile, readdir, stat, writeFile, mkdir } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createHash } from 'node:crypto';

import { CARRIED_MODELS } from './manifest.js';
import { GGUF_MAGIC, SOURCES, looksLikeGguf, packDrive, urlFor } from './pack.js';
import type { Source } from './pack.js';

/**
 * The packing script, run for real against a local host.
 *
 * Nothing here is mocked except the host itself: real files, real streams,
 * real range requests, real resume. The download step is the part that cannot
 * be exercised against the actual publisher from here, so it is exercised
 * against something that behaves like one — which is the difference between a
 * script that has been tested and a script that has been written.
 */

/** A file that is a plausible GGUF: the magic, then padding. */
function gguf(bytes: number): Buffer {
  const body = Buffer.alloc(bytes, 0x41);
  body.write(GGUF_MAGIC, 0, 'latin1');
  return body;
}

const SIZES: Record<string, number> = {
  'Qwen3.5-0.8B-Q4_K_M.gguf': 4096,
  'Qwen3.5-4B-Q4_K_M.gguf': 8192,
  'Qwen3.5-9B-Q4_K_M.gguf': 16384,
};

let server: Server;
let baseUrl: string;
let drive: string;
let served: Map<string, Buffer>;
/** Set to cut a response short, to imitate a dropped connection. */
let truncateAt: number | null;
let requests: Array<{ url: string; range: string | undefined }>;

beforeEach(async () => {
  drive = await mkdtemp(join(tmpdir(), 'axum-drive-'));
  truncateAt = null;
  requests = [];
  served = new Map(
    Object.entries(SIZES).map(([file, size]) => [file, gguf(size)]),
  );

  server = createServer((request, response) => {
    const file = (request.url ?? '').split('/').pop() ?? '';
    requests.push({ url: request.url ?? '', range: request.headers.range });

    const body = served.get(file);
    if (body === undefined) {
      response.writeHead(404);
      response.end('not found');
      return;
    }

    const range = request.headers.range;
    const from = range === undefined ? 0 : Number(/bytes=(\d+)-/.exec(range)?.[1] ?? 0);
    const slice = body.subarray(from);

    /**
     * A dropped connection, imitated honestly.
     *
     * The header promises the whole remainder and the socket then stops
     * early. An earlier version of this set `content-length` to the short
     * length, which is a server serving a small file rather than a transfer
     * that failed — and the script was right to accept it.
     */
    response.writeHead(from > 0 ? 206 : 200, { 'content-length': String(slice.length) });
    if (truncateAt === null) {
      response.end(slice);
      return;
    }
    /**
     * Dropped mid-transfer, not before it started.
     *
     * The bytes are flushed and the socket is cut a tick later, so the
     * client has a response and a partly-read body — which is what a real
     * connection failing at 2 GB looks like. Destroying immediately instead
     * fails the request outright, which is a different fault with a
     * different right answer (nothing written, start again).
     */
    response.write(slice.subarray(0, truncateAt), () => {
      setTimeout(() => response.destroy(), 20);
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

/**
 * The sources as these tests use them: the real repositories and filenames,
 * with the published hashes removed.
 *
 * The local host serves stand-ins rather than the publisher's files, so the
 * real hashes would fail every case here and prove nothing about the logic.
 * Hash checking gets its own tests below, against a hash of what is actually
 * being served.
 */
const unhashed: readonly Source[] = SOURCES.map((source) => ({ ...source, sha256: null }));

const pack = (sources: readonly Source[] = unhashed) =>
  packDrive({ destination: drive, appVersion: '0.1.0', driveLabel: 'AXUM', baseUrl, sources });

describe('packing a drive', () => {
  it('fetches every model and writes a config', async () => {
    const result = await pack();

    expect(result.models).toHaveLength(SOURCES.length);
    expect(result.models.every((model) => model.action === 'downloaded')).toBe(true);
    for (const model of result.models) {
      expect(await looksLikeGguf(join(drive, model.path))).toBe(true);
    }
    expect(await readFile(result.configPath, 'utf8')).toContain('"formatVersion": 1');
  });

  /**
   * The point of measuring. One listing gives the 9B at 6.6 GB and the file
   * is 5.68 GB, so a config repeating the manifest would describe a drive
   * that does not exist.
   */
  it('records the size it actually downloaded, not the manifest\u2019s', async () => {
    const result = await pack();
    const config = JSON.parse(await readFile(result.configPath, 'utf8')) as {
      catalogue: { models: Array<{ id: string; diskBytes: number }> };
    };

    for (const model of config.catalogue.models) {
      const onDisk = result.models.find((packed) => packed.id === model.id);
      expect(model.diskBytes).toBe(onDisk?.diskBytes);

      // And it is genuinely not the planning figure.
      const planned = CARRIED_MODELS.find((entry) => entry.id === model.id);
      expect(model.diskBytes).not.toBe(planned?.diskBytes);
    }
  });

  it('leaves no part-files behind', async () => {
    await pack();
    const files = await readdir(join(drive, 'models'));
    expect(files.some((name) => name.endsWith('.part'))).toBe(false);
  });

  it('skips what is already there when run again', async () => {
    await pack();
    const second = await pack();
    expect(second.models.every((model) => model.action === 'already-there')).toBe(true);
  });
});

describe('an interrupted download', () => {
  /**
   * 11 GB over a home connection will be interrupted. Starting from zero each
   * time is how a drive never gets packed at all.
   */
  it('resumes from where it stopped rather than starting again', async () => {
    truncateAt = 2048;
    await expect(pack()).rejects.toThrow();

    // Something partial is on disk, and the real path holds nothing.
    const partial = join(drive, 'models', 'qwen3.5-0.8b-q4_k_m.gguf.part');
    expect((await stat(partial)).size).toBe(2048);

    truncateAt = null;
    requests = [];
    const result = await pack();

    expect(result.models[0]?.action).toBe('resumed');
    expect(requests[0]?.range).toBe('bytes=2048-');
    expect(result.models[0]?.diskBytes).toBe(SIZES['Qwen3.5-0.8B-Q4_K_M.gguf']);
    expect(await looksLikeGguf(join(drive, result.models[0]!.path))).toBe(true);
  });

  /**
   * A half-written file must never sit at the real path looking finished.
   * It is renamed into place only once complete.
   */
  it('never leaves a partial file where a finished one belongs', async () => {
    truncateAt = 2048;
    await expect(pack()).rejects.toThrow();

    const target = join(drive, 'models', 'qwen3.5-0.8b-q4_k_m.gguf');
    await expect(stat(target)).rejects.toThrow();
  });
});

describe('what it refuses to believe', () => {
  /**
   * A failed download is rarely an empty file. An HTML error page saved as
   * `.gguf` is a valid file that is not a model, and it would sit on the
   * drive looking right until someone tried to load it with no internet.
   */
  it('rejects an error page saved under a model\u2019s name', async () => {
    served.set('Qwen3.5-0.8B-Q4_K_M.gguf', Buffer.from('<html>Not found</html>'));
    await expect(pack()).rejects.toThrow(/not a GGUF file/);
  });

  it('says when a path was a guess rather than confirmed', async () => {
    served.delete('Qwen3.5-0.8B-Q4_K_M.gguf');
    await expect(pack()).rejects.toThrow(/404/);
  });

  /**
   * The fixtures here are not the published files, so the real hashes would
   * fail every test. The sources are reduced to unconfirmed, hashless ones
   * for these cases — which is also the shape a newly added model has before
   * anyone has checked it.
   */
  it('still rejects a wrong file when no hash is published', async () => {
    served.set('Qwen3.5-4B-Q4_K_M.gguf', Buffer.from('nope'));
    await expect(pack()).rejects.toThrow(/not a GGUF file/);
  });

  it('refuses a source that the manifest has no place for', async () => {
    const stray: Source = {
      id: 'not-carried',
      repo: 'x/y',
      file: 'z.gguf',
      confirmed: false,
      sha256: null,
      bytes: 1,
    };
    await expect(
      packDrive({ destination: drive, appVersion: '0.1.0', baseUrl, sources: [stray] }),
    ).rejects.toThrow(/not in the manifest/);
  });

  /** A file of the right size that is not a model is still not a model. */
  it('does not accept a plausible file that lacks the magic bytes', async () => {
    const target = join(drive, 'models', 'qwen3.5-0.8b-q4_k_m.gguf');
    await mkdir(join(drive, 'models'), { recursive: true });
    await writeFile(target, Buffer.alloc(4096, 0x41));
    expect(await looksLikeGguf(target)).toBe(false);
  });
});

describe('running it a second time', () => {
  /**
   * This is a resumable command: a run interrupted at 9 GB is finished by
   * running it again. Having to repeat the label to avoid erasing it would
   * be a trap, and the first version had it.
   */
  it('keeps the label when the second run does not give one', async () => {
    await packDrive({
      destination: drive,
      appVersion: '0.1.0',
      driveLabel: 'AXUM',
      baseUrl,
      sources: unhashed,
    });
    const again = await packDrive({
      destination: drive,
      appVersion: '0.1.0',
      baseUrl,
      sources: unhashed,
    });

    const config = JSON.parse(await readFile(again.configPath, 'utf8')) as { driveLabel: string };
    expect(config.driveLabel).toBe('AXUM');
  });

  it('changes the label when the second run does give one', async () => {
    await packDrive({
      destination: drive,
      appVersion: '0.1.0',
      driveLabel: 'AXUM',
      baseUrl,
      sources: unhashed,
    });
    const again = await packDrive({
      destination: drive,
      appVersion: '0.1.0',
      driveLabel: 'SPARE',
      baseUrl,
      sources: unhashed,
    });

    const config = JSON.parse(await readFile(again.configPath, 'utf8')) as { driveLabel: string };
    expect(config.driveLabel).toBe('SPARE');
  });

  it('clears it when asked to explicitly', async () => {
    await packDrive({
      destination: drive,
      appVersion: '0.1.0',
      driveLabel: 'AXUM',
      baseUrl,
      sources: unhashed,
    });
    const again = await packDrive({
      destination: drive,
      appVersion: '0.1.0',
      driveLabel: null,
      baseUrl,
      sources: unhashed,
    });

    const config = JSON.parse(await readFile(again.configPath, 'utf8')) as {
      driveLabel: string | null;
    };
    expect(config.driveLabel).toBeNull();
  });
});

describe('the config describes the drive, not the plan', () => {
  it('lists only what was actually packed', async () => {
    const one = unhashed.filter((source) => source.id === 'qwen3.5-4b');
    const result = await packDrive({
      destination: drive,
      appVersion: '0.1.0',
      baseUrl,
      sources: one,
    });

    const config = JSON.parse(await readFile(result.configPath, 'utf8')) as {
      catalogue: { models: Array<{ id: string }> };
    };
    expect(config.catalogue.models.map((model) => model.id)).toEqual(['qwen3.5-4b']);
  });

  it('builds the url from the repository and file name', () => {
    expect(urlFor(SOURCES[2]!, 'https://example.test/')).toBe(
      'https://example.test/unsloth/Qwen3.5-9B-GGUF/resolve/main/Qwen3.5-9B-Q4_K_M.gguf',
    );
  });

  /** All three were checked against the host's own listing in the end. */
  it('records that every path was confirmed, and carries its hash', () => {
    for (const source of SOURCES) {
      expect(source.confirmed).toBe(true);
      expect(source.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(source.bytes).toBeGreaterThan(0);
    }
  });
});

describe('the published hash', () => {
  const hashOf = (body: Buffer) => createHash('sha256').update(body).digest('hex');

  it('accepts a file that matches', async () => {
    const source = { ...SOURCES[0]!, sha256: hashOf(served.get(SOURCES[0]!.file)!) };
    const result = await packDrive({
      destination: drive,
      appVersion: '0.1.0',
      baseUrl,
      sources: [source],
    });
    expect(result.models[0]?.action).toBe('downloaded');
  });

  /**
   * The strongest of the three checks. The magic catches a file that was
   * never a model, the length catches one that stopped arriving; a hash
   * catches both, plus a file that changed under us.
   */
  it('refuses a file that does not match, however plausible it looks', async () => {
    const source = { ...SOURCES[0]!, sha256: 'f'.repeat(64) };
    await expect(
      packDrive({ destination: drive, appVersion: '0.1.0', baseUrl, sources: [source] }),
    ).rejects.toThrow(/does not match the published hash/);
  });

  /** A file that rotted on the drive is what a second run should find. */
  it('re-fetches when what is already there no longer matches', async () => {
    const source = { ...SOURCES[0]!, sha256: hashOf(served.get(SOURCES[0]!.file)!) };
    const options = { destination: drive, appVersion: '0.1.0', baseUrl, sources: [source] };
    await packDrive(options);

    const target = join(drive, CARRIED_MODELS[0]!.path);
    const rotted = gguf(SIZES[SOURCES[0]!.file]!);
    rotted.write('XX', 100, 'latin1');
    await writeFile(target, rotted);

    const again = await packDrive(options);
    expect(again.models[0]?.action).toBe('downloaded');
  });
});
