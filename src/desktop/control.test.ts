import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Logger } from '../core/Logger.js';
import { PermissionManager } from '../security/PermissionManager.js';
import { SettingsManager } from '../settings/SettingsManager.js';
import { MemoryKeyValueStore } from '../storage/KeyValueStore.js';
import { allowWithoutAsking, linkComputerControl } from './control.js';

let settings: SettingsManager;
let permissions: PermissionManager;
let stop: ReturnType<typeof vi.fn>;
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

beforeEach(async () => {
  const store = new MemoryKeyValueStore();
  const logger = new Logger('test', { level: 'ERROR', sinks: [] });
  settings = new SettingsManager({ store, logger });
  permissions = new PermissionManager({ store, logger });
  await settings.load();
  await permissions.load();
  stop = vi.fn();
  linkComputerControl({ settings, permissions, stop: stop as unknown as () => void });
});

describe('the computer control switch', () => {
  it('a yes to Chrome is not a yes to the mouse', async () => {
    await permissions.grant('BROWSER_CONTROL');
    await settle();
    expect(settings.get('allowComputerControl')).toBe(true);
    expect(permissions.state('DESKTOP_CONTROL')).toBe('not-granted');
  });

  it('off takes both away and stops him', async () => {
    await permissions.grant('BROWSER_CONTROL');
    await permissions.grant('DESKTOP_CONTROL');
    await settle();
    await settings.set('allowComputerControl', false);
    await settle();
    expect(stop).toHaveBeenCalled();
    expect(permissions.state('BROWSER_CONTROL')).toBe('revoked');
    expect(permissions.state('DESKTOP_CONTROL')).toBe('revoked');
  });

  it('back on returns what it took and nothing that was never given', async () => {
    await permissions.grant('BROWSER_CONTROL');
    await settle();
    await settings.set('allowComputerControl', false);
    await settle();
    await settings.set('allowComputerControl', true);
    await settle();
    expect(permissions.state('BROWSER_CONTROL')).toBe('granted');
    expect(permissions.state('DESKTOP_CONTROL')).toBe('not-granted');
  });
});

describe('not having to ask', () => {
  it('covers the screen, the desktop and Chrome, and nothing that reaches further', async () => {
    await allowWithoutAsking(permissions);
    const granted = permissions.list().filter((entry) => entry.record.state === 'granted').map((entry) => entry.descriptor.id);
    expect(granted.sort()).toEqual(['BROWSER_CONTROL', 'DESKTOP_CONTROL', 'SCREEN_SHARE', 'SCREEN_VIEW']);
    // Sending words to a model is still asked about until the person ends it.
    expect(settings.get('screenSharing')).toBe('ask');
  });

  it('does not overrule a no, or a yes that was taken back', async () => {
    await permissions.deny('BROWSER_CONTROL');
    await permissions.grant('DESKTOP_CONTROL');
    await permissions.revoke('DESKTOP_CONTROL');
    await allowWithoutAsking(permissions);
    expect(permissions.state('BROWSER_CONTROL')).toBe('denied');
    expect(permissions.state('DESKTOP_CONTROL')).toBe('revoked');
  });
});
