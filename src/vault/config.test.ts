import { describe, expect, it } from 'vitest';
import { REAL_VAULT, isDemo, realVaultBlocker, vaultMode } from './config.js';

describe('vaultMode', () => {
  /*
    The default used to be an invisible environment fallback whose own
    documentation claimed the opposite. Real is still right; the point
    is that it is now a stored value somebody chose.
  */
  it('is real when the setting says real', () => {
    expect(vaultMode('real')).toBe('real');
  });

  it('is demo only when the setting says demo', () => {
    expect(vaultMode('demo')).toBe('demo');
  });

  it('is real for an unset value rather than silently showing fake data', () => {
    expect(vaultMode(undefined)).toBe('real');
  });

  /*
    A surprise value means the enum validation already failed. Showing a
    demo vault would hide that behind convincing fake documents.
  */
  it('is real for a value that should not exist', () => {
    expect(vaultMode('REAL')).toBe('real');
    expect(vaultMode('nonsense')).toBe('real');
  });

  it('isDemo agrees with it', () => {
    expect(isDemo('demo')).toBe(true);
    expect(isDemo('real')).toBe(false);
    expect(isDemo(undefined)).toBe(false);
  });
});

describe('REAL_VAULT', () => {
  /*
    `roots` lived here and is gone. The folders are the vaultFolders
    setting; a copy here would be a second answer to one question, and
    one of the two would quietly go wrong.
  */
  it('no longer carries a folder list', () => {
    expect(REAL_VAULT).not.toHaveProperty('roots');
  });

  it('still carries the reading limits', () => {
    expect(REAL_VAULT.maxFileBytes).toBeGreaterThan(0);
    expect(REAL_VAULT.ignoredDirectories).toContain('node_modules');
  });
});

describe('realVaultBlocker', () => {
  it('points at Settings when no folder has been chosen', () => {
    expect(realVaultBlocker([])).toContain('Settings');
  });

  it('does not send anyone to edit a source file', () => {
    expect(realVaultBlocker([])).not.toContain('config.ts');
  });

  it('is silent once there is a folder', () => {
    expect(realVaultBlocker(['C:/Users/x/Notes'])).toBeNull();
  });
});
