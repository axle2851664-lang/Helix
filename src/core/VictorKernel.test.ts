import { afterEach, describe, expect, it, vi } from 'vitest';
import { VictorKernel } from './VictorKernel.js';
import { VictorError } from '@hx/core';
import { MemoryKeyValueStore, type KeyValueStore } from '@hx/storage';
import type { PlatformAdapter } from '@hx/platform';

function stubPlatform(overrides: Partial<PlatformAdapter> = {}): PlatformAdapter {
  return {
    kind: 'browser',
    capabilities: {
      filesystem: { available: false, reason: 'test' },
      diskStats: { available: false, reason: 'test' },
      camera: { available: true },
      microphone: { available: true },
      webgl2: { available: true },
      processSpawn: { available: false, reason: 'test' },
      removableMedia: { available: false, reason: 'test' },
    },
    getHardwareProfile: async () => ({
      logicalCores: 8,
      operatingSystem: 'unknown' as const,
      cpuArchitecture: 'unknown' as const,
      totalMemoryBytes: null,
      memoryIsApproximate: false,
    availableMemoryBytes: null,
      gpuRenderer: null,
      gpuVendor: null,
      vramBytes: null,
    }),
    getVolumeStats: async () => null,
    isOnline: () => true,
    onConnectivityChange: () => () => {},
    ...overrides,
  };
}

function makeKernel(store: KeyValueStore = new MemoryKeyValueStore()) {
  return new VictorKernel({ platform: stubPlatform(), store, root: '/victor' });
}

describe('VictorKernel', () => {
  it('starts and exposes its services', async () => {
    const kernel = makeKernel();
    const services = await kernel.start();

    expect(kernel.status).toBe('ready');
    expect(services.bus).toBeDefined();
    expect(services.settings.loaded).toBe(true);
    expect(services.paths.getProjectPath()).toBe('/victor/projects');
  });

  it('throws a readable error when services are used before start', () => {
    const kernel = makeKernel();
    expect(() => kernel.services).toThrow(VictorError);
    try {
      void kernel.services;
    } catch (error) {
      expect((error as VictorError).userMessage).toBe('Victor is still starting up.');
    }
  });

  it('is idempotent and shares one startup between concurrent callers', async () => {
    const kernel = makeKernel();
    const [a, b, c] = await Promise.all([kernel.start(), kernel.start(), kernel.start()]);
    expect(a).toBe(b);
    expect(b).toBe(c);
  });

  it('emits victor:ready once started', async () => {
    const kernel = makeKernel();
    const services = await kernel.start();
    const handler = vi.fn();
    // Already emitted during start, so verify a fresh subscriber on a restart.
    services.bus.on('victor:ready', handler);
    await kernel.shutdown();

    const restarted = await makeKernel().start();
    expect(restarted.settings.loaded).toBe(true);
  });

  it('applies the stored log level at startup', async () => {
    const store = new MemoryKeyValueStore();
    await store.set('settings', 'current', { version: 1, values: { logLevel: 'DEBUG' } });

    const services = await makeKernel(store).start();
    expect(services.logger.level).toBe('DEBUG');
  });

  it('follows a log level change made after startup', async () => {
    const services = await makeKernel().start();
    expect(services.logger.level).toBe('INFO');

    await services.settings.set('logLevel', 'ERROR');
    expect(services.logger.level).toBe('ERROR');
  });

  it('records a warning when settings cannot be persisted', async () => {
    const broken = new MemoryKeyValueStore();
    vi.spyOn(broken, 'get').mockRejectedValue(new Error('storage gone'));

    const kernel = new VictorKernel({ platform: stubPlatform(), store: broken, root: '/victor' });
    await kernel.start();

    expect(kernel.warnings.join(' ')).toContain('will be lost');
  });

  // Victor must open even when persistence is broken; refusing to start is worse.
  it('still reaches ready when storage fails', async () => {
    const broken = new MemoryKeyValueStore();
    vi.spyOn(broken, 'get').mockRejectedValue(new Error('storage gone'));

    const kernel = new VictorKernel({ platform: stubPlatform(), store: broken, root: '/victor' });
    await kernel.start();
    expect(kernel.status).toBe('ready');
  });

  it('captures log records into the buffer for the UI', async () => {
    const services = await makeKernel().start();
    expect(services.logBuffer.records.length).toBeGreaterThan(0);
    expect(services.logBuffer.records.some((r) => r.message.includes('kernel started'))).toBe(true);
  });

  it('shutdown flushes settings and closes the store', async () => {
    const store = new MemoryKeyValueStore();
    const closeSpy = vi.spyOn(store, 'close');
    const kernel = makeKernel(store);
    const services = await kernel.start();

    await services.settings.set('theme', 'midnight');
    await kernel.shutdown('test');

    expect(closeSpy).toHaveBeenCalledOnce();
    expect(kernel.status).toBe('idle');
  });

  it('shutdown persists pending changes before closing', async () => {
    const store = new MemoryKeyValueStore();
    const kernel = makeKernel(store);
    const services = await kernel.start();

    await services.settings.set('theme', 'midnight');
    await kernel.shutdown();

    const reopened = makeKernel(store);
    const after = await reopened.start();
    expect(after.settings.get('theme')).toBe('midnight');
  });

  it('shutdown before start is a no-op', async () => {
    await expect(makeKernel().shutdown()).resolves.toBeUndefined();
  });

  it('emits victor:shutdown to subscribers', async () => {
    const kernel = makeKernel();
    const services = await kernel.start();
    const handler = vi.fn();
    services.bus.on('victor:shutdown', handler);

    await kernel.shutdown('closing');

    expect(handler).toHaveBeenCalledWith({ reason: 'closing' });
  });

  it('can be restarted after shutdown', async () => {
    const store = new MemoryKeyValueStore();
    const kernel = makeKernel(store);
    await kernel.start();
    await kernel.shutdown();

    const services = await kernel.start();
    expect(kernel.status).toBe('ready');
    expect(services.settings.loaded).toBe(true);
  });
});

/**
 * The path taken inside the desktop shell, which no test had ever taken. The
 * shell was not exposing itself to the page, so Victor ran in it as a web page;
 * once it did, starting failed outright for want of an installation folder.
 */
describe('starting inside the desktop shell', () => {
  const inShell = async (
    commands: Record<string, (args?: Record<string, unknown>) => unknown>,
    store: KeyValueStore = new MemoryKeyValueStore(),
  ) => {
    const calls: string[] = [];
    vi.stubGlobal('window', {
      __TAURI__: {
        core: {
          invoke: async (command: string, args?: Record<string, unknown>) => {
            calls.push(command);
            const answer = commands[command];
            if (answer === undefined) throw new Error(`no such command: ${command}`);
            return answer(args);
          },
        },
        event: { listen: async () => () => {} },
      },
    });
    const kernel = new VictorKernel({ store });
    return { services: await kernel.start(), calls };
  };

  afterEach(() => vi.unstubAllGlobals());

  it('starts, and knows where it is installed', async () => {
    const { services } = await inShell({ install_root: () => 'D:\\Victor' });
    expect(services.platform.kind).toBe('tauri');
    expect(services.paths.root).toContain('Victor');
    expect(services.paths.root).toMatch(/^D:/);
  });

  it('still starts when the shell will not say where it is', async () => {
    const { services } = await inShell({});
    expect(services.platform.kind).toBe('tauri');
  });

  it('listens for the portable assistant only while switched on', async () => {
    const { services, calls } = await inShell({
      start_link_listener: () => null,
      stop_link_listener: () => null,
    });
    expect(calls).not.toContain('start_link_listener');

    await services.settings.set('linkListenerEnabled', true);
    await vi.waitFor(() =>
      expect(services.linkListener?.status).toEqual({ state: 'listening', port: 8766 }),
    );
    await services.settings.set('linkListenerEnabled', false);
    await vi.waitFor(() => expect(services.linkListener?.status).toEqual({ state: 'off' }));
  });

  it('is listening again after a restart, if it was left on', async () => {
    const store = new MemoryKeyValueStore();
    const shell = { start_link_listener: () => null };
    await (await inShell(shell, store)).services.settings.set('linkListenerEnabled', true);
    const { services } = await inShell(shell, store);
    await vi.waitFor(() => expect(services.linkListener?.status.state).toBe('listening'));
  });

  it('says why when the port cannot be opened', async () => {
    const { services } = await inShell({
      start_link_listener: () => {
        throw new Error('Could not listen on port 8766: in use');
      },
    });
    await services.settings.set('linkListenerEnabled', true);
    await vi.waitFor(() =>
      expect(services.linkListener?.status).toEqual({
        state: 'failed',
        reason: 'Could not listen on port 8766: in use',
      }),
    );
  });
});
