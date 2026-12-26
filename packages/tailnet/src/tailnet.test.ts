import { describe, expect, it, vi } from 'vitest';

import {
  IDLE,
  LOST_DRIVE_REMEDY,
  TailnetSession,
  describeStatus,
} from '@hx/tailnet';
import type { HelperProcess, SessionEffects } from '@hx/tailnet';

/** A helper whose output this test drives line by line. */
function fakeHelper() {
  let emit: (line: string) => void = () => {};
  let exit: (code: number) => void = () => {};
  const written: string[] = [];
  const spawnArgs: unknown[] = [];

  const process: HelperProcess = {
    writeConfig: async (line) => {
      written.push(line);
    },
    exited: new Promise<number>((resolve) => {
      exit = resolve;
    }),
    stop: vi.fn(async () => {
      exit(0);
    }),
  };

  const effects: SessionEffects = {
    spawn: async (onLine) => {
      emit = onLine;
      spawnArgs.push(...[]);
      return process;
    },
    recordResidue: vi.fn(),
  };

  return {
    effects,
    process,
    written,
    line: (value: object) => emit(JSON.stringify(value)),
    raw: (value: string) => emit(value),
    exit: () => exit(0),
  };
}

/**
 * A hostname belonging to no real application, for the same reason the persona
 * mechanism is tested through a vocabulary belonging to nobody: this package is
 * shared, and testing it through one side's values is how a shared package ends
 * up assuming one caller.
 */
const HOSTNAME = 'test-node';

const UP = { kind: 'up', name: HOSTNAME, addrs: ['100.64.0.7'] };

describe('being on a network is not being able to reach the other side', () => {
  /**
   * The property this package exists for. A node can be fully up while the
   * other assistant's machine is asleep, and "my node is up" never implies
   * "the other side answered".
   */
  it('does not claim the peer is reachable just because this node came up', async () => {
    const h = fakeHelper();
    const session = new TailnetSession(h.effects, { hostname: HOSTNAME });
    const started = session.start('tskey-auth-test');
    await Promise.resolve();
    h.line(UP);
    const status = await started;

    expect(status.node).toBe('up');
    expect(status.peer).toBe('unknown');
    expect(describeStatus(status, 'the far side')).toMatch(/has not been tested yet/i);
  });

  /** `unknown` is not a synonym for unreachable, and must not read as one. */
  it('distinguishes not yet tested from not answering', async () => {
    const h = fakeHelper();
    const session = new TailnetSession(h.effects, { hostname: HOSTNAME });
    const started = session.start('k');
    await Promise.resolve();
    h.line(UP);
    await started;

    const silent = session.notePeer('silent');
    expect(describeStatus(silent, 'the far side')).toMatch(/not answering/i);
    expect(describeStatus(silent, 'the far side')).not.toMatch(/not been tested/i);

    const answered = session.notePeer('answered');
    expect(describeStatus(answered, 'the far side')).toMatch(/is answering/i);
  });

  /**
   * A stale "answered" outliving the connection that earned it would be the
   * same lie arriving later, so a peer verdict is refused while the node is
   * down.
   */
  it('refuses a peer verdict while this node is not up', async () => {
    const h = fakeHelper();
    const session = new TailnetSession(h.effects, { hostname: HOSTNAME });
    expect(session.notePeer('answered').peer).toBe('unknown');
  });

  it('forgets that the peer answered once the node goes down', async () => {
    const h = fakeHelper();
    const session = new TailnetSession(h.effects, { hostname: HOSTNAME });
    const started = session.start('k');
    await Promise.resolve();
    h.line(UP);
    await started;
    session.notePeer('answered');

    expect((await session.stop()).peer).toBe('unknown');
  });
});

describe('the auth key never leaves stdin', () => {
  /**
   * On a borrowed computer the process list is readable by every other user on
   * the machine, so a key in argv is a key handed to anyone with a terminal.
   */
  it('hands the key to the config writer and nothing else', async () => {
    const h = fakeHelper();
    const spawn = vi.fn(h.effects.spawn);
    const session = new TailnetSession({ ...h.effects, spawn }, { hostname: HOSTNAME });
    const started = session.start('tskey-auth-secret');
    await Promise.resolve();
    h.line(UP);
    await started;

    expect(JSON.stringify(spawn.mock.calls)).not.toContain('tskey-auth-secret');
    expect(h.written).toHaveLength(1);
    expect(JSON.parse(h.written[0] as string).authKey).toBe('tskey-auth-secret');
  });

  it('always asks for an ephemeral node, so nothing lingers in the device list', async () => {
    const h = fakeHelper();
    const session = new TailnetSession(h.effects, { hostname: HOSTNAME });
    const started = session.start('k');
    await Promise.resolve();
    h.line(UP);
    await started;
    expect(JSON.parse(h.written[0] as string).ephemeral).toBe(true);
  });

  it('fails an empty key without spawning anything', async () => {
    const spawn = vi.fn(async () => null);
    const session = new TailnetSession({ spawn, recordResidue: vi.fn() }, { hostname: HOSTNAME });
    const status = await session.start('');
    expect(status.failure).toBe('no-key');
    expect(spawn).not.toHaveBeenCalled();
  });
});

describe('host residue is recorded before the network is tried', () => {
  /**
   * The ordering matters on both sides: a helper that is killed rather than
   * exiting never runs its own cleanup, and the only record of what to delete
   * is the one this process already holds.
   */
  it('records the state directory as soon as the helper reports it', async () => {
    const h = fakeHelper();
    const session = new TailnetSession(h.effects, { hostname: HOSTNAME });
    const started = session.start('k');
    await Promise.resolve();

    h.line({ kind: 'residue', path: '/tmp/tsnet-abc' });
    expect(h.effects.recordResidue).toHaveBeenCalledWith('/tmp/tsnet-abc');

    h.line(UP);
    expect((await started).stateDirectory).toBe('/tmp/tsnet-abc');
  });

  it('still holds the path after the connection fails', async () => {
    const h = fakeHelper();
    const session = new TailnetSession(h.effects, { hostname: HOSTNAME });
    const started = session.start('k');
    await Promise.resolve();
    h.line({ kind: 'residue', path: '/tmp/tsnet-abc' });
    h.line({ kind: 'error', reason: 'context deadline exceeded' });
    const status = await started;

    expect(status.failure).toBe('tailnet-timeout');
    expect(status.stateDirectory).toBe('/tmp/tsnet-abc');
  });

  it('ignores a residue line with no path', async () => {
    const h = fakeHelper();
    const session = new TailnetSession(h.effects, { hostname: HOSTNAME });
    const started = session.start('k');
    await Promise.resolve();
    h.line({ kind: 'residue', path: '' });
    expect(h.effects.recordResidue).not.toHaveBeenCalled();
    h.line(UP);
    await started;
  });
});

describe('what it will not believe', () => {
  /**
   * An 'up' with no address is not up. Believing it would put AXUM on a network
   * it has no address on, and every send would then fail for a reason the
   * status had already denied.
   */
  it('refuses an up event carrying no address', async () => {
    const h = fakeHelper();
    const session = new TailnetSession(h.effects, { hostname: HOSTNAME });
    const started = session.start('k');
    await Promise.resolve();
    h.line({ kind: 'up', name: HOSTNAME, addrs: [] });
    const status = await started;
    expect(status.node).toBe('failed');
    expect(status.addresses).toEqual([]);
  });

  it('ignores a line it cannot parse rather than reporting a network fault', async () => {
    const h = fakeHelper();
    const session = new TailnetSession(h.effects, { hostname: HOSTNAME });
    const started = session.start('k');
    await Promise.resolve();
    h.raw('not json at all');
    h.raw('null');
    h.line({ kind: 'something-else' });
    expect(session.status.node).toBe('starting');
    h.line(UP);
    expect((await started).node).toBe('up');
  });

  it('reports a helper that dies while starting', async () => {
    const h = fakeHelper();
    const session = new TailnetSession(h.effects, { hostname: HOSTNAME });
    const started = session.start('k');
    await Promise.resolve();
    h.exit();
    expect((await started).failure).toBe('helper-died');
  });

  it('reports a drive with no helper for this machine', async () => {
    const session = new TailnetSession(
      { spawn: async () => null, recordResidue: vi.fn() },
      { hostname: HOSTNAME },
    );
    const status = await session.start('k');
    expect(status.failure).toBe('helper-missing');
    expect(describeStatus(status, 'the far side')).toMatch(/kind of computer/i);
  });
});

describe('failures name a cause the user can act on', () => {
  it('blames the network, not the user, for a blocked guest Wi-Fi', async () => {
    const h = fakeHelper();
    const session = new TailnetSession(h.effects, { hostname: HOSTNAME });
    const started = session.start('k');
    await Promise.resolve();
    h.line({ kind: 'error', reason: 'tailnet did not come up: context deadline exceeded' });
    expect(describeStatus(await started, 'the far side')).toMatch(/guest and corporate Wi-Fi/i);
  });

  /**
   * An unrecognised reason names both likely causes rather than guessing one.
   * Tailscale's error text is not a contract and will change.
   */
  it('names both likely causes when it cannot classify the reason', async () => {
    const h = fakeHelper();
    const session = new TailnetSession(h.effects, { hostname: HOSTNAME });
    const started = session.start('k');
    await Promise.resolve();
    h.line({ kind: 'error', reason: 'something entirely new' });
    const detail = describeStatus(await started, 'the far side');
    expect(detail).toMatch(/revoked/i);
    expect(detail).toMatch(/single-use/i);
  });

  it('says nothing about a network when idle', () => {
    expect(describeStatus(IDLE, 'the far side')).toBe('Not connected to any network.');
  });
});

describe('the lost-drive remedy, corrected', () => {
  /**
   * The plan as approved had this the wrong way round, and the difference is
   * the difference between a revoked key and a usable one. Tailscale's docs are
   * explicit: revoking a key blocks only future use and leaves existing nodes
   * alone; deleting a node does nothing to the key that enrolled it.
   */
  it('names revoking the key as the step that matters', () => {
    expect(LOST_DRIVE_REMEDY[0]).toMatch(/revoke the auth key/i);
    expect(LOST_DRIVE_REMEDY[0]).toMatch(/this is the step that matters/i);
  });

  it('says plainly that removing the device does not revoke the key', () => {
    expect(LOST_DRIVE_REMEDY[1]).toMatch(/does not revoke the key/i);
    expect(LOST_DRIVE_REMEDY[1]).toMatch(/on its own does not help/i);
  });
});
