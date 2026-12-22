import { describe, expect, it, vi } from 'vitest';

import { describe as say, linkStatus, startLink, stopLink, toStatus } from './link.js';

describe('reading what the helper said', () => {
  it('takes a state it knows', () => {
    expect(toStatus({ state: 'up', name: 'victor.tail1234.ts.net' })).toEqual({
      state: 'up',
      name: 'victor.tail1234.ts.net',
    });
  });

  /**
   * The panel decides what to show from this value. A state it has no
   * case for would render as nothing at all, which looks like the
   * feature quietly not existing.
   */
  it('turns a state it does not know into a failure', () => {
    expect(toStatus({ state: 'wobbling' }).state).toBe('failed');
    expect(toStatus(null).state).toBe('failed');
    expect(toStatus({ state: 42 }).state).toBe('failed');
  });

  it('drops fields that are not strings', () => {
    expect(toStatus({ state: 'up', name: 7, authUrl: {} })).toEqual({ state: 'up' });
  });
});

describe('saying it in words', () => {
  it('names the machine once it is on', () => {
    expect(say({ state: 'up', name: 'victor.tail1.ts.net' })).toMatch(/victor\.tail1\.ts\.net/);
  });

  it('still says something sensible with no name', () => {
    expect(say({ state: 'up' })).toMatch(/private network/i);
  });

  it('asks for the approval when one is needed', () => {
    expect(say({ state: 'needs-login' })).toMatch(/approve/i);
  });

  /** The helper's own words are better than a generic failure. */
  it('passes the helper\u2019s explanation through', () => {
    expect(say({ state: 'unreachable', detail: 'No internet on this machine.' })).toBe(
      'No internet on this machine.',
    );
  });

  it('never returns an empty string', () => {
    const states = ['off', 'starting', 'needs-login', 'up', 'unreachable', 'stopped', 'failed'];
    for (const state of states) {
      expect(say({ state } as never).length).toBeGreaterThan(0);
    }
  });
});

describe('in a browser, where there is no helper', () => {
  /**
   * The module resolving is not the test. `@tauri-apps/api` is in
   * node_modules in a browser build too, and calling through it there
   * throws an internal error that would be shown as if Victor were
   * broken. This caught exactly that.
   */
  it('says it is off rather than reporting a fault', async () => {
    expect(await startLink(8421)).toMatchObject({ state: 'off' });
    expect(await linkStatus()).toMatchObject({ state: 'off' });
  });

  it('does not reach for the desktop at all', async () => {
    await expect(stopLink()).resolves.toBeUndefined();
  });
});

describe('talking to the helper', () => {
  it('passes the port Victor is actually listening on', async () => {
    const invoke = vi.fn().mockResolvedValue({ state: 'starting' });

    await startLink(8421, invoke);

    expect(invoke).toHaveBeenCalledWith('link_start', { localPort: 8421 });
  });

  it('reports a refusal instead of throwing', async () => {
    const invoke = vi.fn().mockRejectedValue(new Error('no helper in this build'));

    const status = await startLink(8421, invoke);

    expect(status).toMatchObject({ state: 'failed', detail: 'no helper in this build' });
  });

  it('treats an unreadable status as off rather than broken', async () => {
    const invoke = vi.fn().mockRejectedValue(new Error('nope'));
    expect(await linkStatus(invoke)).toEqual({ state: 'off' });
  });

  /** Stopping something that is not running is not worth reporting. */
  it('says nothing when stopping fails', async () => {
    const invoke = vi.fn().mockRejectedValue(new Error('not running'));
    await expect(stopLink(invoke)).resolves.toBeUndefined();
  });
});
