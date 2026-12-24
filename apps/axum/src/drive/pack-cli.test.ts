import { describe, expect, it } from 'vitest';

import { USAGE, parseArgs } from './pack-cli.js';

/**
 * Argument parsing, kept a pure function so it is not the one untested part
 * of a command that writes gigabytes to a removable disk.
 */

describe('reading the command line', () => {
  it('takes a destination', () => {
    const args = parseArgs(['--to', '/Volumes/AXUM']);
    expect(args.destination).toBe('/Volumes/AXUM');
    expect(args.error).toBeNull();
  });

  it('takes a label, a version and a host', () => {
    const args = parseArgs([
      '--to',
      '/Volumes/AXUM',
      '--label',
      'AXUM',
      '--version',
      '1.2.3',
      '--base-url',
      'http://localhost:4455',
    ]);
    expect(args).toMatchObject({
      destination: '/Volumes/AXUM',
      driveLabel: 'AXUM',
      appVersion: '1.2.3',
      baseUrl: 'http://localhost:4455',
      error: null,
    });
  });

  it('insists on knowing where the drive is', () => {
    expect(parseArgs([]).error).toContain('--to');
    expect(parseArgs(['--label', 'AXUM']).error).toContain('--to');
  });

  /**
   * `--to --label AXUM` would otherwise make "--label" the destination and
   * write a directory called that, somewhere nobody meant.
   */
  it('refuses a flag whose value is another flag', () => {
    expect(parseArgs(['--to', '--label', 'AXUM']).error).toContain('--to needs a value');
  });

  it('refuses a flag with nothing after it', () => {
    expect(parseArgs(['--to']).error).toContain('needs a value');
  });

  it('refuses an option it does not know, rather than ignoring it', () => {
    const args = parseArgs(['--to', '/Volumes/AXUM', '--forse']);
    expect(args.error).toContain('--forse');
  });

  it('answers for help without needing a destination', () => {
    for (const flag of ['--help', '-h']) {
      const args = parseArgs([flag]);
      expect(args.help).toBe(true);
      expect(args.error).toBeNull();
    }
  });

  /** No label is not the same as an empty label. */
  it('leaves the label unset when it is not given', () => {
    expect(parseArgs(['--to', '/Volumes/AXUM']).driveLabel).toBeNull();
  });

  it('has a version to fall back on', () => {
    expect(parseArgs(['--to', '/Volumes/AXUM']).appVersion).not.toBe('');
  });

  it('tells the reader it can be run again', () => {
    expect(USAGE).toContain('run again');
    expect(USAGE).toContain('--to');
  });
});
