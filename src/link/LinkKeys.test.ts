import { Logger } from '@hx/core';
import { fingerprint, importLinkKey, macIsValid, newLinkKey, signEnvelope, LINK_VERSION } from '@hx/link';
import { MemoryKeyValueStore } from '@hx/storage';
import { beforeEach, describe, expect, it } from 'vitest';

import { LinkKeys } from './LinkKeys.js';

let store: MemoryKeyValueStore;
let logged: string[];
let keys: LinkKeys;

beforeEach(() => {
  store = new MemoryKeyValueStore();
  logged = [];
  const logger = new Logger('test', {
    level: 'DEBUG',
    sinks: [{ write: (entry) => logged.push(JSON.stringify(entry)) }],
  });
  keys = new LinkKeys({ store, logger });
});

describe('keeping the shared key', () => {
  it('starts unpaired', async () => {
    expect(await keys.get()).toBeNull();
    expect(await keys.paired()).toBe(false);
  });

  it('keeps a key and gives it back as bytes', async () => {
    const key = newLinkKey();
    await keys.set(key);

    expect(await keys.get()).toEqual(key);
    expect(await keys.paired()).toBe(true);
  });

  /**
   * A `Uint8Array` serialises to an object with numeric keys and reads back
   * empty, which looks like never having been paired rather than like a bug.
   */
  it('survives being written as JSON', async () => {
    const key = newLinkKey();
    await keys.set(key);

    const round = JSON.parse(JSON.stringify(Object.fromEntries(await store.entries('link-identity'))));
    expect(new Uint8Array(round['shared-key'] as number[])).toEqual(key);
  });

  it('forgets on request', async () => {
    await keys.set(newLinkKey());
    await keys.forget();
    expect(await keys.get()).toBeNull();
  });

  /** Refusing beats handing half a key to a check that fails opaquely. */
  it('treats a stored value that is not bytes as unpaired', async () => {
    for (const rubbish of ['not bytes', [1, 2, 'three'], [1, 999], [], null]) {
      await store.set('link-identity', 'shared-key', rubbish);
      expect(await keys.get()).toBeNull();
    }
  });
});

describe('what it does not write down', () => {
  /** The key is never logged, nor anything derived from it. */
  it('keeps the key out of the log', async () => {
    const key = newLinkKey();
    await keys.set(key);
    await keys.get();
    await keys.forget();

    const everything = logged.join('\n');
    expect(everything).not.toContain([...key].join(','));
    expect(everything).not.toContain([...key.slice(0, 8)].join(','));
    // It does say that something happened, which is the point of a log.
    expect(everything).toContain('Paired');
  });

  /**
   * The settings schema says in capitals that secrets are never added to it.
   * This lives in its own namespace for that reason, and the test is what
   * keeps it there.
   */
  it('stays out of the settings namespace', async () => {
    await keys.set(newLinkKey());
    expect(await store.keys('settings')).toEqual([]);
    expect(await store.keys('link-identity')).toEqual(['shared-key']);
  });
});

describe('the two sides agree', () => {
  /**
   * The property the whole pairing screen rests on. Both machines show six
   * characters and a person compares them; if the two sides computed them
   * differently, two identical keys would disagree and the alarm would fire
   * for every correct pairing.
   */
  it('computes the same fingerprint from the same key', async () => {
    const key = newLinkKey();
    await keys.set(key);

    const here = await fingerprint((await keys.get()) as Uint8Array);
    const there = await fingerprint(key);
    expect(here).toBe(there);
  });

  it('computes different fingerprints from different keys', async () => {
    await keys.set(newLinkKey());
    const here = await fingerprint((await keys.get()) as Uint8Array);
    expect(here).not.toBe(await fingerprint(newLinkKey()));
  });

  /**
   * And the stored key actually verifies what the other side signs — which
   * is what pairing was for. Keeping bytes that match is necessary and not
   * sufficient.
   */
  it('verifies an envelope the other side signed with its copy', async () => {
    const key = newLinkKey();
    await keys.set(key);

    const envelope = await signEnvelope(
      {
        v: LINK_VERSION,
        id: 'e1',
        from: 'axum',
        to: 'victor',
        issued: Date.now(),
        nonce: 'n1',
        scope: 'notes.write',
        kind: 'data',
        body: { id: 'note-1' },
      },
      await importLinkKey(key),
    );

    const held = await importLinkKey((await keys.get()) as Uint8Array);
    expect(await macIsValid(envelope, held)).toBe(true);
  });

  it('does not verify one signed before it was re-paired', async () => {
    const old = newLinkKey();
    const envelope = await signEnvelope(
      {
        v: LINK_VERSION,
        id: 'e1',
        from: 'axum',
        to: 'victor',
        issued: Date.now(),
        nonce: 'n1',
        scope: 'notes.write',
        kind: 'data',
        body: {},
      },
      await importLinkKey(old),
    );

    await keys.set(newLinkKey());
    const held = await importLinkKey((await keys.get()) as Uint8Array);
    expect(await macIsValid(envelope, held)).toBe(false);
  });
});
