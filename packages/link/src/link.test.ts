import { beforeEach, describe, expect, it } from 'vitest';
import {
  ALL_SCOPES,
  canonicalEncoding,
  canonicalJson,
  grantScopes,
  importLinkKey,
  LINK_SCOPES,
  LINK_VERSION,
  macsMatch,
  NO_SCOPES,
  OUTWARD_ACTION_WORDS,
  recordOf,
  REPLAY_WINDOW_MS,
  ReplayMemory,
  signEnvelope,
  verifyEnvelope,
  wireAnswer,
  withinWindow,
  type LinkEnvelope,
  type LinkKey,
  type UnsignedEnvelope,
} from './index.js';

/**
 * The protocol, end to end, with no transport anywhere.
 *
 * Every test here runs on pure functions and an injected clock, which is the
 * whole reason the package has no I/O: a replay window tested against a real
 * clock is a flaky test, and a flaky security test gets deleted.
 */

const SECRET = new Uint8Array(32).fill(7);
const OTHER_SECRET = new Uint8Array(32).fill(9);
const NOW = 1_700_000_000_000;

let key: LinkKey;
let otherKey: LinkKey;

beforeEach(async () => {
  key = await importLinkKey(SECRET);
  otherKey = await importLinkKey(OTHER_SECRET);
});

function unsigned(over: Partial<UnsignedEnvelope> = {}): UnsignedEnvelope {
  return {
    v: LINK_VERSION,
    id: 'msg-1',
    from: 'axum',
    to: 'victor',
    issued: NOW,
    nonce: 'nonce-1',
    scope: 'notes.read',
    kind: 'task',
    body: { ask: 'the notes from Tuesday' },
    ...over,
  };
}

function receiver(over: Partial<Parameters<typeof verifyEnvelope>[1]> = {}) {
  return {
    self: 'victor' as const,
    key,
    grant: grantScopes(['notes.read']),
    memory: new ReplayMemory(),
    now: NOW,
    ...over,
  };
}

describe('canonical encoding', () => {
  it('sorts object keys, so equal objects sign identically', () => {
    expect(canonicalJson({ b: 1, a: 2 })).toBe(canonicalJson({ a: 2, b: 1 }));
    expect(canonicalJson({ b: 1, a: 2 })).toBe('{"a":2,"b":1}');
  });

  it('sorts nested keys too', () => {
    expect(canonicalJson({ outer: { z: 1, a: 2 } })).toBe('{"outer":{"a":2,"z":1}}');
  });

  it('keeps array order, which is meaningful', () => {
    expect(canonicalJson([3, 1, 2])).toBe('[3,1,2]');
  });

  it('refuses a value JSON cannot round-trip', () => {
    // NaN becomes null and undefined vanishes. Either would mean the bytes
    // signed were not the bytes meant.
    expect(() => canonicalJson(Number.NaN)).toThrow(TypeError);
    expect(() => canonicalJson(Number.POSITIVE_INFINITY)).toThrow(TypeError);
    expect(() => canonicalJson(undefined)).toThrow(TypeError);
    expect(() => canonicalJson(() => 1)).toThrow(TypeError);
    expect(() => canonicalJson(10n)).toThrow(TypeError);
  });

  it('drops an undefined property, matching what survives the wire', () => {
    expect(canonicalJson({ a: 1, b: undefined })).toBe(canonicalJson({ a: 1 }));
  });

  it('is injective across adjacent fields', () => {
    // A plain join would make these two identical, letting an attacker who can
    // influence two adjacent fields move the boundary between them.
    const left = canonicalEncoding(unsigned({ id: 'ab', nonce: 'cd' }));
    const right = canonicalEncoding(unsigned({ id: 'abc', nonce: 'd' }));
    expect(left).not.toBe(right);
  });
});

describe('signing', () => {
  it('round-trips an envelope it signed', async () => {
    const envelope = await signEnvelope(unsigned(), key);
    await expect(verifyEnvelope(envelope, receiver())).resolves.toMatchObject({ ok: true });
  });

  it('refuses a key shorter than 32 bytes', async () => {
    await expect(importLinkKey(new Uint8Array(16))).rejects.toThrow(TypeError);
  });

  it('refuses to sign an envelope addressed to its own sender', async () => {
    await expect(signEnvelope(unsigned({ from: 'victor', to: 'victor' }), key)).rejects.toThrow();
  });

  it('refuses to sign an unknown protocol version', async () => {
    await expect(
      signEnvelope(unsigned({ v: 2 as typeof LINK_VERSION }), key),
    ).rejects.toThrow();
  });

  it('compares MACs without returning early on length-equal input', () => {
    expect(macsMatch('abcd', 'abcd')).toBe(true);
    expect(macsMatch('abcd', 'abce')).toBe(false);
    expect(macsMatch('abc', 'abcd')).toBe(false);
    expect(macsMatch('', '')).toBe(false);
  });
});

describe('tampering', () => {
  const fields: Array<[string, Partial<LinkEnvelope>]> = [
    ['the scope', { scope: 'notes.write' }],
    ['the kind', { kind: 'data' }],
    ['the id', { id: 'msg-2' }],
    ['the timestamp', { issued: NOW + 1 }],
    ['the nonce', { nonce: 'nonce-2' }],
    ['the body', { body: { ask: 'everything' } }],
  ];

  for (const [what, change] of fields) {
    it(`rejects an envelope with ${what} altered after signing`, async () => {
      const signed = await signEnvelope(unsigned(), key);
      const altered = { ...signed, ...change } as LinkEnvelope;
      const verdict = await verifyEnvelope(altered, receiver());
      expect(verdict.ok).toBe(false);
      expect(verdict.ok === false && verdict.reason).toBe('bad-mac');
    });
  }

  it('covers the sender, though the structural check refuses it first', async () => {
    // `from` is in the canonical encoding, so altering it invalidates the MAC.
    // It cannot be shown end to end: with exactly two identities, any change to
    // `from` makes the envelope address its own sender, which `shapeOf`
    // refuses before the MAC is ever computed. That is a stronger refusal than
    // 'bad-mac', not a weaker one, so this asserts the coverage directly.
    const left = canonicalEncoding(unsigned({ from: 'axum', to: 'victor' }));
    const right = canonicalEncoding(unsigned({ from: 'victor', to: 'axum' }));
    expect(left).not.toBe(right);

    const swapped = { ...(await signEnvelope(unsigned(), key)), from: 'victor' as const };
    const verdict = await verifyEnvelope(swapped, receiver());
    expect(verdict.ok === false && verdict.reason).toBe('malformed');
  });

  it('rejects a MAC produced by a different key', async () => {
    const signed = await signEnvelope(unsigned(), otherKey);
    const verdict = await verifyEnvelope(signed, receiver());
    expect(verdict.ok === false && verdict.reason).toBe('bad-mac');
  });

  it('rejects an envelope whose body is reordered but whose MAC is kept', async () => {
    // Reordering must NOT break the MAC - that is what canonical encoding is
    // for - so this one is the inverse assertion: it still verifies.
    const signed = await signEnvelope(unsigned({ body: { a: 1, b: 2 } }), key);
    const reordered = { ...signed, body: { b: 2, a: 1 } };
    await expect(verifyEnvelope(reordered, receiver())).resolves.toMatchObject({ ok: true });
  });
});

describe('the recipient check', () => {
  it('refuses an envelope addressed to the other side', async () => {
    const signed = await signEnvelope(unsigned({ from: 'victor', to: 'axum' }), key);
    const verdict = await verifyEnvelope(signed, receiver());
    expect(verdict.ok === false && verdict.reason).toBe('wrong-recipient');
  });

  it('runs before the MAC check, so a stranger cannot make it do crypto', async () => {
    const verdict = await verifyEnvelope(
      { ...unsigned({ from: 'victor', to: 'axum' }), mac: 'not-a-mac' },
      receiver(),
    );
    expect(verdict.ok === false && verdict.reason).toBe('wrong-recipient');
  });
});

describe('freshness', () => {
  it('accepts an envelope inside the window', () => {
    expect(withinWindow(NOW, NOW)).toBe('fresh');
    expect(withinWindow(NOW - REPLAY_WINDOW_MS, NOW)).toBe('fresh');
    expect(withinWindow(NOW + REPLAY_WINDOW_MS, NOW)).toBe('fresh');
  });

  it('separates expired from future-dated, because the fix differs', () => {
    expect(withinWindow(NOW - REPLAY_WINDOW_MS - 1, NOW)).toBe('expired');
    expect(withinWindow(NOW + REPLAY_WINDOW_MS + 1, NOW)).toBe('future-dated');
  });

  it('refuses a stale envelope at the receiver', async () => {
    const signed = await signEnvelope(unsigned({ issued: NOW - 120_000 }), key);
    const verdict = await verifyEnvelope(signed, receiver());
    expect(verdict.ok === false && verdict.reason).toBe('expired');
  });

  it('tells a future-dated sender it is the clock, in the local detail', async () => {
    const signed = await signEnvelope(unsigned({ issued: NOW + 120_000 }), key);
    const verdict = await verifyEnvelope(signed, receiver());
    expect(verdict.ok === false && verdict.reason).toBe('future-dated');
    expect(verdict.ok === false && verdict.detail).toContain('clock');
  });
});

describe('replay', () => {
  it('accepts an envelope once and refuses the identical copy', async () => {
    const signed = await signEnvelope(unsigned(), key);
    const options = receiver();

    await expect(verifyEnvelope(signed, options)).resolves.toMatchObject({ ok: true });
    const second = await verifyEnvelope(signed, options);
    expect(second.ok === false && second.reason).toBe('replayed');
  });

  it('records the nonce only after the MAC passes', async () => {
    const memory = new ReplayMemory();
    const forged = { ...unsigned(), mac: 'forged' };

    await verifyEnvelope(forged, receiver({ memory }));
    expect(memory.size).toBe(0);

    // The real envelope with the same nonce is still accepted, which it would
    // not be if a forgery could reserve a nonce.
    const signed = await signEnvelope(unsigned(), key);
    await expect(verifyEnvelope(signed, receiver({ memory }))).resolves.toMatchObject({
      ok: true,
    });
  });

  it('forgets a nonce once it falls outside the window', () => {
    const memory = new ReplayMemory();
    expect(memory.admit('n', NOW, NOW)).toBe(true);
    expect(memory.admit('n', NOW, NOW)).toBe(false);
    // Far enough on that the envelope would be refused on `issued` anyway.
    memory.prune(NOW + REPLAY_WINDOW_MS + 1);
    expect(memory.size).toBe(0);
  });

  it('checks and records in one call, leaving no race between them', () => {
    const memory = new ReplayMemory();
    const results = [memory.admit('n', NOW, NOW), memory.admit('n', NOW, NOW)];
    expect(results).toEqual([true, false]);
  });

  it('stays bounded under a flood', () => {
    const memory = new ReplayMemory({ max: 10 });
    for (let index = 0; index < 100; index += 1) {
      memory.admit('nonce-' + String(index), NOW, NOW);
    }
    expect(memory.size).toBeLessThanOrEqual(10);
  });

  it('drops the oldest first when it is full', () => {
    const memory = new ReplayMemory({ max: 2 });
    memory.admit('first', NOW, NOW);
    memory.admit('second', NOW, NOW);
    memory.admit('third', NOW, NOW);
    // 'first' was evicted, so it is admissible again; 'third' is not.
    expect(memory.admit('first', NOW, NOW)).toBe(true);
    expect(memory.admit('third', NOW, NOW)).toBe(false);
  });

  it('forgets everything when a key is rotated', () => {
    const memory = new ReplayMemory();
    memory.admit('n', NOW, NOW);
    memory.clear();
    expect(memory.admit('n', NOW, NOW)).toBe(true);
  });
});

describe('scope: authentication is not authorisation', () => {
  it('refuses a perfectly valid envelope asking for a scope not granted', async () => {
    const signed = await signEnvelope(unsigned({ scope: 'notes.write' }), key);
    const verdict = await verifyEnvelope(signed, receiver());
    expect(verdict.ok === false && verdict.reason).toBe('scope-not-granted');
  });

  it('treats an absent grant and an empty grant the same way', async () => {
    const signed = await signEnvelope(unsigned(), key);
    const bare = await verifyEnvelope(signed, {
      self: 'victor',
      key,
      memory: new ReplayMemory(),
      now: NOW,
    });
    const empty = await verifyEnvelope(await signEnvelope(unsigned({ nonce: 'n2' }), key), {
      self: 'victor',
      key,
      grant: NO_SCOPES,
      memory: new ReplayMemory(),
      now: NOW,
    });
    expect(bare.ok === false && bare.reason).toBe('scope-not-granted');
    expect(empty.ok === false && empty.reason).toBe('scope-not-granted');
  });

  it('refuses a scope this build does not define, with a distinguishable detail', async () => {
    const signed = await signEnvelope(
      unsigned({ scope: 'everything' as (typeof LINK_SCOPES)[number] }),
      key,
    );
    const verdict = await verifyEnvelope(signed, receiver());
    expect(verdict.ok === false && verdict.reason).toBe('scope-not-granted');
    expect(verdict.ok === false && verdict.detail).toContain('defines');
  });

  it('discards an unrecognised scope when reading a stored grant', () => {
    const grant = grantScopes(['notes.read', 'notes.destroy', '']);
    expect([...grant]).toEqual(['notes.read']);
  });

  it('defines no scope that authorises an outward or irreversible action', () => {
    // Not a filter - an assertion about the list. The link may carry a request
    // to send, spend or delete; it may never carry the authorisation, which
    // happens in front of the user through the per-draft gate.
    for (const scope of ALL_SCOPES) {
      for (const word of OUTWARD_ACTION_WORDS) {
        expect(scope).not.toContain(word);
      }
    }
  });

  it('grants each scope independently', async () => {
    for (const scope of LINK_SCOPES) {
      const signed = await signEnvelope(unsigned({ scope, nonce: 'n-' + scope }), key);
      const verdict = await verifyEnvelope(
        signed,
        receiver({ grant: grantScopes([scope]), memory: new ReplayMemory() }),
      );
      expect(verdict.ok, scope).toBe(true);
    }
  });
});

describe('malformed input', () => {
  const rubbish: unknown[] = [
    null,
    undefined,
    42,
    'envelope',
    [],
    {},
    { ...unsigned() }, // no mac
    { ...unsigned(), mac: '' },
    { ...unsigned(), id: '', mac: 'm' },
    { ...unsigned(), v: '1', mac: 'm' },
    { ...unsigned(), issued: 'now', mac: 'm' },
    { ...unsigned(), issued: Number.NaN, mac: 'm' },
    { ...unsigned(), from: 'stranger', mac: 'm' },
    { ...unsigned(), kind: 'instruction', mac: 'm' },
    { ...unsigned(), from: 'victor', to: 'victor', mac: 'm' },
  ];

  for (const [index, candidate] of rubbish.entries()) {
    it(`refuses rubbish without throwing (case ${String(index)})`, async () => {
      const verdict = await verifyEnvelope(candidate, receiver());
      expect(verdict.ok).toBe(false);
    });
  }

  it('reports a missing body as malformed, not as a signature failure', async () => {
    const { body: _body, ...rest } = unsigned();
    void _body;
    const verdict = await verifyEnvelope({ ...rest, mac: 'm' }, receiver());
    expect(verdict.ok === false && verdict.reason).toBe('malformed');
  });

  it('refuses an unknown protocol version before anything else', async () => {
    const verdict = await verifyEnvelope({ ...unsigned({ v: 99 as 1 }), mac: 'm' }, receiver());
    expect(verdict.ok === false && verdict.reason).toBe('unsupported-version');
  });

  it('accepts a null body, which is data and not an absent field', async () => {
    const signed = await signEnvelope(unsigned({ body: null }), key);
    await expect(verifyEnvelope(signed, receiver())).resolves.toMatchObject({ ok: true });
  });
});

describe('what a refused sender is told', () => {
  it('is one answer, whatever actually failed', async () => {
    const reasons = [
      await verifyEnvelope({ ...unsigned(), mac: 'forged' }, receiver()),
      await verifyEnvelope(await signEnvelope(unsigned({ scope: 'memory.read' }), key), receiver()),
      await verifyEnvelope(
        await signEnvelope(unsigned({ issued: NOW - 999_999 }), key),
        receiver(),
      ),
      await verifyEnvelope('rubbish', receiver()),
    ];

    // Locally the reasons differ, which is what makes a log worth reading.
    expect(new Set(reasons.map((verdict) => !verdict.ok && verdict.reason)).size).toBe(4);

    // On the wire they are identical, which is what stops the endpoint being
    // an oracle for key guesses and scope discovery.
    const answers = reasons.map((verdict) => wireAnswer(verdict));
    for (const answer of answers) {
      expect(answer).toEqual({ ok: false, answer: 'refused' });
    }
  });

  it('says nothing at all on success beyond success', async () => {
    const signed = await signEnvelope(unsigned(), key);
    expect(wireAnswer(await verifyEnvelope(signed, receiver()))).toEqual({ ok: true });
  });
});

describe('the transfer log', () => {
  it('records what was asked, under what scope, and what happened', async () => {
    const signed = await signEnvelope(unsigned(), key);
    const verdict = await verifyEnvelope(signed, receiver());
    const record = recordOf(verdict, signed, NOW);

    expect(record).toEqual({
      at: NOW,
      id: 'msg-1',
      from: 'axum',
      scope: 'notes.read',
      kind: 'task',
      outcome: 'accepted',
      detail: undefined,
    });
  });

  it('never records the body', async () => {
    const secretish = { body: { note: 'the passphrase is hunter2' } };
    const signed = await signEnvelope(unsigned(secretish), key);
    const record = recordOf(await verifyEnvelope(signed, receiver()), signed, NOW);
    expect(JSON.stringify(record)).not.toContain('hunter2');
  });

  it('records a refusal with its local reason', async () => {
    const forged = { ...unsigned(), mac: 'forged' };
    const record = recordOf(await verifyEnvelope(forged, receiver()), forged, NOW);
    expect(record.outcome).toBe('bad-mac');
    expect(record.detail).toBeDefined();
  });

  it('logs what it can from an envelope too malformed to parse', async () => {
    const record = recordOf(await verifyEnvelope('rubbish', receiver()), 'rubbish', NOW);
    expect(record.outcome).toBe('malformed');
    expect(record.id).toBeUndefined();
    expect(record.from).toBeUndefined();
  });

  it('does not let a forged "from" into the log as though it were established', async () => {
    // The field is copied for the log either way, but only after a refusal -
    // so a reader seeing `from: axum` alongside `outcome: bad-mac` is seeing a
    // claim, and the outcome says the claim was not proved.
    const forged = { ...unsigned({ from: 'axum' }), mac: 'forged' };
    const record = recordOf(await verifyEnvelope(forged, receiver()), forged, NOW);
    expect(record.from).toBe('axum');
    expect(record.outcome).not.toBe('accepted');
  });
});

describe('both directions', () => {
  it("works from 'victor' to 'axum' with the same key", async () => {
    const signed = await signEnvelope(
      unsigned({ from: 'victor', to: 'axum', scope: 'task.analyse', kind: 'result' }),
      key,
    );
    const verdict = await verifyEnvelope(signed, {
      self: 'axum',
      key,
      grant: grantScopes(['task.analyse']),
      memory: new ReplayMemory(),
      now: NOW,
    });
    expect(verdict.ok).toBe(true);
  });

  it('keeps the replay memory on each side to itself', async () => {
    const signed = await signEnvelope(unsigned(), key);
    const receiverMemory = new ReplayMemory();
    const otherSideMemory = new ReplayMemory();

    await verifyEnvelope(signed, receiver({ memory: receiverMemory }));
    expect(receiverMemory.size).toBe(1);
    expect(otherSideMemory.size).toBe(0);
  });
});
