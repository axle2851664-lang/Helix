import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import {
  LINK_VERSION,
  ReplayMemory,
  type LinkEnvelope,
  type LinkKey,
  type TransferRecord,
  grantScopes,
  importLinkKey,
  signEnvelope,
} from '@hx/link';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { LinkClient } from './client.js';
import { nodeListener } from './node.js';
import { LINK_PATH, linkHandler } from './server.js';
import type { Delivery } from './server.js';

/**
 * These run over a real socket on a real port, with real HMAC signing.
 *
 * Nothing here is stubbed: the client signs, Node carries the bytes, the
 * handler verifies, and the answer comes back over TCP. That matters more than
 * usual for this file, because the brief's hardest line is that the two
 * systems must not be described as connected until a real, authenticated
 * connection has been implemented **and tested**. A test against an in-process
 * fake would not have earned that sentence.
 */

const SECRET = new Uint8Array(32).fill(7);
const OTHER_SECRET = new Uint8Array(32).fill(9);

let key: LinkKey;
let wrongKey: LinkKey;
let server: Server | null = null;
let origin: string;
let stored: Delivery[];
let log: TransferRecord[];
let receive: (delivery: Delivery) => Promise<void>;

async function listen(options: { grant?: readonly string[]; maxBytes?: number } = {}) {
  const handler = linkHandler({
    self: 'victor',
    key,
    grant: grantScopes([...(options.grant ?? ['notes.write', 'notes.read'])]),
    memory: new ReplayMemory(),
    receive: (delivery) => receive(delivery),
    log: (record) => log.push(record),
    ...(options.maxBytes === undefined ? {} : { maxBytes: options.maxBytes }),
  });

  const opened = createServer(nodeListener(handler, options.maxBytes === undefined ? {} : { maxBytes: options.maxBytes + 1024 }));
  await new Promise<void>((resolve) => opened.listen(0, '127.0.0.1', resolve));
  server = opened;
  origin = `http://127.0.0.1:${(opened.address() as AddressInfo).port}`;
}

function client(options: { key?: LinkKey; peer?: 'victor' | 'axum' } = {}): LinkClient {
  return new LinkClient({
    origin,
    self: 'axum',
    peer: options.peer ?? 'victor',
    key: options.key ?? key,
  });
}

beforeEach(async () => {
  key = await importLinkKey(SECRET);
  wrongKey = await importLinkKey(OTHER_SECRET);
  stored = [];
  log = [];
  receive = async (delivery) => {
    // Idempotent on the payload's own id, which is the handler's contract.
    const id = (delivery.body as { id?: string }).id;
    if (stored.some((held) => (held.body as { id?: string }).id === id)) return;
    stored.push(delivery);
  };
});

afterEach(async () => {
  // Not every test here opens a server, and any of them may run first.
  const open = server;
  server = null;
  if (open !== null) await new Promise<void>((resolve) => open.close(() => resolve()));
});

describe('a real, authenticated transfer', () => {
  it('crosses a socket and is stored', async () => {
    await listen();

    const outcome = await client().send('notes.write', 'data', {
      id: 'note-1',
      content: 'Ferry leaves 06:40.',
    });

    expect(outcome).toEqual({ state: 'acknowledged' });
    expect(stored).toHaveLength(1);
    expect(stored[0]?.from).toBe('axum');
    expect(stored[0]?.body).toEqual({ id: 'note-1', content: 'Ferry leaves 06:40.' });
    expect(log[0]?.outcome).toBe('accepted');
  });

  it('records the transfer without recording the body', async () => {
    await listen();
    await client().send('notes.write', 'data', { id: 'note-1', content: 'the shed code' });

    expect(JSON.stringify(log)).not.toContain('shed');
    expect(log[0]).toMatchObject({ from: 'axum', scope: 'notes.write', outcome: 'accepted' });
  });

  it('reports nothing listening as unreachable, not as a refusal', async () => {
    await listen();
    const away = new LinkClient({
      origin: 'http://127.0.0.1:1',
      self: 'axum',
      peer: 'victor',
      key,
      timeoutMs: 2000,
    });

    const outcome = await away.send('notes.write', 'data', { id: 'note-1' });
    expect(outcome.state).toBe('unreachable');
  });
});

describe('what the far side turns away', () => {
  it('refuses a sender holding the wrong key', async () => {
    await listen();
    expect(await client({ key: wrongKey }).send('notes.write', 'data', { id: 'a' })).toEqual({
      state: 'refused',
    });
    expect(stored).toEqual([]);
    expect(log[0]?.outcome).toBe('bad-mac');
  });

  it('refuses an envelope addressed elsewhere', async () => {
    await listen();
    // Signing axum -> axum is refused by the signer, so this is built by hand.
    const envelope = await signEnvelope(
      {
        v: LINK_VERSION,
        id: 'e1',
        from: 'victor',
        to: 'axum',
        issued: Date.now(),
        nonce: 'n1',
        scope: 'notes.write',
        kind: 'data',
        body: { id: 'a' },
      },
      key,
    );

    const answer = await post(envelope);
    expect(await answer.json()).toEqual({ ok: false, answer: 'refused' });
    expect(log[0]?.outcome).toBe('wrong-recipient');
  });

  it('refuses a tampered body even though the rest is intact', async () => {
    await listen();
    const envelope = await signed({ id: 'a', content: 'ten pounds' });
    const tampered: LinkEnvelope = { ...envelope, body: { id: 'a', content: 'ten thousand' } };

    expect(await (await post(tampered)).json()).toEqual({ ok: false, answer: 'refused' });
    expect(stored).toEqual([]);
    expect(log[0]?.outcome).toBe('bad-mac');
  });

  it('refuses the same envelope sent twice', async () => {
    await listen();
    const envelope = await signed({ id: 'a' });

    expect(await (await post(envelope)).json()).toEqual({ ok: true });
    expect(await (await post(envelope)).json()).toEqual({ ok: false, answer: 'refused' });
    expect(log.map((entry) => entry.outcome)).toEqual(['accepted', 'replayed']);
  });

  it('refuses a stale envelope', async () => {
    await listen();
    const envelope = await signed({ id: 'a' }, Date.now() - 10 * 60_000);

    expect(await (await post(envelope)).json()).toEqual({ ok: false, answer: 'refused' });
    expect(log[0]?.outcome).toBe('expired');
  });

  it('refuses a scope that was never granted', async () => {
    await listen({ grant: ['notes.read'] });

    expect(await client().send('notes.write', 'data', { id: 'a' })).toEqual({ state: 'refused' });
    expect(stored).toEqual([]);
    expect(log[0]?.outcome).toBe('scope-not-granted');
  });

  it('refuses something that is not an envelope at all', async () => {
    await listen();
    const answer = await fetch(new URL(LINK_PATH, origin), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: 'not json',
    });
    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({ ok: false, answer: 'refused' });
  });

  it('refuses a body over the cap without buffering it', async () => {
    await listen({ maxBytes: 1024 });
    const answer = await fetch(new URL(LINK_PATH, origin), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ padding: 'x'.repeat(4096) }),
    });
    expect(answer.status).toBe(413);
    expect(stored).toEqual([]);
  });
});

describe('the answer is an answer, not an oracle', () => {
  /**
   * Every refusal must be indistinguishable. A sender that can tell "wrong
   * key" from "scope not granted" from "nonce already used" can probe for each
   * of them, one envelope at a time, which is the whole reason the protocol
   * answers in one word.
   */
  it('gives byte-identical answers to every kind of refusal', async () => {
    await listen({ grant: ['notes.read'] });

    const answers: string[] = [];
    const statuses: number[] = [];
    const record = async (response: Response) => {
      statuses.push(response.status);
      answers.push(await response.text());
    };

    await record(await post(await signed({ id: 'a' }, undefined, wrongKey))); // bad mac
    await record(await post(await signed({ id: 'b' }, Date.now() - 10 * 60_000))); // expired
    await record(await post(await signed({ id: 'c' }))); // scope not granted
    const replayed = await signed({ id: 'd' }, undefined, key, 'notes.read');
    await post(replayed);
    await record(await post(replayed)); // replayed

    await record(
      await fetch(new URL(LINK_PATH, origin), { method: 'POST', body: 'rubbish' }),
    ); // malformed

    expect(new Set(answers).size).toBe(1);
    expect(new Set(statuses)).toEqual(new Set([200]));
    expect(answers[0]).toBe(JSON.stringify({ ok: false, answer: 'refused' }));

    // And the reasons are all still available locally.
    expect(log.map((entry) => entry.outcome)).toEqual([
      'bad-mac',
      'expired',
      'scope-not-granted',
      'accepted',
      'replayed',
      'malformed',
    ]);
  });

  it('answers 200 for an accepted envelope too, so the status says nothing', async () => {
    await listen();
    const accepted = await post(await signed({ id: 'a' }));
    expect(accepted.status).toBe(200);
  });
});

describe('an acknowledgement means stored', () => {
  /**
   * The property Exit depends on. AXUM deletes an item only on an
   * acknowledgement, so an acknowledgement that raced the write would delete
   * the user's only copy of something this side had not yet saved.
   */
  it('does not answer until the store has finished', async () => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });

    let started = false;
    receive = async (delivery) => {
      started = true;
      await held;
      stored.push(delivery);
    };
    await listen();

    let answered = false;
    const inFlight = client()
      .send('notes.write', 'data', { id: 'a' })
      .then((outcome) => {
        answered = true;
        return outcome;
      });

    // Give the request time to arrive and the store time to begin.
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(started).toBe(true);
    expect(answered).toBe(false);
    expect(stored).toEqual([]);

    release();
    expect(await inFlight).toEqual({ state: 'acknowledged' });
    expect(stored).toHaveLength(1);
  });

  /**
   * A store that fails must not be acknowledged. The sender keeps its copy,
   * which is the safe outcome, and the difference between "I refused this" and
   * "I broke" lives in this side's log where it cannot become an oracle.
   */
  it('refuses when the store fails, and says why only in the log', async () => {
    receive = async () => {
      throw new Error('disk full');
    };
    await listen();

    expect(await client().send('notes.write', 'data', { id: 'a' })).toEqual({ state: 'refused' });
    expect(log[0]?.detail).toContain('disk full');
    expect(log[0]?.detail).toContain('accepted but not stored');
  });

  /**
   * A sender whose answer was lost cannot replay the same envelope — the nonce
   * is refused, correctly — so it sends a fresh envelope carrying the same
   * payload. This is why the payload's own id has to be stable.
   */
  it('stores once when a lost answer is retried as a new envelope', async () => {
    await listen();
    const note = { id: 'note-stable', content: 'Roof before March.' };

    expect(await client().send('notes.write', 'data', note)).toEqual({ state: 'acknowledged' });
    expect(await client().send('notes.write', 'data', note)).toEqual({ state: 'acknowledged' });

    expect(stored).toHaveLength(1);
    expect(log.map((entry) => entry.outcome)).toEqual(['accepted', 'accepted']);
  });
});

describe('the endpoint itself', () => {
  it('answers only POST, and only on its own path', async () => {
    await listen();
    expect((await fetch(new URL(LINK_PATH, origin))).status).toBe(405);
    expect((await fetch(new URL('/elsewhere', origin), { method: 'POST' })).status).toBe(404);
  });

  it('reports presence even when the scope is refused', async () => {
    await listen({ grant: [] });
    expect(await client().reachable('notes.write')).toBe(true);
  });

  it('reports absence when nothing is listening', async () => {
    await listen();
    const away = new LinkClient({
      origin: 'http://127.0.0.1:1',
      self: 'axum',
      peer: 'victor',
      key,
      timeoutMs: 2000,
    });
    expect(await away.reachable('notes.write')).toBe(false);
  });
});

async function signed(
  body: unknown,
  issued = Date.now(),
  signing: LinkKey = key,
  scope: 'notes.write' | 'notes.read' = 'notes.write',
): Promise<LinkEnvelope> {
  return signEnvelope(
    {
      v: LINK_VERSION,
      id: crypto.randomUUID(),
      from: 'axum',
      to: 'victor',
      issued,
      nonce: crypto.randomUUID(),
      scope,
      kind: 'data',
      body,
    },
    signing,
  );
}

function post(envelope: LinkEnvelope): Promise<Response> {
  return fetch(new URL(LINK_PATH, origin), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(envelope),
  });
}

describe('a page has to be allowed to deliver its envelope', () => {
  /**
   * When the portable side is a page rather than a process the request is
   * cross-origin, and the browser sends a preflight before it will send
   * anything real. Answering that with 405 — which this did — means a
   * correctly signed envelope never leaves the page, and the sender reports
   * it as unreachable, which looks exactly like the far side being off.
   */
  it('answers the preflight a browser sends first', async () => {
    await listen();
    const answer = await fetch(new URL(LINK_PATH, origin), {
      method: 'OPTIONS',
      headers: {
        origin: 'http://localhost:4341',
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'content-type',
      },
    });

    expect(answer.status).toBe(204);
    expect(answer.headers.get('access-control-allow-origin')).toBe('*');
    expect(answer.headers.get('access-control-allow-methods')).toContain('POST');
    expect(answer.headers.get('access-control-allow-headers')).toContain('content-type');
  });

  it('lets the real answer be read by the page that asked', async () => {
    await listen();
    const answer = await post(await signed({ id: 'a' }));
    expect(answer.headers.get('access-control-allow-origin')).toBe('*');
    expect(await answer.json()).toEqual({ ok: true });
  });

  /** A refusal has to be readable too, or it reads as the host being absent. */
  it('lets a refusal be read as well', async () => {
    await listen();
    const answer = await post(await signed({ id: 'a' }, undefined, wrongKey));
    expect(answer.headers.get('access-control-allow-origin')).toBe('*');
    expect(await answer.json()).toEqual({ ok: false, answer: 'refused' });
  });

  /**
   * Allowing any origin costs nothing here. CORS decides whether a browser
   * hands a response back to the script that asked; it never stopped the
   * request being made. The MAC is what a forger cannot produce, and there
   * is no cookie or session to be ridden.
   */
  it('still refuses an unsigned request from anywhere', async () => {
    await listen();
    const answer = await fetch(new URL(LINK_PATH, origin), {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://somewhere.invalid' },
      body: JSON.stringify({ v: 1, id: 'a', from: 'axum', to: 'victor', mac: 'nope' }),
    });
    expect(await answer.json()).toEqual({ ok: false, answer: 'refused' });
    expect(stored).toEqual([]);
  });
});

describe('a reply has to prove itself too', () => {
  const asking = (reply: (id: string) => Promise<unknown>) =>
    new LinkClient({
      origin: 'http://far.test',
      self: 'axum',
      peer: 'victor',
      key,
      fetcher: async (_url, init) => {
        const { id } = JSON.parse(String(init?.body)) as { id: string };
        return new Response(JSON.stringify({ ok: true, reply: await reply(id) }));
      },
    });
  const reply = (over: Record<string, unknown> = {}, signing: LinkKey = key) =>
    signEnvelope(
      {
        v: LINK_VERSION,
        id: 'r1',
        from: 'victor',
        to: 'axum',
        issued: Date.now(),
        nonce: crypto.randomUUID(),
        scope: 'notes.read',
        kind: 'result',
        body: {},
        ...over,
      } as never,
      signing,
    );

  it('carries an answer back over a real socket', async () => {
    await listen();
    receive = async () => ({ scope: 'notes.read', body: { notes: ['one'] } }) as never;
    expect(await client().ask('notes.read', {})).toEqual({
      state: 'answered',
      body: { notes: ['one'] },
    });
  });

  it('believes a genuine reply to this question', async () => {
    const outcome = await asking((id) => reply({ body: { inReplyTo: id, data: 1 } })).ask(
      'notes.read',
      {},
    );
    expect(outcome).toEqual({ state: 'answered', body: 1 });
  });

  it.each([
    ['unsigned', async () => ({ body: { data: 1 } })],
    ['signed with another key', (id: string) => reply({ body: { inReplyTo: id } }, wrongKey)],
    ['an answer to a different question', () => reply({ body: { inReplyTo: 'other', data: 1 } })],
    ['about a scope that was not asked for', (id: string) =>
      reply({ scope: 'memory.read', body: { inReplyTo: id } })],
    ['stale', (id: string) => reply({ issued: Date.now() - 600_000, body: { inReplyTo: id } })],
  ])('does not believe one that is %s', async (_name, made) => {
    expect((await asking(made).ask('notes.read', {})).state).toBe('untrusted');
  });
});
